'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const {
  startTestServer,
  ApiClient,
  queryDb,
  waitUntil,
  DEMO_PASSWORD,
} = require('./helpers/server.cjs');

let server;

before(async () => {
  server = await startTestServer();
});

after(async () => {
  if (server) await server.stop();
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

test('Notifications en direct : invitations de salon', { timeout: 30000 }, async () => {
  const host = new ApiClient(server.baseUrl);
  const hostUser = await host.register('livehost');
  const guest = new ApiClient(server.baseUrl);
  const guestUser = await guest.register('liveguest');
  const outsider = new ApiClient(server.baseUrl);
  await outsider.register('liveoutsider');

  const guestSocket = await connectSocket(guest);
  const outsiderSocket = await connectSocket(outsider);
  const guestInvites = [];
  const guestInviteLists = [];
  const outsiderEvents = [];
  guestSocket.on('room:invite', (payload) => guestInvites.push(payload));
  guestSocket.on('room:invites', (payload) => guestInviteLists.push(payload.invites));
  outsiderSocket.on('room:invite', (payload) => outsiderEvents.push(payload));
  outsiderSocket.on('room:invites', (payload) => outsiderEvents.push(payload));

  try {
    const created = await host.post('/api/rooms', { name: 'Salon en direct', teamCount: 2, maxPlayers: 4 });
    assert.equal(created.status, 201, created.text);
    const code = created.json.room.code;

    const invited = await host.post(`/api/rooms/${code}/invite`, { userId: guestUser.id });
    assert.equal(invited.status, 201, invited.text);

    // Toast ciblé sur l'invité, avec toutes les infos utiles.
    const inviteEvent = await waitUntil(() => guestInvites[0], { label: 'événement room:invite' });
    const invite = inviteEvent.invite;
    assert.equal(invite.code, code);
    assert.equal(invite.name, 'Salon en direct');
    assert.equal(invite.hostName, hostUser.displayName);
    assert.equal(invite.teamCount, 2);
    assert.equal(invite.playerCount, 1);
    assert.equal(invite.roomStatus, 'lobby');
    assert.ok(Number.isInteger(invite.id));
    assert.equal(invite.teamNames.length, 2);
    assert.ok(invite.invitedAt);

    // Liste complète poussée en direct (badge de la cloche + page Jeux en équipe).
    const firstList = await waitUntil(
      () => guestInviteLists.find((list) => list.some((item) => item.code === code)),
      { label: 'liste des invitations avec le nouveau salon' }
    );
    assert.equal(firstList.length, 1);
    assert.equal(firstList[0].id, invite.id);

    await sleep(250);
    assert.equal(outsiderEvents.length, 0, 'Les notifications d’invitation restent ciblées sur l’invité');

    // Refus : la liste se vide en direct.
    const declined = await guest.post(`/api/rooms/invites/${invite.id}/respond`, { accept: false });
    assert.equal(declined.status, 200, declined.text);
    await waitUntil(() => {
      const last = guestInviteLists.at(-1);
      return last && last.length === 0;
    }, { label: 'liste vide après refus' });

    // Nouvelle invitation puis démarrage de la partie : l'invitation est retirée en direct.
    assert.equal((await host.post(`/api/rooms/${code}/invite`, { userId: guestUser.id })).status, 201);
    await waitUntil(() => guestInvites.length === 2, { label: 'seconde invitation' });
    await waitUntil(() => {
      const last = guestInviteLists.at(-1);
      return last && last.length === 1 && last[0].code === code;
    }, { label: 'seconde liste avec invitation' });
    const started = await host.post(`/api/rooms/${code}/start`, {});
    assert.equal(started.status, 200, started.text);
    await waitUntil(() => {
      const last = guestInviteLists.at(-1);
      return last && last.length === 0;
    }, { label: 'invitation retirée au démarrage de la partie' });
    assert.equal(guestInvites.length, 2, 'Aucun nouveau toast pour un simple retrait');
    assert.equal(queryDb(server.dbPath, 'SELECT status FROM room_invites WHERE id = ?', invite.id)[0].status, 'declined');

    // Salon supprimé (l'hôte seul quitte) : l'invitation disparaît aussi en direct.
    const second = await host.post('/api/rooms', { name: 'Salon éphémère', teamCount: 2, maxPlayers: 4 });
    assert.equal(second.status, 201, second.text);
    const code2 = second.json.room.code;
    assert.equal((await host.post(`/api/rooms/${code2}/invite`, { userId: guestUser.id })).status, 201);
    await waitUntil(() => guestInvites.length === 3, { label: 'invitation au salon éphémère' });
    await waitUntil(() => {
      const last = guestInviteLists.at(-1);
      return last && last.length === 1 && last[0].code === code2;
    }, { label: 'liste avec le salon éphémère' });
    const left = await host.post(`/api/rooms/${code2}/leave`, {});
    assert.equal(left.status, 200, left.text);
    assert.equal(left.json.room, null);
    await waitUntil(() => {
      const last = guestInviteLists.at(-1);
      return last && last.length === 0;
    }, { label: 'invitation retirée après suppression du salon' });
    await sleep(250);
    assert.equal(outsiderEvents.length, 0, 'Toujours aucune fuite vers un autre joueur');

    // Accepter une invitation vide la liste en direct et ajoute le joueur au salon.
    const third = await host.post('/api/rooms', { name: 'Salon accepté', teamCount: 2, maxPlayers: 4 });
    assert.equal(third.status, 201, third.text);
    const code3 = third.json.room.code;
    assert.equal((await host.post(`/api/rooms/${code3}/invite`, { userId: guestUser.id })).status, 201);
    await waitUntil(() => guestInvites.length === 4, { label: 'invitation au salon accepté' });
    const list3 = await waitUntil(() => {
      const last = guestInviteLists.at(-1);
      return last && last.length === 1 && last[0].code === code3 ? last : null;
    }, { label: 'liste avec le salon accepté' });
    const accepted = await guest.post(`/api/rooms/invites/${list3[0].id}/respond`, { accept: true });
    assert.equal(accepted.status, 200, accepted.text);
    assert.ok(accepted.json.room.players.some((p) => p.id === guestUser.id));
    await waitUntil(() => {
      const last = guestInviteLists.at(-1);
      return last && last.length === 0;
    }, { label: 'liste vide après acceptation' });
    assert.equal(queryDb(server.dbPath, 'SELECT status FROM room_invites WHERE id = ?', list3[0].id)[0].status, 'accepted');

    // Rejoindre avec le code accepte aussi l'invitation et vide la liste en direct.
    const fourth = await host.post('/api/rooms', { name: 'Salon par code', teamCount: 2, maxPlayers: 4 });
    assert.equal(fourth.status, 201, fourth.text);
    const code4 = fourth.json.room.code;
    assert.equal((await host.post(`/api/rooms/${code4}/invite`, { userId: guestUser.id })).status, 201);
    await waitUntil(() => guestInvites.length === 5, { label: 'invitation au salon par code' });
    const list4 = await waitUntil(() => {
      const last = guestInviteLists.at(-1);
      return last && last.length === 1 && last[0].code === code4 ? last : null;
    }, { label: 'liste avec le salon par code' });
    const joined = await guest.post('/api/rooms/join', { code: code4 });
    assert.equal(joined.status, 200, joined.text);
    assert.ok(joined.json.room.players.some((p) => p.id === guestUser.id));
    await waitUntil(() => {
      const last = guestInviteLists.at(-1);
      return last && last.length === 0;
    }, { label: 'liste vide après connexion par code' });
    assert.equal(queryDb(server.dbPath, 'SELECT status FROM room_invites WHERE id = ?', list4[0].id)[0].status, 'accepted');
  } finally {
    guestSocket.close();
    outsiderSocket.close();
  }
});

test('Notifications en direct : défis terminés (personnel et communautaire)', { timeout: 30000 }, async () => {
  const admin = new ApiClient(server.baseUrl);
  const adminLogin = await admin.post('/api/auth/login', { identifier: 'admin@funzone.gg', password: DEMO_PASSWORD });
  assert.equal(adminLogin.status, 200, adminLogin.text);

  const p1 = new ApiClient(server.baseUrl);
  await p1.register('livech1');
  const p2 = new ApiClient(server.baseUrl);
  await p2.register('livech2');

  const s1 = await connectSocket(p1);
  const s2 = await connectSocket(p2);
  const events1 = [];
  const events2 = [];
  s1.on('challenge:completed', (payload) => events1.push(payload.challenge));
  s2.on('challenge:completed', (payload) => events2.push(payload.challenge));

  try {
    const dailyRes = await admin.post('/api/admin/challenges', {
      title: 'Défi en direct',
      description: 'Notification de test',
      scope: 'daily',
      event: 'roulette_spin',
      target: 1,
      rewardPoints: 15,
      rewardXp: 30,
      icon: 'target',
    });
    assert.equal(dailyRes.status, 201, dailyRes.text);
    const dailyId = dailyRes.json.id;

    // Un tour de roulette termine le défi personnel du joueur 1.
    const spin1 = await p1.post('/api/roulette/spin', {});
    assert.equal(spin1.status, 200, spin1.text);
    const dailyNotif = await waitUntil(() => events1.find((c) => c.id === dailyId), { label: 'notification du défi personnel' });
    assert.deepEqual(
      {
        title: dailyNotif.title,
        scope: dailyNotif.scope,
        event: dailyNotif.event,
        progress: dailyNotif.progress,
        target: dailyNotif.target,
        completed: dailyNotif.completed,
        claimed: dailyNotif.claimed,
        claimable: dailyNotif.claimable,
        rewardPoints: dailyNotif.rewardPoints,
        rewardXp: dailyNotif.rewardXp,
      },
      {
        title: 'Défi en direct',
        scope: 'daily',
        event: 'roulette_spin',
        progress: 1,
        target: 1,
        completed: true,
        claimed: false,
        claimable: true,
        rewardPoints: 15,
        rewardXp: 30,
      }
    );
    await sleep(250);
    assert.ok(!events2.some((c) => c.id === dailyId), 'Le défi personnel ne part qu’au joueur concerné');

    // Deuxième tour : pas de nouvelle notification pour un défi déjà terminé.
    assert.equal((await p1.post('/api/roulette/spin', {})).status, 200);
    await sleep(250);
    assert.equal(events1.filter((c) => c.id === dailyId).length, 1);

    // Mission communautaire : le premier tour suivant la termine pour tout le monde connecté.
    const communityRes = await admin.post('/api/admin/challenges', {
      title: 'Mission en direct',
      description: 'Mission collective de test',
      scope: 'community',
      event: 'roulette_spin',
      target: 1,
      rewardPoints: 10,
      rewardXp: 20,
      icon: 'target',
    });
    assert.equal(communityRes.status, 201, communityRes.text);
    const communityId = communityRes.json.id;

    const spin2 = await p2.post('/api/roulette/spin', {});
    assert.equal(spin2.status, 200, spin2.text);
    const communityNotif1 = await waitUntil(() => events1.find((c) => c.id === communityId), { label: 'mission collective reçue par le joueur 1' });
    const communityNotif2 = await waitUntil(() => events2.find((c) => c.id === communityId), { label: 'mission collective reçue par le joueur 2' });
    for (const notif of [communityNotif1, communityNotif2]) {
      assert.equal(notif.title, 'Mission en direct');
      assert.equal(notif.scope, 'community');
      assert.equal(notif.progress, 1);
      assert.equal(notif.target, 1);
      assert.equal(notif.completed, true);
      assert.equal(notif.claimable, true);
      assert.equal(notif.rewardPoints, 10);
      assert.equal(notif.rewardXp, 20);
    }

    // Le tour du joueur 2 termine aussi son propre défi quotidien : il reste le seul à le recevoir.
    const dailyNotif2 = await waitUntil(() => events2.find((c) => c.id === dailyId), { label: 'défi personnel du joueur 2' });
    assert.equal(dailyNotif2.title, 'Défi en direct');
    await sleep(250);
    assert.equal(events1.filter((c) => c.id === dailyId).length, 1, 'Le défi personnel du joueur 2 ne part pas au joueur 1');
    assert.equal(events1.filter((c) => c.id === communityId).length, 1, 'La mission collective n’est publiée qu’une fois');
    assert.equal(events2.filter((c) => c.id === communityId).length, 1);
  } finally {
    s1.close();
    s2.close();
  }
});
