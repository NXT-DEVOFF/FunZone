const crypto = require('node:crypto');
const { db, getSetting, nowIso } = require('./db');

const SESSION_COOKIE = 'fz_session';
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

function env(name) {
  const value = process.env[name];
  return value && String(value).trim() ? String(value).trim() : null;
}

function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
    hashToken(token),
    userId,
    now + SESSION_TTL_MS,
    now
  );
  return token;
}

function secureCookies() {
  return env('COOKIE_SECURE') === 'true';
}

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookies(),
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: secureCookies(), path: '/' });
}

function destroySession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

function userFromToken(token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(hashToken(token), Date.now());
  return row || null;
}

function userFromCookieHeader(cookieHeader) {
  const cookies = parseCookies(cookieHeader);
  return userFromToken(cookies[SESSION_COOKIE]);
}

function attachUser(req, res, next) {
  const cookies = parseCookies(req.headers.cookie || '');
  req.sessionToken = cookies[SESSION_COOKIE] || null;
  req.user = userFromToken(req.sessionToken);
  if (req.user) {
    const last = req.user.last_seen_at ? Date.parse(req.user.last_seen_at) : 0;
    if (Date.now() - last > 60000) {
      db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowIso(), req.user.id);
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Tu dois être connecté pour faire cela.' });
  if (req.user.banned) return res.status(403).json({ error: 'Ce compte a été suspendu.', code: 'banned' });
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentification requise.' });
  if (req.user.banned) return res.status(403).json({ error: 'Ce compte a été suspendu.', code: 'banned' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Accès réservé aux administrateurs.', code: 'forbidden' });
  return next();
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Champ des réglages Discord → variable d'environnement prioritaire sur la valeur en base.
const DISCORD_ENV = {
  clientId: 'DISCORD_CLIENT_ID',
  clientSecret: 'DISCORD_CLIENT_SECRET',
  redirectUri: 'DISCORD_REDIRECT_URI',
  guildId: 'DISCORD_GUILD_ID',
  inviteUrl: 'DISCORD_INVITE_URL',
  botToken: 'DISCORD_BOT_TOKEN',
};

function discordEnv(field) {
  return env(DISCORD_ENV[field]);
}

function discordEnvOverrides() {
  return Object.fromEntries(Object.keys(DISCORD_ENV).map((field) => [field, Boolean(discordEnv(field))]));
}

// Jeton du bot Discord (env ou base), utilisé pour se connecter à Discord.
function getDiscordBotToken() {
  return discordEnv('botToken') || getSetting('discord_bot_token') || null;
}

// Jeton accepté par /api/bot/* : BOT_API_TOKEN s'il est défini, sinon le jeton du bot Discord.
function getBotToken() {
  return env('BOT_API_TOKEN') || getDiscordBotToken();
}

function requireBot(req, res, next) {
  const expected = getBotToken();
  if (!expected) {
    return res.status(503).json({ error: 'Aucun jeton bot configuré. Renseigne-le dans Administration > Discord.' });
  }
  const header = req.headers.authorization || '';
  const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : null;
  const token = bearer || req.headers['x-bot-token'];
  if (!token || !safeEqual(token, expected)) {
    return res.status(401).json({ error: 'Jeton bot invalide.' });
  }
  return next();
}

function getDiscordConfig(req) {
  const dbClientId = getSetting('discord_client_id');
  const dbClientSecret = getSetting('discord_client_secret');
  const dbRedirect = getSetting('discord_redirect_uri');
  const fallbackRedirect = req ? `${req.protocol}://${req.get('host')}/api/auth/discord/callback` : '';
  return {
    clientId: discordEnv('clientId') || dbClientId || '',
    clientSecret: discordEnv('clientSecret') || dbClientSecret || '',
    redirectUri: discordEnv('redirectUri') || dbRedirect || fallbackRedirect,
    guildId: discordEnv('guildId') || getSetting('discord_guild_id') || '',
    inviteUrl: discordEnv('inviteUrl') || getSetting('discord_invite_url') || '',
  };
}

function rateLimit({ windowMs = 60000, max = 30, message = 'Trop de tentatives. Réessaie dans un instant.' } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || 'unknown';
    let entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      return res.status(429).json({ error: message });
    }
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (now > v.resetAt) hits.delete(k);
    }
    return next();
  };
}

function cleanString(value, maxLength = 200) {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLength);
}

module.exports = {
  env,
  discordEnv,
  discordEnvOverrides,
  secureCookies,
  parseCookies,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  destroySession,
  userFromCookieHeader,
  attachUser,
  requireAuth,
  requireAdmin,
  requireBot,
  getBotToken,
  getDiscordBotToken,
  getDiscordConfig,
  rateLimit,
  cleanString,
};
