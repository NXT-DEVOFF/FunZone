const { Server } = require('socket.io');
const { db, nowIso, parseJson, shuffle } = require('./db');
const { userFromCookieHeader, userFromToken } = require('./auth');
const { levelInfo, award, trackEvent } = require('./game');
const { userChannel, setNotificationServer } = require('./notifications');

const QUESTION_MS = 15000;
const RESULT_MS = 4500;

let io = null;
const activeGames = new Map();

function normalizeTeamNames(raw, teamCount) {
  const defaults = ['Néon Squad', 'Cyber Wolves', 'Pixel Pulse', 'Vortex'];
  const arr = Array.isArray(raw) ? raw : parseJson(raw, []);
  return Array.from({ length: teamCount }, (_, i) => String(arr[i] || defaults[i] || `Équipe ${i + 1}`).slice(0, 20));
}

function playersOf(roomId) {
  return db
    .prepare(
      `SELECT rp.user_id, rp.team, rp.score, rp.joined_at, u.username, u.display_name, u.avatar_url, u.xp, u.role
       FROM room_players rp JOIN users u ON u.id = rp.user_id
       WHERE rp.room_id = ?
       ORDER BY rp.joined_at ASC, rp.user_id ASC`
    )
    .all(roomId);
}

function buildRoomStateByCode(code) {
  const room = db.prepare('SELECT * FROM rooms WHERE code = ?').get(String(code || '').toUpperCase());
  if (!room) return null;
  const teamNames = normalizeTeamNames(room.team_names, room.team_count);
  const players = playersOf(room.id).map((p) => ({
    id: p.user_id,
    username: p.username,
    displayName: p.display_name,
    avatarUrl: p.avatar_url || null,
    level: levelInfo(p.xp).level,
    team: p.team,
    score: p.score,
    isHost: p.user_id === room.host_id,
  }));

  let status = room.status;
  const active = activeGames.get(room.code);
  if (status === 'playing' && !active) {
    // Salon interrompu (redémarrage serveur) : on le remet proprement en salle d'attente.
    db.prepare("UPDATE rooms SET status = 'lobby', current_round = 0, result = NULL, finished_at = NULL WHERE id = ?").run(room.id);
    db.prepare('UPDATE room_players SET score = 0 WHERE room_id = ?').run(room.id);
    status = 'lobby';
    players.forEach((p) => { p.score = 0; });
  }

  let game = null;
  if (active) {
    const q = active.questions[active.round];
    game = {
      phase: active.phase,
      round: active.round,
      totalRounds: active.questions.length,
      question: q ? { prompt: q.prompt, options: q.options, index: active.round, total: active.questions.length } : null,
      deadline: active.phase === 'question' ? active.deadline : null,
      durationMs: QUESTION_MS,
      answeredUserIds: [...active.answers.keys()],
      roundResult: active.phase === 'result' ? active.roundResult : null,
    };
  }

  return {
    code: room.code,
    name: room.name,
    hostId: room.host_id,
    teamCount: room.team_count,
    teamNames,
    maxPlayers: room.max_players,
    status,
    currentRound: room.current_round,
    players,
    game,
    result: status === 'finished' ? parseJson(room.result, null) : null,
    createdAt: room.created_at,
    finishedAt: room.finished_at,
    serverTime: Date.now(),
  };
}

function broadcastRoom(code) {
  if (!io) return;
  const state = buildRoomStateByCode(code);
  if (state) io.to(`room:${state.code}`).emit('room:state', state);
}

function clearActiveTimer(active) {
  if (active?.timer) {
    clearTimeout(active.timer);
    active.timer = null;
  }
}

function cancelActiveGame(code) {
  const key = String(code || '').toUpperCase();
  const active = activeGames.get(key);
  if (active) {
    clearActiveTimer(active);
    activeGames.delete(key);
  }
}

function allQuestions() {
  return db
    .prepare(
      `SELECT q.id, q.prompt, q.options, q.correct_index
       FROM questions q JOIN quizzes z ON z.id = q.quiz_id
       WHERE q.active = 1 AND z.active = 1 ORDER BY q.id ASC`
    )
    .all();
}

function scheduleQuestionEnd(code, round) {
  const active = activeGames.get(code);
  if (!active) return;
  clearActiveTimer(active);
  active.timer = setTimeout(() => {
    const current = activeGames.get(code);
    if (!current || current.phase !== 'question' || current.round !== round) return;
    endRound(code);
  }, QUESTION_MS + 200);
}

function endRound(code) {
  const active = activeGames.get(code);
  if (!active || active.phase !== 'question') return;
  clearActiveTimer(active);
  const q = active.questions[active.round];
  active.phase = 'result';
  active.roundResult = {
    round: active.round,
    correctIndex: q.correct_index,
    answers: [...active.answers.entries()].map(([userId, a]) => ({
      userId,
      choiceIndex: a.choiceIndex,
      correct: a.correct,
      points: a.points,
      timeMs: a.timeMs,
    })),
  };
  broadcastRoom(code);
  active.timer = setTimeout(() => advanceRound(code), RESULT_MS);
}

function advanceRound(code) {
  const active = activeGames.get(code);
  if (!active || active.phase !== 'result') return;
  clearActiveTimer(active);
  if (active.round + 1 < active.questions.length) {
    active.round += 1;
    active.phase = 'question';
    active.answers = new Map();
    active.roundResult = null;
    active.questionStartedAt = Date.now();
    active.deadline = Date.now() + QUESTION_MS;
    const room = db.prepare('SELECT id FROM rooms WHERE code = ?').get(code);
    if (room) db.prepare('UPDATE rooms SET current_round = ? WHERE id = ?').run(active.round, room.id);
    broadcastRoom(code);
    scheduleQuestionEnd(code, active.round);
  } else {
    finishGame(code);
  }
}

function finishGame(code) {
  const active = activeGames.get(code);
  if (!active) return;
  clearActiveTimer(active);
  const room = db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
  if (!room) { activeGames.delete(code); return; }
  const teamNames = normalizeTeamNames(room.team_names, room.team_count);
  const players = playersOf(room.id);
  const teamScores = teamNames.map((name, team) => ({
    team,
    name,
    score: players.filter((p) => p.team === team).reduce((sum, p) => sum + p.score, 0),
  }));
  const maxScore = Math.max(0, ...teamScores.map((t) => t.score));
  const winnerTeams = maxScore > 0 ? teamScores.filter((t) => t.score === maxScore).map((t) => t.team) : [];
  const mvpRow = [...players].sort((a, b) => b.score - a.score)[0];
  const result = {
    rounds: active.questions.length,
    teamScores,
    winnerTeams,
    mvp: mvpRow ? { userId: mvpRow.user_id, displayName: mvpRow.display_name, score: mvpRow.score } : null,
    players: players.map((p) => ({
      userId: p.user_id,
      displayName: p.display_name,
      username: p.username,
      avatarUrl: p.avatar_url || null,
      team: p.team,
      score: p.score,
    })),
    endedAt: nowIso(),
  };

  db.prepare("UPDATE rooms SET status = 'finished', current_round = ?, result = ?, finished_at = ? WHERE id = ?").run(
    active.questions.length,
    JSON.stringify(result),
    result.endedAt,
    room.id
  );
  db.prepare('INSERT INTO room_results (room_id, summary, created_at) VALUES (?, ?, ?)').run(room.id, JSON.stringify(result), result.endedAt);

  for (const p of players) {
    const isWinner = winnerTeams.includes(p.team);
    award(p.user_id, {
      points: 20,
      xp: 50,
      reason: `Partie en équipe — ${room.name}`,
      category: 'team',
      refType: 'room',
      refId: code,
    });
    if (isWinner) {
      award(p.user_id, {
        points: 40,
        xp: 100,
        reason: `Victoire en équipe — ${room.name}`,
        category: 'team',
        refType: 'room',
        refId: code,
      });
    }
    trackEvent(p.user_id, 'team_game', 1);
  }

  activeGames.delete(code);
  broadcastRoom(code);
}

function startRoomGame(code, userId) {
  const upper = String(code || '').toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE code = ?').get(upper);
  if (!room) return { error: { status: 404, message: 'Salon introuvable.' } };
  if (room.host_id !== userId) return { error: { status: 403, message: 'Seul l’hôte peut lancer la partie.' } };
  if (room.status !== 'lobby') return { error: { status: 409, message: 'La partie a déjà commencé ou est terminée.' } };
  const memberCount = db.prepare('SELECT COUNT(*) AS c FROM room_players WHERE room_id = ?').get(room.id).c;
  if (memberCount < 1) return { error: { status: 409, message: 'Il faut au moins un joueur dans le salon.' } };

  const pool = allQuestions();
  if (!pool.length) return { error: { status: 409, message: 'Aucune question active : ajoute des questions dans l’administration.' } };
  const questions = shuffle(pool).slice(0, Math.min(5, pool.length)).map((q) => ({
    id: q.id,
    prompt: q.prompt,
    options: parseJson(q.options, []),
    correct_index: q.correct_index,
  }));

  cancelActiveGame(upper);
  const now = Date.now();
  const active = {
    questions,
    round: 0,
    phase: 'question',
    answers: new Map(),
    roundResult: null,
    questionStartedAt: now,
    deadline: now + QUESTION_MS,
    timer: null,
  };
  activeGames.set(upper, active);
  db.prepare("UPDATE rooms SET status = 'playing', current_round = 0, result = NULL, finished_at = NULL WHERE id = ?").run(room.id);
  db.prepare('UPDATE room_players SET score = 0 WHERE room_id = ?').run(room.id);
  broadcastRoom(upper);
  scheduleQuestionEnd(upper, 0);
  return { ok: true };
}

function connectedMemberIds(code) {
  if (!io) return new Set();
  const channel = io.sockets.adapter.rooms.get(`room:${code}`);
  const ids = new Set();
  if (!channel) return ids;
  for (const socketId of channel) {
    const s = io.sockets.sockets.get(socketId);
    if (s && s.data.roomCode === code && s.user) ids.add(s.user.id);
  }
  return ids;
}

function recoverInterruptedRooms() {
  db.prepare("UPDATE rooms SET status = 'lobby', current_round = 0, result = NULL, finished_at = NULL WHERE status = 'playing'").run();
  db.prepare(
    `UPDATE room_players SET score = 0 WHERE room_id IN (SELECT id FROM rooms WHERE status = 'lobby')`
  ).run();
}

function initRealtime(httpServer) {
  recoverInterruptedRooms();
  io = new Server(httpServer, {
    serveClient: false,
    pingInterval: 20000,
    pingTimeout: 20000,
  });
  setNotificationServer(io);

  io.use((socket, next) => {
    try {
      // Jeton Bearer (activité Discord) ou cookie de session classique.
      const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token.trim() : '';
      const user = authToken ? userFromToken(authToken) : userFromCookieHeader(socket.handshake.headers.cookie || '');
      if (!user) return next(new Error('unauthorized'));
      if (user.banned) return next(new Error('banned'));
      socket.user = { id: user.id, username: user.username, display_name: user.display_name };
      return next();
    } catch {
      return next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.data.roomCode = null;
    // Canal personnel : notifications ciblées (invitations de salon, défis terminés…).
    socket.join(userChannel(socket.user.id));

    socket.on('room:join', (payload, callback) => {
      const cb = typeof callback === 'function' ? callback : () => {};
      const code = String(payload?.code || '').toUpperCase();
      const room = db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
      if (!room) return cb({ error: 'Salon introuvable.' });
      const member = db.prepare('SELECT 1 AS x FROM room_players WHERE room_id = ? AND user_id = ?').get(room.id, socket.user.id);
      if (!member) return cb({ error: 'Tu n’es pas membre de ce salon.' });

      if (socket.data.roomCode && socket.data.roomCode !== code) socket.leave(`room:${socket.data.roomCode}`);
      socket.join(`room:${code}`);
      socket.data.roomCode = code;
      cb({ ok: true, state: buildRoomStateByCode(code) });
      broadcastRoom(code);
      return undefined;
    });

    socket.on('room:leave', (payload, callback) => {
      const cb = typeof callback === 'function' ? callback : () => {};
      const code = socket.data.roomCode;
      if (code) socket.leave(`room:${code}`);
      socket.data.roomCode = null;
      cb({ ok: true });
    });

    socket.on('room:answer', (payload, callback) => {
      const cb = typeof callback === 'function' ? callback : () => {};
      const code = String(payload?.code || '').toUpperCase();
      if (socket.data.roomCode !== code) return cb({ error: 'Tu n’es pas connecté à ce salon.' });
      const room = db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
      const active = activeGames.get(code);
      if (!room || !active) return cb({ error: 'Aucune partie en cours.' });
      if (active.phase !== 'question') return cb({ error: 'Cette question est terminée.' });
      if (payload?.round !== active.round) return cb({ error: 'Cette question n’est plus à jour.' });
      const member = db.prepare('SELECT 1 AS x FROM room_players WHERE room_id = ? AND user_id = ?').get(room.id, socket.user.id);
      if (!member) return cb({ error: 'Tu n’es pas membre de ce salon.' });
      if (active.answers.has(socket.user.id)) return cb({ error: 'Tu as déjà répondu à cette question.' });
      const choiceIndex = Number(payload?.choiceIndex);
      const q = active.questions[active.round];
      if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= q.options.length) {
        return cb({ error: 'Réponse invalide.' });
      }
      const now = Date.now();
      if (now > active.deadline + 750) return cb({ error: 'Temps écoulé.' });

      const timeMs = Math.min(QUESTION_MS + 750, Math.max(0, now - active.questionStartedAt));
      const remaining = Math.max(0, Math.min(1, 1 - timeMs / QUESTION_MS));
      const correct = choiceIndex === q.correct_index;
      const points = correct ? 100 + Math.round(50 * remaining) : 0;
      active.answers.set(socket.user.id, { choiceIndex, correct, points, timeMs });
      db.prepare('UPDATE room_players SET score = score + ? WHERE room_id = ? AND user_id = ?').run(points, room.id, socket.user.id);
      cb({ ok: true });

      broadcastRoom(code);

      const connected = connectedMemberIds(code);
      if (connected.size > 0 && [...connected].every((uid) => active.answers.has(uid))) {
        clearActiveTimer(active);
        active.timer = setTimeout(() => {
          const current = activeGames.get(code);
          if (current === active && current.phase === 'question') endRound(code);
        }, 350);
      }
      return undefined;
    });

    // Pas de traitement particulier à la déconnexion : le chronomètre continue et les joueurs
    // déconnectés ne bloquent pas la suite de la manche.
  });

  return io;
}

module.exports = {
  initRealtime,
  broadcastRoom,
  buildRoomStateByCode,
  startRoomGame,
  cancelActiveGame,
};
