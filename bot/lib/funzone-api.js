'use strict';

class FunzoneApiError extends Error {
  constructor(message, { status = 0, code = null } = {}) {
    super(message);
    this.name = 'FunzoneApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Client de l'API bot FUNZONE (/api/bot/*).
 * Le jeton est envoyé dans l'en-tête Authorization: Bearer <jeton>.
 */
function createFunzoneApi({ baseUrl, token, fetchImpl = globalThis.fetch, timeoutMs = 8000 }) {
  const root = String(baseUrl).replace(/\/+$/, '');

  async function request(method, route, { body, allowNotLinked = false } = {}) {
    let response;
    try {
      response = await fetchImpl(`${root}${route}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new FunzoneApiError('Impossible de joindre le site FUNZONE. Vérifie FUNZONE_API_URL et que le site tourne.', { code: 'network' });
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (response.status === 404 && allowNotLinked && data?.code === 'not_linked') return null;
    if (!response.ok) {
      const message = data?.error || `L’API FUNZONE a répondu HTTP ${response.status}.`;
      throw new FunzoneApiError(message, { status: response.status, code: data?.code || null });
    }
    return data;
  }

  return {
    getMember: (discordId) => request('GET', `/api/bot/members/${encodeURIComponent(discordId)}`, { allowNotLinked: true }),
    getLeaderboard: (period = 'all', limit = 10) =>
      request('GET', `/api/bot/leaderboard?period=${encodeURIComponent(period)}&limit=${encodeURIComponent(limit)}`),
    getChallenges: (discordId) => request('GET', `/api/bot/challenges/${encodeURIComponent(discordId)}`, { allowNotLinked: true }),
    linkAccount: ({ code, discordId, discordUsername, avatarUrl }) =>
      request('POST', '/api/bot/link', { body: { code, discordId, discordUsername, avatarUrl } }),
    request,
  };
}

module.exports = { createFunzoneApi, FunzoneApiError };
