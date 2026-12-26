const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const { db, DATA_DIR, nowIso, parseJson, getSetting, setSetting, dateKey, startOfWeek, startOfMonth, transaction } = require('../db');
const { serializeUser, rouletteDailyLimit, lastNDates } = require('../game');
const { cleanString, env, discordEnv, discordEnvOverrides, getDiscordConfig, getBotToken, getDiscordBotToken, discordApiBase } = require('../auth');
const { SHOP_CATEGORIES, SHOP_RARITIES, FRAME_STYLES, FRAME_VALUES, serializeShopItem } = require('../shop');

const router = express.Router();

const EVENTS = [
  'quiz_complete', 'quiz_correct', 'mini_game_played', 'rps_win', 'riddle_solved', 'memory_complete',
  'reflex_play', 'ttt_win', 'blind_correct', 'blind_complete', 'roulette_spin', 'roulette_reward', 'team_game',
];

const UPLOAD_AUDIO_DIR = path.join(DATA_DIR, 'uploads', 'audio');
fs.mkdirSync(UPLOAD_AUDIO_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_AUDIO_DIR),
  filename: (req, file, cb) => {
    const ext = (path.extname(file.originalname || '') || '.mp3').toLowerCase().replace(/[^.a-z0-9]/g, '');
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const okExt = ['.mp3', '.wav', '.ogg', '.m4a', '.webm', '.flac', '.aac'].includes(ext);
    const okMime = /^audio\//i.test(file.mimetype || '') || file.mimetype === 'application/octet-stream';
    if (!okExt && !okMime) return cb(new Error('Format audio non supporté. Utilise MP3, WAV, OGG ou M4A.'));
    return cb(null, true);
  },
});

// Import en masse de questions : fichier lu en mémoire (1 Mo max), jamais écrit sur disque.
const IMPORT_MAX_QUESTIONS = 500;
const IMPORT_MAX_BYTES = 1024 * 1024;
const uploadImport = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMPORT_MAX_BYTES, files: 1 },
});

function importFileUpload(req, res, next) {
  uploadImport.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Fichier trop volumineux (1 Mo maximum).' });
      return res.status(400).json({ error: 'Envoi de fichier invalide : un seul fichier CSV ou JSON est accepté.' });
    }
    return res.status(400).json({ error: err.message || 'Fichier invalide.' });
  });
}

function has(body, key) {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function strictInt(value, min, max) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function asBool(value) {
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'on' ? 1 : 0;
}

function audioFileCleanup(req) {
  if (req.file?.path && fs.existsSync(req.file.path)) {
    try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
  }
}

function removeUploadedAudio(url) {
  if (!url || !String(url).startsWith('/uploads/audio/')) return;
  const base = path.basename(String(url));
  const full = path.join(UPLOAD_AUDIO_DIR, base);
  if (fs.existsSync(full)) {
    try { fs.unlinkSync(full); } catch { /* ignore */ }
  }
}

/* ================================ Statistiques ================================ */

router.get('/stats', (req, res) => {
  const today = `${dateKey()}T00:00:00.000Z`;
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();

  const count = (sql, ...params) => db.prepare(sql).get(...params).c;
  const totals = {
    users: count('SELECT COUNT(*) AS c FROM users'),
    activeToday: count('SELECT COUNT(*) AS c FROM users WHERE last_seen_at >= ?', today),
    newUsers7d: count('SELECT COUNT(*) AS c FROM users WHERE created_at >= ?', sevenDaysAgo),
    quizzes: count('SELECT COUNT(*) AS c FROM quizzes'),
    questions: count('SELECT COUNT(*) AS c FROM questions'),
    quizAttempts: count('SELECT COUNT(*) AS c FROM quiz_attempts'),
    miniGames: count('SELECT COUNT(*) AS c FROM mini_games'),
    miniPlays: count('SELECT COUNT(*) AS c FROM mini_game_plays'),
    blindPlays: count('SELECT COUNT(*) AS c FROM blind_plays'),
    rouletteSpins: count('SELECT COUNT(*) AS c FROM roulette_spins'),
    teamGames: count("SELECT COUNT(*) AS c FROM rooms WHERE status = 'finished'"),
    challenges: count('SELECT COUNT(*) AS c FROM challenges WHERE active = 1'),
    claims: count('SELECT COUNT(*) AS c FROM challenge_progress WHERE claimed = 1'),
    pointsDistributed: db.prepare('SELECT COALESCE(SUM(points), 0) AS s FROM point_transactions WHERE points > 0').get().s,
    xpDistributed: db.prepare('SELECT COALESCE(SUM(xp), 0) AS s FROM point_transactions WHERE xp > 0').get().s,
    activeUsers7d: count('SELECT COUNT(DISTINCT user_id) AS c FROM point_transactions WHERE created_at >= ?', sevenDaysAgo),
  };
  const quizTotals = db.prepare('SELECT COALESCE(SUM(correct_count), 0) AS correct, COALESCE(SUM(total_count), 0) AS total FROM quiz_attempts').get();
  totals.quizAccuracy = quizTotals.total > 0 ? Math.round((quizTotals.correct / quizTotals.total) * 100) : 0;
  totals.gamesPlayed = totals.quizAttempts + totals.miniPlays + totals.blindPlays + totals.rouletteSpins + totals.teamGames;

  const dates = lastNDates(7);
  const labels = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const activityRows = db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS actions, COALESCE(SUM(xp), 0) AS xp, COALESCE(SUM(points), 0) AS points
       FROM point_transactions WHERE created_at >= ? GROUP BY day`
    )
    .all(`${dates[0]}T00:00:00.000Z`);
  const activityMap = Object.fromEntries(activityRows.map((r) => [r.day, r]));
  const activityByDay = dates.map((d) => ({
    date: d,
    label: labels[new Date(`${d}T12:00:00.000Z`).getUTCDay()],
    actions: activityMap[d]?.actions || 0,
    xp: activityMap[d]?.xp || 0,
    points: activityMap[d]?.points || 0,
  }));

  const gamePopularity = [
    { key: 'quiz', label: 'Quiz', count: totals.quizAttempts },
    { key: 'blindtest', label: 'Blind Test', count: totals.blindPlays },
    { key: 'roulette', label: 'Roulette', count: totals.rouletteSpins },
    { key: 'team', label: 'Jeux en équipe', count: totals.teamGames },
    ...db
      .prepare(
        `SELECT g.slug, g.name, (SELECT COUNT(*) FROM mini_game_plays p WHERE p.game_slug = g.slug) AS count
         FROM mini_games g ORDER BY count DESC`
      )
      .all()
      .map((g) => ({ key: g.slug, label: g.name, count: g.count })),
  ].sort((a, b) => b.count - a.count);

  const recentActivity = db
    .prepare(
      `SELECT t.id, t.points, t.xp, t.reason, t.category, t.created_at, u.display_name, u.username, u.id AS user_id
       FROM point_transactions t JOIN users u ON u.id = t.user_id
       ORDER BY t.created_at DESC, t.id DESC LIMIT 12`
    )
    .all()
    .map((t) => ({
      id: t.id,
      points: t.points,
      xp: t.xp,
      reason: t.reason,
      category: t.category,
      createdAt: t.created_at,
      user: { id: t.user_id, displayName: t.display_name, username: t.username },
    }));

  const recentUsers = db
    .prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 6')
    .all()
    .map((u) => serializeUser(u, { includeEmail: true }));

  const topPlayers = db
    .prepare('SELECT * FROM users WHERE banned = 0 ORDER BY xp DESC, points DESC, id ASC LIMIT 5')
    .all()
    .map((u, i) => ({ ...serializeUser(u), rank: i + 1 }));

  res.json({
    totals,
    activityByDay,
    gamePopularity,
    recentActivity,
    recentUsers,
    topPlayers,
    periods: { daily: dateKey(), weekly: startOfWeek().toISOString(), monthly: startOfMonth().toISOString() },
  });
});

/* ================================== Quiz ================================== */

router.get('/quizzes', (req, res) => {
  const rows = db
    .prepare(
      `SELECT q.*,
              (SELECT COUNT(*) FROM questions qq WHERE qq.quiz_id = q.id) AS question_count,
              (SELECT COUNT(*) FROM questions qq WHERE qq.quiz_id = q.id AND qq.active = 1) AS active_count,
              (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS attempts
       FROM quizzes q ORDER BY q.id ASC`
    )
    .all();
  res.json({
    quizzes: rows.map((q) => ({
      id: q.id,
      title: q.title,
      description: q.description,
      difficulty: q.difficulty,
      icon: q.icon,
      timePerQuestion: q.time_per_question,
      pointsPerCorrect: q.points_per_correct,
      xpPerCorrect: q.xp_per_correct,
      active: Boolean(q.active),
      questionCount: q.question_count,
      activeCount: q.active_count,
      attempts: q.attempts,
      createdAt: q.created_at,
    })),
  });
});

function validateQuizPayload(body, existing = null) {
  const merged = existing
    ? {
        title: existing.title,
        description: existing.description,
        difficulty: existing.difficulty,
        icon: existing.icon,
        timePerQuestion: existing.time_per_question,
        pointsPerCorrect: existing.points_per_correct,
        xpPerCorrect: existing.xp_per_correct,
        active: existing.active,
      }
    : { title: '', description: '', difficulty: 'easy', icon: 'gamepad', timePerQuestion: 20, pointsPerCorrect: 10, xpPerCorrect: 20, active: 1 };

  if (has(body, 'title')) merged.title = cleanString(body.title, 100);
  if (has(body, 'description')) merged.description = cleanString(body.description, 400);
  if (has(body, 'difficulty')) merged.difficulty = ['easy', 'medium', 'hard'].includes(body.difficulty) ? body.difficulty : '__bad__';
  if (has(body, 'icon')) merged.icon = cleanString(body.icon, 30) || 'gamepad';
  if (has(body, 'timePerQuestion')) merged.timePerQuestion = strictInt(body.timePerQuestion, 5, 120);
  if (has(body, 'pointsPerCorrect')) merged.pointsPerCorrect = strictInt(body.pointsPerCorrect, 1, 500);
  if (has(body, 'xpPerCorrect')) merged.xpPerCorrect = strictInt(body.xpPerCorrect, 1, 2000);
  if (has(body, 'active')) merged.active = asBool(body.active);

  if (merged.title.length < 3 || merged.title.length > 80) return { error: 'Le titre du quiz doit contenir 3 à 80 caractères.' };
  if (merged.description.length > 300) return { error: 'La description ne doit pas dépasser 300 caractères.' };
  if (!['easy', 'medium', 'hard'].includes(merged.difficulty)) return { error: 'Difficulté invalide.' };
  if (merged.timePerQuestion === null) return { error: 'Temps par question invalide (5 à 120 secondes).' };
  if (merged.pointsPerCorrect === null) return { error: 'Points par bonne réponse invalides (1 à 500).' };
  if (merged.xpPerCorrect === null) return { error: 'XP par bonne réponse invalides (1 à 2000).' };
  return { data: merged };
}

router.post('/quizzes', (req, res) => {
  const { data, error } = validateQuizPayload(req.body || {});
  if (error) return res.status(400).json({ error });
  const result = db
    .prepare(
      `INSERT INTO quizzes (title, description, difficulty, icon, time_per_question, points_per_correct, xp_per_correct, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(data.title, data.description, data.difficulty, data.icon, data.timePerQuestion, data.pointsPerCorrect, data.xpPerCorrect, data.active, nowIso());
  res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Quiz créé.' });
});

router.patch('/quizzes/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Quiz introuvable.' });
  const { data, error } = validateQuizPayload(req.body || {}, existing);
  if (error) return res.status(400).json({ error });
  db.prepare(
    `UPDATE quizzes SET title = ?, description = ?, difficulty = ?, icon = ?, time_per_question = ?, points_per_correct = ?, xp_per_correct = ?, active = ?
     WHERE id = ?`
  ).run(data.title, data.description, data.difficulty, data.icon, data.timePerQuestion, data.pointsPerCorrect, data.xpPerCorrect, data.active, id);
  res.json({ ok: true, message: 'Quiz mis à jour.' });
});

router.delete('/quizzes/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Quiz introuvable.' });
  const attempts = db.prepare('SELECT COUNT(*) AS c FROM quiz_attempts WHERE quiz_id = ?').get(id).c;
  if (attempts > 0) return res.status(409).json({ error: 'Ce quiz a déjà été joué : désactive-le au lieu de le supprimer pour garder l’historique.' });
  db.prepare('DELETE FROM quizzes WHERE id = ?').run(id);
  res.json({ ok: true, message: 'Quiz supprimé.' });
});

/* ================================ Questions ================================ */

function serializeQuestion(q) {
  return {
    id: q.id,
    quizId: q.quiz_id,
    quizTitle: q.quiz_title || undefined,
    prompt: q.prompt,
    options: parseJson(q.options, []),
    correctIndex: q.correct_index,
    explanation: q.explanation,
    difficulty: q.difficulty,
    active: Boolean(q.active),
    createdAt: q.created_at,
  };
}

router.get('/questions', (req, res) => {
  const quizId = parseInt(req.query.quizId, 10);
  const rows = Number.isFinite(quizId)
    ? db.prepare('SELECT q.*, z.title AS quiz_title FROM questions q JOIN quizzes z ON z.id = q.quiz_id WHERE q.quiz_id = ? ORDER BY q.id ASC').all(quizId)
    : db.prepare('SELECT q.*, z.title AS quiz_title FROM questions q JOIN quizzes z ON z.id = q.quiz_id ORDER BY q.quiz_id ASC, q.id ASC').all();
  res.json({ questions: rows.map(serializeQuestion) });
});

function validateQuestionPayload(body, existing = null) {
  const merged = existing
    ? {
        quizId: existing.quiz_id,
        prompt: existing.prompt,
        options: parseJson(existing.options, []),
        correctIndex: existing.correct_index,
        explanation: existing.explanation,
        difficulty: existing.difficulty,
        active: existing.active,
      }
    : { quizId: null, prompt: '', options: ['', '', '', ''], correctIndex: 0, explanation: '', difficulty: 'easy', active: 1 };

  if (has(body, 'quizId')) merged.quizId = strictInt(body.quizId, 1, 10 ** 9);
  if (has(body, 'prompt')) merged.prompt = cleanString(body.prompt, 500);
  if (has(body, 'options')) {
    if (!Array.isArray(body.options) || body.options.length !== 4) return { error: 'Il faut exactement 4 propositions.' };
    merged.options = body.options.map((o) => cleanString(o, 160));
  }
  if (has(body, 'correctIndex')) merged.correctIndex = strictInt(body.correctIndex, 0, 3);
  if (has(body, 'explanation')) merged.explanation = cleanString(body.explanation, 500);
  if (has(body, 'difficulty')) merged.difficulty = ['easy', 'medium', 'hard'].includes(body.difficulty) ? body.difficulty : '__bad__';
  if (has(body, 'active')) merged.active = asBool(body.active);

  if (!merged.quizId || !db.prepare('SELECT id FROM quizzes WHERE id = ?').get(merged.quizId)) return { error: 'Choisis un quiz valide.' };
  if (merged.prompt.length < 5 || merged.prompt.length > 400) return { error: 'La question doit contenir 5 à 400 caractères.' };
  if (!Array.isArray(merged.options) || merged.options.length !== 4 || merged.options.some((o) => !o || o.length > 120)) {
    return { error: 'Les 4 propositions doivent être remplies (120 caractères maximum chacune).' };
  }
  if (merged.correctIndex === null) return { error: 'Indique la bonne réponse.' };
  if (!['easy', 'medium', 'hard'].includes(merged.difficulty)) return { error: 'Difficulté invalide.' };
  if (merged.explanation.length > 400) return { error: 'L’explication ne doit pas dépasser 400 caractères.' };
  return { data: merged };
}

router.post('/questions', (req, res) => {
  const { data, error } = validateQuestionPayload(req.body || {});
  if (error) return res.status(400).json({ error });
  const result = db
    .prepare(
      `INSERT INTO questions (quiz_id, prompt, options, correct_index, explanation, difficulty, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(data.quizId, data.prompt, JSON.stringify(data.options), data.correctIndex, data.explanation, data.difficulty, data.active, nowIso());
  res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Question ajoutée.' });
});

router.patch('/questions/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM questions WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Question introuvable.' });
  const { data, error } = validateQuestionPayload(req.body || {}, existing);
  if (error) return res.status(400).json({ error });
  db.prepare(
    `UPDATE questions SET quiz_id = ?, prompt = ?, options = ?, correct_index = ?, explanation = ?, difficulty = ?, active = ? WHERE id = ?`
  ).run(data.quizId, data.prompt, JSON.stringify(data.options), data.correctIndex, data.explanation, data.difficulty, data.active, id);
  res.json({ ok: true, message: 'Question mise à jour.' });
});

router.delete('/questions/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT id FROM questions WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Question introuvable.' });
  db.prepare('DELETE FROM questions WHERE id = ?').run(id);
  res.json({ ok: true, message: 'Question supprimée.' });
});

/* ------------------------ Import en masse (CSV / JSON) ------------------------ */

function stripAccents(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function importKey(value) {
  return stripAccents(String(value || '').trim().toLowerCase()).replace(/[\s-]+/g, '_');
}

const CSV_COLUMN_ALIASES = {
  prompt: ['question', 'prompt', 'intitule', 'enonce', 'question_texte', 'texte'],
  option1: ['option_a', 'optiona', 'option1', 'option_1', 'a', 'choix_a', 'choixa', 'choix1', 'choix_1', 'proposition_a', 'propositiona', 'proposition1', 'proposition_1'],
  option2: ['option_b', 'optionb', 'option2', 'option_2', 'b', 'choix_b', 'choixb', 'choix2', 'choix_2', 'proposition_b', 'propositionb', 'proposition2', 'proposition_2'],
  option3: ['option_c', 'optionc', 'option3', 'option_3', 'c', 'choix_c', 'choixc', 'choix3', 'choix_3', 'proposition_c', 'propositionc', 'proposition3', 'proposition_3'],
  option4: ['option_d', 'optiond', 'option4', 'option_4', 'd', 'choix_d', 'choixd', 'choix4', 'choix_4', 'proposition_d', 'propositiond', 'proposition4', 'proposition_4'],
  correct: ['correct', 'correct_index', 'correctindex', 'bonne_reponse', 'reponse_correcte', 'index'],
  explanation: ['explanation', 'explication'],
  difficulty: ['difficulty', 'difficulte', 'niveau'],
  active: ['active', 'actif', 'visible'],
};
const CSV_HEADER_BY_ALIAS = new Map();
for (const [canonical, aliases] of Object.entries(CSV_COLUMN_ALIASES)) {
  for (const alias of aliases) CSV_HEADER_BY_ALIAS.set(alias, canonical);
}
const CSV_REQUIRED_COLUMNS = ['prompt', 'option1', 'option2', 'option3', 'option4', 'correct'];
const CSV_COLUMN_LABELS = {
  prompt: 'question', option1: 'option_a', option2: 'option_b', option3: 'option_c', option4: 'option_d', correct: 'correct',
};

function detectCsvDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && Object.hasOwn(counts, ch)) counts[ch] += 1;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? best[0] : ',';
}

// Analyseur CSV type RFC 4180 : guillemets, guillemets doublés, retours à la ligne dans un champ.
function parseCsvRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
        if (ch === '\n') line += 1;
      }
    } else if (ch === '"') {
      if (field.length === 0) inQuotes = true;
      else field += ch;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      rows.push({ cells: row, line: rowLine });
      row = [];
      line += 1;
      rowLine = line;
    } else {
      field += ch;
    }
  }
  if (inQuotes) return { error: 'Fichier CSV invalide : un guillemet n’est pas fermé.' };
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push({ cells: row, line: rowLine });
  }
  return { rows };
}

function parseImportDifficulty(raw, fallback) {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'string') return null;
  const value = importKey(raw);
  if (!value) return fallback;
  if (['easy', 'facile'].includes(value)) return 'easy';
  if (['medium', 'moyen', 'intermediaire', 'normal'].includes(value)) return 'medium';
  if (['hard', 'difficile'].includes(value)) return 'hard';
  return null;
}

function parseImportActive(raw) {
  if (raw === undefined || raw === null) return { value: 1 };
  if (typeof raw === 'boolean') return { value: raw ? 1 : 0 };
  if (typeof raw === 'number') {
    if (raw === 1) return { value: 1 };
    if (raw === 0) return { value: 0 };
    return { error: 'Valeur « active » invalide : utilise true ou false.' };
  }
  if (typeof raw !== 'string') return { error: 'Valeur « active » invalide : utilise true ou false.' };
  const value = importKey(raw);
  if (!value) return { value: 1 };
  if (['true', '1', 'oui', 'yes', 'o', 'vrai', 'actif', 'active'].includes(value)) return { value: 1 };
  if (['false', '0', 'non', 'no', 'n', 'faux', 'inactif', 'inactive'].includes(value)) return { value: 0 };
  return { error: 'Valeur « active » invalide : utilise true ou false.' };
}

function resolveImportCorrectIndex(raw, options) {
  const missing = 'Indique la bonne réponse (A, B, C, D, 0 à 3 ou texte d’une proposition).';
  if (raw === undefined || raw === null) return { error: missing };
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 0 || raw > 3) {
      return { error: 'Bonne réponse invalide : utilise A, B, C ou D, un numéro de 0 à 3 ou le texte exact d’une proposition.' };
    }
    return { index: raw };
  }
  if (typeof raw !== 'string') {
    return { error: 'La bonne réponse doit être une lettre (A à D), un numéro (0 à 3) ou un texte.' };
  }
  const value = raw.trim();
  if (!value) return { error: missing };
  if (/^[a-d]$/i.test(value)) return { index: value.toUpperCase().charCodeAt(0) - 65 };
  if (/^[0-3]$/.test(value)) return { index: Number(value) };
  const index = options.findIndex((option) => option && option.toLowerCase() === value.toLowerCase());
  if (index !== -1) return { index };
  return { error: 'Bonne réponse invalide : utilise A, B, C ou D, un numéro de 0 à 3 ou le texte exact d’une proposition.' };
}

function validateImportItem({ prompt, options, correctRaw, explanation, difficultyRaw, activeRaw }, quiz) {
  const errors = [];
  // Types stricts : un objet ou un tableau JSON ne doit jamais devenir « [object Object] ».
  if (typeof prompt !== 'string') errors.push('La question doit être un texte (5 à 400 caractères).');
  if (explanation !== undefined && explanation !== null && typeof explanation !== 'string') {
    errors.push('L’explication doit être un texte.');
  }

  let optionList = null;
  if (!Array.isArray(options)) {
    errors.push(options === undefined ? 'Il faut exactement 4 propositions.' : 'Les propositions doivent être une liste de 4 textes.');
  } else if (options.length !== 4) {
    errors.push('Il faut exactement 4 propositions.');
  } else if (options.some((option) => typeof option !== 'string')) {
    errors.push('Chaque proposition doit être un texte.');
  } else {
    optionList = options.map((option) => cleanString(option, 160));
  }

  const correct = resolveImportCorrectIndex(correctRaw, optionList || []);
  if (correct.error) errors.push(correct.error);
  const difficulty = parseImportDifficulty(difficultyRaw, quiz.difficulty);
  if (difficulty === null) errors.push('Difficulté invalide : utilise easy, medium ou hard.');
  const active = parseImportActive(activeRaw);
  if (active.error) errors.push(active.error);
  if (errors.length) return { errors };

  const { data, error } = validateQuestionPayload({
    quizId: quiz.id,
    prompt: cleanString(prompt, 500),
    options: optionList,
    correctIndex: correct.index,
    explanation: cleanString(explanation ?? '', 500),
    difficulty,
    active: active.value,
  });
  if (error) return { errors: [error] };
  return { data };
}

function normalizePromptForDuplicate(prompt) {
  return stripAccents(String(prompt || '').trim().toLowerCase()).replace(/\s+/g, ' ');
}

function finalizeImport(entries, base) {
  const existing = new Set(
    db.prepare('SELECT prompt FROM questions WHERE quiz_id = ?').all(base.quizId).map((row) => normalizePromptForDuplicate(row.prompt))
  );
  const seen = new Map();
  const errors = [];
  const questions = [];
  const payload = [];

  for (const entry of entries) {
    if (entry.errors?.length) {
      for (const message of entry.errors) errors.push({ row: entry.row, message });
      continue;
    }
    const data = entry.data;
    const key = normalizePromptForDuplicate(data.prompt);
    if (existing.has(key)) {
      errors.push({ row: entry.row, message: 'Cette question existe déjà dans ce quiz.' });
      continue;
    }
    if (seen.has(key)) {
      errors.push({ row: entry.row, message: `Doublon dans le fichier : même question qu’à la position ${seen.get(key)}.` });
      continue;
    }
    seen.set(key, entry.row);
    questions.push({
      row: entry.row,
      prompt: data.prompt,
      options: data.options,
      correctIndex: data.correctIndex,
      explanation: data.explanation,
      difficulty: data.difficulty,
      active: Boolean(data.active),
    });
    payload.push(data);
  }

  return {
    ...base,
    total: entries.length,
    validCount: questions.length,
    errorCount: errors.length,
    valid: errors.length === 0 && questions.length > 0,
    errors,
    questions,
    payload,
  };
}

function analyzeCsvQuestions(text, quiz, base) {
  const delimiter = detectCsvDelimiter(text);
  const parsed = parseCsvRows(text, delimiter);
  if (parsed.error) return { error: parsed.error };
  const rows = parsed.rows.filter((row) => row.cells.some((cell) => String(cell).trim() !== ''));
  if (rows.length < 2) return { error: 'Le fichier CSV ne contient aucune question : ajoute une ligne d’en-tête puis au moins une ligne de question.' };

  const headerRow = rows[0];
  const columnIndex = {};
  const duplicateColumns = [];
  headerRow.cells.forEach((cell, index) => {
    const canonical = CSV_HEADER_BY_ALIAS.get(importKey(cell));
    if (!canonical) return;
    if (Object.hasOwn(columnIndex, canonical)) duplicateColumns.push(String(cell).trim());
    else columnIndex[canonical] = index;
  });
  if (duplicateColumns.length) return { error: `Colonne en double dans l’en-tête : ${duplicateColumns.join(', ')}.` };
  const missing = CSV_REQUIRED_COLUMNS.filter((key) => !Object.hasOwn(columnIndex, key));
  if (missing.length) {
    return {
      error: `Colonnes obligatoires manquantes : ${missing.map((key) => CSV_COLUMN_LABELS[key]).join(', ')}. Entête attendu : question,option_a,option_b,option_c,option_d,correct,explanation,difficulty,active.`,
    };
  }

  const dataRows = rows.slice(1);
  if (dataRows.length > IMPORT_MAX_QUESTIONS) {
    return { error: `Trop de questions : ${IMPORT_MAX_QUESTIONS} maximum par import (le fichier en contient ${dataRows.length}).` };
  }

  const entries = dataRows.map((row) => {
    const errors = [];
    if (row.cells.slice(headerRow.cells.length).some((cell) => String(cell).trim() !== '')) {
      errors.push('La ligne contient plus de colonnes que l’en-tête.');
    }
    const valueAt = (key) => {
      if (!Object.hasOwn(columnIndex, key)) return undefined;
      return row.cells[columnIndex[key]] ?? '';
    };
    const result = validateImportItem({
      prompt: valueAt('prompt'),
      options: [valueAt('option1'), valueAt('option2'), valueAt('option3'), valueAt('option4')],
      correctRaw: valueAt('correct'),
      explanation: valueAt('explanation'),
      difficultyRaw: valueAt('difficulty'),
      activeRaw: Object.hasOwn(columnIndex, 'active') ? valueAt('active') : undefined,
    }, quiz);
    const allErrors = [...errors, ...(result.errors || [])];
    if (allErrors.length) return { row: row.line, errors: allErrors };
    return { row: row.line, data: result.data };
  });
  return finalizeImport(entries, base);
}

function analyzeJsonQuestions(text, quiz, base) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: 'Fichier JSON invalide : vérifie les virgules, les guillemets et les crochets.' };
  }
  let items;
  if (Array.isArray(parsed)) items = parsed;
  else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.questions)) items = parsed.questions;
  else return { error: 'Le fichier JSON doit contenir un tableau de questions ou un objet { "questions": [...] }.' };
  if (!items.length) return { error: 'Le fichier JSON ne contient aucune question.' };
  if (items.length > IMPORT_MAX_QUESTIONS) {
    return { error: `Trop de questions : ${IMPORT_MAX_QUESTIONS} maximum par import (le fichier en contient ${items.length}).` };
  }

  const entries = items.map((item, index) => {
    const row = index + 1;
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { row, errors: ['Chaque question doit être un objet JSON.'] };
    const fields = {};
    for (const [key, value] of Object.entries(item)) fields[importKey(key)] = value;
    const pick = (...keys) => {
      for (const key of keys) if (Object.prototype.hasOwnProperty.call(fields, key)) return fields[key];
      return undefined;
    };
    const prompt = pick('prompt', 'question', 'intitule', 'enonce', 'question_texte', 'texte');
    let options = pick('options', 'choices', 'choix', 'propositions', 'reponses');
    if (options === undefined) {
      const optionA = pick('option_a', 'optiona', 'option1', 'option_1', 'a', 'choix_a', 'choixa', 'choix1', 'choix_1', 'proposition_a', 'proposition1');
      const optionB = pick('option_b', 'optionb', 'option2', 'option_2', 'b', 'choix_b', 'choixb', 'choix2', 'choix_2', 'proposition_b', 'proposition2');
      const optionC = pick('option_c', 'optionc', 'option3', 'option_3', 'c', 'choix_c', 'choixc', 'choix3', 'choix_3', 'proposition_c', 'proposition3');
      const optionD = pick('option_d', 'optiond', 'option4', 'option_4', 'd', 'choix_d', 'choixd', 'choix4', 'choix_4', 'proposition_d', 'proposition4');
      if ([optionA, optionB, optionC, optionD].some((value) => value !== undefined)) options = [optionA, optionB, optionC, optionD];
    }
    const result = validateImportItem({
      prompt,
      options,
      correctRaw: pick('correct', 'correctindex', 'correct_index', 'bonne_reponse', 'reponse_correcte', 'reponse', 'index'),
      explanation: pick('explanation', 'explication'),
      difficultyRaw: pick('difficulty', 'difficulte', 'niveau'),
      activeRaw: pick('active', 'actif', 'visible'),
    }, quiz);
    if (result.errors) return { row, errors: result.errors };
    return { row, data: result.data };
  });
  return finalizeImport(entries, base);
}

function analyzeImportFile(file, quiz) {
  const original = String(file?.originalname || 'fichier');
  const ext = path.extname(original).toLowerCase();
  const mime = String(file?.mimetype || '').toLowerCase();
  let format = null;
  if (ext === '.csv') format = 'csv';
  else if (ext === '.json') format = 'json';
  else if (!ext) {
    if (mime === 'text/csv') format = 'csv';
    else if (mime === 'application/json') format = 'json';
  }
  if (!format) return { error: 'Format de fichier non supporté : utilise un fichier .csv ou .json.' };

  const buffer = file.buffer || Buffer.alloc(0);
  if (!buffer.length) return { error: 'Le fichier est vide.' };
  if (buffer.includes(0)) return { error: 'Fichier illisible : importe un fichier texte CSV ou JSON.' };
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  if (text.includes('\uFFFD')) return { error: 'Encodage non reconnu : enregistre le fichier en UTF-8 puis réessaie.' };
  if (!text.trim()) return { error: 'Le fichier est vide.' };

  const base = { format, fileName: path.basename(original).slice(0, 120), quizId: quiz.id, quizTitle: quiz.title };
  return format === 'csv' ? analyzeCsvQuestions(text, quiz, base) : analyzeJsonQuestions(text, quiz, base);
}

function runImportAnalysis(req) {
  const quizId = strictInt(req.body?.quizId, 1, 10 ** 9);
  const quiz = quizId ? db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId) : null;
  if (!quiz) return { status: 400, body: { error: 'Choisis un quiz de destination valide.' } };
  if (!req.file) return { status: 400, body: { error: 'Choisis un fichier CSV ou JSON.' } };
  const analysis = analyzeImportFile(req.file, quiz);
  if (analysis.error) return { status: 400, body: { error: analysis.error } };
  return { quiz, analysis };
}

// Vérification seule : aucune écriture en base.
router.post('/questions/import/preview', importFileUpload, (req, res) => {
  const { status, body, analysis } = runImportAnalysis(req);
  if (status) return res.status(status).json(body);
  const { payload, ...report } = analysis;
  return res.json(report);
});

// Enregistrement : le fichier est intégralement revérifié, puis importé en une transaction.
router.post('/questions/import', importFileUpload, (req, res) => {
  const { status, body, quiz, analysis } = runImportAnalysis(req);
  if (status) return res.status(status).json(body);
  const { payload, ...report } = analysis;
  if (!report.valid) {
    return res.status(400).json({ ...report, error: 'Le fichier contient des erreurs : aucune question n’a été enregistrée.' });
  }
  const insert = db.prepare(
    `INSERT INTO questions (quiz_id, prompt, options, correct_index, explanation, difficulty, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const imported = transaction(() => {
    const now = nowIso();
    let count = 0;
    for (const data of payload) {
      insert.run(data.quizId, data.prompt, JSON.stringify(data.options), data.correctIndex, data.explanation, data.difficulty, data.active, now);
      count += 1;
    }
    return count;
  });
  return res.status(201).json({
    ok: true,
    imported,
    quizId: quiz.id,
    quizTitle: quiz.title,
    message: `${imported} question${imported > 1 ? 's' : ''} importée${imported > 1 ? 's' : ''} dans « ${quiz.title} ».`,
  });
});

/* =============================== Mini-jeux =============================== */

router.get('/minigames', (req, res) => {
  const rows = db
    .prepare(
      `SELECT g.*, (SELECT COUNT(*) FROM mini_game_plays p WHERE p.game_slug = g.slug) AS total_plays
       FROM mini_games g ORDER BY g.sort_order ASC, g.id ASC`
    )
    .all();
  res.json({
    games: rows.map((g) => ({
      id: g.id,
      slug: g.slug,
      name: g.name,
      tagline: g.tagline,
      description: g.description,
      icon: g.icon,
      active: Boolean(g.active),
      rewardPoints: g.reward_points,
      rewardXp: g.reward_xp,
      config: parseJson(g.config, {}),
      totalPlays: g.total_plays,
    })),
  });
});

router.patch('/minigames/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM mini_games WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Mini-jeu introuvable.' });
  const body = req.body || {};
  const name = has(body, 'name') ? cleanString(body.name, 50) : existing.name;
  const tagline = has(body, 'tagline') ? cleanString(body.tagline, 100) : existing.tagline;
  const description = has(body, 'description') ? cleanString(body.description, 400) : existing.description;
  const active = has(body, 'active') ? asBool(body.active) : existing.active;
  const rewardPoints = has(body, 'rewardPoints') ? strictInt(body.rewardPoints, 0, 1000) : existing.reward_points;
  const rewardXp = has(body, 'rewardXp') ? strictInt(body.rewardXp, 0, 5000) : existing.reward_xp;
  if (name.length < 2 || name.length > 40) return res.status(400).json({ error: 'Le nom doit contenir 2 à 40 caractères.' });
  if (tagline.length > 80) return res.status(400).json({ error: 'L’accroche ne doit pas dépasser 80 caractères.' });
  if (description.length > 300) return res.status(400).json({ error: 'La description ne doit pas dépasser 300 caractères.' });
  if (rewardPoints === null) return res.status(400).json({ error: 'Récompense en points invalide (0 à 1000).' });
  if (rewardXp === null) return res.status(400).json({ error: 'Récompense en XP invalide (0 à 5000).' });
  let config = existing.config;
  if (has(body, 'config') && body.config && typeof body.config === 'object') config = JSON.stringify(body.config);
  db.prepare('UPDATE mini_games SET name = ?, tagline = ?, description = ?, active = ?, reward_points = ?, reward_xp = ?, config = ? WHERE id = ?').run(
    name, tagline, description, active, rewardPoints, rewardXp, config, id
  );
  res.json({ ok: true, message: 'Mini-jeu mis à jour.' });
});

/* ================================ Devinettes ================================ */

router.get('/riddles', (req, res) => {
  const rows = db
    .prepare('SELECT r.*, (SELECT COUNT(*) FROM riddle_solves s WHERE s.riddle_id = r.id) AS solves FROM riddles r ORDER BY r.id ASC')
    .all();
  res.json({ riddles: rows.map((r) => ({ id: r.id, question: r.question, answer: r.answer, hint: r.hint, active: Boolean(r.active), solves: r.solves })) });
});

function validateRiddlePayload(body, existing = null) {
  const merged = existing
    ? { question: existing.question, answer: existing.answer, hint: existing.hint, active: existing.active }
    : { question: '', answer: '', hint: '', active: 1 };
  if (has(body, 'question')) merged.question = cleanString(body.question, 400);
  if (has(body, 'answer')) merged.answer = cleanString(body.answer, 300);
  if (has(body, 'hint')) merged.hint = cleanString(body.hint, 300);
  if (has(body, 'active')) merged.active = asBool(body.active);
  if (merged.question.length < 5 || merged.question.length > 300) return { error: 'La devinette doit contenir 5 à 300 caractères.' };
  if (merged.answer.length < 1 || merged.answer.length > 200) return { error: 'La réponse est obligatoire (200 caractères maximum).' };
  if (merged.hint.length > 200) return { error: 'L’indice ne doit pas dépasser 200 caractères.' };
  return { data: merged };
}

router.post('/riddles', (req, res) => {
  const { data, error } = validateRiddlePayload(req.body || {});
  if (error) return res.status(400).json({ error });
  const result = db.prepare('INSERT INTO riddles (question, answer, hint, active) VALUES (?, ?, ?, ?)').run(data.question, data.answer, data.hint, data.active);
  res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Devinette ajoutée.' });
});

router.patch('/riddles/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM riddles WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Devinette introuvable.' });
  const { data, error } = validateRiddlePayload(req.body || {}, existing);
  if (error) return res.status(400).json({ error });
  db.prepare('UPDATE riddles SET question = ?, answer = ?, hint = ?, active = ? WHERE id = ?').run(data.question, data.answer, data.hint, data.active, id);
  res.json({ ok: true, message: 'Devinette mise à jour.' });
});

router.delete('/riddles/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!db.prepare('SELECT id FROM riddles WHERE id = ?').get(id)) return res.status(404).json({ error: 'Devinette introuvable.' });
  db.prepare('DELETE FROM riddles WHERE id = ?').run(id);
  res.json({ ok: true, message: 'Devinette supprimée.' });
});

/* ================================= Défis ================================= */

function serializeAdminChallenge(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    scope: row.scope,
    event: row.event,
    target: row.target,
    rewardPoints: row.reward_points,
    rewardXp: row.reward_xp,
    icon: row.icon,
    active: Boolean(row.active),
    communityProgress: row.community_progress ?? null,
    createdAt: row.created_at,
  };
}

router.get('/challenges', (req, res) => {
  const rows = db
    .prepare(
      `SELECT c.*, cp.progress AS community_progress FROM challenges c
       LEFT JOIN community_progress cp ON cp.challenge_id = c.id
       ORDER BY CASE c.scope WHEN 'daily' THEN 0 WHEN 'weekly' THEN 1 ELSE 2 END, c.id ASC`
    )
    .all();
  res.json({ challenges: rows.map(serializeAdminChallenge), events: EVENTS });
});

function validateChallengePayload(body, existing = null) {
  const merged = existing
    ? {
        title: existing.title, description: existing.description, scope: existing.scope, event: existing.event,
        target: existing.target, rewardPoints: existing.reward_points, rewardXp: existing.reward_xp, icon: existing.icon, active: existing.active,
      }
    : { title: '', description: '', scope: 'daily', event: 'quiz_complete', target: 1, rewardPoints: 20, rewardXp: 40, icon: 'target', active: 1 };
  if (has(body, 'title')) merged.title = cleanString(body.title, 100);
  if (has(body, 'description')) merged.description = cleanString(body.description, 400);
  if (has(body, 'scope')) merged.scope = ['daily', 'weekly', 'community'].includes(body.scope) ? body.scope : '__bad__';
  if (has(body, 'event')) merged.event = EVENTS.includes(body.event) ? body.event : '__bad__';
  if (has(body, 'target')) merged.target = strictInt(body.target, 1, 1000000);
  if (has(body, 'rewardPoints')) merged.rewardPoints = strictInt(body.rewardPoints, 0, 100000);
  if (has(body, 'rewardXp')) merged.rewardXp = strictInt(body.rewardXp, 0, 1000000);
  if (has(body, 'icon')) merged.icon = cleanString(body.icon, 30) || 'target';
  if (has(body, 'active')) merged.active = asBool(body.active);
  if (merged.title.length < 3 || merged.title.length > 80) return { error: 'Le titre doit contenir 3 à 80 caractères.' };
  if (merged.description.length > 300) return { error: 'La description ne doit pas dépasser 300 caractères.' };
  if (!['daily', 'weekly', 'community'].includes(merged.scope)) return { error: 'Périodicité invalide.' };
  if (!EVENTS.includes(merged.event)) return { error: 'Événement invalide.' };
  if (merged.target === null) return { error: 'Objectif invalide (1 à 1 000 000).' };
  if (merged.rewardPoints === null) return { error: 'Récompense en points invalide.' };
  if (merged.rewardXp === null) return { error: 'Récompense en XP invalide.' };
  return { data: merged };
}

router.post('/challenges', (req, res) => {
  const { data, error } = validateChallengePayload(req.body || {});
  if (error) return res.status(400).json({ error });
  const result = db
    .prepare(
      `INSERT INTO challenges (title, description, scope, event, target, reward_points, reward_xp, icon, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(data.title, data.description, data.scope, data.event, data.target, data.rewardPoints, data.rewardXp, data.icon, data.active, nowIso());
  const id = Number(result.lastInsertRowid);
  if (data.scope === 'community') {
    db.prepare('INSERT INTO community_progress (challenge_id, progress, updated_at) VALUES (?, 0, ?)').run(id, nowIso());
  }
  res.status(201).json({ id, message: 'Défi créé.' });
});

router.patch('/challenges/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM challenges WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Défi introuvable.' });
  const { data, error } = validateChallengePayload(req.body || {}, existing);
  if (error) return res.status(400).json({ error });
  db.prepare(
    `UPDATE challenges SET title = ?, description = ?, scope = ?, event = ?, target = ?, reward_points = ?, reward_xp = ?, icon = ?, active = ? WHERE id = ?`
  ).run(data.title, data.description, data.scope, data.event, data.target, data.rewardPoints, data.rewardXp, data.icon, data.active, id);
  if (data.scope === 'community') {
    db.prepare('INSERT INTO community_progress (challenge_id, progress, updated_at) VALUES (?, 0, ?) ON CONFLICT(challenge_id) DO NOTHING').run(id, nowIso());
  }
  res.json({ ok: true, message: 'Défi mis à jour.' });
});

router.delete('/challenges/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!db.prepare('SELECT id FROM challenges WHERE id = ?').get(id)) return res.status(404).json({ error: 'Défi introuvable.' });
  db.prepare('DELETE FROM challenges WHERE id = ?').run(id);
  res.json({ ok: true, message: 'Défi supprimé.' });
});

/* =============================== Roulette =============================== */

function serializeSlice(s, spins = 0) {
  return {
    id: s.id, label: s.label, description: s.description, kind: s.kind, points: s.points, xp: s.xp,
    weight: s.weight, color: s.color, active: Boolean(s.active), sortOrder: s.sort_order, spins,
  };
}

router.get('/roulette-slices', (req, res) => {
  const rows = db
    .prepare('SELECT s.*, (SELECT COUNT(*) FROM roulette_spins r WHERE r.slice_id = s.id) AS spins FROM roulette_slices s ORDER BY s.sort_order ASC, s.id ASC')
    .all();
  res.json({ slices: rows.map((s) => serializeSlice(s, s.spins)), dailyLimit: rouletteDailyLimit() });
});

function validateSlicePayload(body, existing = null) {
  const merged = existing
    ? {
        label: existing.label, description: existing.description, kind: existing.kind, points: existing.points,
        xp: existing.xp, weight: existing.weight, color: existing.color, active: existing.active, sortOrder: existing.sort_order,
      }
    : { label: '', description: '', kind: 'bonus', points: 10, xp: 20, weight: 10, color: '#7c3aed', active: 1, sortOrder: 0 };
  if (has(body, 'label')) merged.label = cleanString(body.label, 30);
  if (has(body, 'description')) merged.description = cleanString(body.description, 200);
  if (has(body, 'kind')) merged.kind = ['bonus', 'xp', 'challenge', 'jackpot'].includes(body.kind) ? body.kind : '__bad__';
  if (has(body, 'points')) merged.points = strictInt(body.points, 0, 100000);
  if (has(body, 'xp')) merged.xp = strictInt(body.xp, 0, 1000000);
  if (has(body, 'weight')) merged.weight = strictInt(body.weight, 1, 1000);
  if (has(body, 'color')) merged.color = /^#[0-9a-fA-F]{6}$/.test(String(body.color || '')) ? String(body.color) : '__bad__';
  if (has(body, 'active')) merged.active = asBool(body.active);
  if (has(body, 'sortOrder')) merged.sortOrder = strictInt(body.sortOrder, 0, 9999);
  if (merged.label.length < 1 || merged.label.length > 24) return { error: 'Le libellé doit contenir 1 à 24 caractères.' };
  if (merged.description.length > 160) return { error: 'La description ne doit pas dépasser 160 caractères.' };
  if (!['bonus', 'xp', 'challenge', 'jackpot'].includes(merged.kind)) return { error: 'Type de case invalide.' };
  if (merged.points === null) return { error: 'Points invalides (0 à 100 000).' };
  if (merged.xp === null) return { error: 'XP invalides (0 à 1 000 000).' };
  if (merged.weight === null) return { error: 'Poids invalide (1 à 1000).' };
  if (!/^#[0-9a-fA-F]{6}$/.test(merged.color)) return { error: 'Couleur invalide (format #RRGGBB).' };
  if (merged.sortOrder === null) return { error: 'Ordre invalide.' };
  return { data: merged };
}

router.post('/roulette-slices', (req, res) => {
  const { data, error } = validateSlicePayload(req.body || {});
  if (error) return res.status(400).json({ error });
  const result = db
    .prepare('INSERT INTO roulette_slices (label, description, kind, points, xp, weight, color, active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(data.label, data.description, data.kind, data.points, data.xp, data.weight, data.color, data.active, data.sortOrder);
  res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Case ajoutée à la roue.' });
});

router.patch('/roulette-slices/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM roulette_slices WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Case introuvable.' });
  const { data, error } = validateSlicePayload(req.body || {}, existing);
  if (error) return res.status(400).json({ error });
  db.prepare('UPDATE roulette_slices SET label = ?, description = ?, kind = ?, points = ?, xp = ?, weight = ?, color = ?, active = ?, sort_order = ? WHERE id = ?').run(
    data.label, data.description, data.kind, data.points, data.xp, data.weight, data.color, data.active, data.sortOrder, id
  );
  res.json({ ok: true, message: 'Case mise à jour.' });
});

router.delete('/roulette-slices/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!db.prepare('SELECT id FROM roulette_slices WHERE id = ?').get(id)) return res.status(404).json({ error: 'Case introuvable.' });
  const activeCount = db.prepare('SELECT COUNT(*) AS c FROM roulette_slices WHERE active = 1').get().c;
  const target = db.prepare('SELECT active FROM roulette_slices WHERE id = ?').get(id);
  if (target.active && activeCount <= 1) return res.status(409).json({ error: 'Garde au moins une case active sur la roue.' });
  db.prepare('DELETE FROM roulette_slices WHERE id = ?').run(id);
  res.json({ ok: true, message: 'Case supprimée.' });
});

router.put('/settings/roulette', (req, res) => {
  const limit = strictInt(req.body?.dailyLimit, 1, 50);
  if (limit === null) return res.status(400).json({ error: 'Limite journalière invalide (1 à 50).' });
  setSetting('roulette_daily_limit', String(limit));
  res.json({ ok: true, dailyLimit: limit, message: 'Limite de tours mise à jour.' });
});

/* =============================== Blind Test =============================== */

router.get('/blind-tracks', (req, res) => {
  const rows = db.prepare('SELECT * FROM blind_tracks ORDER BY id ASC').all();
  res.json({
    tracks: rows.map((t) => ({
      id: t.id, title: t.title, artist: t.artist, audioUrl: t.audio_url, durationSeconds: t.duration_seconds,
      difficulty: t.difficulty, active: Boolean(t.active), createdAt: t.created_at,
    })),
  });
});

function validateTrackFields(body, existing = null) {
  const merged = existing
    ? { title: existing.title, artist: existing.artist, durationSeconds: existing.duration_seconds, difficulty: existing.difficulty, active: existing.active }
    : { title: '', artist: 'FunZone Originals', durationSeconds: 10, difficulty: 'medium', active: 1 };
  if (has(body, 'title')) merged.title = cleanString(body.title, 100);
  if (has(body, 'artist')) merged.artist = cleanString(body.artist, 80) || 'FunZone Originals';
  if (has(body, 'durationSeconds')) merged.durationSeconds = strictInt(body.durationSeconds, 1, 300);
  if (has(body, 'difficulty')) merged.difficulty = ['easy', 'medium', 'hard'].includes(body.difficulty) ? body.difficulty : '__bad__';
  if (has(body, 'active')) merged.active = asBool(body.active);
  if (merged.title.length < 1 || merged.title.length > 80) return { error: 'Le titre doit contenir 1 à 80 caractères.' };
  if (merged.artist.length > 60) return { error: 'Le nom de l’artiste ne doit pas dépasser 60 caractères.' };
  if (merged.durationSeconds === null) return { error: 'Durée invalide (1 à 300 secondes).' };
  if (!['easy', 'medium', 'hard'].includes(merged.difficulty)) return { error: 'Difficulté invalide.' };
  return { data: merged };
}

function validAudioUrl(value) {
  const url = String(value || '').trim();
  if (!url || url.length > 500) return false;
  return url.startsWith('/audio/') || url.startsWith('/uploads/audio/') || /^https?:\/\/[^\s]+$/i.test(url);
}

router.post('/blind-tracks', upload.single('audio'), (req, res) => {
  const { data, error } = validateTrackFields(req.body || {});
  if (error) { audioFileCleanup(req); return res.status(400).json({ error }); }
  let audioUrl = cleanString(req.body?.audioUrl || req.body?.audio_url, 500);
  if (req.file) audioUrl = `/uploads/audio/${req.file.filename}`;
  if (!validAudioUrl(audioUrl)) {
    audioFileCleanup(req);
    return res.status(400).json({ error: 'Ajoute un fichier audio ou renseigne une URL audio valide.' });
  }
  const result = db
    .prepare('INSERT INTO blind_tracks (title, artist, audio_url, duration_seconds, difficulty, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(data.title, data.artist, audioUrl, data.durationSeconds, data.difficulty, data.active, nowIso());
  res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Extrait ajouté au Blind Test.' });
});

router.patch('/blind-tracks/:id', upload.single('audio'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM blind_tracks WHERE id = ?').get(id);
  if (!existing) { audioFileCleanup(req); return res.status(404).json({ error: 'Extrait introuvable.' }); }
  const { data, error } = validateTrackFields(req.body || {}, existing);
  if (error) { audioFileCleanup(req); return res.status(400).json({ error }); }
  if (existing.active && !data.active) {
    const activeCount = db.prepare('SELECT COUNT(*) AS c FROM blind_tracks WHERE active = 1').get().c;
    if (activeCount <= 4) {
      audioFileCleanup(req);
      return res.status(409).json({ error: 'Il faut au moins 4 extraits actifs pour jouer au Blind Test. Active d’abord un autre extrait.' });
    }
  }
  let audioUrl = existing.audio_url;
  const providedUrl = req.body?.audioUrl ?? req.body?.audio_url;
  if (req.file) audioUrl = `/uploads/audio/${req.file.filename}`;
  else if (typeof providedUrl === 'string' && providedUrl.trim() !== '') {
    if (!validAudioUrl(providedUrl)) { audioFileCleanup(req); return res.status(400).json({ error: 'URL audio invalide.' }); }
    audioUrl = providedUrl.trim();
  }
  db.prepare('UPDATE blind_tracks SET title = ?, artist = ?, audio_url = ?, duration_seconds = ?, difficulty = ?, active = ? WHERE id = ?').run(
    data.title, data.artist, audioUrl, data.durationSeconds, data.difficulty, data.active, id
  );
  if (audioUrl !== existing.audio_url) removeUploadedAudio(existing.audio_url);
  res.json({ ok: true, message: 'Extrait mis à jour.' });
});

router.delete('/blind-tracks/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM blind_tracks WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Extrait introuvable.' });
  const activeCount = db.prepare('SELECT COUNT(*) AS c FROM blind_tracks WHERE active = 1').get().c;
  if (existing.active && activeCount <= 4) return res.status(409).json({ error: 'Il faut au moins 4 extraits actifs pour jouer au Blind Test.' });
  db.prepare('DELETE FROM blind_tracks WHERE id = ?').run(id);
  removeUploadedAudio(existing.audio_url);
  res.json({ ok: true, message: 'Extrait supprimé.' });
});

/* ============================== Utilisateurs ============================== */

router.get('/users', (req, res) => {
  const q = cleanString(req.query.search, 60);
  const like = `%${q}%`;
  const rows = db
    .prepare(
      `SELECT u.*,
              (SELECT COUNT(*) FROM quiz_attempts a WHERE a.user_id = u.id) AS attempts_count,
              (SELECT COUNT(*) FROM mini_game_plays p WHERE p.user_id = u.id) AS plays_count,
              (SELECT COUNT(*) FROM blind_plays b WHERE b.user_id = u.id) AS blind_count
       FROM users u
       WHERE (? = '' OR u.username LIKE ? OR u.display_name LIKE ? OR u.email LIKE ?)
       ORDER BY (u.role = 'admin') DESC, u.xp DESC, u.id ASC LIMIT 100`
    )
    .all(q, like, like, like);
  res.json({
    users: rows.map((u) => ({
      ...serializeUser(u, { includeEmail: true }),
      lastSeenAt: u.last_seen_at,
      stats: { quizAttempts: u.attempts_count, miniPlays: u.plays_count, blindPlays: u.blind_count },
    })),
  });
});

router.patch('/users/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Utilisateur introuvable.' });
  const body = req.body || {};
  const isSelf = id === req.user.id;

  let displayName = target.display_name;
  let role = target.role;
  let banned = target.banned;
  if (has(body, 'displayName')) {
    displayName = cleanString(body.displayName, 30);
    if (displayName.length < 2 || displayName.length > 24) return res.status(400).json({ error: 'Le nom affiché doit contenir 2 à 24 caractères.' });
  }
  if (has(body, 'role')) {
    if (!['admin', 'player'].includes(body.role)) return res.status(400).json({ error: 'Rôle invalide.' });
    if (isSelf && body.role !== target.role) return res.status(400).json({ error: 'Tu ne peux pas modifier ton propre rôle.' });
    role = body.role;
  }
  if (has(body, 'banned')) {
    const value = asBool(body.banned);
    if (isSelf && value) return res.status(400).json({ error: 'Tu ne peux pas suspendre ton propre compte.' });
    banned = value;
  }

  let newPoints = target.points;
  let newXp = target.xp;
  if (has(body, 'points')) {
    const v = strictInt(body.points, 0, 100000000);
    if (v === null) return res.status(400).json({ error: 'Solde de points invalide.' });
    newPoints = v;
  }
  if (has(body, 'xp')) {
    const v = strictInt(body.xp, 0, 100000000);
    if (v === null) return res.status(400).json({ error: 'Total d’XP invalide.' });
    newXp = v;
  }

  db.prepare('UPDATE users SET display_name = ?, role = ?, banned = ?, points = ?, xp = ? WHERE id = ?').run(
    displayName, role, banned, newPoints, newXp, id
  );
  if (newPoints !== target.points || newXp !== target.xp) {
    db.prepare(
      `INSERT INTO point_transactions (user_id, points, xp, reason, category, ref_type, ref_id, created_at)
       VALUES (?, ?, ?, ?, 'admin', 'admin', ?, ?)`
    ).run(id, newPoints - target.points, newXp - target.xp, 'Ajustement administrateur', String(req.user.id), nowIso());
  }
  if (banned) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  res.json({ ok: true, message: 'Utilisateur mis à jour.', user: serializeUser(updated, { includeEmail: true }) });
});

/* ================================ Boutique ================================ */

router.get('/shop-items', (req, res) => {
  const rows = db
    .prepare(
      `SELECT s.*, (SELECT COUNT(*) FROM user_inventory i WHERE i.item_id = s.id) AS purchases
       FROM shop_items s
       ORDER BY CASE s.category WHEN 'title' THEN 0 WHEN 'color' THEN 1 ELSE 2 END, s.sort_order ASC, s.id ASC`
    )
    .all();
  res.json({
    items: rows.map((row) => ({ ...serializeShopItem(row), purchases: row.purchases })),
    frames: FRAME_STYLES,
  });
});

function validateShopItemPayload(body, existing = null) {
  const merged = existing
    ? {
        category: existing.category,
        name: existing.name,
        description: existing.description,
        price: existing.price,
        value: existing.value,
        rarity: existing.rarity,
        active: existing.active,
        sortOrder: existing.sort_order,
      }
    : { category: 'title', name: '', description: '', price: 100, value: '', rarity: 'common', active: 1, sortOrder: 0 };

  if (has(body, 'category')) merged.category = SHOP_CATEGORIES.includes(body.category) ? body.category : '__bad__';
  if (has(body, 'name')) merged.name = cleanString(body.name, 40);
  if (has(body, 'description')) merged.description = cleanString(body.description, 200);
  if (has(body, 'price')) merged.price = strictInt(body.price, 1, 1000000);
  if (has(body, 'rarity')) merged.rarity = SHOP_RARITIES.includes(body.rarity) ? body.rarity : '__bad__';
  if (has(body, 'active')) merged.active = asBool(body.active);
  if (has(body, 'sortOrder')) merged.sortOrder = strictInt(body.sortOrder, 0, 9999);

  if (!SHOP_CATEGORIES.includes(merged.category)) return { error: 'Catégorie invalide (title, color ou frame).' };
  if (merged.name.length < 2 || merged.name.length > 32) return { error: 'Le nom de l’article doit contenir 2 à 32 caractères.' };
  if (merged.description.length > 160) return { error: 'La description ne doit pas dépasser 160 caractères.' };
  if (merged.price === null) return { error: 'Prix invalide (1 à 1 000 000 points).' };
  if (!SHOP_RARITIES.includes(merged.rarity)) return { error: 'Rareté invalide.' };
  if (merged.sortOrder === null) return { error: 'Ordre d’affichage invalide.' };

  const rawValue = has(body, 'value') || !existing ? body.value : existing.value;
  if (merged.category === 'title') {
    const title = cleanString(rawValue, 40).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (title.length < 2 || title.length > 24) return { error: 'Le texte du titre doit contenir 2 à 24 caractères.' };
    merged.value = title;
  } else if (merged.category === 'color') {
    const color = String(rawValue ?? '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) return { error: 'Couleur invalide (format #RRGGBB).' };
    merged.value = color.toLowerCase();
  } else {
    const frame = String(rawValue ?? '').trim();
    if (!FRAME_VALUES.includes(frame)) return { error: 'Cadre d’avatar invalide.' };
    merged.value = frame;
  }
  return { data: merged };
}

router.post('/shop-items', (req, res) => {
  const { data, error } = validateShopItemPayload(req.body || {});
  if (error) return res.status(400).json({ error });
  const result = db
    .prepare(
      `INSERT INTO shop_items (category, name, description, price, value, rarity, active, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(data.category, data.name, data.description, data.price, data.value, data.rarity, data.active, data.sortOrder, nowIso());
  res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Article ajouté à la boutique.' });
});

router.patch('/shop-items/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Article introuvable.' });
  const { data, error } = validateShopItemPayload(req.body || {}, existing);
  if (error) return res.status(400).json({ error });
  const purchases = db.prepare('SELECT COUNT(*) AS c FROM user_inventory WHERE item_id = ?').get(id).c;
  if (purchases > 0 && data.category !== existing.category) {
    return res.status(400).json({ error: 'Impossible de changer la catégorie d’un article déjà acheté par des joueurs.' });
  }
  db.prepare(
    `UPDATE shop_items SET category = ?, name = ?, description = ?, price = ?, value = ?, rarity = ?, active = ?, sort_order = ? WHERE id = ?`
  ).run(data.category, data.name, data.description, data.price, data.value, data.rarity, data.active, data.sortOrder, id);
  res.json({ ok: true, message: 'Article mis à jour.' });
});

router.delete('/shop-items/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Article introuvable.' });
  const purchases = db.prepare('SELECT COUNT(*) AS c FROM user_inventory WHERE item_id = ?').get(id).c;
  if (purchases > 0) {
    return res.status(409).json({ error: 'Cet article a déjà été acheté : désactive-le au lieu de le supprimer pour garder les collections des joueurs.' });
  }
  // Les colonnes équipées référencent shop_items avec ON DELETE SET NULL : rien à nettoyer à la main.
  db.prepare('DELETE FROM shop_items WHERE id = ?').run(id);
  res.json({ ok: true, message: 'Article supprimé.' });
});

/* ============================ Paramètres Discord ============================ */

function discordSettingsPayload(req) {
  const cfg = getDiscordConfig(req);
  // redirectUri ne contient que la valeur personnalisée (env ou base) : l'URL de callback
  // par défaut est exposée séparément dans callbackUrl.
  const savedRedirectUri = discordEnv('redirectUri') || getSetting('discord_redirect_uri') || '';
  return {
    clientId: cfg.clientId,
    redirectUri: savedRedirectUri,
    guildId: cfg.guildId,
    inviteUrl: cfg.inviteUrl,
    clientSecretConfigured: Boolean(cfg.clientSecret),
    // Jeton du bot Discord (env ou base) pour le champ dédié ; jeton accepté par /api/bot/* (BOT_API_TOKEN compris).
    botTokenConfigured: Boolean(getDiscordBotToken()),
    apiBotConfigured: Boolean(getBotToken()),
    oauthConfigured: Boolean(cfg.clientId && cfg.clientSecret),
    envOverrides: discordEnvOverrides(),
    callbackUrl: cfg.redirectUri,
  };
}

router.get('/settings/discord', (req, res) => {
  res.json(discordSettingsPayload(req));
});

router.put('/settings/discord', (req, res) => {
  const body = req.body || {};
  const updates = {};

  // Les valeurs définies dans .env sont prioritaires : on ne les recopie pas en base.
  if (has(body, 'clientId') && !discordEnv('clientId')) {
    updates.discord_client_id = cleanString(body.clientId, 80) || null;
  }
  if (has(body, 'guildId') && !discordEnv('guildId')) {
    updates.discord_guild_id = cleanString(body.guildId, 80) || null;
  }
  if (has(body, 'redirectUri')) {
    const value = cleanString(body.redirectUri, 300);
    if (value && !/^https?:\/\/[^\s]+$/i.test(value)) return res.status(400).json({ error: 'L’URL de redirection doit commencer par http:// ou https://.' });
    if (!discordEnv('redirectUri')) updates.discord_redirect_uri = value || null;
  }
  if (has(body, 'inviteUrl')) {
    const value = cleanString(body.inviteUrl, 300);
    if (value && !/^https?:\/\/[^\s]+$/i.test(value)) return res.status(400).json({ error: 'L’URL d’invitation doit commencer par http:// ou https://.' });
    if (!discordEnv('inviteUrl')) updates.discord_invite_url = value || null;
  }
  if (!discordEnv('clientSecret')) {
    if (has(body, 'clientSecret')) {
      const value = cleanString(body.clientSecret, 200);
      if (value) updates.discord_client_secret = value;
    }
    if (body.clearClientSecret) updates.discord_client_secret = null;
  }
  if (!discordEnv('botToken')) {
    if (has(body, 'botToken')) {
      const value = cleanString(body.botToken, 300);
      if (value) updates.discord_bot_token = value;
    }
    if (body.clearBotToken) updates.discord_bot_token = null;
  }

  for (const [key, value] of Object.entries(updates)) setSetting(key, value);
  res.json({ ok: true, message: 'Paramètres Discord enregistrés.', settings: discordSettingsPayload(req) });
});

router.post('/settings/discord/test-bot', async (req, res) => {
  // Priorité au jeton du bot Discord ; à défaut, on teste BOT_API_TOKEN s'il est le seul fourni.
  const token = getDiscordBotToken() || env('BOT_API_TOKEN');
  if (!token) return res.status(400).json({ ok: false, error: 'Aucun jeton bot enregistré. Enregistre un jeton puis réessaie.' });
  try {
    const response = await fetch(`${discordApiBase()}/v10/users/@me`, {
      headers: { Authorization: `Bot ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return res.json({ ok: false, error: `Discord a refusé le jeton (HTTP ${response.status}). Vérifie qu’il s’agit bien du jeton du bot.` });
    }
    const data = await response.json();
    res.json({ ok: true, username: data.username, id: data.id, message: `Connexion réussie au bot Discord « ${data.username} ».` });
  } catch {
    res.json({ ok: false, error: 'Impossible de contacter l’API Discord pour le moment. Vérifie ta connexion internet.' });
  }
});

module.exports = router;
