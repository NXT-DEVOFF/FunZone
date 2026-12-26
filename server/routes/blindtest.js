const express = require('express');
const crypto = require('node:crypto');
const { db, nowIso, dateKey, parseJson, shuffle } = require('../db');
const { serializeUser, award, trackEvent, getUserRow } = require('../game');
const { requireAuth, cleanString } = require('../auth');

const router = express.Router();
router.use(requireAuth);

const TIME_LIMIT_MS = 20000;
const ROUNDS = 4;
// Seules les 5 premières parties récompensées de la journée rapportent points et XP.
const BLIND_DAILY_REWARD_LIMIT = 5;

function activeTracks() {
  return db.prepare('SELECT * FROM blind_tracks WHERE active = 1 ORDER BY id ASC').all();
}

function buildQuestion(trackIds, index) {
  const tracks = activeTracks();
  const track = db.prepare('SELECT * FROM blind_tracks WHERE id = ?').get(trackIds[index]);
  if (!track) return null;
  const distractors = shuffle(tracks.filter((t) => t.id !== track.id)).slice(0, 3).map((t) => t.title);
  const choices = shuffle([track.title, ...distractors]);
  return {
    index,
    total: trackIds.length,
    audioUrl: track.audio_url,
    durationSeconds: track.duration_seconds,
    choices,
    timeLimitMs: TIME_LIMIT_MS,
  };
}

function normalizeTitle(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

router.get('/tracks', (req, res) => {
  const count = activeTracks().length;
  res.json({
    trackCount: count,
    rounds: Math.min(ROUNDS, count),
    attribution: 'Extraits originaux FunZone, libres de droits.',
  });
});

router.post('/start', (req, res) => {
  // Permet de relancer une partie sans perdre l'ancienne : on ferme les sessions en cours.
  db.prepare("UPDATE blind_sessions SET status = 'abandoned' WHERE user_id = ? AND status = 'playing'").run(req.user.id);

  const tracks = activeTracks();
  if (tracks.length < ROUNDS) {
    return res.status(409).json({ error: 'Il faut au moins 4 extraits actifs pour lancer un Blind Test.' });
  }
  const chosen = shuffle(tracks).slice(0, ROUNDS).map((t) => t.id);
  const sessionId = crypto.randomUUID();
  const now = Date.now();
  db.prepare(
    `INSERT INTO blind_sessions (id, user_id, track_ids, question_index, question_started_at, score, xp, correct_count, answers, status, created_at, finished_at)
     VALUES (?, ?, ?, 0, ?, 0, 0, 0, '[]', 'playing', ?, NULL)`
  ).run(sessionId, req.user.id, JSON.stringify(chosen), now, nowIso());

  res.status(201).json({ sessionId, total: ROUNDS, question: buildQuestion(chosen, 0) });
});

router.post('/answer', (req, res) => {
  const sessionId = String(req.body?.sessionId || '');
  const answer = cleanString(req.body?.answer, 120);
  const session = db.prepare('SELECT * FROM blind_sessions WHERE id = ? AND user_id = ?').get(sessionId, req.user.id);
  if (!session) return res.status(404).json({ error: 'Partie introuvable.' });
  if (session.status !== 'playing') return res.status(409).json({ error: 'Cette partie est déjà terminée.' });

  const trackIds = parseJson(session.track_ids, []);
  const qIndex = session.question_index;
  const track = db.prepare('SELECT * FROM blind_tracks WHERE id = ?').get(trackIds[qIndex]);
  if (!track) return res.status(409).json({ error: 'Extrait introuvable.' });

  const now = Date.now();
  const elapsed = Math.max(0, now - session.question_started_at);
  const timedOut = elapsed > TIME_LIMIT_MS + 1500;
  const remaining = Math.max(0, Math.min(1, 1 - elapsed / TIME_LIMIT_MS));
  const correct = !timedOut && Boolean(answer) && normalizeTitle(answer) === normalizeTitle(track.title);
  const speedBonus = correct ? Math.round(100 * remaining) : 0;
  const pointsEarned = correct ? 100 + speedBonus : 0;
  const xpEarned = correct ? 40 + Math.round(40 * remaining) : 0;

  const newScore = session.score + pointsEarned;
  const newXp = session.xp + xpEarned;
  const newCorrect = session.correct_count + (correct ? 1 : 0);
  const answers = parseJson(session.answers, []);
  answers.push({
    trackId: track.id,
    correctTitle: track.title,
    selected: answer || null,
    correct,
    timedOut: !answer || timedOut,
    points: pointsEarned,
    xp: xpEarned,
    responseMs: Math.min(elapsed, 999999),
    speedBonus,
  });

  const rewardedToday = db
    .prepare(
      `SELECT COUNT(*) AS c FROM blind_plays
       WHERE user_id = ? AND (points_awarded > 0 OR xp_awarded > 0) AND substr(created_at, 1, 10) = ?`
    )
    .get(req.user.id, dateKey()).c;
  const dailyCapped = rewardedToday >= BLIND_DAILY_REWARD_LIMIT;

  const isLast = qIndex + 1 >= trackIds.length;
  if (!isLast) {
    db.prepare(
      `UPDATE blind_sessions SET question_index = ?, question_started_at = ?, score = ?, xp = ?, correct_count = ?, answers = ?
       WHERE id = ?`
    ).run(qIndex + 1, now, newScore, newXp, newCorrect, JSON.stringify(answers), sessionId);
    return res.json({
      finished: false,
      correct,
      correctAnswer: track.title,
      selected: answer || null,
      pointsEarned,
      xpEarned,
      speedBonus,
      responseMs: elapsed,
      total: trackIds.length,
      nextQuestion: buildQuestion(trackIds, qIndex + 1),
      progressScore: newScore,
    });
  }

  db.prepare(
    `UPDATE blind_sessions SET score = ?, xp = ?, correct_count = ?, answers = ?, status = 'finished', finished_at = ?
     WHERE id = ?`
  ).run(newScore, newXp, newCorrect, JSON.stringify(answers), nowIso(), sessionId);

  const pointsAwarded = dailyCapped ? 0 : newScore;
  const xpAwarded = dailyCapped ? 0 : newXp;
  db.prepare(
    `INSERT INTO blind_plays (user_id, score, correct_count, total_count, points_awarded, xp_awarded, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(req.user.id, newScore, newCorrect, trackIds.length, pointsAwarded, xpAwarded, nowIso());

  if (pointsAwarded > 0 || xpAwarded > 0) {
    award(req.user.id, {
      points: pointsAwarded,
      xp: xpAwarded,
      reason: `Blind Test terminé — ${newCorrect}/${trackIds.length}`,
      category: 'blindtest',
      refType: 'blind_session',
      refId: sessionId,
    });
  }
  trackEvent(req.user.id, 'blind_complete', 1);
  if (newCorrect > 0) trackEvent(req.user.id, 'blind_correct', newCorrect);

  res.json({
    finished: true,
    correct,
    correctAnswer: track.title,
    selected: answer || null,
    pointsEarned,
    xpEarned,
    speedBonus,
    responseMs: elapsed,
    result: {
      score: newScore,
      correctCount: newCorrect,
      total: trackIds.length,
      pointsAwarded,
      xpAwarded,
      potentialPoints: newScore,
      potentialXp: newXp,
      capped: dailyCapped,
      dailyLimit: BLIND_DAILY_REWARD_LIMIT,
      accuracy: Math.round((newCorrect / trackIds.length) * 100),
      answers,
    },
    user: serializeUser(getUserRow(req.user.id), { includeEmail: true }),
  });
});

module.exports = router;
