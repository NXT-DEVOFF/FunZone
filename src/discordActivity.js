import { api, getAuthToken, setAuthToken, clearAuthToken } from './api.js';

const READY_TIMEOUT_MS = 12000;
const AUTH_TIMEOUT_MS = 15000;

export class DiscordActivityError extends Error {
  constructor(message, code = 'discord_failed') {
    super(message);
    this.name = 'DiscordActivityError';
    this.code = code;
  }
}

function withTimeout(promise, ms, message) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new DiscordActivityError(message, 'timeout')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

let sdkImportPromise = null;
let sdkInstance = null;
let sdkClientId = null;
let signInPromise = null;

function loadDiscordSdk() {
  if (!sdkImportPromise) {
    sdkImportPromise = import('@discord/embedded-app-sdk').catch((err) => {
      sdkImportPromise = null;
      throw err;
    });
  }
  return sdkImportPromise;
}

async function getSdk(clientId) {
  // Une seule instance du SDK par page : un nouvel essai après un délai dépassé
  // réutilise la même instance au lieu d'empiler des écouteurs postMessage.
  if (!sdkInstance || sdkClientId !== clientId) {
    const { DiscordSDK } = await loadDiscordSdk();
    sdkClientId = clientId;
    sdkInstance = new DiscordSDK(clientId);
  }
  const sdk = sdkInstance;
  try {
    await withTimeout(sdk.ready(), READY_TIMEOUT_MS, 'Discord ne répond pas. Réessaie dans un instant.');
  } catch (err) {
    if (err?.code !== 'timeout' && sdkInstance === sdk) {
      sdkInstance = null;
      sdkClientId = null;
    }
    throw err;
  }
  return sdk;
}

function randomState() {
  try {
    return crypto.randomUUID();
  } catch {
    return Math.random().toString(36).slice(2);
  }
}

export function describeDiscordActivityError(err) {
  const code = err?.code || err?.data?.code;
  switch (code) {
    case 'discord_not_configured':
      return 'La connexion Discord n’est pas configurée. Connecte-toi avec ton compte FunZone ou demande à un administrateur de la configurer.';
    case 'banned':
      return 'Ce compte a été suspendu. Contacte un administrateur.';
    case 'discord_email_conflict':
      return 'Cette adresse e-mail Discord est déjà liée à un autre compte FunZone.';
    case 'timeout':
      return err.message || 'Discord ne répond pas. Réessaie dans un instant.';
    default:
      return err?.message || 'La connexion Discord a échoué. Réessaie ou connecte-toi avec ton compte FunZone.';
  }
}

async function performSignIn() {
  const config = await api('/auth/discord/config');
  if (!config?.enabled || !config?.clientId) {
    throw new DiscordActivityError(
      'La connexion Discord n’est pas configurée. Connecte-toi avec ton compte FunZone ou demande à un administrateur de la configurer.',
      'discord_not_configured'
    );
  }

  const sdk = await getSdk(config.clientId);
  const auth = await withTimeout(
    sdk.commands.authorize({
      client_id: config.clientId,
      scope: ['identify', 'email'],
      response_type: 'code',
      state: randomState(),
      prompt: 'none',
    }),
    AUTH_TIMEOUT_MS,
    'Discord n’a pas répondu à la demande de connexion. Réessaie dans un instant.'
  );
  if (!auth?.code) {
    throw new DiscordActivityError('Discord n’a pas renvoyé de code de connexion. Réessaie.', 'discord_code');
  }

  const session = await api('/auth/discord/activity', { method: 'POST', body: { code: auth.code } });
  if (!session?.sessionToken || !session?.user) {
    throw new DiscordActivityError('La connexion Discord a échoué. Réessaie.', 'discord_failed');
  }

  if (session.accessToken) {
    await withTimeout(
      sdk.commands.authenticate({ access_token: session.accessToken }),
      AUTH_TIMEOUT_MS,
      'Discord n’a pas pu valider la session. Réessaie dans un instant.'
    );
  }

  setAuthToken(session.sessionToken);
  return session.user;
}

/** Connexion automatique de l'activité Discord (dédupliquée si React relance l'effet). */
export function signInWithDiscordActivity() {
  if (!signInPromise) {
    signInPromise = performSignIn().catch((err) => {
      signInPromise = null;
      throw err;
    });
  }
  return signInPromise;
}

/** Réessaie une session déjà ouverte dans l'onglet de l'activité. */
export async function tryExistingActivitySession() {
  if (!getAuthToken()) return null;
  try {
    const data = await api('/auth/me');
    if (data?.user) return data.user;
  } catch {
    /* jeton expiré ou invalide : on relance la connexion Discord */
  }
  clearAuthToken();
  return null;
}

/** Prépare une nouvelle tentative (déconnexion ou bouton « Connexion Discord »). */
export function resetDiscordActivityAuth() {
  signInPromise = null;
  clearAuthToken();
}
