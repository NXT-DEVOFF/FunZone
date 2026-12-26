const express = require('express');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { db, nowIso } = require('../db');
const { serializeUser } = require('../game');
const {
  createSession,
  setSessionCookie,
  clearSessionCookie,
  destroySession,
  rateLimit,
  getDiscordConfig,
  secureCookies,
  cleanString,
  parseCookies,
  isActivityRequest,
  discordApiBase,
} = require('../auth');

const router = express.Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, message: 'Trop de tentatives de connexion. Réessaie dans 15 minutes.' });
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 15, message: 'Trop de créations de compte. Réessaie plus tard.' });
// Limite large : derrière le proxy Discord (ou Cloudflare), plusieurs joueurs peuvent partager la même IP.
const activityLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 300, message: 'Trop de tentatives de connexion Discord. Réessaie dans un instant.' });

function publicSelf(row) {
  return serializeUser(row, { includeEmail: true });
}

router.post('/register', registerLimiter, async (req, res) => {
  const username = cleanString(req.body?.username, 30);
  const email = cleanString(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const displayName = cleanString(req.body?.displayName, 30) || username;

  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
    return res.status(400).json({ error: 'Le pseudo doit contenir 3 à 20 caractères (lettres, chiffres, _).' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    return res.status(400).json({ error: 'Adresse e-mail invalide.' });
  }
  if (password.length < 8 || password.length > 72) {
    return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
  }
  if (displayName.length < 2 || displayName.length > 24) {
    return res.status(400).json({ error: 'Le nom affiché doit contenir 2 à 24 caractères.' });
  }

  const existing = db.prepare('SELECT id, username, email FROM users WHERE username = ? OR email = ?').all(username, email);
  if (existing.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    return res.status(409).json({ error: 'Ce pseudo est déjà pris.' });
  }
  if (existing.some((u) => (u.email || '').toLowerCase() === email)) {
    return res.status(409).json({ error: 'Un compte utilise déjà cette adresse e-mail.' });
  }

  const hash = await bcrypt.hash(password, 10);
  const result = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, display_name, role, xp, points, is_demo, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, 'player', 0, 0, 0, ?, ?)`
    )
    .run(username, email, hash, displayName, nowIso(), nowIso());
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
  const token = createSession(user.id);
  setSessionCookie(res, token, req);
  return res.status(201).json({
    user: publicSelf(user),
    ...(isActivityRequest(req) ? { sessionToken: token } : {}),
  });
});

router.post('/login', loginLimiter, async (req, res) => {
  const identifier = cleanString(req.body?.identifier, 120);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!identifier || !password) return res.status(400).json({ error: 'Renseigne ton pseudo (ou e-mail) et ton mot de passe.' });

  const user = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(identifier, identifier.toLowerCase());
  if (!user || !user.password_hash) {
    return res.status(401).json({ error: 'Identifiants incorrects.' });
  }
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'Identifiants incorrects.' });
  if (user.banned) return res.status(403).json({ error: 'Ce compte a été suspendu. Contacte un administrateur.' });

  const token = createSession(user.id);
  setSessionCookie(res, token, req);
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowIso(), user.id);
  return res.json({
    user: publicSelf(user),
    ...(isActivityRequest(req) ? { sessionToken: token } : {}),
  });
});

router.post('/logout', (req, res) => {
  destroySession(req.sessionToken);
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  if (!req.user) return res.json({ user: null });
  res.json({ user: publicSelf(req.user) });
});

/* ----------------------------- Discord OAuth2 ----------------------------- */

function saveOAuthState(state) {
  const now = Date.now();
  db.prepare('DELETE FROM oauth_states WHERE expires_at <= ?').run(now);
  db.prepare('INSERT INTO oauth_states (state, expires_at) VALUES (?, ?)').run(state, now + 10 * 60 * 1000);
}

// Configuration publique de l'activité Discord : le Client ID est public, jamais le secret.
router.get('/discord/config', (req, res) => {
  const cfg = getDiscordConfig(req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ enabled: Boolean(cfg.clientId && cfg.clientSecret), clientId: cfg.clientId || null });
});

router.get('/discord', (req, res) => {
  const cfg = getDiscordConfig(req);
  if (!cfg.clientId || !cfg.clientSecret) {
    return res.redirect('/login?auth_error=discord_not_configured');
  }
  const state = crypto.randomBytes(24).toString('hex');
  saveOAuthState(state);
  res.cookie('fz_oauth_state', state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookies(),
    path: '/',
    maxAge: 10 * 60 * 1000,
  });
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: 'code',
    scope: 'identify email',
    state,
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
});

function uniqueUsername(base) {
  let cleaned = String(base || 'joueur')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 16);
  if (cleaned.length < 3) cleaned = `joueur_${cleaned}`.slice(0, 16);
  let candidate = cleaned;
  for (let i = 0; i < 6; i += 1) {
    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(candidate);
    if (!exists) return candidate;
    candidate = `${cleaned.slice(0, 12)}_${crypto.randomInt(1000, 9999)}`;
  }
  return `joueur_${crypto.randomBytes(3).toString('hex')}`;
}

// Retrouve le compte lié à un profil Discord, le crée si besoin, ou rattache un compte
// FunZone existant dont l'e-mail Discord vérifié est identique.
function findOrCreateDiscordUser(profile) {
  const discordId = String(profile.id);
  const discordUsername = profile.username || null;
  const avatarUrl = profile.avatar
    ? `https://cdn.discordapp.com/avatars/${discordId}/${profile.avatar}.png?size=160`
    : null;
  const verifiedEmail = profile.verified && profile.email ? String(profile.email).toLowerCase() : null;

  let user = db.prepare('SELECT * FROM users WHERE discord_id = ?').get(discordId);
  if (user) {
    if (user.banned) return { error: 'banned' };
    db.prepare(
      `UPDATE users SET discord_username = ?, avatar_url = COALESCE(?, avatar_url), last_seen_at = ? WHERE id = ?`
    ).run(discordUsername, avatarUrl, nowIso(), user.id);
    return { user: db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) };
  }

  if (verifiedEmail) {
    const byEmail = db.prepare('SELECT * FROM users WHERE email = ?').get(verifiedEmail);
    if (byEmail && !byEmail.discord_id) {
      if (byEmail.banned) return { error: 'banned' };
      db.prepare(
        `UPDATE users SET discord_id = ?, discord_username = ?, avatar_url = COALESCE(?, avatar_url) WHERE id = ?`
      ).run(discordId, discordUsername, avatarUrl, byEmail.id);
      return { user: db.prepare('SELECT * FROM users WHERE id = ?').get(byEmail.id) };
    }
    if (byEmail && byEmail.discord_id) return { error: 'discord_email_conflict' };
  }

  const username = uniqueUsername(discordUsername || profile.global_name || 'joueur');
  const displayName = (profile.global_name || discordUsername || username).slice(0, 24);
  let email = verifiedEmail;
  if (email && db.prepare('SELECT id FROM users WHERE email = ?').get(email)) email = null;
  const result = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, display_name, discord_id, discord_username, avatar_url, role, xp, points, is_demo, created_at, last_seen_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, 'player', 0, 0, 0, ?, ?)`
    )
    .run(username, email, displayName, discordId, discordUsername, avatarUrl, nowIso(), nowIso());
  return { user: db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid)) };
}

router.get('/discord/callback', async (req, res) => {
  const fail = (reason) => res.redirect(`/login?auth_error=${reason}`);
  try {
    const cfg = getDiscordConfig(req);
    if (!cfg.clientId || !cfg.clientSecret) return fail('discord_not_configured');
    const { code, state, error } = req.query;
    if (error) return fail('discord_cancelled');
    if (!code || !state) return fail('discord_failed');

    const cookies = parseCookies(req.headers.cookie || '');
    const stored = db.prepare('SELECT * FROM oauth_states WHERE state = ?').get(String(state));
    if (!stored || stored.expires_at <= Date.now() || cookies.fz_oauth_state !== state) {
      return fail('discord_state');
    }
    db.prepare('DELETE FROM oauth_states WHERE state = ?').run(String(state));
    res.clearCookie('fz_oauth_state', { httpOnly: true, sameSite: 'lax', secure: secureCookies(), path: '/' });

    const body = new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: 'authorization_code',
      code: String(code),
      redirect_uri: cfg.redirectUri,
    });
    const tokenRes = await fetch(`${discordApiBase()}/v10/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!tokenRes.ok) {
      console.error('Discord token exchange failed:', tokenRes.status, await tokenRes.text());
      return fail('discord_token');
    }
    const tokenJson = await tokenRes.json();
    const meRes = await fetch(`${discordApiBase()}/v10/users/@me`, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!meRes.ok) return fail('discord_profile');
    const profile = await meRes.json();
    if (!profile.id) return fail('discord_profile');

    const lookup = findOrCreateDiscordUser(profile);
    if (lookup.error) return fail(lookup.error);

    const token = createSession(lookup.user.id);
    setSessionCookie(res, token, req);
    return res.redirect('/?auth=discord_success');
  } catch (err) {
    console.error('Discord OAuth error:', err);
    return fail('discord_failed');
  }
});

/* --------------------- Activité Discord (Embedded App) -------------------- */

// Le SDK Discord (dans l'activité) fournit un code OAuth2 ; le serveur l'échange contre
// un jeton d'accès, identifie le joueur puis renvoie une session FunZone utilisable en
// Bearer (les cookies tiers sont souvent bloqués dans l'iframe Discord).
router.post('/discord/activity', activityLimiter, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const cfg = getDiscordConfig(req);
  if (!cfg.clientId || !cfg.clientSecret) {
    return res.status(503).json({
      error: 'La connexion Discord n’est pas configurée. Utilise ton compte FunZone ou demande à un administrateur de la configurer.',
      code: 'discord_not_configured',
    });
  }
  const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!rawCode || rawCode.length > 512) {
    return res.status(400).json({ error: 'Code Discord manquant.', code: 'discord_code' });
  }

  try {
    const tokenRes = await fetch(`${discordApiBase()}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        grant_type: 'authorization_code',
        code: rawCode,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!tokenRes.ok) {
      console.error('Discord Activity token exchange failed:', tokenRes.status);
      return res.status(502).json({ error: 'Discord n’a pas pu valider la connexion. Réessaie dans un instant.', code: 'discord_token' });
    }
    const tokenJson = await tokenRes.json();
    if (!tokenJson?.access_token) {
      return res.status(502).json({ error: 'Discord n’a pas pu valider la connexion. Réessaie dans un instant.', code: 'discord_token' });
    }

    const meRes = await fetch(`${discordApiBase()}/v10/users/@me`, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!meRes.ok) {
      return res.status(502).json({ error: 'Impossible de récupérer ton profil Discord.', code: 'discord_profile' });
    }
    const profile = await meRes.json();
    if (!profile?.id) {
      return res.status(502).json({ error: 'Impossible de récupérer ton profil Discord.', code: 'discord_profile' });
    }

    const lookup = findOrCreateDiscordUser(profile);
    if (lookup.error === 'banned') {
      return res.status(403).json({ error: 'Ce compte a été suspendu. Contacte un administrateur.', code: 'banned' });
    }
    if (lookup.error) {
      return res.status(409).json({ error: 'Cette adresse e-mail Discord est déjà liée à un autre compte FunZone.', code: 'discord_email_conflict' });
    }

    const user = lookup.user;
    const sessionToken = createSession(user.id);
    setSessionCookie(res, sessionToken, req);
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowIso(), user.id);
    return res.json({
      accessToken: tokenJson.access_token,
      sessionToken,
      user: publicSelf(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)),
    });
  } catch (err) {
    console.error('Discord Activity auth error:', err?.message || err);
    return res.status(502).json({ error: 'La connexion Discord a échoué. Réessaie ou utilise ton compte FunZone.', code: 'discord_failed' });
  }
});

module.exports = router;
