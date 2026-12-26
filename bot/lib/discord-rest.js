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
    registerCommands: (applicationId, commands, guildId = null) =>
      request(
        'PUT',
        guildId
          ? `/applications/${encodeURIComponent(applicationId)}/guilds/${encodeURIComponent(guildId)}/commands`
          : `/applications/${encodeURIComponent(applicationId)}/commands`,
        commands
      ),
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
