const crypto = require('node:crypto');
const express = require('express');
const { db, nowIso, startOfWeek, startOfMonth, transaction } = require('../db');
const { serializeUser, award, trackEvent, getChallengesForUser, getRankAllTime } = require('../game');
const { requireBot, cleanString } = require('../auth');

const router = express.Router();
router.use(requireBot);

function findLinkedUser(discordId) {
  const id = cleanString(discordId, 40);
  if (!id) return null;
  return db.prepare('SELECT * FROM users WHERE discord_id = ?').get(id);
}

router.get('/members/:discordId', (req, res) => {
  const user = findLinkedUser(req.params.discordId);
  if (!user) {
    return res.status(404).json({ error: 'Aucun compte FunZone n’est lié à cet identifiant Discord.', code: 'not_linked' });
  }
  const stats = {
    quizzesPlayed: db.prepare('SELECT COUNT(*) AS c FROM quiz_attempts WHERE user_id = ?').get(user.id).c,
    miniGamesPlayed: db.prepare('SELECT COUNT(*) AS c FROM mini_game_plays WHERE user_id = ?').get(user.id).c,
    blindPlays: db.prepare('SELECT COUNT(*) AS c FROM blind_plays WHERE user_id = ?').get(user.id).c,
    rouletteSpins: db.prepare('SELECT COUNT(*) AS c FROM roulette_spins WHERE user_id = ?').get(user.id).c,
    teamGames: db
      .prepare("SELECT COUNT(*) AS c FROM room_players rp JOIN rooms r ON r.id = rp.room_id WHERE rp.user_id = ? AND r.status = 'finished'")
      .get(user.id).c,
    challengesClaimed: db.prepare('SELECT COUNT(*) AS c FROM challenge_progress WHERE user_id = ? AND claimed = 1').get(user.id).c,
  };
  res.json({
    user: serializeUser(user),
    rank: getRankAllTime(user.id),
    stats,
    challenges: getChallengesForUser(user.id),
  });
});

function normalizeLinkCode(value) {
  return String(value || '').toUpperCase().replace(/[\s-]/g, '').slice(0, 16);
}

function hashLinkCode(code) {
  return crypto.createHash('sha256').update(code).digest('hex');
}

// Liaison Discord → FUNZONE avec un code à usage unique généré sur le profil.
router.post('/link', (req, res) => {
  const code = normalizeLinkCode(req.body?.code);
  const discordId = cleanString(req.body?.discordId, 40);
  const discordUsername = cleanString(req.body?.discordUsername, 80) || null;
  const rawAvatar = cleanString(req.body?.avatarUrl, 300);
  const avatarUrl = /^https:\/\/cdn\.discordapp\.com\/avatars\/\d+\/[A-Za-z0-9_]+\.(?:png|jpe?g|webp|gif)(?:\?size=\d+)?$/.test(rawAvatar)
    ? rawAvatar
    : null;

  if (!/^[A-Z2-9]{6,16}$/.test(code)) {
    return res.status(400).json({ error: 'Code de liaison invalide. Génère un code sur ton profil FUNZONE.', code: 'invalid_code' });
  }
  if (!/^\d{17,20}$/.test(discordId)) {
    return res.status(400).json({ error: 'Identifiant Discord invalide.' });
  }

  const now = Date.now();
  const codeHash = hashLinkCode(code);
  try {
    const result = transaction(() => {
      const row = db.prepare('SELECT * FROM discord_link_codes WHERE code_hash = ?').get(codeHash);
      if (!row || row.expires_at <= now) {
        if (row) db.prepare('DELETE FROM discord_link_codes WHERE code_hash = ?').run(codeHash);
        return { status: 400, body: { error: 'Code de liaison invalide ou expiré. Génère un nouveau code sur ton profil FUNZONE.', code: 'invalid_code' } };
      }
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
      if (!user) {
        db.prepare('DELETE FROM discord_link_codes WHERE code_hash = ?').run(codeHash);
        return { status: 404, body: { error: 'Compte FUNZONE introuvable.' } };
      }
      if (user.banned) {
        db.prepare('DELETE FROM discord_link_codes WHERE code_hash = ?').run(codeHash);
        return { status: 403, body: { error: 'Ce compte FUNZONE est suspendu.', code: 'banned' } };
      }
      const conflict = db.prepare('SELECT id FROM users WHERE discord_id = ? AND id <> ?').get(discordId, user.id);
      if (conflict) {
        return { status: 409, body: { error: 'Ce compte Discord est déjà lié à un autre compte FUNZONE.', code: 'discord_already_linked' } };
      }
      db.prepare(
        `UPDATE users SET discord_id = ?, discord_username = COALESCE(?, discord_username), avatar_url = COALESCE(?, avatar_url), last_seen_at = ? WHERE id = ?`
      ).run(discordId, discordUsername, avatarUrl, nowIso(), user.id);
      db.prepare('DELETE FROM discord_link_codes WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM discord_link_codes WHERE expires_at <= ?').run(now);
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      return { status: 200, body: { ok: true, message: 'Compte Discord lié à FUNZONE.', user: serializeUser(updated) } };
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    return res.status(500).json({ error: 'Impossible de lier le compte Discord pour le moment.' });
  }
});

router.get('/leaderboard', (req, res) => {
  const period = ['all', 'week', 'month'].includes(req.query.period) ? req.query.period : 'all';
  const limit = Math.min(25, Math.max(1, parseInt(req.query.limit, 10) || 10));
  let rows;
  if (period === 'all') {
    rows = db
      .prepare('SELECT id, username, display_name, discord_id, xp, points, xp AS period_xp, points AS period_points FROM users WHERE banned = 0 ORDER BY xp DESC, points DESC, id ASC LIMIT ?')
      .all(limit);
  } else {
    const cutoff = (period === 'week' ? startOfWeek() : startOfMonth()).toISOString();
    rows = db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.discord_id, u.xp, u.points,
                SUM(t.xp) AS period_xp, SUM(t.points) AS period_points
         FROM point_transactions t JOIN users u ON u.id = t.user_id
         WHERE t.created_at >= ? AND u.banned = 0
         GROUP BY u.id ORDER BY period_xp DESC, period_points DESC, u.id ASC LIMIT ?`
      )
      .all(cutoff, limit);
  }
  res.json({
    period,
    leaderboard: rows.map((r, i) => {
      const u = serializeUser(r);
      return {
        rank: i + 1,
        userId: u.id,
        username: u.username,
        displayName: u.displayName,
        discordId: r.discord_id || null,
        level: u.level,
        xp: u.xp,
        points: u.points,
        periodXp: r.period_xp,
        periodPoints: r.period_points,
      };
    }),
  });
});

router.post('/points', (req, res) => {
  const user = findLinkedUser(req.body?.discordId);
  if (!user) return res.status(404).json({ error: 'Aucun compte FunZone n’est lié à cet identifiant Discord.', code: 'not_linked' });
  const points = Number.isFinite(Number(req.body?.points)) ? Math.trunc(Number(req.body.points)) : 0;
  const xp = Number.isFinite(Number(req.body?.xp)) ? Math.trunc(Number(req.body.xp)) : 0;
  if (points === 0 && xp === 0) return res.status(400).json({ error: 'Indique au moins des points ou de l’XP à ajouter.' });
  if (Math.abs(points) > 100000 || Math.abs(xp) > 1000000) return res.status(400).json({ error: 'Montant trop élevé.' });
  const reason = cleanString(req.body?.reason, 160) || 'Bonus via le bot Discord';

  const after = award(user.id, { points, xp, reason, category: 'bot', refType: 'discord_bot', refId: null });
  res.json({
    ok: true,
    message: 'Compte mis à jour.',
    applied: { points: after.points - user.points, xp: after.xp - user.xp },
    user: serializeUser(after),
  });
});

router.get('/challenges/:discordId', (req, res) => {
  const user = findLinkedUser(req.params.discordId);
  if (!user) return res.status(404).json({ error: 'Aucun compte FunZone n’est lié à cet identifiant Discord.', code: 'not_linked' });
  res.json({ user: serializeUser(user), challenges: getChallengesForUser(user.id) });
});

router.post('/events', (req, res) => {
  const user = findLinkedUser(req.body?.discordId);
  if (!user) return res.status(404).json({ error: 'Aucun compte FunZone n’est lié à cet identifiant Discord.', code: 'not_linked' });
  const event = cleanString(req.body?.event, 50);
  if (!/^[a-z][a-z0-9_]{2,39}$/.test(event)) return res.status(400).json({ error: 'Nom d’événement invalide.' });
  const amount = Math.min(100, Math.max(1, Math.trunc(Number(req.body?.amount) || 1)));
  const updated = trackEvent(user.id, event, amount);
  res.json({ ok: true, event, amount, updatedChallenges: updated.length, challenges: getChallengesForUser(user.id) });
});

module.exports = router;
