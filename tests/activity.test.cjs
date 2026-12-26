'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { io } = require('socket.io-client');
const { startTestServer, ApiClient, DEMO_PASSWORD, queryDb, execDb } = require('./helpers/server.cjs');
const { createDiscordRest } = require('../bot/lib/discord-rest.js');

/** Faux serveur Discord local : échange de code OAuth2 et profil /users/@me. */
async function startMockDiscord() {
  const state = {
    tokenRequests: [],
    profiles: {},
    meStatus: 200,
    tokenStatus: 200,
  };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const json = (status, payload) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (req.method === 'POST' && req.url === '/api/oauth2/token') {
        const body = new URLSearchParams(raw);
        const fields = Object.fromEntries(body.entries());
        state.tokenRequests.push(fields);
        if (state.tokenStatus !== 200 || !state.profiles[fields.code]) {
          return json(400, { error: 'invalid_grant', error_description: 'Invalid "code" in request.' });
        }
        return json(200, { access_token: `access-${fields.code}`, token_type: 'Bearer', expires_in: 3600 });
      }
      if (req.method === 'GET' && req.url === '/api/v10/users/@me') {
        const match = /^Bearer access-(.+)$/.exec(req.headers.authorization || '');
        const profile = match ? state.profiles[match[1]] : null;
        if (state.meStatus !== 200 || !profile) return json(401, { message: '401: Unauthorized' });
        return json(200, profile);
      }
      return json(404, { message: 'Not Found' });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    state,
    baseUrl: `http://127.0.0.1:${port}/api`,
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

function connectSocketWithToken(baseUrl, token) {
  return new Promise((resolve, reject) => {
    const socket = io(baseUrl, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      timeout: 5000,
      auth: token ? { token } : {},
    });
    const timer = setTimeout(() => { socket.close(); reject(new Error('Connexion Socket.IO trop lente.')); }, 6000);
    socket.once('connect', () => { clearTimeout(timer); resolve(socket); });
    socket.once('connect_error', (err) => { clearTimeout(timer); socket.close(); reject(err); });
  });
}

test('Activité Discord : configuration publique, en-têtes iframe et refus sans configuration', async () => {
  const server = await startTestServer();
  try {
    const config = await fetch(`${server.baseUrl}/api/auth/discord/config`);
    assert.equal(config.status, 200);
    const configJson = await config.json();
    assert.deepEqual(configJson, { enabled: false, clientId: null });
    assert.doesNotMatch(JSON.stringify(configJson), /secret/i);

    const health = await fetch(`${server.baseUrl}/api/health`);
    const csp = health.headers.get('content-security-policy') || '';
    assert.match(csp, /frame-ancestors 'self' https:\/\/discord\.com https:\/\/\*\.discord\.com https:\/\/\*\.discordsays\.com/);
    assert.notEqual(health.headers.get('x-frame-options'), 'DENY', 'Discord doit pouvoir afficher le site dans une iframe');

    const client = new ApiClient(server.baseUrl);
    const notConfigured = await client.post('/api/auth/discord/activity', { code: 'abc' });
    assert.equal(notConfigured.status, 503);
    assert.equal(notConfigured.json.code, 'discord_not_configured');

    const admin = new ApiClient(server.baseUrl);
    assert.equal((await admin.post('/api/auth/login', { identifier: 'admin@funzone.gg', password: DEMO_PASSWORD })).status, 200);
    const saved = await admin.put('/api/admin/settings/discord', { clientId: '123456789012345678', clientSecret: 'secret-tres-prive' });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.settings.oauthConfigured, true);

    const configured = await fetch(`${server.baseUrl}/api/auth/discord/config`);
    const configuredText = await configured.text();
    assert.equal(configured.status, 200);
    assert.deepEqual(JSON.parse(configuredText), { enabled: true, clientId: '123456789012345678' });
    assert.ok(!configuredText.includes('secret-tres-prive'), 'Le secret ne doit jamais être exposé');
  } finally {
    await server.stop();
  }
});

test('Activité Discord : connexion automatique, compte lié, session Bearer, cookie et Socket.IO', async () => {
  const discord = await startMockDiscord();
  const server = await startTestServer({
    DISCORD_CLIENT_ID: 'app-123',
    DISCORD_CLIENT_SECRET: 'secret-xyz',
    DISCORD_API_BASE: discord.baseUrl,
  });
  try {
    discord.state.profiles['code-new'] = {
      id: '900000000000000111', username: 'discordnova', global_name: 'Nova Discord', avatar: 'abc123', verified: true, email: 'nouveau@exemple.fr',
    };
    discord.state.profiles['code-same'] = { ...discord.state.profiles['code-new'] };
    discord.state.profiles['code-email'] = {
      id: '900000000000000222', username: 'autre_discord', global_name: 'Autre', avatar: null, verified: true, email: 'nova@funzone.gg',
    };
    discord.state.profiles['code-conflict'] = {
      id: '900000000000000333', username: 'conflit', global_name: 'Conflit', avatar: null, verified: true, email: 'nova@funzone.gg',
    };

    const client = new ApiClient(server.baseUrl);
    const first = await client.post('/api/auth/discord/activity', { code: 'code-new' }, { headers: { 'X-FZ-Client': 'activity' } });
    assert.equal(first.status, 200, first.text);
    assert.equal(first.json.accessToken, 'access-code-new');
    assert.equal(typeof first.json.sessionToken, 'string');
    assert.ok(first.json.sessionToken.length >= 64);
    assert.equal(first.json.user.discordId, '900000000000000111');
    assert.equal(first.json.user.discordUsername, 'discordnova');
    assert.equal(first.json.user.username, 'discordnova');
    assert.ok(!('password' in first.json.user) && !('password_hash' in first.json.user));

    const exchange = discord.state.tokenRequests[0];
    assert.equal(exchange.client_id, 'app-123');
    assert.equal(exchange.client_secret, 'secret-xyz');
    assert.equal(exchange.grant_type, 'authorization_code');
    assert.equal(exchange.code, 'code-new');
    assert.equal(exchange.redirect_uri, undefined, 'L’activité n’envoie pas de redirect_uri lors de l’échange');

    const cookieLine = first.headers.getSetCookie().join('\n');
    assert.match(cookieLine, /fz_session=/);
    assert.match(cookieLine, /HttpOnly/i);
    assert.match(cookieLine, /SameSite=None/i);
    assert.match(cookieLine, /Partitioned/i);
    assert.match(cookieLine, /Secure/i);

    const createdRow = queryDb(server.dbPath, 'SELECT id, discord_id, avatar_url FROM users WHERE discord_id = ?', '900000000000000111');
    assert.equal(createdRow.length, 1);
    assert.match(createdRow[0].avatar_url, /avatars\/900000000000000111\/abc123\.png\?size=160$/);

    // Session utilisable sans cookie, uniquement avec le jeton Bearer.
    const me = await fetch(`${server.baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${first.json.sessionToken}` } });
    assert.equal(me.status, 200);
    const meJson = await me.json();
    assert.equal(meJson.user.id, first.json.user.id);

    // Connexion suivante : même compte Discord, aucun doublon.
    const second = await client.post('/api/auth/discord/activity', { code: 'code-same' }, { headers: { 'X-FZ-Client': 'activity' } });
    assert.equal(second.status, 200);
    assert.equal(second.json.user.id, first.json.user.id);
    assert.equal(queryDb(server.dbPath, 'SELECT COUNT(*) AS c FROM users WHERE discord_id = ?', '900000000000000111')[0].c, 1);

    // Socket.IO authentifié par le jeton de l'activité (sans cookie).
    const socket = await connectSocketWithToken(server.baseUrl, first.json.sessionToken);
    assert.equal(socket.connected, true);
    socket.close();
    await assert.rejects(() => connectSocketWithToken(server.baseUrl, 'jeton-invalide'));

    // E-mail Discord vérifié identique : rattachement au compte FunZone existant.
    const novaRow = queryDb(server.dbPath, 'SELECT id FROM users WHERE email = ?', 'nova@funzone.gg')[0];
    const linked = await client.post('/api/auth/discord/activity', { code: 'code-email' }, { headers: { 'X-FZ-Client': 'activity' } });
    assert.equal(linked.status, 200, linked.text);
    assert.equal(linked.json.user.id, novaRow.id);
    assert.equal(queryDb(server.dbPath, 'SELECT discord_id FROM users WHERE id = ?', novaRow.id)[0].discord_id, '900000000000000222');

    // Un autre compte Discord avec le même e-mail vérifié est refusé.
    const conflict = await client.post('/api/auth/discord/activity', { code: 'code-conflict' }, { headers: { 'X-FZ-Client': 'activity' } });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.code, 'discord_email_conflict');

    // Un compte suspendu ne peut pas se connecter via l'activité.
    discord.state.profiles['code-banned'] = {
      id: '900000000000000111', username: 'discordnova', global_name: 'Nova Discord', avatar: null, verified: true,
    };
    execDb(server.dbPath, 'UPDATE users SET banned = 1 WHERE id = ?', first.json.user.id);
    const banned = await client.post('/api/auth/discord/activity', { code: 'code-banned' }, { headers: { 'X-FZ-Client': 'activity' } });
    assert.equal(banned.status, 403);
    assert.equal(banned.json.code, 'banned');
    assert.equal(banned.json.sessionToken, undefined);
  } finally {
    await server.stop();
    await discord.stop();
  }
});

test('Activité Discord : détection par l’hôte *.discordsays.com et jeton de session', async () => {
  const server = await startTestServer();
  try {
    const url = new URL(server.baseUrl);
    const payload = JSON.stringify({ identifier: 'nova@funzone.gg', password: DEMO_PASSWORD });
    const res = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: url.hostname,
        port: url.port,
        path: '/api/auth/login',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          Host: 'funzone-activite.discordsays.com',
        },
      }, (response) => {
        let text = '';
        response.on('data', (chunk) => { text += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }));
      });
      req.on('error', reject);
      req.end(payload);
    });
    assert.equal(res.status, 200, res.text);
    const json = JSON.parse(res.text);
    assert.equal(typeof json.sessionToken, 'string');
    const setCookie = (Array.isArray(res.headers['set-cookie']) ? res.headers['set-cookie'] : []).join('\n');
    assert.match(setCookie, /fz_session=/);
    assert.match(setCookie, /Partitioned/i);
    assert.match(setCookie, /SameSite=None/i);
    assert.match(setCookie, /Secure/i);
  } finally {
    await server.stop();
  }
});

test('Activité Discord : erreurs Discord remontées clairement, sans fuite du secret', async () => {
  const discord = await startMockDiscord();
  const server = await startTestServer({
    DISCORD_CLIENT_ID: 'app-123',
    DISCORD_CLIENT_SECRET: 'secret-a-ne-pas-fuiter',
    DISCORD_API_BASE: discord.baseUrl,
  });
  try {
    discord.state.profiles['code-me'] = { id: '900000000000000444', username: 'profil', global_name: 'Profil', avatar: null, verified: false };
    const client = new ApiClient(server.baseUrl);

    const missing = await client.post('/api/auth/discord/activity', {});
    assert.equal(missing.status, 400);
    assert.equal(missing.json.code, 'discord_code');

    const badCode = await client.post('/api/auth/discord/activity', { code: 'inconnu' });
    assert.equal(badCode.status, 502);
    assert.equal(badCode.json.code, 'discord_token');
    assert.ok(!badCode.text.includes('secret-a-ne-pas-fuiter'));

    discord.state.meStatus = 500;
    const badProfile = await client.post('/api/auth/discord/activity', { code: 'code-me' });
    assert.equal(badProfile.status, 502);
    assert.equal(badProfile.json.code, 'discord_profile');
    assert.ok(!badProfile.text.includes('secret-a-ne-pas-fuiter'));

    discord.state.meStatus = 200;
    discord.state.tokenStatus = 500;
    const tokenDown = await client.post('/api/auth/discord/activity', { code: 'code-me' });
    assert.equal(tokenDown.status, 502);
    assert.equal(tokenDown.json.code, 'discord_token');
  } finally {
    await server.stop();
    await discord.stop();
  }
});

test('Activité Discord : connexion e-mail, inscription et déconnexion avec jeton de session', async () => {
  const server = await startTestServer();
  try {
    // Hors activité : le jeton de session n'est pas exposé dans le JSON (cookie HttpOnly uniquement).
    const normal = new ApiClient(server.baseUrl);
    const normalLogin = await normal.post('/api/auth/login', { identifier: 'nova@funzone.gg', password: DEMO_PASSWORD });
    assert.equal(normalLogin.status, 200);
    assert.equal(normalLogin.json.sessionToken, undefined);

    // Dans l'activité : le jeton permet de continuer même si le cookie est bloqué par l'iframe.
    const activity = new ApiClient(server.baseUrl);
    const login = await activity.post('/api/auth/login', { identifier: 'nova@funzone.gg', password: DEMO_PASSWORD }, { headers: { 'X-FZ-Client': 'activity' } });
    assert.equal(login.status, 200, login.text);
    assert.equal(typeof login.json.sessionToken, 'string');
    assert.match(login.headers.getSetCookie().join('\n'), /SameSite=None/i);

    const me = await fetch(`${server.baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${login.json.sessionToken}` } });
    assert.equal((await me.json()).user.id, login.json.user.id);

    const logout = await fetch(`${server.baseUrl}/api/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${login.json.sessionToken}`, 'X-FZ-Client': 'activity' } });
    assert.equal(logout.status, 200);
    const clearedCookie = logout.headers.getSetCookie().join('\n');
    assert.match(clearedCookie, /fz_session=;/);
    assert.match(clearedCookie, /Partitioned/i);
    assert.match(clearedCookie, /SameSite=None/i);
    assert.match(clearedCookie, /Secure/i);
    const afterLogout = await fetch(`${server.baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${login.json.sessionToken}` } });
    assert.equal((await afterLogout.json()).user, null);

    // Inscription depuis l'activité : jeton de session renvoyé et utilisable.
    const fresh = new ApiClient(server.baseUrl);
    const suffix = Date.now().toString(36).slice(-5);
    const register = await fresh.post('/api/auth/register', {
      username: `act_${suffix}`,
      email: `act_${suffix}@test.local`,
      password: 'TestFunzone2026!',
      displayName: 'Joueur Activité',
    }, { headers: { 'X-FZ-Client': 'activity' } });
    assert.equal(register.status, 201, register.text);
    assert.equal(typeof register.json.sessionToken, 'string');
    const regMe = await fetch(`${server.baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${register.json.sessionToken}` } });
    assert.equal((await regMe.json()).user.username, `act_${suffix}`);
  } finally {
    await server.stop();
  }
});

test('Bot Discord : l’enregistrement global conserve la commande d’entrée « Lancer »', async () => {
  const calls = [];
  const existing = [
    { id: 'ep-1', name: 'Lancer', description: 'Lancer FunZone', type: 4, handler: 2, integration_types: [0], contexts: [0, 1] },
    { id: 'old-1', name: 'ancien', description: 'Ancienne commande', type: 1 },
  ];
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    if (init.method === 'GET' && url.endsWith('/applications/app-1/commands')) {
      return { ok: true, status: 200, json: async () => existing };
    }
    if (init.method === 'PUT' && url.endsWith('/applications/app-1/commands')) {
      return { ok: true, status: 200, json: async () => JSON.parse(init.body) };
    }
    return { ok: true, status: 200, json: async () => [] };
  };
  const rest = createDiscordRest({ token: 'jeton', fetchImpl, logger: { warn() {}, error() {}, log() {} } });

  const result = await rest.registerCommands('app-1', [{ name: 'profil', type: 1 }], null);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].url, 'https://discord.com/api/v10/applications/app-1/commands');
  assert.equal(calls[1].method, 'PUT');
  assert.deepEqual(calls[1].body, [
    { name: 'profil', type: 1 },
    { id: 'ep-1', name: 'Lancer', description: 'Lancer FunZone', type: 4, handler: 2, integration_types: [0], contexts: [0, 1] },
  ]);
  assert.equal(result.length, 2);

  // Sans activité activée (aucune commande d'entrée) : comportement inchangé.
  calls.length = 0;
  existing.length = 0;
  await rest.registerCommands('app-1', [{ name: 'profil', type: 1 }], null);
  assert.deepEqual(calls[1].body, [{ name: 'profil', type: 1 }]);

  // Commandes de serveur : un seul PUT, pas de lecture globale.
  calls.length = 0;
  await rest.registerCommands('app-1', [{ name: 'profil', type: 1 }], 'guild-9');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].url, 'https://discord.com/api/v10/applications/app-1/guilds/guild-9/commands');
});
