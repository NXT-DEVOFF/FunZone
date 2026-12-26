'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..', '..');
const DEMO_PASSWORD = 'Funzone2026!';
const TEST_PASSWORD = 'TestFunzone2026!';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(check, { timeout = 5000, interval = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await sleep(interval);
  }
  throw new Error(`Délai dépassé en attendant : ${label}${lastError ? ` (${lastError.message})` : ''}`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/**
 * Démarre une instance isolée de FUNZONE :
 * - port libre sur 127.0.0.1 ;
 * - base SQLite temporaire dans le dossier temporaire du système (jamais data/funzone.db) ;
 * - configuration Discord vidée pour ne pas dépendre d'un .env local.
 */
async function startTestServer(envOverrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'funzone-tests-'));
  const dbPath = path.join(tmpDir, 'funzone-test.db');
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const logs = [];

  const env = {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    DB_PATH: dbPath,
    NODE_ENV: 'test',
    COOKIE_SECURE: 'false',
    DISCORD_CLIENT_ID: '',
    DISCORD_CLIENT_SECRET: '',
    DISCORD_REDIRECT_URI: '',
    DISCORD_GUILD_ID: '',
    DISCORD_INVITE_URL: '',
    DISCORD_BOT_TOKEN: '',
    BOT_API_TOKEN: '',
    // Les tests utilisent les données de démo ; la production ne les crée jamais sans SEED_DEMO=true.
    SEED_DEMO: 'true',
    ADMIN_EMAIL: '',
    ADMIN_PASSWORD: '',
    ADMIN_USERNAME: '',
    ADMIN_DISPLAY_NAME: '',
    ...envOverrides,
  };

  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout.on('data', (chunk) => logs.push(String(chunk)));
  child.stderr.on('data', (chunk) => logs.push(String(chunk)));
  const getLogs = () => logs.join('');

  // Filet de sécurité si le processus de test se termine sans passer par stop().
  const cleanupOnExit = () => {
    if (child.exitCode === null) {
      try {
        child.kill();
      } catch {
        // Ignoré.
      }
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Nettoyage best-effort à la sortie.
    }
  };
  process.once('exit', cleanupOnExit);

  async function removeTmpDir() {
    // Sous Windows, la base peut rester verrouillée quelques instants après l'arrêt.
    for (let attempt = 0; attempt < 12; attempt += 1) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        return;
      } catch {
        await sleep(150);
      }
    }
  }

  try {
    const deadline = Date.now() + 30000;
    let ready = false;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`Le serveur de test s'est arrêté (code ${child.exitCode}).\n${getLogs()}`);
      }
      try {
        const res = await fetch(`${baseUrl}/api/health`);
        if (res.ok) {
          ready = true;
          break;
        }
      } catch {
        // Le serveur termine son initialisation.
      }
      await sleep(100);
    }
    if (!ready) throw new Error(`Le serveur de test n'a pas démarré sur ${baseUrl}.\n${getLogs()}`);
  } catch (err) {
    process.removeListener('exit', cleanupOnExit);
    if (child.exitCode === null) {
      try {
        child.kill();
      } catch {
        // Ignoré.
      }
    }
    await sleep(200);
    await removeTmpDir();
    throw err;
  }

  let stopped = false;
  async function stop() {
    if (stopped) return;
    stopped = true;
    process.removeListener('exit', cleanupOnExit);
    if (child.exitCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // Ignoré.
          }
          resolve();
        }, 4000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        try {
          child.kill();
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });
    }
    await removeTmpDir();
  }

  return { baseUrl, port, dbPath, tmpDir, stop, getLogs };
}

let userSeq = 0;
let clientSeq = 0;

/**
 * Petit client HTTP qui conserve les cookies de session, comme un navigateur.
 * Chaque client simule un joueur distinct avec sa propre adresse X-Forwarded-For
 * (le serveur fait confiance au proxy) : les limites par IP sur la connexion et
 * l'inscription ne bloquent pas la suite de tests, comme pour de vrais joueurs.
 */
class ApiClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
    clientSeq += 1;
    this.forwardedFor = `10.0.0.${(clientSeq % 250) + 1}`;
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  sessionCookie() {
    return `fz_session=${this.cookies.get('fz_session') || ''}`;
  }

  _storeCookies(res) {
    const lines = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const line of lines) {
      const [pair, ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const emptied = value === '' || attrs.some((a) => /^\s*max-age\s*=\s*0\s*$/i.test(a));
      if (emptied) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(method, route, { body, headers = {} } = {}) {
    const init = { method, headers: { 'X-Forwarded-For': this.forwardedFor, ...headers }, redirect: 'manual' };
    const cookie = this.cookieHeader();
    if (cookie) init.headers.Cookie = cookie;
    if (body !== undefined) {
      if (body instanceof FormData) {
        // Le navigateur (fetch) pose lui-même le Content-Type multipart avec la limite.
        init.body = body;
      } else if (body instanceof URLSearchParams) {
        init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
        init.body = body.toString();
      } else {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
    }
    const res = await fetch(this.baseUrl + route, init);
    this._storeCookies(res);
    const text = await res.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { status: res.status, headers: res.headers, text, json };
  }

  get(route, options) {
    return this.request('GET', route, options);
  }

  post(route, body, options = {}) {
    return this.request('POST', route, { ...options, body });
  }

  put(route, body, options = {}) {
    return this.request('PUT', route, { ...options, body });
  }

  patch(route, body, options = {}) {
    return this.request('PATCH', route, { ...options, body });
  }

  delete(route, options) {
    return this.request('DELETE', route, options);
  }

  /** Crée un compte joueur neuf et retourne l'utilisateur connecté. */
  async register(prefix = 'user', extra = {}) {
    userSeq += 1;
    const suffix = `${Date.now().toString(36).slice(-5)}${userSeq}`;
    const username = `qa_${prefix}_${suffix}`.slice(0, 20).toLowerCase();
    const res = await this.post('/api/auth/register', {
      username,
      email: `${username}@test.local`,
      password: TEST_PASSWORD,
      displayName: extra.displayName || `Test ${prefix}`,
    });
    if (res.status !== 201) {
      throw new Error(`Inscription de test impossible (${res.status}) : ${res.text}`);
    }
    return res.json.user;
  }
}

/** Lecture de la base temporaire (pour connaître les bonnes réponses du seed). */
function queryDb(dbPath, sql, ...params) {
  const db = new DatabaseSync(dbPath);
  try {
    return db.prepare(sql).all(...params);
  } finally {
    db.close();
  }
}

/** Écriture de préparation dans la base temporaire (ex. simuler un compte lié à Discord). */
function execDb(dbPath, sql, ...params) {
  const db = new DatabaseSync(dbPath);
  try {
    return db.prepare(sql).run(...params);
  } finally {
    db.close();
  }
}

module.exports = {
  DEMO_PASSWORD,
  TEST_PASSWORD,
  waitUntil,
  startTestServer,
  ApiClient,
  queryDb,
  execDb,
};
