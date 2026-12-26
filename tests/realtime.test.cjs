'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const {
  startTestServer,
  ApiClient,
  queryDb,
  waitUntil,
} = require('./helpers/server.cjs');

let server;

before(async () => {
  server = await startTestServer();
});

after(async () => {
  if (server) await server.stop();
});

function connectSocket(client) {
  return new Promise((resolve, reject) => {
    const socket = io(server.baseUrl, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      timeout: 5000,
      extraHeaders: client ? { Cookie: client.sessionCookie() } : {},
    });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('Connexion Socket.IO trop lente.'));
    }, 6000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      socket.close();
      reject(err);
    });
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Pas de réponse à « ${event} ».`)), 5000);
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

test('Socket.IO refuse une connexion sans session', { timeout: 15000 }, async () => {
  await assert.rejects(connectSocket(null), (err) => {
    assert.match(err.message, /unauthorized/);
    return true;
  });
});

test('Salon temps réel : invitation, équipes, 5 manches, scores en direct, récompenses et relance', { timeout: 90000 }, async () => {
  const host = new ApiClient(server.baseUrl);
  const hostUser = await host.register('host');
  const guest = new ApiClient(server.baseUrl);
  const guestUser = await guest.register('guest');
  const outsider = new ApiClient(server.baseUrl);
  await outsider.register('outsider');

  /* ------------------------------ Salon & invitations ------------------------------ */

  assert.equal((await host.post('/api/rooms', { name: 'ab', teamCount: 2 })).status, 400);
  assert.equal((await host.post('/api/rooms', { name: 'Salon invalide', teamCount: 5 })).status, 400);
  assert.equal((await host.post('/api/rooms', { name: 'Salon invalide', teamCount: 2, maxPlayers: 99 })).status, 400);

  const created = await host.post('/api/rooms', { name: 'Salon de test', teamCount: 2, maxPlayers: 4 });
  assert.equal(created.status, 201, created.text);
  const code = created.json.room.code;
  assert.match(code, /^[A-Z0-9]{6,8}$/);
  assert.equal(created.json.room.status, 'lobby');
  assert.equal(created.json.room.players.length, 1);
  assert.equal(created.json.room.players[0].isHost, true);

  // Un non-membre ne voit pas le salon et ne peut pas inviter.
  assert.equal((await guest.get(`/api/rooms/${code.toLowerCase()}`)).status, 403);
  assert.equal((await guest.post(`/api/rooms/${code}/invite`, { userId: hostUser.id })).status, 403);

  const invite = await host.post(`/api/rooms/${code}/invite`, { userId: guestUser.id });
  assert.equal(invite.status, 201, invite.text);
  const invites = await guest.get('/api/rooms/invites');
  assert.equal(invites.status, 200);
  const pending = invites.json.invites.find((item) => item.code === code);
  assert.ok(pending, 'Invitation visible par le joueur invité');
  assert.equal(pending.hostName, hostUser.displayName);

  const accepted = await guest.post(`/api/rooms/invites/${pending.id}/respond`, { accept: true });
  assert.equal(accepted.status, 200, accepted.text);
  assert.equal(accepted.json.room.players.length, 2);
  assert.equal((await guest.post(`/api/rooms/invites/${pending.id}/respond`, { accept: true })).status, 409);
  const guestMember = accepted.json.room.players.find((p) => p.id === guestUser.id);
  assert.equal(guestMember.team, 1, 'Le joueur invité est placé dans l’équipe la moins remplie');
  assert.equal(guestMember.isHost, false);

  // Réservé à l'hôte : noms d'équipes et déplacement des joueurs.
  assert.equal((await guest.patch(`/api/rooms/${code}/teams`, { teamNames: ['Pirate', 'Autre'] })).status, 403);
  assert.equal((await host.patch(`/api/rooms/${code}/teams`, { teamNames: ['Un seul nom'] })).status, 400);
  const renamed = await host.patch(`/api/rooms/${code}/teams`, { teamNames: ['Les Rouges', 'Les Bleus'] });
  assert.equal(renamed.status, 200);
  assert.deepEqual(renamed.json.room.teamNames, ['Les Rouges', 'Les Bleus']);
  assert.equal((await guest.patch(`/api/rooms/${code}/players/${guestUser.id}/team`, { team: 0 })).status, 403);
  const moved = await host.patch(`/api/rooms/${code}/players/${guestUser.id}/team`, { team: 1 });
  assert.equal(moved.status, 200);
  assert.equal(moved.json.room.players.find((p) => p.id === guestUser.id).team, 1);

  /* -------------------------------- Connexions temps réel -------------------------------- */

  const sockets = [];
  try {
    const hostSocket = await connectSocket(host);
    sockets.push(hostSocket);
    const guestSocket = await connectSocket(guest);
    sockets.push(guestSocket);
    const outsiderSocket = await connectSocket(outsider);
    sockets.push(outsiderSocket);
    const hostStates = [];
    const guestStates = [];
    hostSocket.on('room:state', (state) => hostStates.push(state));
    guestSocket.on('room:state', (state) => guestStates.push(state));

    // Un socket connecté mais non membre ne peut pas rejoindre le salon.
    const outsiderJoin = await emitAck(outsiderSocket, 'room:join', { code });
    assert.equal(outsiderJoin.error, 'Tu n’es pas membre de ce salon.');

    const hostJoin = await emitAck(hostSocket, 'room:join', { code });
    assert.equal(hostJoin.ok, true);
    assert.equal(hostJoin.state.status, 'lobby');
    const guestJoin = await emitAck(guestSocket, 'room:join', { code });
    assert.equal(guestJoin.ok, true);
    assert.equal(guestJoin.state.players.length, 2);
    assert.equal((await emitAck(hostSocket, 'room:join', { code: 'ZZZZZZ' })).error, 'Salon introuvable.');

    /* ------------------------------- Lancement de la partie ------------------------------- */

    assert.equal((await guest.post(`/api/rooms/${code}/start`, {})).status, 403, 'Seul l’hôte lance la partie');

    const started = await host.post(`/api/rooms/${code}/start`, {});
    assert.equal(started.status, 200, started.text);
    const startRoom = started.json.room;
    assert.equal(startRoom.status, 'playing');
    assert.equal(startRoom.game.phase, 'question');
    assert.equal(startRoom.game.round, 0);
    assert.equal(startRoom.game.totalRounds, 5);
    assert.equal(startRoom.game.question.total, 5);
    assert.deepEqual(Object.keys(startRoom.game.question).sort(), ['index', 'options', 'prompt', 'total']);
    assert.ok(!/correct/i.test(JSON.stringify(startRoom.game)), 'La bonne réponse n’est jamais envoyée aux clients');
    assert.deepEqual(startRoom.game.answeredUserIds, []);

    // Plus d'invitation ni de nouvelle entrée une fois la partie lancée.
    assert.equal((await host.post(`/api/rooms/${code}/invite`, { userId: 1 })).status, 409);
    assert.equal((await outsider.post('/api/rooms/join', { code })).status, 409);
    assert.equal((await emitAck(outsiderSocket, 'room:answer', { code, round: 0, choiceIndex: 0 })).error, 'Tu n’es pas connecté à ce salon.');
    assert.equal((await emitAck(hostSocket, 'room:answer', { code: 'AUTRE1', round: 0, choiceIndex: 0 })).error, 'Tu n’es pas connecté à ce salon.');

    const waitState = (states, predicate, label, timeout = 15000) =>
      waitUntil(() => states.find(predicate), { timeout, interval: 25, label: `${label} (Socket.IO)` });

    let guestTotal = 0;

    for (let round = 0; round < 5; round += 1) {
      const hostQuestion = await waitState(
        hostStates,
        (s) => s.status === 'playing' && s.game && s.game.phase === 'question' && s.game.round === round,
        `question ${round + 1}`
      );
      await waitState(
        guestStates,
        (s) => s.status === 'playing' && s.game && s.game.phase === 'question' && s.game.round === round,
        `question ${round + 1}`
      );
      assert.equal(hostQuestion.game.question.index, round);
      assert.equal(hostQuestion.game.question.options.length, 4);

      const prompt = hostQuestion.game.question.prompt;
      const rows = queryDb(server.dbPath, 'SELECT correct_index FROM questions WHERE prompt = ? AND active = 1', prompt);
      assert.ok(rows.length >= 1, `Question du seed introuvable : ${prompt}`);
      const correctIndex = rows[0].correct_index;
      const wrongIndex = (correctIndex + 1) % hostQuestion.game.question.options.length;

      if (round === 0) {
        const stale = await emitAck(guestSocket, 'room:answer', { code, round: round + 1, choiceIndex: correctIndex });
        assert.equal(stale.error, 'Cette question n’est plus à jour.');
        const invalid = await emitAck(guestSocket, 'room:answer', { code, round, choiceIndex: 99 });
        assert.equal(invalid.error, 'Réponse invalide.');
        const negative = await emitAck(guestSocket, 'room:answer', { code, round, choiceIndex: -1 });
        assert.equal(negative.error, 'Réponse invalide.');
      }

      // L'hôte répond faux, l'invité répond juste (valeurs de score client ignorées).
      const guestAnswer = await emitAck(guestSocket, 'room:answer', { code, round, choiceIndex: correctIndex, points: 99999, timeMs: 0 });
      assert.equal(guestAnswer.ok, true, JSON.stringify(guestAnswer));
      if (round === 0) {
        const duplicate = await emitAck(guestSocket, 'room:answer', { code, round, choiceIndex: correctIndex });
        assert.equal(duplicate.error, 'Tu as déjà répondu à cette question.');
      }
      const hostAnswer = await emitAck(hostSocket, 'room:answer', { code, round, choiceIndex: wrongIndex });
      assert.equal(hostAnswer.ok, true, JSON.stringify(hostAnswer));

      const resultState = await waitState(
        hostStates,
        (s) => s.status === 'playing' && s.game && s.game.phase === 'result' && s.game.round === round,
        `résultat ${round + 1}`
      );
      const roundResult = resultState.game.roundResult;
      assert.equal(roundResult.round, round);
      assert.equal(roundResult.correctIndex, correctIndex);
      assert.equal(roundResult.answers.length, 2);
      const guestEntry = roundResult.answers.find((a) => a.userId === guestUser.id);
      const hostEntry = roundResult.answers.find((a) => a.userId === hostUser.id);
      assert.equal(guestEntry.correct, true);
      assert.equal(guestEntry.choiceIndex, correctIndex);
      assert.ok(guestEntry.points >= 100 && guestEntry.points <= 150, `Points de manche dans [100, 150] (${guestEntry.points})`);
      assert.ok(guestEntry.timeMs >= 0 && guestEntry.timeMs <= 15750);
      assert.equal(hostEntry.correct, false);
      assert.equal(hostEntry.points, 0);
      assert.equal(hostEntry.choiceIndex, wrongIndex);

      guestTotal += guestEntry.points;
      assert.equal(resultState.players.find((p) => p.id === guestUser.id).score, guestTotal, 'Score cumulé calculé par le serveur');
      assert.equal(resultState.players.find((p) => p.id === hostUser.id).score, 0);
    }

    /* ----------------------------------- Fin de partie ----------------------------------- */

    const finishedHost = await waitState(
      hostStates,
      (s) => s.status === 'finished' && s.result,
      'fin de partie',
      12000
    );
    await waitState(guestStates, (s) => s.status === 'finished' && s.result, 'fin de partie', 12000);
    assert.equal(finishedHost.game, null);
    const result = finishedHost.result;
    assert.equal(result.rounds, 5);
    assert.deepEqual(result.winnerTeams, [1], 'L’équipe de l’invité gagne toutes les manches');
    assert.equal(result.mvp.userId, guestUser.id);
    assert.equal(result.mvp.displayName, guestUser.displayName);
    assert.equal(result.mvp.score, guestTotal);
    assert.equal(result.teamScores.find((t) => t.team === 0).score, 0);
    assert.equal(result.teamScores.find((t) => t.team === 1).score, guestTotal);
    assert.equal(result.teamScores.find((t) => t.team === 1).name, 'Les Bleus');
    assert.equal(result.players.find((p) => p.userId === guestUser.id).score, guestTotal);
    assert.equal(result.players.find((p) => p.userId === hostUser.id).score, 0);

    // Récompenses : +20 pts/+50 XP pour tous, +40 pts/+100 XP pour l'équipe gagnante.
    const hostMe = await host.get('/api/auth/me');
    const guestMe = await guest.get('/api/auth/me');
    assert.equal(hostMe.json.user.points, 20);
    assert.equal(hostMe.json.user.xp, 50);
    assert.equal(guestMe.json.user.points, 60);
    assert.equal(guestMe.json.user.xp, 150);

    // Le défi communautaire « parties en équipe » progresse pour chaque participant.
    const challenges = await guest.get('/api/challenges');
    const community = challenges.json.challenges.find((ch) => ch.scope === 'community' && ch.event === 'team_game');
    assert.ok(community);
    assert.ok(community.progress >= 16, `Progression communautaire mise à jour (${community.progress})`);

    // L'état HTTP reflète exactement le résultat diffusé en temps réel.
    const roomAfter = await guest.get(`/api/rooms/${code}`);
    assert.equal(roomAfter.status, 200);
    assert.equal(roomAfter.json.room.status, 'finished');
    assert.deepEqual(roomAfter.json.room.result, result);

    // Seul l'hôte peut relancer ; les scores repartent à zéro.
    assert.equal((await guest.post(`/api/rooms/${code}/restart`, {})).status, 403);
    const restarted = await host.post(`/api/rooms/${code}/restart`, {});
    assert.equal(restarted.status, 200, restarted.text);
    assert.equal(restarted.json.room.status, 'lobby');
    assert.equal(restarted.json.room.result, null);
    assert.ok(restarted.json.room.players.every((p) => p.score === 0));
  } finally {
    for (const socket of sockets) {
      try {
        socket.close();
      } catch {
        // Ignoré.
      }
    }
  }
});

test('Salon : départ, exclusion, transfert d’hôte et suppression du salon', { timeout: 15000 }, async () => {
  const host = new ApiClient(server.baseUrl);
  const hostUser = await host.register('lifeh');
  const guest = new ApiClient(server.baseUrl);
  const guestUser = await guest.register('lifeg');

  const room = await host.post('/api/rooms', { name: 'Salon éphémère', teamCount: 2, maxPlayers: 4 });
  assert.equal(room.status, 201, room.text);
  const code = room.json.room.code;
  const join = await guest.post('/api/rooms/join', { code: code.toLowerCase() });
  assert.equal(join.status, 200, join.text);
  assert.equal(join.json.room.players.length, 2);

  // Un invité ne peut pas exclure l'hôte ; l'hôte peut exclure l'invité.
  assert.equal((await guest.delete(`/api/rooms/${code}/players/${hostUser.id}`)).status, 403);
  const kicked = await host.delete(`/api/rooms/${code}/players/${guestUser.id}`);
  assert.equal(kicked.status, 200, kicked.text);
  assert.equal(kicked.json.room.players.length, 1);
  assert.equal((await guest.get(`/api/rooms/${code}`)).status, 403);

  // L'invité revient par le code, puis l'hôte part : l'hôte est transféré au joueur restant.
  assert.equal((await guest.post('/api/rooms/join', { code })).status, 200);
  const left = await host.post(`/api/rooms/${code}/leave`, {});
  assert.equal(left.status, 200, left.text);
  assert.equal(left.json.room.hostId, guestUser.id);
  assert.equal(left.json.room.players.length, 1);
  assert.equal(left.json.room.players[0].isHost, true);
  assert.equal(left.json.room.players[0].id, guestUser.id);

  // Le dernier joueur part : le salon est supprimé.
  const lastLeft = await guest.post(`/api/rooms/${code}/leave`, {});
  assert.equal(lastLeft.status, 200, lastLeft.text);
  assert.equal(lastLeft.json.room, null);
  assert.equal((await guest.get(`/api/rooms/${code}`)).status, 404);
  assert.equal((await guest.post('/api/rooms/join', { code })).status, 404);
});
