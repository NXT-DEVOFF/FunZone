const express = require('express');
const { db, nowIso, periodKeyFor, dateKey, weekKey } = require('../db');
const { serializeUser, award, getChallengesForUser, getUserRow, ensureCommunityRow } = require('../game');
const { requireAuth } = require('../auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  res.json({
    challenges: getChallengesForUser(req.user.id),
    periods: { daily: dateKey(), weekly: weekKey() },
  });
});

router.post('/:id/claim', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const ch = db.prepare('SELECT * FROM challenges WHERE id = ? AND active = 1').get(id);
  if (!ch) return res.status(404).json({ error: 'Défi introuvable ou désactivé.' });

  const key = periodKeyFor(ch.scope);
  let progress = 0;
  const existing = db
    .prepare('SELECT * FROM challenge_progress WHERE user_id = ? AND challenge_id = ? AND period_key = ?')
    .get(req.user.id, ch.id, key);

  if (ch.scope === 'community') {
    ensureCommunityRow(ch.id);
    const communityRow = db.prepare('SELECT * FROM community_progress WHERE challenge_id = ?').get(ch.id);
    progress = communityRow?.progress || 0;
  } else {
    progress = existing?.progress || 0;
  }

  if (progress < ch.target) {
    return res.status(400).json({ error: 'Ce défi n’est pas encore terminé.' });
  }
  if (existing?.claimed) {
    return res.status(409).json({ error: 'Tu as déjà réclamé la récompense de ce défi.' });
  }

  if (existing) {
    db.prepare('UPDATE challenge_progress SET claimed = 1, updated_at = ? WHERE id = ?').run(nowIso(), existing.id);
  } else {
    db.prepare(
      `INSERT INTO challenge_progress (user_id, challenge_id, period_key, progress, claimed, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)`
    ).run(req.user.id, ch.id, key, ch.target, nowIso());
  }

  award(req.user.id, {
    points: ch.reward_points,
    xp: ch.reward_xp,
    reason: `Défi réclamé — ${ch.title}`,
    category: 'challenge',
    refType: 'challenge',
    refId: String(ch.id),
  });

  const updated = getChallengesForUser(req.user.id).find((c) => c.id === ch.id);
  res.json({
    message: `Défi réclamé : +${ch.reward_points} points et +${ch.reward_xp} XP !`,
    challenge: updated,
    rewards: { points: ch.reward_points, xp: ch.reward_xp },
    user: serializeUser(getUserRow(req.user.id), { includeEmail: true }),
  });
});

module.exports = router;
