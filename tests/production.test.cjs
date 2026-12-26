'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const { startTestServer, ApiClient, DEMO_PASSWORD, queryDb } = require('./helpers/server.cjs');

const ROOT = path.resolve(__dirname, '..');
const ADMIN_PASSWORD = 'AdminFunzone2026!';

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `funzone-${prefix}-`));
}

/** Environnement enfant sans valeurs héritées du .env local pour les variables testées. */
function childEnv(extra) {
  return {
    ...process.env,
    NODE_ENV: 'test',
    COOKIE_SECURE: 'false',
    SEED_DEMO: 'false',
    ADMIN_EMAIL: '',
    ADMIN_PASSWORD: '',
    ADMIN_USERNAME: '',
    ADMIN_DISPLAY_NAME: '',
    BACKUP_DIR: '',
    BACKUP_KEEP: '',
    ...extra,
  };
}

test('Production : aucun compte de démo, admin créé depuis ADMIN_*, cookie de session Secure', async () => {
  const srv = await startTestServer({
    NODE_ENV: 'production',
    COOKIE_SECURE: 'true',
    SEED_DEMO: 'false',
    ADMIN_EMAIL: 'chef@exemple.test',
    ADMIN_PASSWORD,
    ADMIN_USERNAME: 'chef',
    ADMIN_DISPLAY_NAME: 'Chef FunZone',
  });
  try {
    const anon = new ApiClient(srv.baseUrl);
    const overview = await anon.get('/api/public/overview');
    assert.equal(overview.status, 200);
    assert.equal(overview.json.stats.players, 1, 'Seul le compte admin existe');
    assert.equal(overview.json.stats.gamesPlayed, 0, 'Aucun historique fictif');
    assert.equal(overview.json.stats.quizzes, 3, 'Le contenu de base est présent');
    assert.equal(overview.json.stats.challenges, 8);

    for (const identifier of ['nova@funzone.gg', 'admin@funzone.gg', 'nova']) {
      const res = await anon.post('/api/auth/login', { identifier, password: DEMO_PASSWORD });
      assert.equal(res.status, 401, `Le compte de démo ${identifier} ne doit plus exister`);
    }
    const rows = queryDb(srv.dbPath, 'SELECT username, email, role, is_demo FROM users');
    assert.deepEqual(rows.map((u) => ({ ...u })), [
      { username: 'chef', email: 'chef@exemple.test', role: 'admin', is_demo: 0 },
    ]);
    assert.equal(queryDb(srv.dbPath, 'SELECT COUNT(*) AS c FROM point_transactions')[0].c, 0);

    const admin = new ApiClient(srv.baseUrl);
    const login = await admin.post('/api/auth/login', { identifier: 'chef', password: ADMIN_PASSWORD });
    assert.equal(login.status, 200, login.text);
    assert.equal(login.json.user.role, 'admin');
    const setCookie = login.headers.getSetCookie().join('\n');
    assert.match(setCookie, /fz_session=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.match(setCookie, /;\s*Secure/i, 'COOKIE_SECURE=true ajoute Secure au cookie de session');
    assert.equal((await admin.get('/api/admin/stats')).status, 200);

    const logout = await admin.post('/api/auth/logout', {});
    assert.equal(logout.status, 200);
    assert.match(logout.headers.getSetCookie().join('\n'), /;\s*Secure/i, 'Le cookie est aussi effacé avec Secure');
  } finally {
    await srv.stop();
  }
});

test('Production : une base vide sans ADMIN_EMAIL/ADMIN_PASSWORD refuse de démarrer', () => {
  const tmp = tempDir('prod-vide');
  try {
    const dbPath = path.join(tmp, 'vide.db');
    const res = spawnSync(process.execPath, ['server/seed.js'], {
      cwd: ROOT,
      env: childEnv({ DB_PATH: dbPath }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr + res.stdout, /ADMIN_EMAIL/);
    assert.equal(queryDb(dbPath, 'SELECT COUNT(*) AS c FROM users')[0].c, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Production : SEED_DEMO=true est refusé avec NODE_ENV=production', () => {
  const tmp = tempDir('prod-demo');
  try {
    const dbPath = path.join(tmp, 'demo-interdit.db');
    const res = spawnSync(process.execPath, ['server/seed.js'], {
      cwd: ROOT,
      env: childEnv({ NODE_ENV: 'production', DB_PATH: dbPath, SEED_DEMO: 'true', ADMIN_EMAIL: 'chef@exemple.test', ADMIN_PASSWORD }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr + res.stdout, /SEED_DEMO=true est interdit/);
    assert.equal(queryDb(dbPath, 'SELECT COUNT(*) AS c FROM users')[0].c, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('retire-demo supprime comptes et historique de démo, conserve le contenu et crée l’admin', () => {
  const tmp = tempDir('retire-demo');
  try {
    const dbPath = path.join(tmp, 'demo.db');
    let res = spawnSync(process.execPath, ['server/seed.js', '--reset', '--demo'], {
      cwd: ROOT,
      env: childEnv({ DB_PATH: dbPath, SEED_DEMO: 'true' }),
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(queryDb(dbPath, 'SELECT COUNT(*) AS c FROM users')[0].c, 12);

    const adminEnv = childEnv({
      DB_PATH: dbPath,
      ADMIN_EMAIL: 'proprio@exemple.test',
      ADMIN_PASSWORD,
      ADMIN_USERNAME: 'proprio',
      ADMIN_DISPLAY_NAME: 'Propriétaire',
    });
    res = spawnSync(process.execPath, ['scripts/retire-demo.js'], { cwd: ROOT, env: adminEnv, encoding: 'utf8', timeout: 30000 });
    assert.equal(res.status, 0, res.stderr);

    const users = queryDb(dbPath, 'SELECT username, email, role, is_demo, password_hash FROM users');
    assert.equal(users.length, 1);
    assert.equal(users[0].username, 'proprio');
    assert.equal(users[0].email, 'proprio@exemple.test');
    assert.equal(users[0].role, 'admin');
    assert.equal(users[0].is_demo, 0);
    assert.ok(bcrypt.compareSync(ADMIN_PASSWORD, users[0].password_hash));

    for (const table of [
      'sessions', 'quiz_attempts', 'mini_game_plays', 'blind_plays', 'roulette_spins',
      'point_transactions', 'challenge_progress', 'rooms', 'room_players', 'room_invites', 'community_progress',
    ]) {
      assert.equal(queryDb(dbPath, `SELECT COUNT(*) AS c FROM ${table}`)[0].c, 0, `${table} doit être vidé`);
    }
    for (const [table, expected] of [
      ['quizzes', 3], ['questions', 18], ['mini_games', 5], ['riddles', 8],
      ['challenges', 8], ['blind_tracks', 5], ['roulette_slices', 8],
    ]) {
      assert.equal(queryDb(dbPath, `SELECT COUNT(*) AS c FROM ${table}`)[0].c, expected, `${table} doit être conservé`);
    }

    // Idempotent : une seconde exécution ne crée pas de doublon.
    res = spawnSync(process.execPath, ['scripts/retire-demo.js'], { cwd: ROOT, env: adminEnv, encoding: 'utf8', timeout: 20000 });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(queryDb(dbPath, 'SELECT COUNT(*) AS c FROM users')[0].c, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('create-admin génère un mot de passe sans réutiliser ADMIN_PASSWORD et préserve le nom affiché', () => {
  const tmp = tempDir('create-admin');
  try {
    const dbPath = path.join(tmp, 'admin.db');
    const env = childEnv({
      DB_PATH: dbPath,
      ADMIN_EMAIL: 'boss@exemple.test',
      ADMIN_PASSWORD, // présent dans l’environnement : ne doit pas être réutilisé sans --password
      ADMIN_USERNAME: 'boss',
      ADMIN_DISPLAY_NAME: 'Boss',
    });
    let res = spawnSync(
      process.execPath,
      ['scripts/create-admin.js', '--email', 'boss@exemple.test', '--display-name', 'MonNomPerso'],
      { cwd: ROOT, env, encoding: 'utf8', timeout: 20000 }
    );
    assert.equal(res.status, 0, res.stderr);
    const generated = /Mot de passe généré \(affiché une seule fois\) : (\S+)/.exec(res.stdout);
    assert.ok(generated, res.stdout);
    assert.notEqual(generated[1], ADMIN_PASSWORD, 'ADMIN_PASSWORD du .env n’est pas réutilisé');
    assert.ok(generated[1].length >= 20);
    let rows = queryDb(dbPath, 'SELECT username, email, display_name, role, is_demo, password_hash FROM users');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].username, 'boss');
    assert.equal(rows[0].display_name, 'MonNomPerso');
    assert.equal(rows[0].role, 'admin');
    assert.equal(rows[0].is_demo, 0);
    assert.ok(bcrypt.compareSync(generated[1], rows[0].password_hash));

    // Réinitialisation par e-mail sans --display-name : le nom affiché existant est conservé.
    const newPassword = 'NouveauMotDePasse2026!';
    res = spawnSync(process.execPath, ['scripts/create-admin.js', '--email', 'boss@exemple.test', '--password', newPassword], {
      cwd: ROOT,
      env: childEnv({ DB_PATH: dbPath, ADMIN_USERNAME: 'boss' }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(res.status, 0, res.stderr);
    rows = queryDb(dbPath, 'SELECT username, display_name, role, password_hash FROM users');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].display_name, 'MonNomPerso', 'Le nom affiché existant n’est pas écrasé');
    assert.ok(bcrypt.compareSync(newPassword, rows[0].password_hash));

    // E-mail fourni explicitement sur le compte retrouvé par le pseudo (ADMIN_USERNAME).
    res = spawnSync(process.execPath, ['scripts/create-admin.js', '--email', 'boss2@exemple.test', '--password', newPassword], {
      cwd: ROOT,
      env: childEnv({ DB_PATH: dbPath, ADMIN_USERNAME: 'boss' }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(res.status, 0, res.stderr);
    rows = queryDb(dbPath, 'SELECT username, email, display_name FROM users');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].email, 'boss2@exemple.test');
    assert.equal(rows[0].username, 'boss');
    assert.equal(rows[0].display_name, 'MonNomPerso');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Sauvegarde : base cohérente + audios, vérification d’intégrité et rétention BACKUP_KEEP', () => {
  const tmp = tempDir('backup');
  try {
    const dbPath = path.join(tmp, 'funzone.db');
    const backupDir = path.join(tmp, 'backups');
    const env = childEnv({ DB_PATH: dbPath, SEED_DEMO: 'true', BACKUP_DIR: backupDir, BACKUP_KEEP: '2' });
    let res = spawnSync(process.execPath, ['server/seed.js', '--reset', '--demo'], { cwd: ROOT, env, encoding: 'utf8', timeout: 30000 });
    assert.equal(res.status, 0, res.stderr);

    const stamps = [];
    for (let i = 0; i < 3; i += 1) {
      res = spawnSync(process.execPath, ['scripts/backup.js'], { cwd: ROOT, env, encoding: 'utf8', timeout: 30000 });
      assert.equal(res.status, 0, res.stderr);
      const before = new Set(fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : []);
      stamps.push(before);
      sleep(40);
    }

    const dirs = fs
      .readdirSync(backupDir)
      .filter((name) => /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(name))
      .sort();
    assert.equal(dirs.length, 2, 'BACKUP_KEEP=2 ne garde que les deux sauvegardes les plus récentes');
    assert.ok(stamps.every((set) => set.size <= 3));

    const latest = path.join(backupDir, dirs[dirs.length - 1]);
    const dbCopy = path.join(latest, 'funzone.db');
    assert.ok(fs.existsSync(dbCopy));
    const copy = new DatabaseSync(dbCopy, { readOnly: true });
    try {
      assert.equal(Object.values(copy.prepare('PRAGMA integrity_check').get())[0], 'ok');
      assert.equal(copy.prepare('SELECT COUNT(*) AS c FROM users').get().c, 12);
    } finally {
      copy.close();
    }
    const meta = JSON.parse(fs.readFileSync(path.join(latest, 'backup.json'), 'utf8'));
    assert.equal(meta.publicAudioFiles, 5);
    assert.ok(fs.existsSync(path.join(latest, 'public-audio', 'blindtest', 'clip-01.wav')));
    assert.ok(fs.existsSync(path.join(latest, 'uploads')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
