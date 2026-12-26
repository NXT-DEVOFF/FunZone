'use strict';

const { EventEmitter } = require('node:events');

const DEFAULT_GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';

const FATAL_CLOSE_CODES = {
  4004: 'Jeton du bot refusé par Discord. Vérifie DISCORD_BOT_TOKEN.',
  4010: 'Shard invalide refusé par Discord.',
  4011: 'Le bot nécessite un sharding (trop de serveurs).',
  4012: 'Version d’API de passerelle invalide.',
  4013: 'Intents invalides refusés par Discord.',
  4014:
    'Intent privilégié refusé par Discord : active « Server Members Intent » dans le portail développeur (Bot → Privileged Gateway Intents) ou mets BOT_MEMBER_INTENT=false.',
};

/**
 * Client minimal de la passerelle Discord (v10, JSON), sans dépendance externe.
 * Émet « ready », « dispatch » (nom d'événement, données), « close » et « fatal ».
 */
class DiscordGateway extends EventEmitter {
  constructor({
    token,
    intents,
    fetchImpl = globalThis.fetch,
    WebSocketImpl = globalThis.WebSocket,
    logger = console,
  }) {
    super();
    this.token = token;
    this.intents = intents;
    this.fetchImpl = fetchImpl;
    this.WebSocketImpl = WebSocketImpl;
    this.logger = logger;
    this.baseGatewayUrl = DEFAULT_GATEWAY_URL;
    this.ws = null;
    this.seq = null;
    this.sessionId = null;
    this.resumeGatewayUrl = null;
    this.shouldResume = false;
    this.heartbeatTimer = null;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.acked = true;
    this.stopped = false;
  }

  async start() {
    if (typeof this.WebSocketImpl !== 'function') {
      throw new Error('WebSocket global indisponible : utilise Node.js 22 ou plus récent.');
    }
    try {
      const res = await this.fetchImpl('https://discord.com/api/v10/gateway/bot', {
        headers: { Authorization: `Bot ${this.token}` },
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const info = await res.json();
        if (info?.url) this.baseGatewayUrl = `${info.url}/?v=10&encoding=json`;
      }
    } catch (err) {
      this.logger.warn(`[gateway] URL de passerelle par défaut utilisée (${err.message}).`);
    }
    this.connect();
  }

  currentUrl() {
    if (this.shouldResume && this.sessionId && this.seq !== null && this.resumeGatewayUrl) {
      return this.resumeGatewayUrl.includes('?')
        ? this.resumeGatewayUrl
        : `${this.resumeGatewayUrl}/?v=10&encoding=json`;
    }
    return this.baseGatewayUrl;
  }

  connect() {
    if (this.stopped) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;

    let ws;
    try {
      ws = new this.WebSocketImpl(this.currentUrl());
    } catch (err) {
      this.logger.error(`[gateway] Connexion WebSocket impossible : ${err.message}`);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws === ws) this.logger.info('[gateway] Connecté à la passerelle Discord.');
    });
    ws.addEventListener('message', (event) => {
      if (this.ws === ws) this.handleMessage(event.data);
    });
    ws.addEventListener('error', (event) => {
      if (this.ws !== ws) return;
      const detail = event?.message || event?.error?.message || 'erreur réseau';
      this.logger.warn(`[gateway] Erreur WebSocket : ${detail}`);
    });
    ws.addEventListener('close', (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.handleClose(event.code, event.reason);
    });
  }

  send(payload) {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch (err) {
      this.logger.warn(`[gateway] Envoi impossible : ${err.message}`);
      return false;
    }
  }

  startHeartbeat(interval) {
    this.stopHeartbeat();
    this.acked = true;
    const delay = Math.max(1000, Number(interval) || 41250);
    this.heartbeatTimer = setInterval(() => {
      if (this.stopped) return;
      if (!this.acked) {
        this.logger.warn('[gateway] Pas de réponse au heartbeat : reconnexion.');
        this.reconnect();
        return;
      }
      this.acked = false;
      this.send({ op: 1, d: this.seq });
    }, delay);
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  handleMessage(raw) {
    let packet;
    try {
      const text = typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8');
      packet = JSON.parse(text);
    } catch {
      this.logger.warn('[gateway] Message illisible reçu de Discord.');
      return;
    }

    const { op, d, s, t } = packet;
    if (s !== null && s !== undefined) this.seq = s;

    switch (op) {
      case 10: {
        // HELLO
        this.startHeartbeat(d?.heartbeat_interval);
        if (this.shouldResume && this.sessionId && this.seq !== null) {
          this.send({ op: 6, d: { token: this.token, session_id: this.sessionId, seq: this.seq } });
        } else {
          this.send({
            op: 2,
            d: {
              token: this.token,
              intents: this.intents,
              properties: { os: process.platform, browser: 'funzone-bot', device: 'funzone-bot' },
            },
          });
        }
        break;
      }
      case 1: {
        // HEARTBEAT demandé par Discord
        this.send({ op: 1, d: this.seq });
        break;
      }
      case 11: {
        // HEARTBEAT_ACK
        this.acked = true;
        break;
      }
      case 7: {
        // RECONNECT
        this.logger.info('[gateway] Reconnexion demandée par Discord.');
        this.reconnect(400 + Math.floor(Math.random() * 600));
        break;
      }
      case 9: {
        // INVALID_SESSION
        const resumable = Boolean(d);
        this.logger.warn(`[gateway] Session invalide (reprise ${resumable ? 'possible' : 'impossible'}).`);
        this.shouldResume = resumable;
        if (!resumable) {
          this.sessionId = null;
          this.seq = null;
          this.resumeGatewayUrl = null;
        }
        this.reconnect(1000 + Math.floor(Math.random() * 1500));
        break;
      }
      case 0: {
        // DISPATCH
        if (t === 'READY') {
          this.sessionId = d?.session_id || null;
          this.resumeGatewayUrl = d?.resume_gateway_url || null;
          this.shouldResume = true;
          this.reconnectAttempts = 0;
        }
        this.emit('dispatch', t, d);
        if (t === 'READY') this.emit('ready', d);
        break;
      }
      default:
        break;
    }
  }

  nextBackoff() {
    this.reconnectAttempts += 1;
    const base = Math.min(30000, 1000 * 2 ** Math.min(5, this.reconnectAttempts - 1));
    return Math.round(base * (0.75 + Math.random() * 0.5));
  }

  scheduleReconnect(delayMs = null) {
    if (this.stopped) return;
    clearTimeout(this.reconnectTimer);
    const wait = delayMs === null ? this.nextBackoff() : delayMs;
    this.reconnectTimer = setTimeout(() => this.connect(), Math.max(0, wait));
  }

  reconnect(delayMs = null) {
    if (this.stopped) return;
    this.stopHeartbeat();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        ws.close(4000, 'reconnect');
      } catch {
        // Ignoré.
      }
    }
    this.scheduleReconnect(delayMs);
  }

  handleClose(code, reason) {
    this.stopHeartbeat();
    if (this.stopped) return;

    if (Object.prototype.hasOwnProperty.call(FATAL_CLOSE_CODES, code)) {
      this.stopped = true;
      const err = new Error(FATAL_CLOSE_CODES[code]);
      err.code = 'GATEWAY_FATAL';
      err.closeCode = code;
      this.emit('fatal', err);
      return;
    }

    if (code === 4007 || code === 4009) {
      // Séquence invalide ou session expirée : repartir d'une nouvelle identification.
      this.sessionId = null;
      this.seq = null;
      this.resumeGatewayUrl = null;
      this.shouldResume = false;
    }

    this.emit('close', code, reason);
    const wait = this.nextBackoff();
    this.logger.warn(
      `[gateway] Connexion fermée (code ${code}${reason ? ` : ${reason}` : ''}). Reconnexion dans ${Math.round(wait / 100) / 10} s.`
    );
    this.scheduleReconnect(wait);
  }

  stop() {
    this.stopped = true;
    this.stopHeartbeat();
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        ws.close(1000, 'arrêt');
      } catch {
        // Ignoré.
      }
    }
  }
}

module.exports = { DiscordGateway, DEFAULT_GATEWAY_URL, FATAL_CLOSE_CODES };
