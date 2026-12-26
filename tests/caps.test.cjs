'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, ApiClient, queryDb } = require('./helpers/server.cjs');

let server;

before(async () => {
  server = await startTestServer();
});

after(async () => {
  if (server) await server.stop();
});

function newClient() {
  return new ApiClient(server.baseUrl);
}

test('Plafond quiz : 8 parties récompensées par jour, la 9e passe en mode entraînement', { timeout: 30000 }, async () => {
  const c = newClient();
  await c.register('capquiz');

  const list = await c.get('/api/quizzes');
  assert.equal(list.status, 200);
  const quizId = list.json.quizzes[0].id;
  const quizRes = await c.get(`/api/quizzes/${quizId}`);
  assert.equal(quizRes.status, 200);
  const { quiz, questions } = quizRes.json;

  const probe = await c.post(`/api/quizzes/${quizId}/submit`, {
    answers: questions.map((q) => ({ questionId: q.id, selectedIndex: null, timeMs: 0 })),
  });
  assert.equal(probe.status, 200);
  const correctIndexByQuestion = new Map(probe.json.result.details.map((d) => [d.questionId, d.correctIndex]));
  const answers = questions.map((q) => ({ questionId: q.id, selectedIndex: correctIndexByQuestion.get(q.id), timeMs: 700 }));
  const pointsPerAttempt = questions.length * quiz.pointsPerCorrect;
  const xpPerAttempt = questions.length * quiz.xpPerCorrect;
  assert.ok(pointsPerAttempt > 0 && xpPerAttempt > 0);

  let totalPoints = 0;
  let totalXp = 0;
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const res = await c.post(`/api/quizzes/${quizId}/submit`, { answers, durationMs: 4000, score: 99999, points: 99999, xp: 99999 });
    assert.equal(res.status, 200);
    const r = res.json.result;
    assert.equal(r.correctCount, questions.length);
    assert.equal(r.capped, false, `La partie ${attempt} doit être récompensée`);
    assert.equal(r.dailyLimit, 8);
    assert.equal(r.pointsAwarded, pointsPerAttempt, `Points de la partie ${attempt}`);
    assert.equal(r.xpAwarded, xpPerAttempt, `XP de la partie ${attempt}`);
    totalPoints += r.pointsAwarded;
    totalXp += r.xpAwarded;
    assert.equal(res.json.user.points, totalPoints);
    assert.equal(res.json.user.xp, totalXp);
  }

  const capped = await c.post(`/api/quizzes/${quizId}/submit`, { answers, durationMs: 4000 });
  assert.equal(capped.status, 200);
  const cr = capped.json.result;
  assert.equal(cr.correctCount, questions.length, 'La correction reste complète en mode entraînement');
  assert.equal(cr.capped, true);
  assert.equal(cr.dailyLimit, 8);
  assert.equal(cr.pointsAwarded, 0);
  assert.equal(cr.xpAwarded, 0);
  assert.equal(cr.potentialPoints, pointsPerAttempt);
  assert.equal(cr.potentialXp, xpPerAttempt);
  assert.equal(capped.json.user.points, totalPoints, 'Aucun point gagné au-delà du plafond');
  assert.equal(capped.json.user.xp, totalXp, 'Aucune XP gagnée au-delà du plafond');
});

function trackTitlesByUrl() {
  const rows = queryDb(server.dbPath, 'SELECT title, audio_url FROM blind_tracks WHERE active = 1');
  return new Map(rows.map((row) => [row.audio_url, row.title]));
}

async function playBlindGame(c, titlesByUrl) {
  const start = await c.post('/api/blindtest/start', {});
  assert.equal(start.status, 201, start.text);
  assert.equal(start.json.total, 4);
  let question = start.json.question;
  let last = null;

  for (let round = 0; round < 4; round += 1) {
    const title = titlesByUrl.get(question.audioUrl);
    assert.ok(title, `Titre introuvable pour l'extrait ${question.audioUrl}`);
    assert.equal(question.choices.length, 4);
    assert.ok(question.choices.includes(title), 'La bonne réponse fait partie des propositions');

    const res = await c.post('/api/blindtest/answer', {
      sessionId: start.json.sessionId,
      answer: title,
      score: 99999,
      pointsAwarded: 99999,
    });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.correct, true);
    assert.equal(res.json.correctAnswer, title);
    assert.ok(res.json.pointsEarned >= 100 && res.json.pointsEarned <= 200);
    last = res.json;

    if (round < 3) {
      assert.equal(res.json.finished, false);
      question = res.json.nextQuestion;
      assert.equal(question.index, round + 1);
    } else {
      assert.equal(res.json.finished, true);
    }
  }
  return last;
}

test('Plafond Blind Test : 5 parties récompensées par jour, la 6e ne rapporte rien', { timeout: 45000 }, async () => {
  assert.equal((await newClient().post('/api/blindtest/start', {})).status, 401);
  assert.equal((await newClient().get('/api/blindtest/tracks')).status, 401);

  const c = newClient();
  await c.register('capblind');
  const titlesByUrl = trackTitlesByUrl();
  const tracks = await c.get('/api/blindtest/tracks');
  assert.equal(tracks.status, 200);
  assert.ok(tracks.json.trackCount >= 4);
  assert.equal(tracks.json.rounds, 4);

  let totalPoints = 0;
  let totalXp = 0;
  for (let game = 1; game <= 5; game += 1) {
    const last = await playBlindGame(c, titlesByUrl);
    const r = last.result;
    assert.equal(r.correctCount, 4);
    assert.equal(r.capped, false, `La partie ${game} doit être récompensée`);
    assert.equal(r.dailyLimit, 5);
    assert.ok(r.pointsAwarded > 0);
    assert.equal(r.pointsAwarded, r.potentialPoints);
    assert.equal(r.xpAwarded, r.potentialXp);
    totalPoints += r.pointsAwarded;
    totalXp += r.xpAwarded;
    assert.equal(last.user.points, totalPoints);
    assert.equal(last.user.xp, totalXp);
  }

  // 6e partie : toujours jouable et corrigée, mais sans aucun point ni XP.
  const cappedGame = await playBlindGame(c, titlesByUrl);
  const r = cappedGame.result;
  assert.equal(r.correctCount, 4);
  assert.equal(r.capped, true);
  assert.equal(r.dailyLimit, 5);
  assert.equal(r.pointsAwarded, 0);
  assert.equal(r.xpAwarded, 0);
  assert.ok(r.potentialPoints > 0);
  assert.ok(r.potentialXp > 0);
  assert.equal(cappedGame.user.points, totalPoints, 'Aucun point gagné au-delà du plafond');
  assert.equal(cappedGame.user.xp, totalXp, 'Aucune XP gagnée au-delà du plafond');
});

test('Plafond mini-jeux : 30 parties récompensées par jour et par jeu, plafond propre à chaque jeu et joueur', { timeout: 45000 }, async () => {
  const c = newClient();
  await c.register('caprps');
  const catalog = await c.get('/api/minigames');
  const rpsGame = catalog.json.games.find((g) => g.slug === 'rps');
  assert.ok(rpsGame && rpsGame.rewardPoints > 0 && rpsGame.rewardXp > 0);

  let totalPoints = 0;
  let totalXp = 0;
  for (let play = 1; play <= 30; play += 1) {
    const res = await c.post('/api/minigames/rps/play', { choice: 'rock', pointsAwarded: 99999 });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.capped, false, `La partie ${play} doit être récompensée`);
    const ratio = res.json.result === 'win' ? 1 : res.json.result === 'draw' ? 0.5 : 0.2;
    assert.equal(res.json.pointsAwarded, Math.round(rpsGame.rewardPoints * ratio), `Points de la partie ${play}`);
    assert.equal(res.json.xpAwarded, Math.round(rpsGame.rewardXp * ratio), `XP de la partie ${play}`);
    assert.ok(res.json.pointsAwarded > 0, `La partie ${play} rapporte des points`);
    totalPoints += res.json.pointsAwarded;
    totalXp += res.json.xpAwarded;
    assert.equal(res.json.user.points, totalPoints);
    assert.equal(res.json.user.xp, totalXp);
  }

  const capped = await c.post('/api/minigames/rps/play', { choice: 'rock' });
  assert.equal(capped.status, 200);
  assert.equal(capped.json.capped, true);
  assert.equal(capped.json.pointsAwarded, 0);
  assert.equal(capped.json.xpAwarded, 0);
  assert.equal(capped.json.user.points, totalPoints);
  assert.equal(capped.json.user.xp, totalXp);

  // Le plafond est propre à chaque jeu : les devinettes restent récompensées.
  const detail = await c.get('/api/minigames/riddles');
  assert.equal(detail.status, 200);
  const riddle = detail.json.riddles.find((item) => !item.solved);
  assert.ok(riddle);
  const answer = queryDb(server.dbPath, 'SELECT answer FROM riddles WHERE id = ?', riddle.id)[0].answer.split('|')[0].trim();
  const solved = await c.post('/api/minigames/riddles/answer', { riddleId: riddle.id, answer });
  assert.equal(solved.status, 200);
  assert.equal(solved.json.correct, true);
  assert.equal(solved.json.capped, false);
  assert.equal(solved.json.pointsAwarded, detail.json.game.rewardPoints);
  assert.equal(solved.json.xpAwarded, detail.json.game.rewardXp);
  assert.equal(solved.json.user.points, totalPoints + detail.json.game.rewardPoints);
  assert.equal(solved.json.user.xp, totalXp + detail.json.game.rewardXp);

  // Le plafond est propre à chaque joueur.
  const other = newClient();
  await other.register('capother');
  const otherPlay = await other.post('/api/minigames/rps/play', { choice: 'rock' });
  assert.equal(otherPlay.status, 200);
  assert.equal(otherPlay.json.capped, false);
  assert.ok(otherPlay.json.pointsAwarded > 0);
  assert.equal(otherPlay.json.user.points, otherPlay.json.pointsAwarded);
});
