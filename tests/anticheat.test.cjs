'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, ApiClient, waitUntil } = require('./helpers/server.cjs');

let server;

before(async () => {
  server = await startTestServer();
});

after(async () => {
  if (server) await server.stop();
});

function newClient() {
  return new ApiClient(server.baseUrl);
}

test('Les anciennes routes de score mémoire/réflexes ont disparu et les jeux exigent une session', async () => {
  const c = newClient();
  await c.register('old');
  for (const route of ['/api/minigames/memory/complete', '/api/minigames/reflex/complete']) {
    const res = await c.post(route, { gameId: 'x', moves: 1, durationMs: 0, averageMs: 1, attempts: [1, 1, 1] });
    assert.equal(res.status, 404, `${route} ne doit plus exister`);
    assert.ok(res.json && typeof res.json.error === 'string');
  }
  const anon = newClient();
  assert.equal((await anon.post('/api/minigames/memory/start', {})).status, 401);
  assert.equal((await anon.post('/api/minigames/memory/flip', {})).status, 401);
  assert.equal((await anon.post('/api/minigames/reflex/start', {})).status, 401);
  assert.equal((await anon.post('/api/minigames/reflex/click', {})).status, 401);
  assert.equal((await anon.get('/api/minigames/reflex/abc/state')).status, 401);
});

test('Mémoire : cartes révélées une par une, coups/durée/score calculés par le serveur, triche client ignorée', { timeout: 30000 }, async () => {
  const a = newClient();
  await a.register('mema');
  const b = newClient();
  await b.register('memb');

  const detail = await a.get('/api/minigames/memory');
  assert.equal(detail.status, 200);
  const basePoints = detail.json.game.rewardPoints;
  const baseXp = detail.json.game.rewardXp;
  assert.ok(basePoints > 0 && baseXp > 0);

  const start = await a.post('/api/minigames/memory/start', { score: 999999, moves: 1, durationMs: 0 });
  assert.equal(start.status, 201, start.text);
  assert.equal(start.json.pairs, 6);
  assert.equal(start.json.cards.length, 12);
  for (const card of start.json.cards) {
    assert.deepEqual(Object.keys(card), ['index'], 'Le serveur ne révèle que les index des cartes');
  }
  assert.ok(!/icon|pair/i.test(JSON.stringify(start.json.cards)), 'Aucune icône envoyée avant les retours de carte');
  const gameId = start.json.gameId;

  // Parties isolées : un autre joueur ne peut ni retourner ni terminer cette grille.
  assert.equal((await b.post('/api/minigames/memory/flip', { gameId, index: 0 })).status, 409);
  for (const bad of [-1, 12, 1.5, 'abc']) {
    assert.equal((await a.post('/api/minigames/memory/flip', { gameId, index: bad })).status, 400, `Index invalide refusé : ${bad}`);
  }

  const known = new Map();
  const matched = new Set();
  let openIndex = null;
  let moves = 0;
  let final = null;
  let testedDoubleOpen = false;
  let testedMatchedFlip = false;
  for (let guard = 0; guard < 80 && !final; guard += 1) {
    let target;
    if (openIndex === null) {
      const byIcon = new Map();
      for (const [idx, icon] of known) {
        if (matched.has(idx)) continue;
        if (!byIcon.has(icon)) byIcon.set(icon, []);
        byIcon.get(icon).push(idx);
      }
      const knownPair = [...byIcon.values()].find((indices) => indices.length >= 2);
      target = knownPair ? knownPair[0] : [...Array(12).keys()].find((i) => !matched.has(i) && !known.has(i));
      if (target === undefined) target = [...Array(12).keys()].find((i) => !matched.has(i));
    } else {
      const openIcon = known.get(openIndex);
      target = [...known.entries()].find(([idx, icon]) => idx !== openIndex && icon === openIcon && !matched.has(idx))?.[0];
      if (target === undefined) target = [...Array(12).keys()].find((i) => !matched.has(i) && i !== openIndex && !known.has(i));
      if (target === undefined) target = [...Array(12).keys()].find((i) => !matched.has(i) && i !== openIndex);
    }

    // Le client tente d'imposer score, coups, durée et récompenses : tout doit être ignoré.
    const res = await a.post('/api/minigames/memory/flip', {
      gameId,
      index: target,
      score: 999999,
      moves: 1,
      durationMs: 0,
      pointsAwarded: 99999,
      xpAwarded: 99999,
      user: { points: 99999 },
    });
    assert.equal(res.status, 200, `Retour de la carte ${target} : ${res.text}`);
    assert.equal(res.json.card.index, target);
    assert.equal(typeof res.json.card.icon, 'string');
    known.set(target, res.json.card.icon);

    if (res.json.phase === 'first') {
      assert.equal(openIndex, null, 'Une seule carte peut être ouverte à la fois');
      if (!testedDoubleOpen) {
        testedDoubleOpen = true;
        const twice = await a.post('/api/minigames/memory/flip', { gameId, index: target });
        assert.equal(twice.status, 400, 'Impossible de retourner deux fois la même carte ouverte');
        assert.equal(twice.json.error, 'Cette carte est déjà retournée.');
      }
      openIndex = target;
    } else {
      assert.equal(res.json.phase, 'second');
      moves += 1;
      assert.equal(res.json.moves, moves, 'Le nombre de coups est compté par le serveur');
      if (res.json.matched) {
        assert.equal(res.json.matchedIndices.length, 2);
        for (const idx of res.json.matchedIndices) matched.add(idx);
        if (!testedMatchedFlip) {
          testedMatchedFlip = true;
          const again = await a.post('/api/minigames/memory/flip', { gameId, index: res.json.matchedIndices[0] });
          assert.equal(again.status, 400, 'Impossible de retourner une carte déjà appariée');
          assert.equal(again.json.error, 'Cette carte est déjà retournée.');
        }
      }
      openIndex = null;
      if (res.json.finished) final = res.json;
    }
  }

  assert.ok(final, 'La partie de mémoire doit se terminer');
  assert.equal(matched.size, 12);
  const r = final.result;
  assert.equal(final.finished, true);
  assert.equal(r.moves, moves);
  assert.ok(moves >= 6, 'Il faut au moins 6 coups pour 6 paires');
  assert.ok(Number.isInteger(r.durationMs) && r.durationMs >= 0);
  assert.equal(r.score, Math.max(0, 1000 - moves * 25 - Math.floor(r.durationMs / 1000) * 3), 'Score recalculé à partir des coups et de la durée serveur');
  assert.notEqual(r.score, 999999);
  let ratio = moves <= 7 ? 1 : moves <= 9 ? 0.85 : moves <= 12 ? 0.65 : moves <= 16 ? 0.45 : 0.25;
  if (r.durationMs > 120000) ratio *= 0.7;
  assert.equal(r.pointsAwarded, Math.round(basePoints * ratio), 'Récompense en points exacte (barème serveur)');
  assert.equal(r.xpAwarded, Math.round(baseXp * ratio), 'Récompense en XP exacte (barème serveur)');
  assert.notEqual(r.pointsAwarded, 99999);
  assert.equal(r.capped, false);
  assert.equal(r.user.points, r.pointsAwarded);
  assert.equal(r.user.xp, r.xpAwarded);
  assert.equal(r.stats.plays, 1);

  // La partie est supprimée dès qu'elle est terminée.
  assert.equal((await a.post('/api/minigames/memory/flip', { gameId, index: 0 })).status, 409);

  // Une partie neuve reste possible.
  const restart = await a.post('/api/minigames/memory/start', {});
  assert.equal(restart.status, 201);
  assert.notEqual(restart.json.gameId, gameId);
});

test('Réflexes : faux départ détecté, temps de réaction mesuré côté serveur, triche client ignorée', { timeout: 45000 }, async () => {
  const a = newClient();
  await a.register('refa');
  const b = newClient();
  await b.register('refb');

  const detail = await a.get('/api/minigames/reflex');
  assert.equal(detail.status, 200);
  const basePoints = detail.json.game.rewardPoints;
  const baseXp = detail.json.game.rewardXp;
  assert.ok(basePoints > 0 && baseXp > 0);

  const start = await a.post('/api/minigames/reflex/start', { reaction: 0, averageMs: 1 });
  assert.equal(start.status, 201, start.text);
  assert.equal(start.json.totalRounds, 3);
  assert.equal(start.json.roundNumber, 1);
  const gameId = start.json.gameId;

  // Juste après le lancement, le signal n'est pas encore vert (délai aléatoire de 3 à 5 s).
  const early = await a.get(`/api/minigames/reflex/${gameId}/state`);
  assert.equal(early.status, 200);
  assert.equal(early.json.ready, false);
  assert.equal(early.json.roundNumber, 1);
  assert.equal(early.json.totalRounds, 3);
  assert.deepEqual(early.json.attempts, []);

  // Parties isolées par joueur.
  assert.equal((await b.get(`/api/minigames/reflex/${gameId}/state`)).status, 409);
  const bClick = await b.post('/api/minigames/reflex/click', { gameId, reaction: 1 });
  assert.equal(bClick.status, 409);
  assert.equal((await b.post('/api/minigames/reflex/click', { gameId: 'inconnu' })).status, 409);

  // Clic avant le vert : faux départ compté, aucune manche validée.
  const tooSoon = await a.post('/api/minigames/reflex/click', { gameId, reaction: 1, averageMs: 1, attempts: [1, 1, 1] });
  assert.equal(tooSoon.status, 200);
  assert.equal(tooSoon.json.tooSoon, true);
  assert.equal(tooSoon.json.falseStarts, 1);
  assert.equal(tooSoon.json.finished, false);
  assert.deepEqual(tooSoon.json.attempts, []);

  const seen = [];
  let last = null;
  for (let round = 0; round < 3; round += 1) {
    await waitUntil(
      async () => {
        const state = await a.get(`/api/minigames/reflex/${gameId}/state`);
        return state.status === 200 && state.json.ready === true;
      },
      { timeout: 9000, interval: 60, label: `signal vert de la manche ${round + 1}` }
    );

    // Valeurs fantaisistes envoyées par le client : le serveur doit les ignorer.
    const clickStartedAt = Date.now();
    const click = await a.post('/api/minigames/reflex/click', {
      gameId,
      reaction: 0,
      averageMs: 999999,
      attempts: [999999],
      score: 1,
      pointsAwarded: 99999,
      xpAwarded: 99999,
    });
    const clickElapsed = Date.now() - clickStartedAt;
    assert.equal(click.status, 200, click.text);
    assert.equal(click.json.tooSoon, false);
    assert.ok(Number.isInteger(click.json.reaction) && click.json.reaction >= 1);
    assert.ok(
      click.json.reaction <= clickElapsed + 1000,
      `Temps de réaction cohérent avec l’attente réelle (${click.json.reaction} ms mesurés pour ${clickElapsed} ms côté client)`
    );
    assert.notEqual(click.json.averageMs, 999999);
    seen.push(click.json.reaction);
    last = click.json;

    if (round < 2) {
      assert.equal(click.json.finished, false);
      assert.deepEqual(click.json.attempts, seen, 'Le serveur conserve ses propres mesures');
      assert.equal(click.json.roundNumber, round + 1);
    }
  }

  assert.equal(last.finished, true);
  assert.equal(last.attempts.length, 3);
  assert.deepEqual(last.attempts, seen);
  const averageMs = Math.round(seen.reduce((sum, value) => sum + value, 0) / 3);
  assert.equal(last.averageMs, averageMs, 'Moyenne recalculée à partir des mesures serveur');
  assert.ok(['Éclair', 'Très rapide', 'Rapide', 'Correct', 'À entraîner'].includes(last.rating));
  const ratio = averageMs <= 230 ? 1 : averageMs <= 300 ? 0.8 : averageMs <= 400 ? 0.6 : averageMs <= 550 ? 0.4 : 0.2;
  assert.equal(last.pointsAwarded, Math.round(basePoints * ratio));
  assert.equal(last.xpAwarded, Math.round(baseXp * ratio));
  assert.equal(last.capped, false);
  assert.equal(last.user.points, last.pointsAwarded);
  assert.equal(last.user.xp, last.xpAwarded);
  assert.equal(last.stats.plays, 1);

  // Partie supprimée après la 3e manche.
  assert.equal((await a.get(`/api/minigames/reflex/${gameId}/state`)).status, 409);
  assert.equal((await b.get(`/api/minigames/reflex/${gameId}/state`)).status, 409);

  // La partie de l'autre joueur n'a pas été touchée : sa propre partie démarre normalement.
  const bStart = await b.post('/api/minigames/reflex/start', {});
  assert.equal(bStart.status, 201);
  assert.notEqual(bStart.json.gameId, gameId);
});
