const express = require('express');
const crypto = require('node:crypto');
const { db, nowIso, dateKey } = require('../db');
const { serializeUser, award, trackEvent, getUserRow, rouletteDailyLimit } = require('../game');
const { requireAuth } = require('../auth');

const router = express.Router();
router.use(requireAuth);

function serializeSlice(s) {
  return {
    id: s.id,
    label: s.label,
    description: s.description,
    kind: s.kind,
    points: s.points,
    xp: s.xp,
    weight: s.weight,
    color: s.color,
    sortOrder: s.sort_order,
  };
}

function getState(userId) {
  const slices = db.prepare('SELECT * FROM roulette_slices WHERE active = 1 ORDER BY sort_order ASC, id ASC').all();
  const limit = rouletteDailyLimit();
  const today = dateKey();
  const spinsToday = db
    .prepare('SELECT COUNT(*) AS c FROM roulette_spins WHERE user_id = ? AND substr(created_at, 1, 10) = ?')
    .get(userId, today).c;
  const history = db
    .prepare('SELECT id, slice_id, label, points, xp, created_at FROM roulette_spins WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 20')
    .all(userId)
    .map((h) => ({ id: h.id, sliceId: h.slice_id, label: h.label, points: h.points, xp: h.xp, createdAt: h.created_at }));
  return { slices: slices.map(serializeSlice), dailyLimit: limit, spinsToday, spinsRemaining: Math.max(0, limit - spinsToday), history };
}

router.get('/', (req, res) => {
  res.json(getState(req.user.id));
});

router.post('/spin', (req, res) => {
  const state = getState(req.user.id);
  if (state.spinsRemaining <= 0) {
    return res.status(429).json({ error: 'Tu as utilisé tous tes tours du jour. Reviens demain pour retenter ta chance !', ...state });
  }
  const slices = state.slices;
  if (!slices.length) return res.status(409).json({ error: 'Aucune case active sur la roue pour le moment.' });

  const totalWeight = slices.reduce((sum, s) => sum + Math.max(0, s.weight), 0);
  if (totalWeight <= 0) return res.status(409).json({ error: 'La roue est mal configurée (poids nuls).' });
  let ticket = crypto.randomInt(0, totalWeight);
  let index = 0;
  for (let i = 0; i < slices.length; i += 1) {
    ticket -= Math.max(0, slices[i].weight);
    if (ticket < 0) { index = i; break; }
  }
  const slice = slices[index];

  const spinResult = db
    .prepare('INSERT INTO roulette_spins (user_id, slice_id, label, points, xp, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(req.user.id, slice.id, slice.label, slice.points, slice.xp, nowIso());
  const spinId = Number(spinResult.lastInsertRowid);

  award(req.user.id, {
    points: slice.points,
    xp: slice.xp,
    reason: `Roulette des défis — ${slice.label}`,
    category: 'roulette',
    refType: 'roulette_spin',
    refId: String(spinId),
  });
  trackEvent(req.user.id, 'roulette_spin', 1);
  if (slice.points > 0 || slice.xp > 0) {
    // Les points de la roue comptent comme une action de jeu pour le défi communautaire éventuel.
    trackEvent(req.user.id, 'roulette_reward', 1);
  }

  const freshState = getState(req.user.id);
  res.json({
    index,
    slice: serializeSlice(slice),
    spin: { id: spinId, label: slice.label, points: slice.points, xp: slice.xp, createdAt: nowIso() },
    pointsAwarded: slice.points,
    xpAwarded: slice.xp,
    ...freshState,
    user: serializeUser(getUserRow(req.user.id), { includeEmail: true }),
  });
});

module.exports = router;
