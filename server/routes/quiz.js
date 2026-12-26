const express = require('express');
const { db, nowIso, dateKey, parseJson, transaction } = require('../db');
const { serializeUser, award, trackEvent, getUserRow } = require('../game');
const { requireAuth, cleanString } = require('../auth');

const router = express.Router();
// Seules les 8 premières parties récompensées de la journée rapportent points et XP.
const QUIZ_DAILY_REWARD_LIMIT = 8;

router.get('/', (req, res) => {
  const quizzes = db
    .prepare(
      `SELECT q.*, (SELECT COUNT(*) FROM questions qq WHERE qq.quiz_id = q.id AND qq.active = 1) AS question_count
       FROM quizzes q
       WHERE q.active = 1 AND (SELECT COUNT(*) FROM questions qq WHERE qq.quiz_id = q.id AND qq.active = 1) > 0
       ORDER BY q.id ASC`
    )
    .all();

  let progressByQuiz = {};
  if (req.user) {
    const rows = db
      .prepare(
        `SELECT quiz_id, COUNT(*) AS attempts, MAX(correct_count) AS best, MAX(total_count) AS total
         FROM quiz_attempts WHERE user_id = ? GROUP BY quiz_id`
      )
      .all(req.user.id);
    progressByQuiz = Object.fromEntries(rows.map((r) => [r.quiz_id, r]));
  }

  res.json({
    quizzes: quizzes.map((q) => ({
      id: q.id,
      title: q.title,
      description: q.description,
      difficulty: q.difficulty,
      icon: q.icon,
      timePerQuestion: q.time_per_question,
      pointsPerCorrect: q.points_per_correct,
      xpPerCorrect: q.xp_per_correct,
      questionCount: q.question_count,
      attempts: progressByQuiz[q.id]?.attempts || 0,
      best: progressByQuiz[q.id]?.best || 0,
    })),
  });
});

router.get('/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ? AND active = 1').get(id);
  if (!quiz) return res.status(404).json({ error: 'Quiz introuvable.' });
  const questions = db
    .prepare('SELECT id, prompt, options, difficulty FROM questions WHERE quiz_id = ? AND active = 1 ORDER BY id ASC')
    .all(id)
    .map((q) => ({ id: q.id, prompt: q.prompt, options: parseJson(q.options, []), difficulty: q.difficulty }));
  if (!questions.length) return res.status(409).json({ error: 'Ce quiz ne contient aucune question pour le moment.' });

  res.json({
    quiz: {
      id: quiz.id,
      title: quiz.title,
      description: quiz.description,
      difficulty: quiz.difficulty,
      icon: quiz.icon,
      timePerQuestion: quiz.time_per_question,
      pointsPerCorrect: quiz.points_per_correct,
      xpPerCorrect: quiz.xp_per_correct,
    },
    questions,
  });
});

router.post('/:id/submit', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ? AND active = 1').get(id);
  if (!quiz) return res.status(404).json({ error: 'Quiz introuvable.' });
  const questions = db.prepare('SELECT * FROM questions WHERE quiz_id = ? AND active = 1 ORDER BY id ASC').all(id);
  if (!questions.length) return res.status(400).json({ error: 'Ce quiz ne contient aucune question.' });

  const submitted = Array.isArray(req.body?.answers) ? req.body.answers.slice(0, 100) : [];
  const byQuestion = new Map();
  for (const a of submitted) {
    if (a && Number.isInteger(a.questionId) && !byQuestion.has(a.questionId)) byQuestion.set(a.questionId, a);
  }

  const details = [];
  let correctCount = 0;
  for (const q of questions) {
    const given = byQuestion.get(q.id);
    const rawSelected = given?.selectedIndex;
    const selectedIndex = Number.isInteger(rawSelected) && rawSelected >= 0 && rawSelected < 4 ? rawSelected : null;
    const correct = selectedIndex !== null && selectedIndex === q.correct_index;
    if (correct) correctCount += 1;
    const timeMs = Math.min(600000, Math.max(0, Math.trunc(Number(given?.timeMs) || 0)));
    details.push({
      questionId: q.id,
      prompt: q.prompt,
      options: parseJson(q.options, []),
      selectedIndex,
      correctIndex: q.correct_index,
      explanation: q.explanation,
      correct,
      timeMs,
    });
  }

  const totalCount = questions.length;
  const rewardedToday = db
    .prepare(
      `SELECT COUNT(*) AS c FROM quiz_attempts
       WHERE user_id = ? AND points_awarded > 0 AND substr(created_at, 1, 10) = ?`
    )
    .get(req.user.id, dateKey()).c;
  const capped = rewardedToday >= QUIZ_DAILY_REWARD_LIMIT;
  const potentialPoints = correctCount * quiz.points_per_correct;
  const potentialXp = correctCount * quiz.xp_per_correct;
  const points = capped ? 0 : potentialPoints;
  const xp = capped ? 0 : potentialXp;
  const durationMs = Math.min(3600000, Math.max(0, Math.trunc(Number(req.body?.durationMs) || 0)));

  const attemptId = transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO quiz_attempts (user_id, quiz_id, score, correct_count, total_count, points_awarded, xp_awarded, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user.id, quiz.id, correctCount, correctCount, totalCount, points, xp, durationMs, nowIso());
    const newAttemptId = Number(result.lastInsertRowid);
    const insertAnswer = db.prepare(
      'INSERT INTO quiz_answers (attempt_id, question_id, selected_index, correct, time_ms) VALUES (?, ?, ?, ?, ?)'
    );
    for (const d of details) {
      insertAnswer.run(newAttemptId, d.questionId, d.selectedIndex, d.correct ? 1 : 0, d.timeMs);
    }
    return newAttemptId;
  });

  if (points > 0 || xp > 0) {
    award(req.user.id, {
      points,
      xp,
      reason: `Quiz terminé — ${quiz.title}`,
      category: 'quiz',
      refType: 'quiz_attempt',
      refId: String(attemptId),
    });
  }
  trackEvent(req.user.id, 'quiz_complete', 1);
  if (correctCount > 0) trackEvent(req.user.id, 'quiz_correct', correctCount);

  const freshUser = getUserRow(req.user.id);
  res.json({
    result: {
      attemptId,
      quizTitle: quiz.title,
      correctCount,
      totalCount,
      score: correctCount,
      pointsAwarded: points,
      xpAwarded: xp,
      potentialPoints,
      potentialXp,
      capped,
      dailyLimit: QUIZ_DAILY_REWARD_LIMIT,
      accuracy: Math.round((correctCount / totalCount) * 100),
      details,
    },
    user: serializeUser(freshUser, { includeEmail: true }),
  });
});

module.exports = router;
