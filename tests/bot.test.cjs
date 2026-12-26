'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { startTestServer, ApiClient, queryDb, execDb } = require('./helpers/server.cjs');
const { COMMANDS, normalizeLinkCode, handleInteraction, isEphemeralCommand, actorDiscord, friendlyErrorMessage } = require('../bot/lib/commands.js');
const { loadConfig, applicationIdFromToken, asBool } = require('../bot/lib/config.js');
const { createFunzoneApi, FunzoneApiError } = require('../bot/lib/funzone-api.js');
const {
  profileMessage, leaderboardMessage, challengesMessage, weeklyRecapMessage, welcomeMessage,
  notLinkedMessage, linkedMessage, formatNumber, escapeMarkdown, _internals,
} = require('../bot/lib/embeds.js');
const { getZonedParts, isWeeklyWindow, createWeeklyRecap } = require('../bot/lib/announcements.js');
const { DiscordGateway } = require('../bot/lib/gateway.js');
const { createDiscordRest, DiscordRestError } = require('../bot/lib/discord-rest.js');

const ROOT = path.resolve(__dirname, '..');

const SAMPLE_MEMBER = {
  user: {
    id: 7,
    username: 'nova',
    displayName: 'Nova',
    level: 12,
    xp: 1520,
    points: 340,
    xpIntoLevel: 40,
    xpForNext: 760,
    xpProgress: 5,
    discordId: '900000000000000001',
    discordUsername: 'nova_dc',
    avatarUrl: 'https://cdn.discordapp.com/avatars/900000000000000001/abc.png',
    bio: 'Championne de l’arène',
  },
  rank: { rank: 2, total: 12 },
  stats: { quizzesPlayed: 5, miniGamesPlayed: 8, blindPlays: 2, teamGames: 1, challengesClaimed: 3 },
  challenges: [],
};

const SAMPLE_CHALLENGES = {
  user: { id: 7, username: 'nova', displayName: 'Nova' },
  challenges: [
    { id: 1, title: 'Échauffement du jour', scope: 'daily', target: 1, progress: 1, rewardPoints: 20, rewardXp: 40, completed: true, claimed: false, claimable: true },
    { id: 4, title: 'Machine à bonnes réponses', scope: 'weekly', target: 12, progress: 5, rewardPoints: 80, rewardXp: 160, completed: false, claimed: false, claimable: false },
    { id: 7, title: 'Opération collective', scope: 'community', target: 30, progress: 30, rewardPoints: 120, rewardXp: 240, completed: true, claimed: true, claimable: false },
  ],
};

const SAMPLE_BOARD_ALL = {
  period: 'all',
  leaderboard: [
    { rank: 1, userId: 1, username: 'alpha', displayName: 'Alpha', discordId: null, level: 20, xp: 4200, points: 900, periodXp: 4200, periodPoints: 900 },
    { rank: 2, userId: 7, username: 'nova', displayName: 'Nova', discordId: '900000000000000001', level: 12, xp: 1520, points: 340, periodXp: 1520, periodPoints: 340 },
    { rank: 3, userId: 8, username: 'beta', displayName: 'Bêta', discordId: null, level: 4, xp: 500, points: 120, periodXp: 500, periodPoints: 120 },
  ],
};

function makeFakeApi(overrides = {}) {
  const calls = [];
  const api = {
    calls,
    async getMember(id) {
      calls.push(['getMember', id]);
      return typeof overrides.member === 'function' ? overrides.member(id) : overrides.member ?? null;
    },
    async getLeaderboard(period, limit) {
      calls.push(['getLeaderboard', period, limit]);
      return typeof overrides.leaderboard === 'function' ? overrides.leaderboard(period, limit) : overrides.leaderboard ?? { period: 'all', leaderboard: [] };
    },
    async getChallenges(id) {
      calls.push(['getChallenges', id]);
      return typeof overrides.challenges === 'function' ? overrides.challenges(id) : overrides.challenges ?? null;
    },
    async linkAccount(payload) {
      calls.push(['linkAccount', payload]);
      if (overrides.linkError) throw overrides.linkError;
      return overrides.linkResult;
    },
  };
  return api;
}

function makeInteraction(name, userId = '111111111111111111', options = []) {
  return {
    id: 'interaction-1',
    type: 2,
    token: 'jeton-interaction',
    data: { name, options },
    member: {
      user: { id: userId, username: 'tester', global_name: 'Testeur', avatar: 'abc123' },
    },
  };
}

function fakeDiscord() {
  const calls = { defer: [], edit: [] };
  return {
    calls,
    discord: {
      async deferInteraction(interaction, ephemeral) {
        calls.defer.push({ name: interaction.data.name, ephemeral });
      },
      async editOriginalResponse(interaction, payload) {
        calls.edit.push(payload);
      },
    },
  };
}

function fakeLogger() {
  const logs = { info: [], warn: [], error: [] };
  return {
    logs,
    logger: {
      info: (...args) => logs.info.push(args.join(' ')),
      warn: (...args) => logs.warn.push(args.join(' ')),
      error: (...args) => logs.error.push(args.join(' ')),
    },
  };
}

const BOT_CONFIG = {
  siteUrl: 'https://funzone.example',
  apiUrl: 'https://funzone.example',
  timeZone: 'Europe/Paris',
  weeklyDay: 1,
  weeklyHour: 18,
  weeklyAnnounce: true,
};

async function expectApiError(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('Une erreur de l’API FUNZONE était attendue.');
}

/* ============================== Configuration ============================== */

test('Bot Discord : commandes déclarées et configuration', () => {
  const names = COMMANDS.map((command) => command.name);
  assert.deepEqual(names, ['profil', 'classement', 'defis', 'lier']);
  for (const command of COMMANDS) {
    assert.equal(command.type, 1);
    assert.ok(command.description.length >= 10 && command.description.length <= 100);
  }

  const profil = COMMANDS.find((command) => command.name === 'profil');
  const membre = profil.options.find((option) => option.name === 'membre');
  assert.equal(membre.type, 6, 'Option membre de type USER');
  assert.equal(membre.required, false);

  const classement = COMMANDS.find((command) => command.name === 'classement');
  const periode = classement.options.find((option) => option.name === 'periode');
  assert.deepEqual(periode.choices.map((choice) => choice.value), ['all', 'week', 'month']);

  const lier = COMMANDS.find((command) => command.name === 'lier');
  const code = lier.options.find((option) => option.name === 'code');
  assert.equal(code.type, 3);
  assert.equal(code.required, true);
  assert.ok(code.min_length >= 6 && code.max_length >= 8);

  assert.equal(isEphemeralCommand('defis'), true);
  assert.equal(isEphemeralCommand('lier'), true);
  assert.equal(isEphemeralCommand('profil'), false);
  assert.equal(isEphemeralCommand('classement'), false);

  assert.equal(normalizeLinkCode(' abcd-2345 '), 'ABCD2345');

  const appId = '123456789012345678';
  const token = `${Buffer.from(appId).toString('base64url')}.part.signature`;
  assert.equal(applicationIdFromToken(token), appId);
  assert.equal(applicationIdFromToken('jeton-invalide'), null);

  assert.equal(asBool('oui'), true);
  assert.equal(asBool('false'), false);
  assert.equal(asBool('', true), true);

  const config = loadConfig({
    DISCORD_BOT_TOKEN: token,
    FUNZONE_API_URL: 'http://127.0.0.1:3001/',
    FUNZONE_SITE_URL: 'https://funzone.example/',
    DISCORD_GUILD_ID: '987654321098765432',
    BOT_MEMBER_INTENT: 'true',
    BOT_WEEKLY_DAY: '3',
    BOT_WEEKLY_HOUR: '20',
    BOT_TIMEZONE: 'Europe/Paris',
  });
  assert.equal(config.applicationId, appId);
  assert.equal(config.apiUrl, 'http://127.0.0.1:3001');
  assert.equal(config.siteUrl, 'https://funzone.example');
  assert.equal(config.apiToken, token, 'Par défaut, le jeton du bot sert aussi à l’API bot');
  assert.equal(config.guildId, '987654321098765432');
  assert.equal(config.memberIntent, true);
  assert.equal(config.intents, 3, 'GUILDS + GUILD_MEMBERS');
  assert.equal(config.weeklyDay, 3);
  assert.equal(config.weeklyHour, 20);
  assert.equal(config.weeklyAnnounce, true);

  const separate = loadConfig({
    DISCORD_BOT_TOKEN: token,
    BOT_API_TOKEN: 'jeton-api-site',
    FUNZONE_API_TOKEN: 'jeton-api-bot',
  });
  assert.equal(separate.apiToken, 'jeton-api-bot');
  assert.equal(separate.intents, 1, 'Sans bienvenue, aucun intent privilégié');
  assert.equal(separate.apiUrl, 'http://127.0.0.1:3001');
  assert.equal(separate.siteUrl, 'http://127.0.0.1:3001');
  assert.equal(separate.weeklyDay, 7, 'Récap par défaut le dimanche');
  assert.equal(separate.weeklyHour, 18);

  const fromBottoken = loadConfig({ DISCORD_BOT_TOKEN: token, BOT_API_TOKEN: 'jeton-api-site' });
  assert.equal(fromBottoken.apiToken, 'jeton-api-site');

  assert.throws(() => loadConfig({}), /DISCORD_BOT_TOKEN manquant/);
  assert.throws(() => loadConfig({ DISCORD_BOT_TOKEN: token, FUNZONE_API_URL: 'ftp://exemple' }), /FUNZONE_API_URL/);
  assert.throws(() => loadConfig({ DISCORD_BOT_TOKEN: token, BOT_TIMEZONE: 'Inconnu/Zone' }), /BOT_TIMEZONE invalide/);

  // Mode --check : valide la configuration sans contacter Discord.
  const check = spawnSync(process.execPath, ['bot/index.js', '--check'], {
    cwd: ROOT,
    env: {
      ...process.env,
      DISCORD_BOT_TOKEN: token,
      DISCORD_GUILD_ID: '',
      DISCORD_APPLICATION_ID: '',
      FUNZONE_API_URL: 'http://127.0.0.1:3001',
      FUNZONE_SITE_URL: '',
    },
    encoding: 'utf8',
  });
  assert.equal(check.status, 0, check.stderr);
  const summary = JSON.parse(check.stdout);
  assert.equal(summary.ok, true);
  assert.equal(summary.applicationId, appId);
  assert.equal(summary.apiUrl, 'http://127.0.0.1:3001');
  assert.deepEqual(summary.commands, ['/profil', '/classement', '/defis', '/lier']);

  const missing = spawnSync(process.execPath, ['bot/index.js', '--check'], {
    cwd: ROOT,
    env: { ...process.env, DISCORD_BOT_TOKEN: '', DISCORD_APPLICATION_ID: '' },
    encoding: 'utf8',
  });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /DISCORD_BOT_TOKEN manquant|application/i);
});

/* ================================ Messages ================================ */

test('Bot Discord : mise en forme des messages (profil, classement, défis, récap, bienvenue)', () => {
  assert.match(formatNumber(1240).replace(/\s/g, ''), /^1240$/);
  assert.equal(escapeMarkdown('Nova *test_'), 'Nova \\*test\\_');

  const profile = profileMessage(SAMPLE_MEMBER, { siteUrl: BOT_CONFIG.siteUrl });
  const pEmbed = profile.embeds[0];
  assert.match(pEmbed.title, /Nova \(@nova\)/);
  assert.equal(pEmbed.url, 'https://funzone.example/profil/7');
  assert.ok(pEmbed.description.includes('<@900000000000000001>'));
  assert.ok(pEmbed.description.includes('Championne'));
  assert.equal(pEmbed.thumbnail.url, SAMPLE_MEMBER.user.avatarUrl);
  assert.ok(pEmbed.fields.some((field) => field.name === 'Niveau'));
  assert.ok(pEmbed.fields.some((field) => field.name === 'Classement général' && field.value.includes('#2')));
  assert.ok(pEmbed.fields.find((field) => field.name === 'Statistiques').value.includes('Mini-jeux joués : **8**'));

  const boardAll = leaderboardMessage(SAMPLE_BOARD_ALL, { siteUrl: BOT_CONFIG.siteUrl });
  const bEmbed = boardAll.embeds[0];
  assert.equal(bEmbed.title, 'Classement général');
  assert.ok(bEmbed.description.startsWith('🥇 **Alpha**'));
  assert.ok(bEmbed.description.includes('🥈 **Nova**'));
  assert.ok(bEmbed.description.includes('🥉 **Bêta**'));
  assert.ok(!bEmbed.description.includes('undefined'));
  assert.equal(bEmbed.url, 'https://funzone.example/classement');

  const weekly = leaderboardMessage(
    {
      period: 'week',
      leaderboard: [{ rank: 1, username: 'nova', displayName: 'Nova', level: 12, xp: 1520, points: 340, periodXp: 120, periodPoints: 30 }],
    },
    { siteUrl: BOT_CONFIG.siteUrl }
  );
  assert.equal(weekly.embeds[0].title, 'Classement de la semaine');
  assert.ok(weekly.embeds[0].description.includes('+120 XP'));
  assert.ok(weekly.embeds[0].description.includes('pts cette semaine'));
  assert.ok(!weekly.embeds[0].description.includes('undefined'));

  const emptyBoard = leaderboardMessage({ period: 'month', leaderboard: [] }, { siteUrl: BOT_CONFIG.siteUrl });
  assert.equal(emptyBoard.embeds[0].title, 'Classement du mois');
  assert.match(emptyBoard.embeds[0].description, /Aucun joueur classé/);

  const challenges = challengesMessage(SAMPLE_CHALLENGES, { siteUrl: BOT_CONFIG.siteUrl });
  const cEmbed = challenges.embeds[0];
  assert.equal(cEmbed.title, 'Défis de Nova');
  assert.ok(cEmbed.description.includes('1') && cEmbed.description.includes('à réclamer'));
  assert.deepEqual(cEmbed.fields.map((field) => field.name), ['Quotidiens', 'Hebdomadaires', 'Communautaire']);
  assert.ok(cEmbed.fields[0].value.includes('🎁') && cEmbed.fields[0].value.includes('à réclamer'));
  assert.ok(cEmbed.fields[2].value.includes('réclamé'));
  for (const field of cEmbed.fields) assert.ok(field.value.length <= 1024);
  assert.equal(_internals.challengeLine(SAMPLE_CHALLENGES.challenges[1]).includes('5/12'), true);

  const noChallenges = challengesMessage({ user: { displayName: 'Nova' }, challenges: [] }, { siteUrl: BOT_CONFIG.siteUrl });
  assert.match(noChallenges.embeds[0].description, /Aucun défi actif/);

  const recapBoard = {
    period: 'week',
    leaderboard: Array.from({ length: 7 }, (_, i) => ({
      rank: i + 1,
      displayName: `Joueur ${i + 1}`,
      level: i + 1,
      periodXp: 100 - i * 10,
      periodPoints: 20 - i,
    })),
  };
  const recap = weeklyRecapMessage(recapBoard, { siteUrl: BOT_CONFIG.siteUrl });
  assert.match(recap.content, /Récap de la semaine FUNZONE/);
  assert.ok(recap.embeds[0].description.includes('🥇 **Joueur 1**'));
  assert.ok(recap.embeds[0].description.includes('Joueur 5'));
  assert.ok(!recap.embeds[0].description.includes('Joueur 6'), 'Le récap garde le top 5');
  assert.deepEqual(recap.allowedMentions, { parse: [] });

  const recapEmpty = weeklyRecapMessage({ period: 'week', leaderboard: [] }, { siteUrl: BOT_CONFIG.siteUrl });
  assert.match(recapEmpty.embeds[0].description, /Aucune activité enregistrée cette semaine/);

  const welcome = welcomeMessage({ id: '123456789012345678', displayName: 'Nouveau' }, { siteUrl: BOT_CONFIG.siteUrl, guildName: 'FunZone' });
  assert.ok(welcome.content.includes('<@123456789012345678>'));
  assert.ok(welcome.content.includes('**FunZone**'));
  assert.deepEqual(welcome.allowedMentions, { users: ['123456789012345678'], parse: [] });
  assert.ok(welcome.embeds[0].description.includes('/lier code:<ton code>'));

  const notLinked = notLinkedMessage({ siteUrl: BOT_CONFIG.siteUrl });
  assert.ok(notLinked.content.includes('https://funzone.example/profil'));
  assert.ok(notLinked.content.includes('/lier code:'));
  assert.match(notLinkedMessage({ siteUrl: BOT_CONFIG.siteUrl, forOther: true }).content, /Ce membre n’a pas encore lié/);

  const linked = linkedMessage({ user: { displayName: 'Nova', username: 'nova', level: 12, points: 340 } });
  assert.ok(linked.content.includes('lié à **Nova**'));
  assert.equal(linked.embeds[0].title, 'Compte Discord lié');
});

/* ============================== Interactions ============================== */

test('Bot Discord : réponses aux commandes /profil, /classement, /defis et /lier', async () => {
  const { discord, calls } = fakeDiscord();
  const { logger, logs } = fakeLogger();

  // /profil (soi-même) : réponse publique, embed du profil lié.
  let api = makeFakeApi({ member: SAMPLE_MEMBER });
  await handleInteraction(makeInteraction('profil'), { api, config: BOT_CONFIG, discord, logger });
  assert.deepEqual(calls.defer.pop(), { name: 'profil', ephemeral: false });
  assert.equal(api.calls.at(-1)[0], 'getMember');
  assert.equal(api.calls.at(-1)[1], '111111111111111111');
  assert.match(calls.edit.pop().embeds[0].title, /Nova/);

  // /profil d'un autre membre non lié.
  api = makeFakeApi({ member: null });
  await handleInteraction(makeInteraction('profil', '111111111111111111', [{ name: 'membre', type: 6, value: '222222222222222222' }]), {
    api, config: BOT_CONFIG, discord, logger,
  });
  assert.equal(api.calls.at(-1)[1], '222222222222222222');
  assert.match(calls.edit.pop().content, /Ce membre n’a pas encore lié son compte Discord/);

  // /classement avec période.
  api = makeFakeApi({ leaderboard: SAMPLE_BOARD_ALL });
  await handleInteraction(makeInteraction('classement', '111111111111111111', [{ name: 'periode', type: 3, value: 'all' }]), {
    api, config: BOT_CONFIG, discord, logger,
  });
  assert.deepEqual(api.calls.at(-1), ['getLeaderboard', 'all', 10]);
  assert.equal(calls.defer.pop().ephemeral, false);
  assert.equal(calls.edit.pop().embeds[0].title, 'Classement général');

  api = makeFakeApi({ leaderboard: { period: 'week', leaderboard: [] } });
  await handleInteraction(makeInteraction('classement', '111111111111111111', [{ name: 'periode', type: 3, value: 'week' }]), {
    api, config: BOT_CONFIG, discord, logger,
  });
  assert.deepEqual(api.calls.at(-1), ['getLeaderboard', 'week', 10]);
  assert.equal(calls.edit.pop().embeds[0].title, 'Classement de la semaine');

  // Période inconnue : repli sur le classement général.
  api = makeFakeApi({ leaderboard: SAMPLE_BOARD_ALL });
  await handleInteraction(makeInteraction('classement', '111111111111111111', [{ name: 'periode', type: 3, value: 'pirate' }]), {
    api, config: BOT_CONFIG, discord, logger,
  });
  assert.deepEqual(api.calls.at(-1), ['getLeaderboard', 'all', 10]);
  calls.edit.pop();

  // /defis : éphémère, défis du joueur lié ou invitation à lier le compte.
  api = makeFakeApi({ challenges: SAMPLE_CHALLENGES });
  await handleInteraction(makeInteraction('defis'), { api, config: BOT_CONFIG, discord, logger });
  assert.equal(calls.defer.pop().ephemeral, true);
  assert.equal(api.calls.at(-1)[1], '111111111111111111');
  assert.equal(calls.edit.pop().embeds[0].title, 'Défis de Nova');

  api = makeFakeApi({ challenges: null });
  await handleInteraction(makeInteraction('defis'), { api, config: BOT_CONFIG, discord, logger });
  assert.match(calls.edit.pop().content, /Aucun compte FUNZONE n’est lié/);

  // /lier : code normalisé, identité Discord transmise, réponse éphémère.
  api = makeFakeApi({ linkResult: { ok: true, user: { displayName: 'Nova', username: 'nova', level: 12, points: 340 } } });
  await handleInteraction(makeInteraction('lier', '111111111111111111', [{ name: 'code', type: 3, value: ' abcd-2345 ' }]), {
    api, config: BOT_CONFIG, discord, logger,
  });
  assert.equal(calls.defer.pop().ephemeral, true);
  const linkCall = api.calls.at(-1);
  assert.equal(linkCall[0], 'linkAccount');
  assert.deepEqual(linkCall[1], {
    code: 'ABCD2345',
    discordId: '111111111111111111',
    discordUsername: 'tester',
    avatarUrl: 'https://cdn.discordapp.com/avatars/111111111111111111/abc123.png?size=160',
  });
  assert.match(calls.edit.pop().content, /Ton compte Discord est lié à \*\*Nova\*\*/);

  // /lier en erreur : le message clair de l'API est affiché.
  api = makeFakeApi({ linkError: new FunzoneApiError('Code de liaison invalide ou expiré. Génère un nouveau code sur ton profil FUNZONE.', { status: 400, code: 'invalid_code' }) });
  await handleInteraction(makeInteraction('lier', '111111111111111111', [{ name: 'code', type: 3, value: 'ABCD2345' }]), {
    api, config: BOT_CONFIG, discord, logger: fakeLogger().logger,
  });
  assert.match(calls.edit.pop().content, /Code de liaison invalide ou expiré/);

  // Erreur technique : message générique, détail seulement dans les journaux.
  api = makeFakeApi({ leaderboard: () => { throw new FunzoneApiError('secret interne 503', { status: 503 }); } });
  const localLogs = fakeLogger();
  await handleInteraction(makeInteraction('classement'), { api, config: BOT_CONFIG, discord, logger: localLogs.logger });
  const generic = calls.edit.pop().content;
  assert.match(generic, /Oups, une erreur est survenue/);
  assert.ok(!generic.includes('secret interne'));
  assert.ok(localLogs.logs.error.some((line) => line.includes('secret interne 503')));
  assert.match(friendlyErrorMessage(new FunzoneApiError('Impossible de joindre le site FUNZONE.', { code: 'network' })), /Impossible de joindre/);

  // Erreur réseau : message explicite.
  api = makeFakeApi({ member: () => { throw new FunzoneApiError('Impossible de joindre le site FUNZONE.', { code: 'network' }); } });
  await handleInteraction(makeInteraction('profil'), { api, config: BOT_CONFIG, discord, logger });
  assert.match(calls.edit.pop().content, /Impossible de joindre le site FUNZONE/);

  // Commande inconnue.
  api = makeFakeApi();
  await handleInteraction(makeInteraction('inconnue'), { api, config: BOT_CONFIG, discord, logger });
  assert.match(calls.edit.pop().content, /Commande inconnue/);

  // Interaction sans données ou d'un autre type : ignorée.
  const before = calls.edit.length;
  await handleInteraction({ type: 3 }, { api, config: BOT_CONFIG, discord, logger });
  assert.equal(calls.edit.length, before);

  // Identité Discord : avatar absent.
  assert.deepEqual(actorDiscord({ user: { id: '42', username: 'u' } }), { id: '42', username: 'u', globalName: null, avatarUrl: null });
  assert.ok(logs.error.length === 0);
});

/* ====================== API bot réelle et liaison ======================== */

test('Bot Discord : API bot et liaison de compte avec un code à usage unique', async () => {
  const srv = await startTestServer({ BOT_API_TOKEN: 'jeton-bot-test-abcdef' });
  try {
    const api = createFunzoneApi({ baseUrl: srv.baseUrl, token: 'jeton-bot-test-abcdef' });

    const board = await api.getLeaderboard('all', 3);
    assert.equal(board.period, 'all');
    assert.equal(board.leaderboard.length, 3);
    assert.equal(board.leaderboard[0].rank, 1);
    assert.equal(await api.getMember('123456789012345678'), null);
    assert.equal(await api.getChallenges('123456789012345678'), null);

    const wrong = createFunzoneApi({ baseUrl: srv.baseUrl, token: 'mauvais-jeton' });
    const wrongErr = await expectApiError(wrong.getLeaderboard('all', 1));
    assert.equal(wrongErr.status, 401);

    // Un visiteur sans session ne peut pas générer de code.
    const anon = new ApiClient(srv.baseUrl);
    assert.equal((await anon.post('/api/users/me/discord-link-code')).status, 401);

    const player = new ApiClient(srv.baseUrl);
    const user = await player.register('botlinkcode');
    assert.equal((await player.get('/api/auth/me')).json.user.discordId, null);

    const codeRes = await player.post('/api/users/me/discord-link-code');
    assert.equal(codeRes.status, 201, codeRes.text);
    assert.match(codeRes.json.code, /^[A-Z2-9]{8}$/);
    assert.equal(codeRes.json.expiresInMinutes, 10);
    assert.equal(codeRes.json.command, `/lier code:${codeRes.json.code}`);
    const expiresAt = Date.parse(codeRes.json.expiresAt);
    assert.ok(expiresAt > Date.now() + 9 * 60 * 1000 && expiresAt < Date.now() + 11 * 60 * 1000);

    // La base ne stocke que le condensat du code, jamais le code en clair.
    const stored = queryDb(srv.dbPath, 'SELECT code_hash, user_id FROM discord_link_codes');
    assert.equal(stored.length, 1);
    assert.equal(stored[0].user_id, user.id);
    assert.notEqual(stored[0].code_hash, codeRes.json.code);
    assert.equal(stored[0].code_hash.length, 64);

    // Jeton obligatoire sur la nouvelle route.
    const botHttp = new ApiClient(srv.baseUrl);
    assert.equal((await botHttp.post('/api/bot/link', { code: codeRes.json.code, discordId: '900000000000000777' })).status, 401);

    // Lien avec un code en minuscules et un identifiant Discord valide.
    const discordId = '900000000000000777';
    const linked = await api.linkAccount({
      code: codeRes.json.code.toLowerCase(),
      discordId,
      discordUsername: 'nova_dc',
      avatarUrl: `https://cdn.discordapp.com/avatars/${discordId}/abc.png?size=160`,
    });
    assert.equal(linked.ok, true);
    assert.equal(linked.user.id, user.id);
    assert.equal(linked.user.discordId, discordId);
    assert.equal(linked.user.discordUsername, 'nova_dc');
    assert.equal(linked.user.avatarUrl, `https://cdn.discordapp.com/avatars/${discordId}/abc.png?size=160`);
    assert.ok(!('email' in linked.user), 'La réponse bot n’expose pas l’e-mail');

    const me = await player.get('/api/auth/me');
    assert.equal(me.json.user.discordId, discordId);
    assert.equal(me.json.user.discordUsername, 'nova_dc');

    const row = queryDb(srv.dbPath, 'SELECT discord_id, discord_username, avatar_url FROM users WHERE id = ?', user.id)[0];
    assert.equal(row.discord_id, discordId);
    assert.equal(row.discord_username, 'nova_dc');
    assert.equal(row.avatar_url, `https://cdn.discordapp.com/avatars/${discordId}/abc.png?size=160`);
    assert.equal(queryDb(srv.dbPath, 'SELECT COUNT(*) AS c FROM discord_link_codes')[0].c, 0, 'Code consommé');

    // Le compte est maintenant visible via l'API bot.
    const member = await api.getMember(discordId);
    assert.equal(member.user.id, user.id);
    assert.equal(member.user.username, user.username);
    assert.ok(Array.isArray(member.challenges));
    assert.ok(member.stats && typeof member.stats.quizzesPlayed === 'number');
    const challenges = await api.getChallenges(discordId);
    assert.equal(challenges.user.id, user.id);
    assert.ok(challenges.challenges.length >= 1);

    // Code déjà utilisé : refusé.
    const reused = await expectApiError(api.linkAccount({ code: codeRes.json.code, discordId: '900000000000000778' }));
    assert.equal(reused.code, 'invalid_code');
    assert.equal(reused.status, 400);

    // Code expiré : refusé et nettoyé.
    const expiredCode = (await player.post('/api/users/me/discord-link-code')).json.code;
    execDb(srv.dbPath, 'UPDATE discord_link_codes SET expires_at = 1');
    const expired = await expectApiError(api.linkAccount({ code: expiredCode, discordId: '900000000000000778' }));
    assert.equal(expired.code, 'invalid_code');
    assert.equal(queryDb(srv.dbPath, 'SELECT COUNT(*) AS c FROM discord_link_codes')[0].c, 0);

    // Compte Discord déjà lié à un autre compte FUNZONE : conflit.
    const player2 = new ApiClient(srv.baseUrl);
    const user2 = await player2.register('botlink2');
    const code2 = (await player2.post('/api/users/me/discord-link-code')).json.code;
    const conflict = await botHttp.post(
      '/api/bot/link',
      { code: code2, discordId, discordUsername: 'autre' },
      { headers: { Authorization: 'Bearer jeton-bot-test-abcdef' } }
    );
    assert.equal(conflict.status, 409, conflict.text);
    assert.equal(conflict.json.code, 'discord_already_linked');
    assert.equal(queryDb(srv.dbPath, 'SELECT discord_id FROM users WHERE id = ?', user2.id)[0].discord_id, null);

    // Le même code reste utilisable pour un autre compte Discord (identifiant différent).
    const otherDiscordId = '900000000000000778';
    const linked2 = await botHttp.post(
      '/api/bot/link',
      { code: code2, discordId: otherDiscordId, discordUsername: 'second' },
      { headers: { Authorization: 'Bearer jeton-bot-test-abcdef' } }
    );
    assert.equal(linked2.status, 200, linked2.text);
    assert.equal(linked2.json.user.id, user2.id);
    assert.equal(linked2.json.user.discordId, otherDiscordId);

    // Entrées invalides.
    const invalidDiscord = await botHttp.post(
      '/api/bot/link',
      { code: 'ABCD2345', discordId: 'pas-un-id' },
      { headers: { Authorization: 'Bearer jeton-bot-test-abcdef' } }
    );
    assert.equal(invalidDiscord.status, 400);
    const invalidCode = await botHttp.post(
      '/api/bot/link',
      { code: '???', discordId: '900000000000000999' },
      { headers: { Authorization: 'Bearer jeton-bot-test-abcdef' } }
    );
    assert.equal(invalidCode.status, 400);
    assert.equal(invalidCode.json.code, 'invalid_code');
  } finally {
    await srv.stop();
  }
});

test('Bot Discord : un compte banni ne peut pas lier Discord', async () => {
  const srv = await startTestServer({ BOT_API_TOKEN: 'jeton-bot-test-abcdef' });
  try {
    const api = createFunzoneApi({ baseUrl: srv.baseUrl, token: 'jeton-bot-test-abcdef' });
    const player = new ApiClient(srv.baseUrl);
    const user = await player.register('bannedlink');
    const code = (await player.post('/api/users/me/discord-link-code')).json.code;
    execDb(srv.dbPath, 'UPDATE users SET banned = 1 WHERE id = ?', user.id);
    const err = await expectApiError(api.linkAccount({ code, discordId: '900000000000000781' }));
    assert.equal(err.status, 403);
    assert.equal(err.code, 'banned');
    assert.equal(queryDb(srv.dbPath, 'SELECT discord_id FROM users WHERE id = ?', user.id)[0].discord_id, null);
  } finally {
    await srv.stop();
  }
});

/* ========================= Passerelle et REST Discord ==================== */

class FakeWebSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    this.sent = [];
    this.listeners = {};
    this.closed = null;
    FakeWebSocket.instances.push(this);
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  send(data) {
    this.sent.push(JSON.parse(data));
  }
  close(code, reason) {
    this.readyState = 3;
    this.closed = { code, reason };
  }
  emit(type, event = {}) {
    for (const fn of this.listeners[type] || []) fn(event);
  }
  receive(packet) {
    this.emit('message', { data: JSON.stringify(packet) });
  }
}
FakeWebSocket.instances = [];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('Bot Discord : passerelle Discord simulée (IDENTIFY, heartbeat, reprise, intent refusé)', async () => {
  FakeWebSocket.instances = [];
  const fetchCalls = [];
  const fetchImpl = async (url, init) => {
    fetchCalls.push({ url, init });
    return { ok: true, json: async () => ({ url: 'wss://gateway.test' }) };
  };
  const { logger, logs } = fakeLogger();
  const gateway = new DiscordGateway({ token: 'jeton-test', intents: 3, fetchImpl, WebSocketImpl: FakeWebSocket, logger });
  const events = { ready: 0, dispatch: [] };
  gateway.on('ready', () => { events.ready += 1; });
  gateway.on('dispatch', (name, data) => events.dispatch.push([name, data]));

  try {
    await gateway.start();
    assert.equal(fetchCalls[0].url, 'https://discord.com/api/v10/gateway/bot');
    assert.equal(fetchCalls[0].init.headers.Authorization, 'Bot jeton-test');
    assert.equal(FakeWebSocket.instances.length, 1);
    const ws = FakeWebSocket.instances[0];
    assert.equal(ws.url, 'wss://gateway.test/?v=10&encoding=json');

    ws.emit('open');
    ws.receive({ op: 10, d: { heartbeat_interval: 45000 } });
    assert.equal(ws.sent.length, 1);
    const identify = ws.sent[0];
    assert.equal(identify.op, 2);
    assert.equal(identify.d.token, 'jeton-test');
    assert.equal(identify.d.intents, 3, 'GUILDS + GUILD_MEMBERS');
    assert.equal(identify.d.properties.browser, 'funzone-bot');

    ws.receive({ op: 0, s: 1, t: 'READY', d: { session_id: 'sess-1', resume_gateway_url: 'wss://resume.test' } });
    assert.equal(events.ready, 1);
    assert.deepEqual(events.dispatch.at(-1), ['READY', { session_id: 'sess-1', resume_gateway_url: 'wss://resume.test' }]);
    ws.receive({ op: 0, s: 2, t: 'GUILD_CREATE', d: { id: 'g1', name: 'FunZone', channels: [] } });
    assert.equal(events.dispatch.at(-1)[0], 'GUILD_CREATE');

    // Heartbeat (op 1) : envoie la dernière séquence, l'ACK (op 11) est mémorisé.
    gateway.acked = false;
    ws.receive({ op: 1 });
    assert.deepEqual(ws.sent.at(-1), { op: 1, d: 2 });
    ws.receive({ op: 11 });
    assert.equal(gateway.acked, true);

    // Reconnexion : nouvelle connexion vers l'URL de reprise, puis RESUME (op 6).
    gateway.reconnect(5);
    assert.equal(ws.closed.code, 4000);
    await sleep(40);
    assert.equal(FakeWebSocket.instances.length, 2);
    const ws2 = FakeWebSocket.instances[1];
    assert.equal(ws2.url, 'wss://resume.test/?v=10&encoding=json');
    ws2.emit('open');
    ws2.receive({ op: 10, d: { heartbeat_interval: 45000 } });
    assert.deepEqual(ws2.sent[0], { op: 6, d: { token: 'jeton-test', session_id: 'sess-1', seq: 2 } });

    // Session invalide non reprenable (op 9) : la session est oubliée, nouvelle IDENTIFY au prochain essai.
    ws2.receive({ op: 9, d: false });
    assert.equal(gateway.sessionId, null);
    assert.equal(gateway.seq, null);
    assert.equal(gateway.shouldResume, false);
    assert.equal(ws2.closed.code, 4000);
  } finally {
    gateway.stop();
  }

  // Fermeture fatale 4014 (intent privilégié refusé) : message clair, aucune reconnexion.
  const fatalGateway = new DiscordGateway({ token: 'jeton-test', intents: 3, fetchImpl, WebSocketImpl: FakeWebSocket, logger });
  const fatalErrors = [];
  fatalGateway.on('fatal', (err) => fatalErrors.push(err));
  await fatalGateway.start();
  const ws3 = FakeWebSocket.instances.at(-1);
  ws3.emit('open');
  ws3.emit('close', { code: 4014, reason: 'Disallowed intent(s)' });
  assert.equal(fatalErrors.length, 1);
  assert.equal(fatalErrors[0].code, 'GATEWAY_FATAL');
  assert.match(fatalErrors[0].message, /Server Members Intent/);
  assert.equal(fatalGateway.stopped, true);
  assert.equal(logs.error.length, 0);
});

test('Bot Discord : client REST Discord simulé (commandes, réponses éphémères, 429, erreurs)', async () => {
  const calls = [];
  let mode = 'ok';
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    if (mode === 'rate-limit') {
      mode = 'ok';
      return { ok: false, status: 429, json: async () => ({ retry_after: 0.001 }) };
    }
    if (mode === 'error') {
      return { ok: false, status: 400, text: async () => JSON.stringify({ message: 'Invalid Form Body' }) };
    }
    if (mode === 'no-content') return { ok: true, status: 204 };
    return { ok: true, status: 200, json: async () => ({ id: 'app-1', username: 'FunzoneBot' }) };
  };
  const { logger, logs } = fakeLogger();
  const rest = createDiscordRest({ token: 'jeton-rest', fetchImpl, logger });

  const me = await rest.getCurrentUser();
  assert.equal(me.username, 'FunzoneBot');
  assert.equal(calls[0].url, 'https://discord.com/api/v10/users/@me');
  assert.equal(calls[0].headers.Authorization, 'Bot jeton-rest');

  await rest.registerCommands('app-1', [{ name: 'profil', type: 1 }], 'guild-1');
  assert.equal(calls.at(-1).method, 'PUT');
  assert.equal(calls.at(-1).url, 'https://discord.com/api/v10/applications/app-1/guilds/guild-1/commands');
  assert.deepEqual(calls.at(-1).body, [{ name: 'profil', type: 1 }]);
  await rest.registerCommands('app-1', [], null);
  assert.equal(calls.at(-1).url, 'https://discord.com/api/v10/applications/app-1/commands');

  // Accusé de réception d'interaction : réponse différée, drapeau 64 si éphémère, sans jeton du bot.
  await rest.deferInteraction('inter-1', 'tok-1', true);
  assert.equal(calls.at(-1).headers.Authorization, undefined);
  assert.deepEqual(calls.at(-1).body, { type: 5, data: { flags: 64 } });
  await rest.deferInteraction('inter-1', 'tok-1', false);
  assert.deepEqual(calls.at(-1).body, { type: 5, data: { flags: 0 } });

  await rest.editOriginalResponse('app-1', 'tok-1', { content: 'Salut' });
  assert.equal(calls.at(-1).method, 'PATCH');
  assert.equal(calls.at(-1).url, 'https://discord.com/api/v10/webhooks/app-1/tok-1/messages/@original');
  assert.equal(calls.at(-1).headers.Authorization, undefined);

  await rest.sendMessage('chan-1', { content: 'Annonce' });
  assert.equal(calls.at(-1).url, 'https://discord.com/api/v10/channels/chan-1/messages');
  assert.equal(calls.at(-1).headers['Content-Type'], 'application/json');

  // Limite de débit : un nouvel essai après l'attente demandée.
  mode = 'rate-limit';
  const before = calls.length;
  const retried = await rest.getCurrentUser();
  assert.equal(retried.username, 'FunzoneBot');
  assert.equal(calls.length - before, 2);
  assert.ok(logs.warn.some((line) => line.includes('Limite de débit')));

  // Erreur Discord : DiscordRestError avec statut et message.
  mode = 'error';
  await assert.rejects(
    () => rest.getCurrentUser(),
    (err) => err instanceof DiscordRestError && err.status === 400 && /Invalid Form Body/.test(err.message)
  );

  // Réponse 204 sans contenu.
  mode = 'no-content';
  assert.equal(await rest.registerCommands('app-1', [], null), null);
});

/* ====================== Récap hebdomadaire automatique ==================== */

test('Bot Discord : fenêtre horaire et récap hebdomadaire automatique', async () => {
  // Hiver : lundi 28 décembre 2026, 17:00 UTC = 18:00 à Paris (UTC+1).
  const winter = new Date('2026-12-28T17:00:00Z');
  const parts = getZonedParts(winter, 'Europe/Paris');
  assert.equal(parts.weekday, 1);
  assert.equal(parts.hour, 18);
  assert.equal(parts.dateKey, '2026-12-28');

  const windowConfig = { timeZone: 'Europe/Paris', weeklyDay: 1, weeklyHour: 18 };
  assert.equal(isWeeklyWindow(winter, windowConfig).due, true);
  assert.equal(isWeeklyWindow(winter, windowConfig).shouldSend, true);
  assert.equal(isWeeklyWindow(winter, { ...windowConfig, alreadySentKey: '2026-12-28' }).shouldSend, false);
  assert.equal(isWeeklyWindow(new Date('2026-12-28T18:00:00Z'), windowConfig).due, false, '19:00 à Paris');
  assert.equal(isWeeklyWindow(new Date('2026-12-29T17:00:00Z'), windowConfig).due, false, 'Mardi');

  // Été : lundi 7 juin 2027, 16:00 UTC = 18:00 à Paris (UTC+2).
  const summer = new Date('2027-06-07T16:00:00Z');
  assert.equal(getZonedParts(summer, 'Europe/Paris').hour, 18);
  assert.equal(isWeeklyWindow(summer, windowConfig).due, true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'funzone-bot-state-'));
  try {
    const stateFile = path.join(tmpDir, 'bot-state.json');
    const sent = [];
    const rest = { async sendMessage(channelId, payload) { sent.push({ channelId, payload }); } };
    let channelId = null;
    const { logger, logs } = fakeLogger();
    const weeklyBoard = {
      period: 'week',
      leaderboard: [
        { rank: 1, displayName: 'Nova', level: 12, periodXp: 120, periodPoints: 30 },
        { rank: 2, displayName: 'Alpha', level: 20, periodXp: 80, periodPoints: 20 },
      ],
    };
    const options = {
      config: { ...BOT_CONFIG, weeklyAnnounce: true },
      api: { async getLeaderboard() { return weeklyBoard; } },
      rest,
      getAnnounceChannelId: () => channelId,
      stateFile,
      now: () => winter,
      logger,
    };
    const weekly = createWeeklyRecap(options);

    await weekly.tick();
    assert.equal(sent.length, 0, 'Aucun envoi tant qu’aucun salon n’est configuré');
    assert.equal(logs.warn.length, 1);
    await weekly.tick();
    assert.equal(logs.warn.length, 1, 'Avertissement affiché une seule fois');
    assert.equal(fs.existsSync(stateFile), false);

    channelId = 'chan-annonces';
    await weekly.tick();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].channelId, 'chan-annonces');
    assert.match(sent[0].payload.content, /Récap de la semaine FUNZONE/);
    assert.ok(sent[0].payload.embeds[0].description.includes('🥇 **Nova**'));
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).lastWeeklyKey, '2026-12-28');

    await weekly.tick();
    assert.equal(sent.length, 1, 'Pas de deuxième envoi le même jour');

    // Un redémarrage du bot le même jour ne renvoie pas le récap.
    const restarted = createWeeklyRecap(options);
    await restarted.tick();
    assert.equal(sent.length, 1);

    // Hors créneau : aucun envoi.
    const outOfWindow = createWeeklyRecap({ ...options, now: () => new Date('2026-12-28T18:00:00Z') });
    await outOfWindow.tick();
    assert.equal(sent.length, 1);

    // Envoi en échec : l'état n'est pas enregistré, le prochain tick réessaie.
    const failingRest = { async sendMessage() { throw new Error('Discord indisponible'); } };
    const failingLogs = fakeLogger();
    const failing = createWeeklyRecap({
      ...options,
      rest: failingRest,
      stateFile: path.join(tmpDir, 'state-fail.json'),
      logger: failingLogs.logger,
    });
    await failing.tick();
    assert.equal(fs.existsSync(path.join(tmpDir, 'state-fail.json')), false);
    assert.ok(failingLogs.logs.error.some((line) => line.includes('Échec de l’envoi du récap hebdomadaire')));

    // Récap désactivé.
    const disabled = createWeeklyRecap({ ...options, config: { ...BOT_CONFIG, weeklyAnnounce: false } });
    await disabled.tick();
    assert.equal(sent.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
