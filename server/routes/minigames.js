const express = require('express');
const crypto = require('node:crypto');
const { db, nowIso, dateKey, parseJson } = require('../db');
const { serializeUser, award, trackEvent, getUserRow } = require('../game');
const { requireAuth, cleanString } = require('../auth');

const router = express.Router();
const DAILY_REWARD_CAP = 30;
const tttGames = new Map();
const memoryGames = new Map();
const reflexGames = new Map();
const MEMORY_ICONS = ['🎮', '👾', '🚀', '⚡', '🏆', '💎'];
const REFLEX_ROUNDS = 3;

function cleanupSessions(map, ttlMs = 1800000, max = 4000) {
  const cutoff = Date.now() - ttlMs;
  for (const [id, session] of map) {
    if ((session.lastActivity || session.createdAt) < cutoff) map.delete(id);
  }
  if (map.size > max) {
    const oldest = [...map.entries()].sort((a, b) => (a[1].lastActivity || a[1].createdAt) - (b[1].lastActivity || b[1].createdAt)).slice(0, map.size - Math.floor(max * 0.75));
    for (const [id] of oldest) map.delete(id);
  }
}

function serializeGame(row) {
  const config = parseJson(row.config, {});
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    tagline: row.tagline,
    description: row.description,
    icon: row.icon,
    active: Boolean(row.active),
    rewardPoints: row.reward_points,
    rewardXp: row.reward_xp,
    config,
    sortOrder: row.sort_order,
  };
}

function getGame(slug, { allowInactive = false } = {}) {
  const row = db.prepare('SELECT * FROM mini_games WHERE slug = ?').get(slug);
  if (!row) return { error: { status: 404, message: 'Mini-jeu introuvable.' } };
  if (!row.active && !allowInactive) return { error: { status: 403, message: 'Ce mini-jeu est temporairement désactivé.' } };
  return { row };
}

function getGameUserStats(userId, slug) {
  const rows = db
    .prepare('SELECT score, points_awarded, xp_awarded, detail, created_at FROM mini_game_plays WHERE user_id = ? AND game_slug = ?')
    .all(userId, slug);
  const today = dateKey();
  let wins = 0;
  let best = null;
  let totalPoints = 0;
  let totalXp = 0;
  let todayPlays = 0;
  for (const row of rows) {
    const detail = parseJson(row.detail, {});
    if (['win', 'won'].includes(detail.result)) wins += 1;
    totalPoints += row.points_awarded;
    totalXp += row.xp_awarded;
    if (row.created_at.slice(0, 10) === today) todayPlays += 1;
    if (row.score > 0) {
      if (slug === 'reflex') best = best === null ? row.score : Math.min(best, row.score);
      else best = best === null ? row.score : Math.max(best, row.score);
    }
  }
  return { plays: rows.length, wins, best, bestMs: slug === 'reflex' ? best : undefined, totalPoints, totalXp, todayPlays };
}

function grantPlayReward({ userId, slug, score, basePoints, baseXp, detail, reason, events = [] }) {
  const today = dateKey();
  const count = db
    .prepare(
      `SELECT COUNT(*) AS c FROM mini_game_plays
       WHERE user_id = ? AND game_slug = ? AND (points_awarded > 0 OR xp_awarded > 0) AND substr(created_at, 1, 10) = ?`
    )
    .get(userId, slug, today).c;
  const capped = count >= DAILY_REWARD_CAP;
  const points = capped ? 0 : Math.max(0, Math.round(basePoints));
  const xp = capped ? 0 : Math.max(0, Math.round(baseXp));

  const result = db
    .prepare(
      `INSERT INTO mini_game_plays (user_id, game_slug, score, points_awarded, xp_awarded, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(userId, slug, Math.round(score) || 0, points, xp, JSON.stringify(detail || {}), nowIso());
  const playId = Number(result.lastInsertRowid);
  if (points > 0 || xp > 0) {
    award(userId, {
      points,
      xp,
      reason,
      category: 'minigame',
      refType: 'minigame_play',
      refId: String(playId),
    });
  }
  trackEvent(userId, 'mini_game_played', 1);
  for (const [event, amount] of events) trackEvent(userId, event, amount);
  return { pointsAwarded: points, xpAwarded: xp, capped, userRow: getUserRow(userId) };
}

/* ------------------------------- Catalogue ------------------------------- */

router.get('/', (req, res) => {
  const rows = db.prepare('SELECT * FROM mini_games ORDER BY sort_order ASC, id ASC').all();
  const games = rows.map((row) => {
    const game = serializeGame(row);
    const totalPlays = db.prepare('SELECT COUNT(*) AS c FROM mini_game_plays WHERE game_slug = ?').get(row.slug).c;
    return {
      ...game,
      totalPlays,
      userStats: req.user ? getGameUserStats(req.user.id, row.slug) : null,
    };
  });
  res.json({ games });
});

router.get('/:slug', requireAuth, (req, res) => {
  const { row, error } = getGame(req.params.slug, { allowInactive: true });
  if (error) return res.status(error.status).json({ error: error.message });
  const game = serializeGame(row);
  const stats = getGameUserStats(req.user.id, row.slug);
  const payload = { game, stats };
  if (row.slug === 'riddles') {
    const solved = new Set(db.prepare('SELECT riddle_id FROM riddle_solves WHERE user_id = ?').all(req.user.id).map((r) => r.riddle_id));
    payload.riddles = db
      .prepare('SELECT id, question, hint FROM riddles WHERE active = 1 ORDER BY id ASC')
      .all()
      .map((r) => ({ id: r.id, question: r.question, hint: r.hint, solved: solved.has(r.id) }));
  }
  res.json(payload);
});

/* --------------------------- Pierre-Feuille-Ciseaux --------------------------- */

router.post('/rps/play', requireAuth, (req, res) => {
  const { row: game, error } = getGame('rps');
  if (error) return res.status(error.status).json({ error: error.message });
  const choice = req.body?.choice;
  const choices = ['rock', 'paper', 'scissors'];
  if (!choices.includes(choice)) return res.status(400).json({ error: 'Choix invalide.' });
  const botChoice = choices[crypto.randomInt(0, 3)];
  let result = 'draw';
  if (
    (choice === 'rock' && botChoice === 'scissors') ||
    (choice === 'paper' && botChoice === 'rock') ||
    (choice === 'scissors' && botChoice === 'paper')
  ) result = 'win';
  else if (choice !== botChoice) result = 'lose';

  const ratio = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0.2;
  const labels = { win: 'victoire', draw: 'match nul', lose: 'défaite' };
  const granted = grantPlayReward({
    userId: req.user.id,
    slug: 'rps',
    score: result === 'win' ? 100 : result === 'draw' ? 50 : 10,
    basePoints: game.reward_points * ratio,
    baseXp: game.reward_xp * ratio,
    detail: { choice, botChoice, result },
    reason: `Pierre-Feuille-Ciseaux — ${labels[result]}`,
    events: result === 'win' ? [['rps_win', 1]] : [],
  });

  res.json({
    playerChoice: choice,
    botChoice,
    result,
    pointsAwarded: granted.pointsAwarded,
    xpAwarded: granted.xpAwarded,
    capped: granted.capped,
    stats: getGameUserStats(req.user.id, 'rps'),
    user: serializeUser(granted.userRow, { includeEmail: true }),
  });
});

/* --------------------------------- Devinettes --------------------------------- */

function normalizeAnswer(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function stripArticles(normalized) {
  return normalized.replace(/^(un|une|le|la|les|des|du|de|d|l)\s+/, '').trim();
}

router.post('/riddles/answer', requireAuth, (req, res) => {
  const { row: game, error } = getGame('riddles');
  if (error) return res.status(error.status).json({ error: error.message });
  const riddleId = parseInt(req.body?.riddleId, 10);
  const answer = cleanString(req.body?.answer, 120);
  if (!riddleId || !answer) return res.status(400).json({ error: 'Écris une réponse.' });
  const riddle = db.prepare('SELECT * FROM riddles WHERE id = ? AND active = 1').get(riddleId);
  if (!riddle) return res.status(404).json({ error: 'Devinette introuvable.' });

  const variants = riddle.answer.split('|').map((v) => normalizeAnswer(v)).filter(Boolean);
  const given = normalizeAnswer(answer);
  const isCorrect = variants.some((v) => v === given || stripArticles(v) === stripArticles(given));
  const canonical = riddle.answer.split('|')[0].trim();

  if (!isCorrect) {
    return res.json({
      correct: false,
      canonicalAnswer: null,
      message: 'Ce n’est pas la bonne réponse. Réessaie ou demande un indice !',
      pointsAwarded: 0,
      xpAwarded: 0,
      stats: getGameUserStats(req.user.id, 'riddles'),
    });
  }

  const already = db.prepare('SELECT 1 AS x FROM riddle_solves WHERE user_id = ? AND riddle_id = ?').get(req.user.id, riddleId);
  if (already) {
    return res.json({
      correct: true,
      alreadySolved: true,
      canonicalAnswer: canonical,
      message: 'Bonne réponse ! Tu avais déjà résolu cette devinette, aucun bonus supplémentaire.',
      pointsAwarded: 0,
      xpAwarded: 0,
      stats: getGameUserStats(req.user.id, 'riddles'),
      user: serializeUser(getUserRow(req.user.id), { includeEmail: true }),
    });
  }

  db.prepare('INSERT INTO riddle_solves (user_id, riddle_id, solved_at) VALUES (?, ?, ?)').run(req.user.id, riddleId, nowIso());
  const granted = grantPlayReward({
    userId: req.user.id,
    slug: 'riddles',
    score: 100,
    basePoints: game.reward_points,
    baseXp: game.reward_xp,
    detail: { riddleId, result: 'win' },
    reason: 'Devinette résolue',
    events: [['riddle_solved', 1]],
  });

  res.json({
    correct: true,
    alreadySolved: false,
    canonicalAnswer: canonical,
    message: 'Bien joué, c’est la bonne réponse !',
    pointsAwarded: granted.pointsAwarded,
    xpAwarded: granted.xpAwarded,
    capped: granted.capped,
    stats: getGameUserStats(req.user.id, 'riddles'),
    user: serializeUser(granted.userRow, { includeEmail: true }),
  });
});

/* --------------------------------- Mémoire --------------------------------- */
// Le serveur crée la grille, compte les coups et chronomètre la partie :
// le client ne fournit jamais de score, uniquement les cartes qu'il retourne.

router.post('/memory/start', requireAuth, (req, res) => {
  const { error } = getGame('memory');
  if (error) return res.status(error.status).json({ error: error.message });
  cleanupSessions(memoryGames, 1800000, 3000);

  const cards = MEMORY_ICONS.flatMap((icon, pair) => [
    { pair, icon, matched: false },
    { pair, icon, matched: false },
  ]);
  for (let i = cards.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  const gameId = crypto.randomUUID();
  memoryGames.set(gameId, {
    id: gameId,
    userId: req.user.id,
    cards,
    firstCard: null,
    matchedPairs: 0,
    moves: 0,
    startedAt: null,
    createdAt: Date.now(),
    lastActivity: Date.now(),
  });
  // Les icônes ne sont jamais envoyées à l'avance : elles sont révélées carte par carte au moment du flip.
  res.status(201).json({
    gameId,
    cards: cards.map((_, index) => ({ index })),
    pairs: MEMORY_ICONS.length,
  });
});

router.post('/memory/flip', requireAuth, (req, res) => {
  const { row: game, error } = getGame('memory');
  if (error) return res.status(error.status).json({ error: error.message });
  const gameId = String(req.body?.gameId || '');
  const index = Number(req.body?.index);
  const session = memoryGames.get(gameId);
  if (!session || session.userId !== req.user.id) {
    return res.status(409).json({ error: 'Cette partie est terminée ou introuvable. Relance une partie.' });
  }
  if (!Number.isInteger(index) || index < 0 || index >= session.cards.length) {
    return res.status(400).json({ error: 'Carte invalide.' });
  }
  const card = session.cards[index];
  if (card.matched || session.firstCard === index) {
    return res.status(400).json({ error: 'Cette carte est déjà retournée.' });
  }
  session.lastActivity = Date.now();

  if (session.firstCard === null) {
    if (!session.startedAt) session.startedAt = Date.now();
    session.firstCard = index;
    return res.json({ phase: 'first', card: { index, icon: card.icon }, moves: session.moves, finished: false });
  }

  const firstIndex = session.firstCard;
  const firstCard = session.cards[firstIndex];
  session.firstCard = null;
  session.moves += 1;

  if (firstCard.pair === card.pair) {
    firstCard.matched = true;
    card.matched = true;
    session.matchedPairs += 1;

    if (session.matchedPairs === MEMORY_ICONS.length) {
      const moves = session.moves;
      const durationMs = Math.max(0, Date.now() - (session.startedAt || Date.now()));
      memoryGames.delete(gameId);
      let ratio = moves <= 7 ? 1 : moves <= 9 ? 0.85 : moves <= 12 ? 0.65 : moves <= 16 ? 0.45 : 0.25;
      if (durationMs > 120000) ratio *= 0.7;
      const score = Math.max(0, 1000 - moves * 25 - Math.floor(durationMs / 1000) * 3);
      const granted = grantPlayReward({
        userId: req.user.id,
        slug: 'memory',
        score,
        basePoints: game.reward_points * ratio,
        baseXp: game.reward_xp * ratio,
        detail: { moves, durationMs, result: 'win' },
        reason: 'Jeu de mémoire terminé',
        events: [['memory_complete', 1]],
      });
      return res.json({
        phase: 'second',
        card: { index, icon: card.icon },
        matched: true,
        matchedIndices: [firstIndex, index],
        moves,
        finished: true,
        result: {
          score,
          moves,
          durationMs,
          pointsAwarded: granted.pointsAwarded,
          xpAwarded: granted.xpAwarded,
          capped: granted.capped,
          stats: getGameUserStats(req.user.id, 'memory'),
          user: serializeUser(granted.userRow, { includeEmail: true }),
        },
      });
    }
    return res.json({
      phase: 'second', card: { index, icon: card.icon }, matched: true,
      matchedIndices: [firstIndex, index], moves: session.moves, finished: false,
    });
  }

  return res.json({ phase: 'second', card: { index, icon: card.icon }, matched: false, moves: session.moves, finished: false });
});

/* --------------------------------- Réflexes --------------------------------- */
// Le serveur tire le délai d'apparition du vert, horodate chaque manche et
// calcule le temps de réaction : le client ne fournit aucune mesure.

function reflexRating(avg) {
  if (avg <= 230) return { label: 'Éclair', ratio: 1 };
  if (avg <= 300) return { label: 'Très rapide', ratio: 0.8 };
  if (avg <= 400) return { label: 'Rapide', ratio: 0.6 };
  if (avg <= 550) return { label: 'Correct', ratio: 0.4 };
  return { label: 'À entraîner', ratio: 0.2 };
}

function newReflexReadyAt(from = Date.now()) {
  return from + 1500 + crypto.randomInt(0, 2200);
}

router.post('/reflex/start', requireAuth, (req, res) => {
  const { error } = getGame('reflex');
  if (error) return res.status(error.status).json({ error: error.message });
  cleanupSessions(reflexGames, 600000, 3000);
  const gameId = crypto.randomUUID();
  const now = Date.now();
  reflexGames.set(gameId, {
    id: gameId,
    userId: req.user.id,
    attempts: [],
    falseStarts: 0,
    readyAt: newReflexReadyAt(now + 1500),
    createdAt: now,
    lastActivity: now,
  });
  res.status(201).json({ gameId, totalRounds: REFLEX_ROUNDS, roundNumber: 1 });
});

router.get('/reflex/:gameId/state', requireAuth, (req, res) => {
  const { error } = getGame('reflex');
  if (error) return res.status(error.status).json({ error: error.message });
  const session = reflexGames.get(String(req.params.gameId || ''));
  if (!session || session.userId !== req.user.id) {
    return res.status(409).json({ error: 'Cette partie est terminée ou introuvable. Relance une partie.' });
  }
  res.json({
    ready: Date.now() >= session.readyAt,
    roundNumber: session.attempts.length + 1,
    totalRounds: REFLEX_ROUNDS,
    attempts: session.attempts,
  });
});

router.post('/reflex/click', requireAuth, (req, res) => {
  const { row: game, error } = getGame('reflex');
  if (error) return res.status(error.status).json({ error: error.message });
  const gameId = String(req.body?.gameId || '');
  const session = reflexGames.get(gameId);
  if (!session || session.userId !== req.user.id) {
    return res.status(409).json({ error: 'Cette partie est terminée ou introuvable. Relance une partie.' });
  }
  const now = Date.now();
  session.lastActivity = now;
  const roundNumber = session.attempts.length + 1;

  if (now < session.readyAt) {
    session.falseStarts += 1;
    session.readyAt = now + 1600 + crypto.randomInt(0, 1800);
    return res.json({ tooSoon: true, falseStarts: session.falseStarts, roundNumber, attempts: session.attempts, finished: false });
  }

  const reaction = Math.max(1, now - session.readyAt);
  session.attempts.push(reaction);

  if (session.attempts.length < REFLEX_ROUNDS) {
    session.readyAt = now + 2300 + crypto.randomInt(0, 1800);
    return res.json({ tooSoon: false, reaction, roundNumber, attempts: session.attempts, finished: false });
  }

  const attempts = session.attempts;
  const averageMs = Math.round(attempts.reduce((s, n) => s + n, 0) / attempts.length);
  const rating = reflexRating(averageMs);
  reflexGames.delete(gameId);
  const granted = grantPlayReward({
    userId: req.user.id,
    slug: 'reflex',
    score: averageMs,
    basePoints: game.reward_points * rating.ratio,
    baseXp: game.reward_xp * rating.ratio,
    detail: { attempts, averageMs, falseStarts: session.falseStarts, result: averageMs <= 400 ? 'win' : 'participation' },
    reason: `Test de réflexes — ${averageMs} ms`,
    events: [['reflex_play', 1]],
  });
  res.json({
    tooSoon: false,
    finished: true,
    reaction,
    averageMs,
    attempts,
    rating: rating.label,
    pointsAwarded: granted.pointsAwarded,
    xpAwarded: granted.xpAwarded,
    capped: granted.capped,
    stats: getGameUserStats(req.user.id, 'reflex'),
    user: serializeUser(granted.userRow, { includeEmail: true }),
  });
});

/* --------------------------------- Morpion --------------------------------- */

const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

function evaluateBoard(board) {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return { winner: board[a], line };
  }
  if (board.every((cell) => cell !== null)) return { winner: 'draw', line: null };
  return { winner: null, line: null };
}

function minimax(board, player) {
  const state = evaluateBoard(board);
  if (state.winner === 'X') return 10;
  if (state.winner === 'O') return -10;
  if (state.winner === 'draw') return 0;
  const empties = board.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);
  if (player === 'X') {
    let best = -Infinity;
    for (const i of empties) {
      board[i] = 'X';
      best = Math.max(best, minimax(board, 'O'));
      board[i] = null;
    }
    return best;
  }
  let best = Infinity;
  for (const i of empties) {
    board[i] = 'O';
    best = Math.min(best, minimax(board, 'X'));
    board[i] = null;
  }
  return best;
}

function chooseBotMove(board) {
  const empties = board.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);
  if (!empties.length) return null;
  // L'IA est optimale la plupart du temps, mais laisse parfois une ouverture pour qu'un joueur puisse gagner.
  if (Math.random() < 0.2) return empties[crypto.randomInt(0, empties.length)];
  let bestScore = Infinity;
  let bestMoves = [];
  for (const i of empties) {
    board[i] = 'O';
    const score = minimax(board, 'X');
    board[i] = null;
    if (score < bestScore) { bestScore = score; bestMoves = [i]; }
    else if (score === bestScore) bestMoves.push(i);
  }
  return bestMoves[crypto.randomInt(0, bestMoves.length)];
}

router.post('/tictactoe/start', requireAuth, (req, res) => {
  const { error } = getGame('tictactoe');
  if (error) return res.status(error.status).json({ error: error.message });
  cleanupSessions(tttGames, 3600000, 4000);
  const gameId = crypto.randomUUID();
  const board = Array(9).fill(null);
  tttGames.set(gameId, { id: gameId, userId: req.user.id, board, createdAt: Date.now(), status: 'playing' });
  res.json({ gameId, board, status: 'playing' });
});

router.post('/tictactoe/move', requireAuth, (req, res) => {
  const { row: game, error } = getGame('tictactoe');
  if (error) return res.status(error.status).json({ error: error.message });
  const { gameId } = req.body || {};
  const cell = Number(req.body?.cell);
  const session = tttGames.get(String(gameId || ''));
  if (!session || session.userId !== req.user.id || session.status !== 'playing') {
    return res.status(409).json({ error: 'Cette partie est terminée ou introuvable. Lance une nouvelle partie.' });
  }
  if (!Number.isInteger(cell) || cell < 0 || cell > 8 || session.board[cell] !== null) {
    return res.status(400).json({ error: 'Case invalide ou déjà occupée.' });
  }

  const board = session.board;
  board[cell] = 'X';
  let state = evaluateBoard(board);
  let botCell = null;
  let finalStatus = 'playing';

  if (state.winner === 'X') {
    finalStatus = 'won';
  } else if (state.winner === 'draw') {
    finalStatus = 'draw';
  } else {
    botCell = chooseBotMove(board);
    if (botCell !== null) board[botCell] = 'O';
    state = evaluateBoard(board);
    if (state.winner === 'O') finalStatus = 'lost';
    else if (state.winner === 'draw') finalStatus = 'draw';
  }

  if (finalStatus === 'playing') {
    return res.json({ board, status: 'playing', botCell, playerCell: cell });
  }

  session.status = finalStatus;
  tttGames.delete(String(gameId));
  const ratio = finalStatus === 'won' ? 1 : finalStatus === 'draw' ? 0.5 : 0.2;
  const labels = { won: 'victoire', draw: 'match nul', lost: 'défaite' };
  const granted = grantPlayReward({
    userId: req.user.id,
    slug: 'tictactoe',
    score: finalStatus === 'won' ? 100 : finalStatus === 'draw' ? 50 : 10,
    basePoints: game.reward_points * ratio,
    baseXp: game.reward_xp * ratio,
    detail: { result: finalStatus === 'lost' ? 'lose' : finalStatus === 'won' ? 'win' : 'draw', botCell, board },
    reason: `Morpion — ${labels[finalStatus]}`,
    events: finalStatus === 'won' ? [['ttt_win', 1]] : [],
  });

  res.json({
    board,
    status: finalStatus,
    botCell,
    playerCell: cell,
    winningLine: state.winner === 'X' || state.winner === 'O' ? state.line : null,
    pointsAwarded: granted.pointsAwarded,
    xpAwarded: granted.xpAwarded,
    capped: granted.capped,
    stats: getGameUserStats(req.user.id, 'tictactoe'),
    user: serializeUser(granted.userRow, { includeEmail: true }),
  });
});

module.exports = router;
