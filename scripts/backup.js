/**
 * Sauvegarde FUNZONE : copie cohérente de la base SQLite (API backup en ligne),
 * vérification d'intégrité, puis copie des audios envoyés (data/uploads) et des
 * audios publics (public/audio). Les sauvegardes sont rangées par horodatage
 * dans BACKUP_DIR et seules les BACKUP_KEEP plus récentes sont conservées.
 *
 * Usage : npm run backup   (planifiable : tâche Windows, cron ou systemd timer)
 */
require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DatabaseSync, backup } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const DB_PATH = process.env.DB_PATH ? path.resolve(ROOT, process.env.DB_PATH) : path.join(DATA_DIR, 'funzone.db');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_AUDIO_DIR = path.join(ROOT, 'public', 'audio');
const BACKUP_ROOT = process.env.BACKUP_DIR ? path.resolve(ROOT, process.env.BACKUP_DIR) : path.join(ROOT, 'backups');
const KEEP = Math.max(1, parseInt(process.env.BACKUP_KEEP, 10) || 14);
const STAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

function timestamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-');
}

function countFiles(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += countFiles(full);
    else total += 1;
  }
  return total;
}

function copyDirIfExists(src, dest) {
  if (!fs.existsSync(src)) return 0;
  fs.cpSync(src, dest, { recursive: true });
  return countFiles(dest);
}

async function backupDatabase(destPath) {
  if (!fs.existsSync(DB_PATH)) throw new Error(`Base introuvable : ${DB_PATH}`);
  const source = new DatabaseSync(DB_PATH, { readOnly: true });
  try {
    await backup(source, destPath);
  } finally {
    source.close();
  }
  const copy = new DatabaseSync(destPath, { readOnly: true });
  try {
    const row = copy.prepare('PRAGMA integrity_check').get();
    const verdict = row ? Object.values(row)[0] : null;
    if (verdict !== 'ok') throw new Error(`Vérification d’intégrité échouée : ${verdict}`);
  } finally {
    copy.close();
  }
}

function pruneBackups() {
  const dirs = fs
    .readdirSync(BACKUP_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && STAMP_RE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const removed = [];
  while (dirs.length > KEEP) {
    const name = dirs.shift();
    fs.rmSync(path.join(BACKUP_ROOT, name), { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}

async function run() {
  fs.mkdirSync(BACKUP_ROOT, { recursive: true });
  const stamp = timestamp();
  const target = path.join(BACKUP_ROOT, stamp);
  fs.mkdirSync(target, { recursive: false });

  try {
    const dbCopy = path.join(target, 'funzone.db');
    await backupDatabase(dbCopy);
    const uploadsFiles = copyDirIfExists(UPLOADS_DIR, path.join(target, 'uploads'));
    const publicAudioFiles = copyDirIfExists(PUBLIC_AUDIO_DIR, path.join(target, 'public-audio'));
    const meta = {
      createdAt: new Date().toISOString(),
      hostname: os.hostname(),
      databaseSizeBytes: fs.statSync(dbCopy).size,
      uploadsFiles,
      publicAudioFiles,
    };
    fs.writeFileSync(path.join(target, 'backup.json'), JSON.stringify(meta, null, 2));
    const removed = pruneBackups();
    console.log(
      `[${meta.createdAt}] Sauvegarde OK : ${path.relative(ROOT, target)} ` +
        `(base ${Math.round(meta.databaseSizeBytes / 1024)} Ko, ${uploadsFiles} fichier(s) uploadé(s), ` +
        `${publicAudioFiles} fichier(s) audio public(s), ${removed.length} ancienne(s) sauvegarde(s) supprimée(s), ${KEEP} conservée(s)).`
    );
  } catch (err) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch {
      // Nettoyage best-effort de la sauvegarde incomplète.
    }
    throw err;
  }
}

run().catch((err) => {
  console.error(`[${new Date().toISOString()}] Sauvegarde ÉCHOUÉE : ${err.message}`);
  process.exit(1);
});
