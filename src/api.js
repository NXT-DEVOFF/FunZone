const ACTIVITY_TOKEN_KEY = 'fz_activity_token';
let memoryToken = null;

/**
 * Vrai quand l'application tourne dans une activité Discord (iframe servie depuis
 * *.discordsays.com ou paramètres frame_id / instance_id ajoutés par le SDK).
 */
export function isDiscordActivityClient() {
  if (typeof window === 'undefined') return false;
  const host = String(window.location.hostname || '').toLowerCase();
  if (host.endsWith('.discordsays.com')) return true;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.has('frame_id') && params.has('instance_id');
  } catch {
    return false;
  }
}

/** Jeton de session de l'activité Discord (envoyé en Authorization: Bearer). */
export function getAuthToken() {
  if (memoryToken) return memoryToken;
  try {
    const stored = window.sessionStorage.getItem(ACTIVITY_TOKEN_KEY);
    if (stored) memoryToken = stored;
  } catch {
    /* stockage indisponible : le jeton reste en mémoire */
  }
  return memoryToken;
}

export function setAuthToken(token) {
  memoryToken = token || null;
  try {
    if (token) window.sessionStorage.setItem(ACTIVITY_TOKEN_KEY, token);
    else window.sessionStorage.removeItem(ACTIVITY_TOKEN_KEY);
  } catch {
    /* stockage indisponible : le jeton reste en mémoire */
  }
}

export function clearAuthToken() {
  setAuthToken(null);
}

/** Options Socket.IO : cookie classique ou jeton d'activité Discord (auth.token). */
export function socketAuthOptions(extra = {}) {
  const token = getAuthToken();
  return { withCredentials: true, ...extra, ...(token ? { auth: { token } } : {}) };
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const options = { method, credentials: 'include', headers: {}, signal };
  if (isDiscordActivityClient()) options.headers['X-FZ-Client'] = 'activity';
  const token = getAuthToken();
  if (token) options.headers.Authorization = `Bearer ${token}`;
  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    const error = new Error('Impossible de joindre le serveur FunZone. Vérifie ta connexion.');
    error.status = 0;
    throw error;
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.error || `Une erreur est survenue (HTTP ${response.status}).`);
    error.status = response.status;
    error.data = data;
    error.code = data?.code;
    throw error;
  }
  return data;
}
