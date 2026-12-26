const crypto = require('node:crypto');
const express = require('express');
const { db, startOfWeek, parseJson } = require('../db');
const { serializeUser, publicUserLite, getRankAllTime, lastNDates } = require('../game');
const { cleanString, rateLimit } = require('../auth');

const router = express.Router();
const WEEKDAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

router.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 40);
  const like = `%${q}%`;
  const rows = db
    .prepare(
      `SELECT id, username, display_name, avatar_url, equipped_title_id, equipped_color_id, equipped_frame_id, xp, points FROM users
       WHERE banned = 0 AND (username LIKE ? OR display_name LIKE ?)
       ORDER BY xp DESC LIMIT 25`
    )
    .all(like, like);
  res.json({ users: rows.map(publicUserLite) });
});

router.patch('/me', (req, res) => {
  const current = req.user;
  let displayName = current.display_name;
  let bio = current.bio || '';
  let avatarUrl = current.avatar_url || null;

  if (req.body?.displayName !== undefined) {
    displayName = cleanString(req.body.displayName, 30);
    if (displayName.length < 2 || displayName.length > 24) {
      return res.status(400).json({ error: 'Le nom affiché doit contenir 2 à 24 caractères.' });
    }
  }
  if (req.body?.bio !== undefined) {
    bio = cleanString(req.body.bio, 300);
    if (bio.length > 180) return res.status(400).json({ error: 'La bio ne doit pas dépasser 180 caractères.' });
  }
  if (req.body?.avatarUrl !== undefined) {
    const raw = cleanString(req.body.avatarUrl, 500);
    if (raw && !/^https?:\/\/[^\s]+$/i.test(raw)) {
      return res.status(400).json({ error: 'L’URL de l’avatar doit commencer par http:// ou https://.' });
    }
    avatarUrl = raw || null;
  }

  db.prepare('UPDATE users SET display_name = ?, bio = ?, avatar_url = ? WHERE id = ?').run(displayName, bio, avatarUrl, current.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(current.id);
  res.json({ user: serializeUser(updated, { includeEmail: true }) });
});

/* ---------------------- Liaison du compte Discord ---------------------- */

const linkCodeLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 12, message: 'Trop de demandes de code de liaison. Réessaie dans quelques minutes.' });
const LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LINK_CODE_TTL_MS = 10 * 60 * 1000;

function hashLinkCode(code) {
  return crypto.createHash('sha256').update(code).digest('hex');
}

function generateLinkCode() {
  let code = '';
  for (let i = 0; i < 8; i += 1) code += LINK_CODE_ALPHABET[crypto.randomInt(0, LINK_CODE_ALPHABET.length)];
  return code;
}

// Code à usage unique, valable 10 minutes, consommé par le bot via POST /api/bot/link.
router.post('/me/discord-link-code', linkCodeLimiter, (req, res) => {
  const now = Date.now();
  const expiresAt = now + LINK_CODE_TTL_MS;
  let code = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = generateLinkCode();
    if (!db.prepare('SELECT 1 AS x FROM discord_link_codes WHERE code_hash = ?').get(hashLinkCode(candidate))) {
      code = candidate;
      break;
    }
  }
  if (!code) return res.status(503).json({ error: 'Impossible de générer un code pour le moment. Réessaie.' });

  db.prepare('DELETE FROM discord_link_codes WHERE user_id = ? OR expires_at <= ?').run(req.user.id, now);
  db.prepare('INSERT INTO discord_link_codes (code_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
    hashLinkCode(code),
    req.user.id,
    expiresAt,
    now
  );
  return res.status(201).json({
    code,
    expiresAt: new Date(expiresAt).toISOString(),
    expiresInMinutes: LINK_CODE_TTL_MS / 60000,
    command: `/lier code:${code}`,
  });
});

router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const isSelf = req.user && req.user.id === id;
  const isAdmin = req.user && req.user.role === 'admin';
  if (!u || (u.banned && !isSelf && !isAdmin)) return res.status(404).json({ error: 'Joueur introuvable.' });

  const user = serializeUser(u, { includeEmail: isSelf || isAdmin });

  const attempts = db
    .prepare('SELECT quiz_id, correct_count, total_count, points_awarded, xp_awarded, created_at FROM quiz_attempts WHERE user_id = ?')
    .all(id);
  const quizzesPlayed = attempts.length;
  const totalCorrect = attempts.reduce((s, a) => s + a.correct_count, 0);
  const totalQuestions = attempts.reduce((s, a) => s + a.total_count, 0);
  const bestQuiz = attempts.reduce((m, a) => Math.max(m, a.correct_count), 0);
  const accuracy = totalQuestions ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

  const plays = db
    .prepare('SELECT game_slug, score, points_awarded, detail, created_at FROM mini_game_plays WHERE user_id = ?')
    .all(id);
  const miniGamesPlayed = plays.length;
  let wins = 0;
  const slugCounts = {};
  let bestReflex = null;
  for (const p of plays) {
    const detail = parseJson(p.detail, {});
    if (['win', 'won'].includes(detail.result)) wins += 1;
    slugCounts[p.game_slug] = (slugCounts[p.game_slug] || 0) + 1;
    if (p.game_slug === 'reflex' && p.score >= 80 && p.score <= 5000) {
      bestReflex = bestReflex === null ? p.score : Math.min(bestReflex, p.score);
    }
  }
  let favoriteSlug = null;
  let favoriteCount = 0;
  for (const [slug, count] of Object.entries(slugCounts)) {
    if (count > favoriteCount) { favoriteSlug = slug; favoriteCount = count; }
  }
  const favoriteRow = favoriteSlug ? db.prepare('SELECT name FROM mini_games WHERE slug = ?').get(favoriteSlug) : null;
  const riddlesSolved = db.prepare('SELECT COUNT(*) AS c FROM riddle_solves WHERE user_id = ?').get(id).c;

  const blind = db.prepare('SELECT COUNT(*) AS plays, COALESCE(MAX(score), 0) AS best FROM blind_plays WHERE user_id = ?').get(id);
  const spins = db.prepare('SELECT COUNT(*) AS c FROM roulette_spins WHERE user_id = ?').get(id).c;
  const claims = db.prepare('SELECT COUNT(*) AS c FROM challenge_progress WHERE user_id = ? AND claimed = 1').get(id).c;
  const teamGames = db
    .prepare(
      `SELECT COUNT(*) AS c FROM room_players rp JOIN rooms r ON r.id = rp.room_id
       WHERE rp.user_id = ? AND r.status = 'finished'`
    )
    .get(id).c;

  const sinceWeek = startOfWeek().toISOString();
  const weeklyXpTotal = db
    .prepare('SELECT COALESCE(SUM(xp), 0) AS xp FROM point_transactions WHERE user_id = ? AND created_at >= ?')
    .get(id, sinceWeek).xp;

  const dates = lastNDates(7);
  const xpByDate = {};
  const since7 = `${dates[0]}T00:00:00.000Z`;
  for (const row of db
    .prepare('SELECT created_at, xp FROM point_transactions WHERE user_id = ? AND created_at >= ?')
    .all(id, since7)) {
    const key = row.created_at.slice(0, 10);
    xpByDate[key] = (xpByDate[key] || 0) + row.xp;
  }
  const weeklyXp = dates.map((d) => ({
    date: d,
    label: WEEKDAYS[new Date(`${d}T12:00:00.000Z`).getUTCDay()],
    xp: xpByDate[d] || 0,
  }));

  const recentActivity = db
    .prepare('SELECT id, points, xp, reason, category, created_at FROM point_transactions WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 8')
    .all(id)
    .map((t) => ({ id: t.id, points: t.points, xp: t.xp, reason: t.reason, category: t.category, createdAt: t.created_at }));

  const rank = getRankAllTime(id);

  const badges = [
    { id: 'first-steps', label: 'Premier pas', icon: 'sparkles', earned: quizzesPlayed + miniGamesPlayed + teamGames > 0, hint: 'Jouer à un premier jeu' },
    { id: 'quiz-addict', label: 'Quiz Addict', icon: 'brain', earned: quizzesPlayed >= 10, hint: 'Terminer 10 quiz' },
    { id: 'sharp-eye', label: 'Œil de lynx', icon: 'target', earned: totalQuestions >= 12 && accuracy >= 70, hint: '70 % de bonnes réponses (min. 12 questions)' },
    { id: 'fast-hands', label: 'Réflexes éclair', icon: 'zap', earned: bestReflex !== null && bestReflex <= 250, hint: 'Moins de 250 ms au test de réflexes' },
    { id: 'music-ear', label: 'Oreille absolue', icon: 'music', earned: blind.best >= 300, hint: 'Marquer 300 points au Blind Test' },
    { id: 'team-player', label: 'Esprit d’équipe', icon: 'users', earned: teamGames >= 1, hint: 'Terminer une partie en équipe' },
    { id: 'lucky', label: 'Chanceux', icon: 'circle', earned: spins >= 3, hint: 'Tourner 3 fois la roulette' },
    { id: 'challenger', label: 'Challenger', icon: 'trophy', earned: claims >= 1, hint: 'Réclamer un défi' },
  ];

  res.json({
    user,
    rank,
    favoriteGame: favoriteRow?.name || null,
    stats: {
      quizzesPlayed,
      bestQuiz,
      totalCorrect,
      totalQuestions,
      accuracy,
      miniGamesPlayed,
      miniGameWins: wins,
      riddlesSolved,
      bestReflex,
      favoriteGame: favoriteRow?.name || null,
      blindPlays: blind.plays,
      bestBlindScore: blind.best,
      rouletteSpins: spins,
      challengesClaimed: claims,
      teamGames,
      weeklyXpTotal,
    },
    weeklyXp,
    badges,
    recentActivity,
  });
});

module.exports = router;
