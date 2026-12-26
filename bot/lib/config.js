'use strict';

const DEFAULT_API_URL = 'http://127.0.0.1:3001';
const DEFAULT_TIMEZONE = 'Europe/Paris';

function asBool(value, fallback = false) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on', 'oui'].includes(String(value).trim().toLowerCase());
}

function trimSlash(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

/** Les jetons de bot Discord commencent par l'ID d'application encodé en base64url. */
function applicationIdFromToken(token) {
  try {
    const head = String(token || '').split('.')[0];
    if (!head) return null;
    const decoded = Buffer.from(head, 'base64url').toString('utf8');
    return /^\d{17,20}$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function loadConfig(env = process.env) {
  const token = String(env.DISCORD_BOT_TOKEN || '').trim();
  if (!token) {
    throw new Error('DISCORD_BOT_TOKEN manquant. Ajoute le jeton du bot Discord dans .env (ou dans les variables d’environnement).');
  }

  const apiUrl = trimSlash(env.FUNZONE_API_URL || DEFAULT_API_URL);
  if (!/^https?:\/\//i.test(apiUrl)) {
    throw new Error('FUNZONE_API_URL doit commencer par http:// ou https://.');
  }
  const siteUrl = trimSlash(env.FUNZONE_SITE_URL || apiUrl);
  if (!/^https?:\/\//i.test(siteUrl)) {
    throw new Error('FUNZONE_SITE_URL doit commencer par http:// ou https://.');
  }

  const apiToken = String(env.FUNZONE_API_TOKEN || env.BOT_API_TOKEN || token).trim();
  const guildId = String(env.DISCORD_GUILD_ID || '').trim() || null;
  const applicationId = String(env.DISCORD_APPLICATION_ID || '').trim() || applicationIdFromToken(token);
  if (!applicationId) {
    throw new Error('Impossible de déduire l’identifiant de l’application depuis le jeton. Définis DISCORD_APPLICATION_ID.');
  }

  const timeZone = String(env.BOT_TIMEZONE || DEFAULT_TIMEZONE).trim() || DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('fr-FR', { timeZone }).format(new Date());
  } catch {
    throw new Error(`BOT_TIMEZONE invalide : ${timeZone} (exemple : Europe/Paris).`);
  }

  const parsedDay = parseInt(env.BOT_WEEKLY_DAY, 10);
  // Par défaut dimanche : le classement hebdomadaire FUNZONE repart le lundi 00:00 UTC,
  // donc un récap le lundi ne montrerait que la semaine qui commence.
  const weeklyDay = Number.isInteger(parsedDay) && parsedDay >= 1 && parsedDay <= 7 ? parsedDay : 7;
  const parsedHour = parseInt(env.BOT_WEEKLY_HOUR, 10);
  const weeklyHour = Number.isInteger(parsedHour) && parsedHour >= 0 && parsedHour <= 23 ? parsedHour : 18;
  const memberIntent = asBool(env.BOT_MEMBER_INTENT, false);

  return {
    token,
    apiToken,
    applicationId,
    apiUrl,
    siteUrl,
    guildId,
    announceChannelId: String(env.BOT_ANNOUNCE_CHANNEL_ID || '').trim() || null,
    welcomeChannelId: String(env.BOT_WELCOME_CHANNEL_ID || '').trim() || null,
    memberIntent,
    weeklyAnnounce: asBool(env.BOT_WEEKLY_ANNOUNCE, true),
    timeZone,
    weeklyDay,
    weeklyHour,
    // GUILDS (1) + GUILD_MEMBERS (2) uniquement si les messages de bienvenue sont activés.
    intents: 1 | (memberIntent ? 2 : 0),
  };
}

module.exports = { loadConfig, applicationIdFromToken, asBool, trimSlash, DEFAULT_API_URL };
