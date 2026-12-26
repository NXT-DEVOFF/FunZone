'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestServer,
  ApiClient,
  DEMO_PASSWORD,
  TEST_PASSWORD,
  queryDb,
  execDb,
} = require('./helpers/server.cjs');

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

test('GET /api/health répond et les routes API inconnues renvoient un JSON 404', async () => {
  const health = await fetch(`${server.baseUrl}/api/health`);
  assert.equal(health.status, 200);
  const body = await health.json();
  assert.equal(body.ok, true);
  assert.equal(body.name, 'FunZone API');

  const missing = await newClient().get('/api/route-inconnue');
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.json.error, 'string');
});

test('La vue publique expose les chiffres réels sans aucune donnée de compte', async () => {
  const res = await newClient().get('/api/public/overview');
  assert.equal(res.status, 200);
  assert.equal(res.json.stats.players, 12);
  assert.equal(res.json.stats.quizzes, 3);
  assert.equal(res.json.stats.challenges, 8);
  assert.ok(res.json.stats.gamesPlayed > 0, 'Des parties du seed sont comptées');
  assert.equal(res.json.topPlayers.length, 3);

  const allowedKeys = ['avatarUrl', 'displayName', 'equipped', 'id', 'level', 'points', 'rank', 'username', 'xp', 'xpForNext', 'xpIntoLevel', 'xpProgress'];
  for (const player of res.json.topPlayers) {
    assert.deepEqual(Object.keys(player).sort(), allowedKeys);
    assert.deepEqual(Object.keys(player.equipped).sort(), ['color', 'frame', 'title']);
  }
  for (const forbidden of ['@funzone.gg', '"email"', 'discordId', 'password', '"bio"']) {
    assert.ok(!res.text.includes(forbidden), `La vue publique ne doit pas contenir ${forbidden}`);
  }
});

test('Connexion, session, déconnexion et refus des identifiants invalides', async () => {
  const c = newClient();
  assert.deepEqual((await c.get('/api/auth/me')).json, { user: null });

  const wrong = await c.post('/api/auth/login', { identifier: 'nova@funzone.gg', password: 'mauvais-mot-de-passe' });
  assert.equal(wrong.status, 401);
  assert.equal((await c.get('/api/auth/me')).json.user, null);

  const login = await c.post('/api/auth/login', { identifier: 'nova@funzone.gg', password: DEMO_PASSWORD });
  assert.equal(login.status, 200);
  assert.equal(login.json.user.username, 'nova');
  assert.equal(login.json.user.email, 'nova@funzone.gg');
  assert.equal(login.json.user.role, 'player');
  assert.equal(login.json.user.level, 15);
  assert.ok(!login.text.includes('password'));

  const setCookie = login.headers.getSetCookie().join('\n');
  assert.match(setCookie, /fz_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);

  assert.equal((await c.get('/api/auth/me')).json.user.username, 'nova');
  const logout = await c.post('/api/auth/logout', {});
  assert.equal(logout.status, 200);
  assert.deepEqual((await c.get('/api/auth/me')).json, { user: null });
});

test('La connexion par formulaire urlencoded est refusée (API JSON uniquement)', async () => {
  const c = newClient();
  const res = await c.request('POST', '/api/auth/login', {
    body: new URLSearchParams({ identifier: 'nova@funzone.gg', password: DEMO_PASSWORD }),
  });
  assert.equal(res.status, 400);
  assert.deepEqual((await c.get('/api/auth/me')).json, { user: null });
});

test('Inscription : validation des entrées, unicité du pseudo et de l\'e-mail', async () => {
  const c = newClient();
  assert.equal((await c.post('/api/auth/register', { username: 'ab', email: 'x@test.local', password: TEST_PASSWORD, displayName: 'Test' })).status, 400);
  assert.equal((await c.post('/api/auth/register', { username: 'valid_pseudo', email: 'pas-un-email', password: TEST_PASSWORD, displayName: 'Test' })).status, 400);
  assert.equal((await c.post('/api/auth/register', { username: 'valid_pseudo', email: 'x@test.local', password: 'court', displayName: 'Test' })).status, 400);

  const username = `qa_reg_${Date.now().toString(36).slice(-5)}`;
  const ok = await c.post('/api/auth/register', {
    username,
    email: `${username}@test.local`,
    password: TEST_PASSWORD,
    displayName: 'Nouveau Joueur',
  });
  assert.equal(ok.status, 201, ok.text);
  assert.equal(ok.json.user.username, username);
  assert.equal(ok.json.user.role, 'player');
  assert.equal(ok.json.user.points, 0);
  assert.equal(ok.json.user.xp, 0);
  assert.ok(!ok.text.includes('password'));
  assert.equal((await c.get('/api/auth/me')).json.user.username, username);

  const dupName = await newClient().post('/api/auth/register', {
    username: username.toUpperCase(),
    email: `autre_${username}@test.local`,
    password: TEST_PASSWORD,
    displayName: 'Doublon',
  });
  assert.equal(dupName.status, 409);

  const dupEmail = await newClient().post('/api/auth/register', {
    username: `${username}_2`.slice(0, 20),
    email: `${username}@TEST.local`,
    password: TEST_PASSWORD,
    displayName: 'Doublon',
  });
  assert.equal(dupEmail.status, 409);
});

test('Les 12 comptes de démo se connectent et le tableau de bord renvoie des données réelles', async () => {
  const accounts = ['admin', 'nova', 'kaito', 'luma', 'zeyrox', 'pixelia', 'mochi', 'darko', 'vortex', 'ally', 'kira', 'nyx'];
  for (const name of accounts) {
    const c = newClient();
    const res = await c.post('/api/auth/login', { identifier: `${name}@funzone.gg`, password: DEMO_PASSWORD });
    assert.equal(res.status, 200, `Connexion de ${name}`);
    assert.equal(res.json.user.username, name);
  }

  assert.equal((await newClient().get('/api/dashboard')).status, 401);

  const nova = newClient();
  await nova.post('/api/auth/login', { identifier: 'nova', password: DEMO_PASSWORD });
  const dash = await nova.get('/api/dashboard');
  assert.equal(dash.status, 200);
  assert.equal(dash.json.user.username, 'nova');
  assert.equal(dash.json.user.level, 15);
  assert.equal(dash.json.user.points, 1240);
  assert.equal(dash.json.rank.rank, 1);
  assert.ok(dash.json.rank.total >= 12, 'Tous les comptes non suspendus sont classés');
  assert.equal(dash.json.challenges.length, 6, 'Défis quotidiens et hebdomadaires hors communauté');
  assert.ok(dash.json.challenges.some((ch) => ch.claimable), 'Nova a un défi à réclamer dans le seed');
  assert.equal(dash.json.topPlayers.length, 5);
  assert.ok(dash.json.topPlayers.every((p) => !('email' in p) && !('password' in p) && !('password_hash' in p)));
  assert.ok(!dash.text.includes('password_hash'));
  assert.equal(dash.json.popular.length, 4);
  assert.ok(dash.json.recentActivity.length > 0);
  assert.equal(dash.json.invites, 1, 'Invitation en attente du salon de démo');
});

test('Quiz : aucune réponse envoyée avant validation, score serveur et défi quotidien réclamable', async () => {
  const c = newClient();
  await c.register('quiz');

  const list = await c.get('/api/quizzes');
  assert.equal(list.status, 200);
  assert.ok(list.json.quizzes.length >= 3);
  assert.ok(list.json.quizzes.every((q) => q.questionCount > 0));
  const quizId = list.json.quizzes[0].id;

  assert.equal((await newClient().get(`/api/quizzes/${quizId}`)).status, 401);
  assert.equal((await newClient().post(`/api/quizzes/${quizId}/submit`, { answers: [] })).status, 401);

  const quizRes = await c.get(`/api/quizzes/${quizId}`);
  assert.equal(quizRes.status, 200);
  const { quiz, questions } = quizRes.json;
  assert.ok(questions.length >= 1);
  for (const q of questions) {
    assert.deepEqual(Object.keys(q).sort(), ['difficulty', 'id', 'options', 'prompt']);
    assert.equal(q.options.length, 4);
  }
  assert.ok(!/correct/i.test(JSON.stringify(questions)), 'Les bonnes réponses ne sont pas dans le payload des questions');

  // Sonde : aucune réponse sélectionnée, donc aucune bonne réponse et aucune récompense.
  const probe = await c.post(`/api/quizzes/${quizId}/submit`, {
    answers: questions.map((q) => ({ questionId: q.id, selectedIndex: null, timeMs: 0 })),
    durationMs: 1000,
  });
  assert.equal(probe.status, 200);
  assert.equal(probe.json.result.correctCount, 0);
  assert.equal(probe.json.result.pointsAwarded, 0);
  assert.equal(probe.json.result.capped, false);
  const correctByQuestion = new Map(probe.json.result.details.map((d) => [d.questionId, d.correctIndex]));
  assert.equal(correctByQuestion.size, questions.length);

  const answers = questions.map((q) => ({ questionId: q.id, selectedIndex: correctByQuestion.get(q.id), timeMs: 800 }));
  const result = await c.post(`/api/quizzes/${quizId}/submit`, {
    answers,
    durationMs: 5000,
    score: 99999,
    points: 99999,
    xp: 99999,
  });
  assert.equal(result.status, 200);
  const r = result.json.result;
  assert.equal(r.correctCount, questions.length);
  assert.equal(r.totalCount, questions.length);
  assert.equal(r.score, questions.length);
  assert.equal(r.accuracy, 100);
  assert.equal(r.pointsAwarded, questions.length * quiz.pointsPerCorrect);
  assert.equal(r.xpAwarded, questions.length * quiz.xpPerCorrect);
  assert.equal(r.capped, false);
  assert.equal(r.dailyLimit, 8);
  assert.equal(result.json.user.points, r.pointsAwarded, 'Le score du client est ignoré');
  assert.equal(result.json.user.xp, r.xpAwarded);
  assert.ok(r.details.every((d) => d.correct === true && typeof d.explanation === 'string' && d.correctIndex >= 0));

  // Défi quotidien « terminer un quiz » : réclamable une seule fois.
  const challenges = await c.get('/api/challenges');
  assert.equal(challenges.status, 200);
  const daily = challenges.json.challenges.find((ch) => ch.scope === 'daily' && ch.event === 'quiz_complete');
  assert.ok(daily);
  assert.equal(daily.completed, true);
  assert.equal(daily.claimable, true);

  const before = result.json.user;
  const claim = await c.post(`/api/challenges/${daily.id}/claim`, {});
  assert.equal(claim.status, 200);
  assert.equal(claim.json.rewards.points, daily.rewardPoints);
  assert.equal(claim.json.rewards.xp, daily.rewardXp);
  assert.equal(claim.json.user.points, before.points + daily.rewardPoints);
  assert.equal(claim.json.user.xp, before.xp + daily.rewardXp);
  assert.equal(claim.json.challenge.claimed, true);
  assert.equal(claim.json.challenge.claimable, false);
  assert.equal((await c.post(`/api/challenges/${daily.id}/claim`, {})).status, 409);

  const notFinished = challenges.json.challenges.find((ch) => ch.scope === 'daily' && ch.event === 'mini_game_played');
  assert.ok(notFinished);
  assert.equal((await c.post(`/api/challenges/${notFinished.id}/claim`, {})).status, 400);
});

test('Classement : top 10 général, hebdomadaire et mensuel, sans données privées', async () => {
  const anon = newClient();
  for (const period of ['all', 'week', 'month']) {
    const res = await anon.get(`/api/leaderboard?period=${period}&limit=10`);
    assert.equal(res.status, 200);
    assert.equal(res.json.period, period);
    assert.ok(res.json.top.length > 0 && res.json.top.length <= 10);
    assert.equal(res.json.me, null);
    assert.ok(!res.text.includes('@funzone.gg'));
    assert.ok(res.json.top.every((e) => !('email' in e.user) && !('discordId' in e.user)));
    for (let i = 1; i < res.json.top.length; i += 1) {
      assert.ok(res.json.top[i - 1].periodXp >= res.json.top[i].periodXp, 'Trié par XP décroissante');
    }
  }

  const all = await anon.get('/api/leaderboard?period=all');
  assert.equal(all.json.top.length, 10);
  assert.equal(all.json.top[0].rank, 1);
  assert.equal(all.json.top[0].user.username, 'nova');
  assert.ok(all.json.totalRanked >= 12, 'Les 12 comptes de démo et les comptes de test sont classés');

  const nova = newClient();
  await nova.post('/api/auth/login', { identifier: 'nova', password: DEMO_PASSWORD });
  const me = await nova.get('/api/leaderboard?period=all');
  assert.equal(me.json.me.rank, 1);
  assert.equal(me.json.me.inTop, true);
});

test('Administration : routes protégées, suspension immédiate et réglages Discord sans fuite', async () => {
  assert.equal((await newClient().get('/api/admin/stats')).status, 401);

  const player = newClient();
  await player.post('/api/auth/login', { identifier: 'nova', password: DEMO_PASSWORD });
  assert.equal((await player.get('/api/admin/stats')).status, 403);
  assert.equal((await player.get('/api/admin/users')).status, 403);
  assert.equal((await player.put('/api/admin/settings/discord', { clientId: 'pirate' })).status, 403);

  const admin = newClient();
  await admin.post('/api/auth/login', { identifier: 'admin@funzone.gg', password: DEMO_PASSWORD });
  const stats = await admin.get('/api/admin/stats');
  assert.equal(stats.status, 200);
  assert.ok(stats.json.totals.users >= 12);
  assert.equal(stats.json.activityByDay.length, 7);
  assert.ok(stats.json.gamePopularity.length > 0);
  assert.ok(stats.json.recentUsers.length > 0);
  assert.ok(stats.json.recentUsers.every((u) => !('password_hash' in u) && !('password' in u)));

  // Suspension : la session en cours est révoquée et la connexion est bloquée.
  const victim = newClient();
  const victimUser = await victim.register('victim');
  assert.equal((await admin.patch(`/api/admin/users/${victimUser.id}`, { banned: true })).status, 200);
  assert.deepEqual((await victim.get('/api/auth/me')).json, { user: null });
  assert.equal((await victim.get('/api/dashboard')).status, 401);
  const relog = await newClient().post('/api/auth/login', { identifier: victimUser.username, password: TEST_PASSWORD });
  assert.equal(relog.status, 403);

  // Un administrateur ne peut pas suspendre son propre compte.
  const adminSelf = await admin.get('/api/auth/me');
  assert.equal((await admin.patch(`/api/admin/users/${adminSelf.json.user.id}`, { banned: true })).status, 400);

  // Réglages Discord : aucun secret n'est renvoyé au navigateur.
  const settings = await admin.get('/api/admin/settings/discord');
  assert.equal(settings.status, 200);
  assert.equal(settings.json.oauthConfigured, false);
  assert.equal(settings.json.botTokenConfigured, false);
  assert.equal(settings.json.apiBotConfigured, false);
  assert.match(settings.json.callbackUrl, /\/api\/auth\/discord\/callback$/);
  assert.ok(!('clientSecret' in settings.json) && !('botToken' in settings.json));

  const discordStart = await newClient().get('/api/auth/discord');
  assert.equal(discordStart.status, 302);
  assert.equal(discordStart.headers.get('location'), '/login?auth_error=discord_not_configured');

  // Un champ invalide est refusé sans enregistrer partiellement les autres.
  const partial = await admin.put('/api/admin/settings/discord', { guildId: '123456789012345678', redirectUri: 'javascript:alert(1)' });
  assert.equal(partial.status, 400);
  const afterPartial = await admin.get('/api/admin/settings/discord');
  assert.equal(afterPartial.json.guildId, settings.json.guildId, 'Aucun enregistrement partiel en cas d’erreur de validation');

  // API bot : fermée sans jeton (503), protégée par Bearer, jeton jamais réaffiché.
  const anon = newClient();
  assert.equal((await anon.get('/api/bot/leaderboard')).status, 503);
  const fakeToken = 'jeton-bot-de-test-1234567890';
  const saved = await admin.put('/api/admin/settings/discord', { botToken: fakeToken });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.settings.botTokenConfigured, true);
  assert.equal(saved.json.settings.apiBotConfigured, true);
  assert.ok(!saved.text.includes(fakeToken), 'Le jeton ne doit jamais être renvoyé');

  assert.equal((await anon.request('GET', '/api/bot/leaderboard', { headers: { Authorization: 'Bearer mauvais-jeton' } })).status, 401);
  const botBoard = await anon.request('GET', '/api/bot/leaderboard?period=all&limit=3', { headers: { Authorization: `Bearer ${fakeToken}` } });
  assert.equal(botBoard.status, 200);
  assert.equal(botBoard.json.period, 'all');
  assert.equal(botBoard.json.leaderboard.length, 3);
  assert.equal(botBoard.json.leaderboard[0].rank, 1);
  assert.equal(typeof botBoard.json.leaderboard[0].username, 'string');
  assert.equal((await anon.request('GET', '/api/bot/leaderboard', { headers: { 'x-bot-token': fakeToken } })).status, 200);

  const notLinked = await anon.request('GET', '/api/bot/members/123456789012345678', { headers: { Authorization: `Bearer ${fakeToken}` } });
  assert.equal(notLinked.status, 404);
  assert.equal(notLinked.json.code, 'not_linked');

  const cleared = await admin.put('/api/admin/settings/discord', { clearBotToken: true });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.json.settings.botTokenConfigured, false);
  assert.equal(cleared.json.settings.apiBotConfigured, false);
  assert.equal((await anon.request('GET', '/api/bot/leaderboard', { headers: { Authorization: `Bearer ${fakeToken}` } })).status, 503);
});

test('Réglages Discord : les variables .env sont prioritaires et ne sont pas recopiées en base', async () => {
  const srv = await startTestServer({
    DISCORD_CLIENT_ID: 'client-env',
    DISCORD_GUILD_ID: 'guilde-env',
    BOT_API_TOKEN: 'jeton-api-env',
  });
  try {
    const admin = new ApiClient(srv.baseUrl);
    await admin.post('/api/auth/login', { identifier: 'admin@funzone.gg', password: DEMO_PASSWORD });
    const res = await admin.put('/api/admin/settings/discord', {
      clientId: 'client-base',
      guildId: 'guilde-base',
      inviteUrl: 'https://discord.gg/funzone',
      redirectUri: 'https://funzone.example/api/auth/discord/callback',
    });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.settings.clientId, 'client-env');
    assert.equal(res.json.settings.guildId, 'guilde-env');
    assert.equal(res.json.settings.inviteUrl, 'https://discord.gg/funzone');
    assert.equal(res.json.settings.envOverrides.clientId, true);
    assert.equal(res.json.settings.envOverrides.guildId, true);
    assert.equal(res.json.settings.envOverrides.botToken, false);
    assert.equal(res.json.settings.botTokenConfigured, false, 'Aucun jeton de bot Discord en base');
    assert.equal(res.json.settings.apiBotConfigured, true, 'BOT_API_TOKEN suffit pour l’API bot');

    const overridden = queryDb(srv.dbPath, "SELECT key FROM settings WHERE key IN ('discord_client_id', 'discord_guild_id')");
    assert.deepEqual(overridden, [], 'Les valeurs .env ne sont pas recopiées en base');
    const redirect = queryDb(srv.dbPath, "SELECT value FROM settings WHERE key = 'discord_redirect_uri'");
    assert.equal(redirect[0].value, 'https://funzone.example/api/auth/discord/callback');

    // BOT_API_TOKEN ne remplace que l’API bot : le jeton du bot Discord reste modifiable en base.
    const botSaved = await admin.put('/api/admin/settings/discord', { botToken: 'jeton-bot-base' });
    assert.equal(botSaved.status, 200);
    assert.equal(botSaved.json.settings.botTokenConfigured, true);
    assert.equal(botSaved.json.settings.apiBotConfigured, true);
    assert.equal(queryDb(srv.dbPath, "SELECT value FROM settings WHERE key = 'discord_bot_token'")[0].value, 'jeton-bot-base');
    const botCleared = await admin.put('/api/admin/settings/discord', { clearBotToken: true });
    assert.equal(botCleared.status, 200);
    assert.deepEqual(queryDb(srv.dbPath, "SELECT value FROM settings WHERE key = 'discord_bot_token'"), []);
    assert.equal(botCleared.json.settings.botTokenConfigured, false, 'Aucun jeton de bot Discord enregistré');
    assert.equal(botCleared.json.settings.apiBotConfigured, true, 'BOT_API_TOKEN reste actif pour l’API bot');
  } finally {
    await srv.stop();
  }
});

test('Mini-jeux : catalogue, pierre-feuille-ciseaux et devinettes', async () => {
  const anon = newClient();
  const catalog = await anon.get('/api/minigames');
  assert.equal(catalog.status, 200);
  const slugs = catalog.json.games.map((g) => g.slug).sort();
  assert.deepEqual(slugs, ['memory', 'reflex', 'riddles', 'rps', 'tictactoe']);
  const rpsGame = catalog.json.games.find((g) => g.slug === 'rps');
  assert.ok(rpsGame && rpsGame.rewardPoints > 0 && rpsGame.rewardXp > 0);
  assert.equal((await anon.get('/api/minigames/riddles')).status, 401);

  const c = newClient();
  await c.register('games');
  assert.equal((await c.post('/api/minigames/rps/play', { choice: 'banane' })).status, 400);

  const rps = await c.post('/api/minigames/rps/play', { choice: 'rock' });
  assert.equal(rps.status, 200);
  assert.equal(rps.json.playerChoice, 'rock');
  assert.ok(['rock', 'paper', 'scissors'].includes(rps.json.botChoice));
  const expectedResult = rps.json.playerChoice === rps.json.botChoice
    ? 'draw'
    : ((rps.json.playerChoice === 'rock' && rps.json.botChoice === 'scissors')
      || (rps.json.playerChoice === 'paper' && rps.json.botChoice === 'rock')
      || (rps.json.playerChoice === 'scissors' && rps.json.botChoice === 'paper')
      ? 'win'
      : 'lose');
  assert.equal(rps.json.result, expectedResult);
  const rpsRatio = rps.json.result === 'win' ? 1 : rps.json.result === 'draw' ? 0.5 : 0.2;
  assert.equal(rps.json.pointsAwarded, Math.round(rpsGame.rewardPoints * rpsRatio));
  assert.equal(rps.json.xpAwarded, Math.round(rpsGame.rewardXp * rpsRatio));
  assert.ok(rps.json.pointsAwarded > 0);
  assert.equal(rps.json.capped, false);
  assert.equal(rps.json.user.points, rps.json.pointsAwarded);
  assert.equal(rps.json.user.xp, rps.json.xpAwarded);

  // La récompense envoyée par le client est ignorée.
  const cheat = await c.post('/api/minigames/rps/play', { choice: 'rock', pointsAwarded: 99999, xpAwarded: 99999, result: 'win' });
  assert.equal(cheat.status, 200);
  assert.ok(cheat.json.pointsAwarded <= rpsGame.rewardPoints);
  assert.ok(cheat.json.xpAwarded <= rpsGame.rewardXp);

  const riddleDetail = await c.get('/api/minigames/riddles');
  assert.equal(riddleDetail.status, 200);
  assert.ok(riddleDetail.json.riddles.length >= 1);
  for (const riddle of riddleDetail.json.riddles) {
    assert.deepEqual(Object.keys(riddle).sort(), ['hint', 'id', 'question', 'solved']);
  }
  const riddleId = riddleDetail.json.riddles[0].id;
  const answerRow = queryDb(server.dbPath, 'SELECT answer FROM riddles WHERE id = ?', riddleId)[0];
  const correctAnswer = answerRow.answer.split('|')[0].trim();

  const wrong = await c.post('/api/minigames/riddles/answer', { riddleId, answer: 'réponse totalement fausse' });
  assert.equal(wrong.status, 200);
  assert.equal(wrong.json.correct, false);
  assert.equal(wrong.json.pointsAwarded, 0);
  assert.equal(wrong.json.xpAwarded, 0);

  const right = await c.post('/api/minigames/riddles/answer', { riddleId, answer: correctAnswer });
  assert.equal(right.status, 200);
  assert.equal(right.json.correct, true);
  assert.equal(right.json.alreadySolved, false);
  assert.equal(right.json.pointsAwarded, riddleDetail.json.game.rewardPoints);
  assert.equal(right.json.xpAwarded, riddleDetail.json.game.rewardXp);
  const rightAgain = await c.post('/api/minigames/riddles/answer', { riddleId, answer: correctAnswer });
  assert.equal(rightAgain.json.alreadySolved, true);
  assert.equal(rightAgain.json.pointsAwarded, 0);
  assert.equal(rightAgain.json.xpAwarded, 0);
});

test('Morpion : parties isolées par joueur et coups invalides refusés', async () => {
  const a = newClient();
  await a.register('ttt');
  const b = newClient();
  await b.register('ttt');

  const start = await a.post('/api/minigames/tictactoe/start', {});
  assert.equal(start.status, 200);
  assert.equal(start.json.board.length, 9);
  assert.ok(start.json.board.every((cell) => cell === null));

  assert.equal((await a.post('/api/minigames/tictactoe/move', { gameId: start.json.gameId, cell: 9 })).status, 400);
  assert.equal((await a.post('/api/minigames/tictactoe/move', { gameId: start.json.gameId, cell: -1 })).status, 400);
  assert.equal((await b.post('/api/minigames/tictactoe/move', { gameId: start.json.gameId, cell: 0 })).status, 409);

  const move = await a.post('/api/minigames/tictactoe/move', { gameId: start.json.gameId, cell: 4 });
  assert.equal(move.status, 200);
  assert.equal(move.json.board[4], 'X');
  assert.ok([0, 1, 2, 3, 5, 6, 7, 8].includes(move.json.botCell));
  assert.equal(move.json.board[move.json.botCell], 'O');
  assert.equal((await a.post('/api/minigames/tictactoe/move', { gameId: start.json.gameId, cell: 4 })).status, 400);
});

test('Roulette : tours limités par jour, récompenses réelles et historique', async () => {
  const c = newClient();
  await c.register('roue');

  const state = await c.get('/api/roulette');
  assert.equal(state.status, 200);
  assert.equal(state.json.slices.length, 8);
  assert.equal(state.json.dailyLimit, 5);
  assert.equal(state.json.spinsToday, 0);
  assert.equal(state.json.spinsRemaining, 5);
  assert.equal(state.json.history.length, 0);

  let expectedPoints = 0;
  let expectedXp = 0;
  for (let i = 1; i <= 5; i += 1) {
    const spin = await c.post('/api/roulette/spin', { pointsAwarded: 99999, user: { points: 99999 } });
    assert.equal(spin.status, 200, spin.text);
    assert.ok(Number.isInteger(spin.json.index) && spin.json.index >= 0 && spin.json.index < 8);
    assert.equal(spin.json.slice.id, spin.json.slices[spin.json.index].id);
    assert.equal(spin.json.pointsAwarded, spin.json.slice.points);
    assert.equal(spin.json.xpAwarded, spin.json.slice.xp);
    expectedPoints += spin.json.slice.points;
    expectedXp += spin.json.slice.xp;
    assert.equal(spin.json.user.points, expectedPoints);
    assert.equal(spin.json.user.xp, expectedXp);
    assert.equal(spin.json.spinsToday, i);
    assert.equal(spin.json.spinsRemaining, 5 - i);
    assert.equal(spin.json.history.length, i);
  }

  const blocked = await c.post('/api/roulette/spin', {});
  assert.equal(blocked.status, 429);
  assert.equal(blocked.json.spinsRemaining, 0);
  const me = await c.get('/api/auth/me');
  assert.equal(me.json.user.points, expectedPoints);
  assert.equal(me.json.user.xp, expectedXp);
});

test('Blind Test : mauvaise réponse sans récompense, session inconnue, terminée ou abandonnée refusée', async () => {
  const c = newClient();
  await c.register('blind');
  const titlesByUrl = new Map(
    queryDb(server.dbPath, 'SELECT title, audio_url FROM blind_tracks WHERE active = 1').map((row) => [row.audio_url, row.title])
  );

  const start = await c.post('/api/blindtest/start', {});
  assert.equal(start.status, 201, start.text);
  assert.ok(!('correctAnswer' in start.json.question), 'La réponse n’est pas jointe à la question');
  const sessionId = start.json.sessionId;
  const firstTitle = titlesByUrl.get(start.json.question.audioUrl);
  assert.ok(firstTitle);

  const wrong = await c.post('/api/blindtest/answer', { sessionId, answer: 'Ce titre n’existe pas' });
  assert.equal(wrong.status, 200, wrong.text);
  assert.equal(wrong.json.correct, false);
  assert.equal(wrong.json.finished, false);
  assert.equal(wrong.json.pointsEarned, 0);
  assert.equal(wrong.json.xpEarned, 0);
  assert.equal(wrong.json.correctAnswer, firstTitle);
  assert.equal(wrong.json.nextQuestion.index, 1);

  // Les 3 manches restantes sont justes : seules les bonnes réponses rapportent des points.
  let question = wrong.json.nextQuestion;
  let last = null;
  for (let round = 1; round < 4; round += 1) {
    const res = await c.post('/api/blindtest/answer', { sessionId, answer: titlesByUrl.get(question.audioUrl) });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.correct, true);
    last = res.json;
    if (round < 3) question = res.json.nextQuestion;
  }
  assert.equal(last.finished, true);
  const r = last.result;
  assert.equal(r.correctCount, 3);
  assert.equal(r.answers.length, 4);
  assert.equal(r.answers[0].correct, false);
  assert.equal(r.answers[0].points, 0);
  assert.equal(r.answers[0].xp, 0);
  assert.ok(r.score > 0 && r.score === r.answers.reduce((sum, a) => sum + a.points, 0));
  assert.equal(r.pointsAwarded, r.score);
  assert.equal(r.potentialPoints, r.score);
  assert.equal(last.user.points, r.pointsAwarded);
  assert.equal(last.user.xp, r.xpAwarded);

  // Session terminée, inconnue, abandonnée ou appartenant à un autre joueur.
  assert.equal((await c.post('/api/blindtest/answer', { sessionId, answer: 'x' })).status, 409);
  assert.equal((await c.post('/api/blindtest/answer', { sessionId: 'inconnue', answer: 'x' })).status, 404);
  const second = await c.post('/api/blindtest/start', {});
  const third = await c.post('/api/blindtest/start', {});
  assert.equal(second.status, 201);
  assert.equal(third.status, 201);
  assert.equal((await c.post('/api/blindtest/answer', { sessionId: second.json.sessionId, answer: 'x' })).status, 409);
  const other = newClient();
  await other.register('blind2');
  assert.equal((await other.post('/api/blindtest/answer', { sessionId: third.json.sessionId, answer: 'x' })).status, 404);
});

test('Profils : recherche, consultation sans e-mail d’autrui, modification de son propre profil', async () => {
  const anon = newClient();
  assert.equal((await anon.get('/api/users/1')).status, 401);

  const c = newClient();
  const me = await c.register('profil');
  const search = await c.get('/api/users/search?q=nova');
  assert.equal(search.status, 200);
  const nova = search.json.users.find((u) => u.username === 'nova');
  assert.ok(nova);
  assert.ok(search.json.users.every((u) => !('email' in u)));

  const novaProfile = await c.get(`/api/users/${nova.id}`);
  assert.equal(novaProfile.status, 200);
  assert.equal(novaProfile.json.user.username, 'nova');
  assert.ok(!('email' in novaProfile.json.user), 'Le profil d’un autre joueur ne montre pas son e-mail');
  assert.ok(!novaProfile.text.includes('@funzone.gg'));
  assert.equal(typeof novaProfile.json.stats.quizzesPlayed, 'number');
  assert.equal(typeof novaProfile.json.stats.accuracy, 'number');
  assert.ok(Array.isArray(novaProfile.json.badges) && novaProfile.json.badges.length >= 1);
  assert.equal(novaProfile.json.weeklyXp.length, 7);
  assert.ok(Array.isArray(novaProfile.json.recentActivity));

  const self = await c.get(`/api/users/${me.id}`);
  assert.equal(self.status, 200);
  assert.equal(self.json.user.email, `${me.username}@test.local`);

  assert.equal((await c.patch('/api/users/me', { displayName: 'A' })).status, 400);
  assert.equal((await c.patch('/api/users/me', { bio: 'x'.repeat(200) })).status, 400);
  assert.equal((await c.patch('/api/users/me', { avatarUrl: 'javascript:alert(1)' })).status, 400);
  const updated = await c.patch('/api/users/me', {
    displayName: 'Profil Test',
    bio: 'Petite bio de test',
    avatarUrl: 'https://example.com/avatar.png',
  });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.json.user.displayName, 'Profil Test');
  assert.equal(updated.json.user.bio, 'Petite bio de test');
  assert.equal(updated.json.user.avatarUrl, 'https://example.com/avatar.png');
  const after = await c.get('/api/auth/me');
  assert.equal(after.json.user.displayName, 'Profil Test');
  assert.equal(after.json.user.bio, 'Petite bio de test');
  assert.equal((await anon.get(`/api/users/${me.id}`)).status, 401);
});

test('API bot : compte lié, points, défis et événements (écritures réelles)', async () => {
  const admin = newClient();
  await admin.post('/api/auth/login', { identifier: 'admin@funzone.gg', password: DEMO_PASSWORD });
  const token = 'jeton-bot-api-test-abcdef';
  assert.equal((await admin.put('/api/admin/settings/discord', { botToken: token })).status, 200);
  const botHeaders = { Authorization: `Bearer ${token}` };
  const bot = newClient();

  const player = newClient();
  const user = await player.register('botlink');
  const discordId = '900000000000000001';
  // Simule la liaison Discord obtenue normalement via OAuth2 (impossible sans identifiants Discord réels).
  execDb(server.dbPath, 'UPDATE users SET discord_id = ? WHERE id = ?', discordId, user.id);

  assert.equal((await bot.get(`/api/bot/members/${discordId}`)).status, 401, 'Jeton obligatoire');
  const member = await bot.request('GET', `/api/bot/members/${discordId}`, { headers: botHeaders });
  assert.equal(member.status, 200, member.text);
  assert.equal(member.json.user.id, user.id);
  assert.equal(member.json.user.username, user.username);
  assert.ok(member.json.rank.rank >= 1 && member.json.rank.total >= 12);
  assert.equal(member.json.stats.quizzesPlayed, 0);
  assert.equal(member.json.stats.miniGamesPlayed, 0);
  assert.ok(Array.isArray(member.json.challenges));

  // Créditer puis débiter un joueur lié (sans jamais passer sous zéro).
  const credit = await bot.request('POST', '/api/bot/points', {
    headers: botHeaders,
    body: { discordId, points: 25, xp: 70, reason: 'Victoire au quiz Discord' },
  });
  assert.equal(credit.status, 200, credit.text);
  assert.equal(credit.json.ok, true);
  assert.deepEqual(credit.json.applied, { points: 25, xp: 70 });
  assert.equal(credit.json.user.points, 25);
  assert.equal(credit.json.user.xp, 70);
  const meAfterCredit = await player.get('/api/auth/me');
  assert.equal(meAfterCredit.json.user.points, 25);
  assert.equal(meAfterCredit.json.user.xp, 70);

  const debit = await bot.request('POST', '/api/bot/points', {
    headers: botHeaders,
    body: { discordId, points: -100, xp: 0 },
  });
  assert.equal(debit.status, 200, debit.text);
  assert.deepEqual(debit.json.applied, { points: -25, xp: 0 });
  assert.equal(debit.json.user.points, 0);
  assert.equal(debit.json.user.xp, 70);
  assert.equal((await bot.request('POST', '/api/bot/points', { headers: botHeaders, body: { discordId, points: 0 } })).status, 400);
  assert.equal((await bot.request('POST', '/api/bot/points', { headers: botHeaders, body: { discordId: '111111111111111111', points: 10 } })).status, 404);

  // Défis du joueur lié et progression par événement.
  const before = await bot.request('GET', `/api/bot/challenges/${discordId}`, { headers: botHeaders });
  assert.equal(before.status, 200, before.text);
  assert.equal(before.json.user.id, user.id);
  const dailyMinigame = before.json.challenges.find((ch) => ch.scope === 'daily' && ch.event === 'mini_game_played');
  assert.ok(dailyMinigame);
  assert.equal(dailyMinigame.progress, 0);
  const expectedUpdated = before.json.challenges.filter((ch) => ch.event === 'mini_game_played').length;
  assert.ok(expectedUpdated >= 1);

  const event = await bot.request('POST', '/api/bot/events', {
    headers: botHeaders,
    body: { discordId, event: 'mini_game_played', amount: 2 },
  });
  assert.equal(event.status, 200, event.text);
  assert.equal(event.json.ok, true);
  assert.equal(event.json.amount, 2);
  assert.equal(event.json.updatedChallenges, expectedUpdated);
  const afterEvent = await bot.request('GET', `/api/bot/challenges/${discordId}`, { headers: botHeaders });
  assert.equal(afterEvent.status, 200);
  assert.equal(afterEvent.json.challenges.find((ch) => ch.id === dailyMinigame.id).progress, 2);
  assert.equal((await bot.request('POST', '/api/bot/events', { headers: botHeaders, body: { discordId, event: 'ÉVÉNEMENT INVALIDE', amount: 1 } })).status, 400);
  assert.equal((await bot.request('POST', '/api/bot/events', { headers: botHeaders, body: { discordId: '111111111111111111', event: 'mini_game_played', amount: 1 } })).status, 404);

  assert.equal((await admin.put('/api/admin/settings/discord', { clearBotToken: true })).status, 200);
});

test('Administration : CRUD quiz, questions, défis, devinettes, roulette, mini-jeux et garde des extraits Blind Test', { timeout: 30000 }, async () => {
  const admin = newClient();
  assert.equal((await admin.post('/api/auth/login', { identifier: 'admin@funzone.gg', password: DEMO_PASSWORD })).status, 200);

  // ------------------------------- Quiz -------------------------------
  assert.equal((await admin.post('/api/admin/quizzes', { title: 'ab' })).status, 400);
  assert.equal((await admin.post('/api/admin/quizzes', { title: 'Quiz de test admin', difficulty: 'impossible' })).status, 400);
  const quizCreated = await admin.post('/api/admin/quizzes', {
    title: 'Quiz de test admin', description: 'Créé par la suite de tests', difficulty: 'medium',
    icon: 'brain', timePerQuestion: 25, pointsPerCorrect: 12, xpPerCorrect: 24,
  });
  assert.equal(quizCreated.status, 201, quizCreated.text);
  const quizId = quizCreated.json.id;
  assert.equal((await admin.patch(`/api/admin/quizzes/${quizId}`, { title: 'Quiz de test admin (modifié)', active: false })).status, 200);
  let adminQuizzes = (await admin.get('/api/admin/quizzes')).json.quizzes;
  let listedQuiz = adminQuizzes.find((q) => q.id === quizId);
  assert.ok(listedQuiz);
  assert.equal(listedQuiz.title, 'Quiz de test admin (modifié)');
  assert.equal(listedQuiz.active, false);
  assert.equal((await admin.patch(`/api/admin/quizzes/${quizId}`, { active: true })).status, 200);

  const player = newClient();
  await player.register('catalog');
  assert.ok(!(await player.get('/api/quizzes')).json.quizzes.some((q) => q.id === quizId), 'Un quiz sans question active reste masqué aux joueurs');

  // ----------------------------- Questions -----------------------------
  assert.equal((await admin.post('/api/admin/questions', { quizId, prompt: 'Question valide ?', options: ['A', 'B', 'C'], correctIndex: 0 })).status, 400);
  assert.equal((await admin.post('/api/admin/questions', { quizId, prompt: 'Question valide ?', options: ['A', 'B', 'C', 'D'], correctIndex: 9 })).status, 400);
  const questionCreated = await admin.post('/api/admin/questions', {
    quizId, prompt: 'Quelle est la capitale de la France ?', options: ['Paris', 'Lyon', 'Nice', 'Marseille'],
    correctIndex: 0, explanation: 'Paris est la capitale.', difficulty: 'easy',
  });
  assert.equal(questionCreated.status, 201, questionCreated.text);
  const questionId = questionCreated.json.id;
  assert.equal((await admin.patch(`/api/admin/questions/${questionId}`, { prompt: 'Question mise à jour ?', correctIndex: 2 })).status, 200);
  const adminQuestions = await admin.get(`/api/admin/questions?quizId=${quizId}`);
  assert.equal(adminQuestions.status, 200);
  const listedQuestion = adminQuestions.json.questions.find((q) => q.id === questionId);
  assert.equal(listedQuestion.prompt, 'Question mise à jour ?');
  assert.equal(listedQuestion.correctIndex, 2);

  const publicQuiz = await player.get(`/api/quizzes/${quizId}`);
  assert.equal(publicQuiz.status, 200, publicQuiz.text);
  assert.equal(publicQuiz.json.questions.length, 1);
  assert.equal(publicQuiz.json.questions[0].prompt, 'Question mise à jour ?');
  assert.ok(!('correctIndex' in publicQuiz.json.questions[0]));

  assert.equal((await admin.delete(`/api/admin/questions/${questionId}`)).status, 200);
  assert.equal((await admin.delete(`/api/admin/questions/${questionId}`)).status, 404);
  assert.equal((await admin.delete(`/api/admin/quizzes/${quizId}`)).status, 200);
  assert.equal((await admin.delete(`/api/admin/quizzes/${quizId}`)).status, 404);

  adminQuizzes = (await admin.get('/api/admin/quizzes')).json.quizzes;
  const playedQuiz = adminQuizzes.find((q) => q.attempts > 0);
  assert.ok(playedQuiz, 'Un quiz du seed a déjà été joué');
  assert.equal((await admin.delete(`/api/admin/quizzes/${playedQuiz.id}`)).status, 409, 'Un quiz déjà joué ne peut pas être supprimé');

  // ------------------------------ Défis ------------------------------
  assert.equal((await admin.post('/api/admin/challenges', { title: 'Défi test', event: 'evenement_inconnu' })).status, 400);
  const challengeCreated = await admin.post('/api/admin/challenges', {
    title: 'Défi de test admin', description: 'Créé par les tests', scope: 'daily', event: 'quiz_complete',
    target: 2, rewardPoints: 5, rewardXp: 10, icon: 'target',
  });
  assert.equal(challengeCreated.status, 201, challengeCreated.text);
  const challengeId = challengeCreated.json.id;
  assert.equal((await admin.patch(`/api/admin/challenges/${challengeId}`, { target: 3, rewardPoints: 8 })).status, 200);
  const adminChallenges = await admin.get('/api/admin/challenges');
  const listedChallenge = adminChallenges.json.challenges.find((c) => c.id === challengeId);
  assert.equal(listedChallenge.target, 3);
  assert.equal(listedChallenge.rewardPoints, 8);
  assert.ok(adminChallenges.json.events.includes('quiz_complete'));
  assert.equal((await admin.delete(`/api/admin/challenges/${challengeId}`)).status, 200);
  assert.equal((await admin.delete(`/api/admin/challenges/${challengeId}`)).status, 404);

  // ---------------------------- Devinettes ----------------------------
  assert.equal((await admin.post('/api/admin/riddles', { question: 'Une devinette sans réponse ?' })).status, 400);
  const riddleCreated = await admin.post('/api/admin/riddles', {
    question: 'Quelle est la couleur du ciel par temps clair ?', answer: 'bleu|le bleu', hint: 'C’est aussi une couleur primaire.',
  });
  assert.equal(riddleCreated.status, 201, riddleCreated.text);
  const riddleId = riddleCreated.json.id;
  assert.equal((await admin.patch(`/api/admin/riddles/${riddleId}`, { active: false })).status, 200);
  const adminRiddles = await admin.get('/api/admin/riddles');
  assert.equal(adminRiddles.json.riddles.find((r) => r.id === riddleId).active, false);
  assert.equal((await admin.delete(`/api/admin/riddles/${riddleId}`)).status, 200);

  // ------------------------------ Roulette ------------------------------
  assert.equal((await admin.post('/api/admin/roulette-slices', { label: 'Case test', color: 'rouge' })).status, 400);
  const sliceCreated = await admin.post('/api/admin/roulette-slices', {
    label: 'Case de test', description: 'Case créée par les tests', kind: 'bonus', points: 7, xp: 14, weight: 5, color: '#123456',
  });
  assert.equal(sliceCreated.status, 201, sliceCreated.text);
  const sliceId = sliceCreated.json.id;
  assert.equal((await admin.patch(`/api/admin/roulette-slices/${sliceId}`, { points: 9, label: 'Case modifiée' })).status, 200);
  const slices = await admin.get('/api/admin/roulette-slices');
  const listedSlice = slices.json.slices.find((s) => s.id === sliceId);
  assert.equal(listedSlice.points, 9);
  assert.equal(listedSlice.label, 'Case modifiée');
  assert.equal((await admin.put('/api/admin/settings/roulette', { dailyLimit: 3 })).status, 200);
  assert.equal((await player.get('/api/roulette')).json.dailyLimit, 3);
  assert.equal((await admin.put('/api/admin/settings/roulette', { dailyLimit: 0 })).status, 400);
  assert.equal((await admin.put('/api/admin/settings/roulette', { dailyLimit: 5 })).status, 200);
  assert.equal((await admin.delete(`/api/admin/roulette-slices/${sliceId}`)).status, 200);
  assert.equal((await admin.delete(`/api/admin/roulette-slices/${sliceId}`)).status, 404);

  // ------------------------------ Mini-jeux ------------------------------
  const miniGames = await admin.get('/api/admin/minigames');
  const rpsGame = miniGames.json.games.find((g) => g.slug === 'rps');
  assert.ok(rpsGame);
  const originalPoints = rpsGame.rewardPoints;
  assert.equal((await admin.patch(`/api/admin/minigames/${rpsGame.id}`, { rewardPoints: originalPoints + 3 })).status, 200);
  const miniGamesAfter = await admin.get('/api/admin/minigames');
  assert.equal(miniGamesAfter.json.games.find((g) => g.slug === 'rps').rewardPoints, originalPoints + 3);
  assert.equal((await admin.patch(`/api/admin/minigames/${rpsGame.id}`, { rewardPoints: originalPoints })).status, 200);

  // ------------------------ Blind Test (4 extraits min.) ------------------------
  assert.equal((await admin.post('/api/admin/blind-tracks', { title: 'Extrait sans audio' })).status, 400);
  const trackCreated = await admin.post('/api/admin/blind-tracks', {
    title: 'Extrait de test', artist: 'Tests', audioUrl: 'https://example.com/extrait-test.mp3', durationSeconds: 8, difficulty: 'easy',
  });
  assert.equal(trackCreated.status, 201, trackCreated.text);
  const trackId = trackCreated.json.id;
  assert.ok((await admin.get('/api/admin/blind-tracks')).json.tracks.some((t) => t.id === trackId && t.active));
  assert.equal((await admin.patch(`/api/admin/blind-tracks/${trackId}`, { title: 'Extrait de test modifié' })).status, 200);
  assert.equal((await admin.delete(`/api/admin/blind-tracks/${trackId}`)).status, 200);

  const seededTracks = (await admin.get('/api/admin/blind-tracks')).json.tracks;
  assert.equal(seededTracks.length, 5);
  const [first, second, third] = seededTracks;
  // Désactiver un extrait est permis tant qu'il reste 4 extraits actifs...
  assert.equal((await admin.patch(`/api/admin/blind-tracks/${first.id}`, { active: false })).status, 200);
  // ... mais pas en dessous de 4, et un extrait actif ne peut pas être supprimé à ce stade.
  assert.equal((await admin.patch(`/api/admin/blind-tracks/${second.id}`, { active: false })).status, 409);
  assert.equal((await admin.delete(`/api/admin/blind-tracks/${third.id}`)).status, 409);
  // Remise en état du seed.
  assert.equal((await admin.patch(`/api/admin/blind-tracks/${first.id}`, { active: true })).status, 200);
  const restoredTracks = (await admin.get('/api/admin/blind-tracks')).json.tracks;
  assert.equal(restoredTracks.filter((t) => t.active).length, 5);
});
