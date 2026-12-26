'use strict';

const API_BASE = 'https://discord.com/api/v10';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class DiscordRestError extends Error {
  constructor(message, { status = 0, body = '' } = {}) {
    super(message);
    this.name = 'DiscordRestError';
    this.status = status;
    this.body = body;
  }
}

function createDiscordRest({ token, fetchImpl = globalThis.fetch, timeoutMs = 15000, logger = console }) {
  async function request(method, route, body, { auth = true, attempt = 0 } = {}) {
    const headers = {};
    if (auth) headers.Authorization = `Bot ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let response;
    try {
      response = await fetchImpl(`${API_BASE}${route}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new DiscordRestError(`Impossible de joindre l’API Discord (${err.message}).`);
    }

    if (response.status === 429 && attempt < 2) {
      let retryAfter = 1;
      try {
        const data = await response.json();
        const seconds = Number(data?.retry_after);
        if (Number.isFinite(seconds) && seconds > 0) retryAfter = seconds;
      } catch {
        // Valeur par défaut.
      }
      const waitMs = Math.min(10000, Math.ceil(retryAfter * 1000) + 150);
      logger.warn(`[discord] Limite de débit atteinte (${method} ${route}), nouvel essai dans ${Math.ceil(waitMs / 1000)} s.`);
      await sleep(waitMs);
      return request(method, route, body, { auth, attempt: attempt + 1 });
    }

    if (!response.ok) {
      let detail = '';
      try {
        detail = await response.text();
      } catch {
        detail = '';
      }
      let message = detail;
      try {
        const parsed = JSON.parse(detail);
        if (parsed && typeof parsed.message === 'string') message = parsed.message;
      } catch {
        // On garde le texte brut.
      }
      throw new DiscordRestError(`Discord a répondu HTTP ${response.status}${message ? ` : ${message}` : '.'}`, {
        status: response.status,
        body: detail,
      });
    }

    if (response.status === 204) return null;
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  return {
    request,
    getCurrentUser: () => request('GET', '/users/@me'),
    listGlobalCommands: (applicationId) =>
      request('GET', `/applications/${encodeURIComponent(applicationId)}/commands`),
    registerCommands: async (applicationId, commands, guildId = null) => {
      const base = `/applications/${encodeURIComponent(applicationId)}`;
      if (guildId) {
        return request('PUT', `${base}/guilds/${encodeURIComponent(guildId)}/commands`, commands);
      }
      // Un écrasement global doit conserver la commande d'entrée « Lancer » créée par
      // Discord quand l'activité est activée (sinon Discord refuse l'opération : code 50240).
      const existing = await request('GET', `${base}/commands`);
      const entryPoints = (Array.isArray(existing) ? existing : [])
        .filter((command) => command && command.type === 4)
        .map((command) => ({
          ...(command.id ? { id: command.id } : {}),
          name: command.name,
          description: command.description,
          type: 4,
          handler: command.handler ?? 2,
          ...(command.integration_types ? { integration_types: command.integration_types } : {}),
          ...(command.contexts ? { contexts: command.contexts } : {}),
        }));
      return request('PUT', `${base}/commands`, [...commands, ...entryPoints]);
    },
    sendMessage: (channelId, payload) => request('POST', `/channels/${encodeURIComponent(channelId)}/messages`, payload),
    deferInteraction: (interactionId, interactionToken, ephemeral = false) =>
      request(
        'POST',
        `/interactions/${encodeURIComponent(interactionId)}/${encodeURIComponent(interactionToken)}/callback`,
        { type: 5, data: { flags: ephemeral ? 64 : 0 } },
        { auth: false }
      ),
    editOriginalResponse: (applicationId, interactionToken, payload) =>
      request(
        'PATCH',
        `/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(interactionToken)}/messages/@original`,
        payload,
        { auth: false }
      ),
  };
}

module.exports = { createDiscordRest, DiscordRestError };
