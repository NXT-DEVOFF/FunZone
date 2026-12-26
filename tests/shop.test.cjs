'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { startTestServer, ApiClient, queryDb, DEMO_PASSWORD } = require('./helpers/server.cjs');

const ROOT = path.resolve(__dirname, '..');

async function login(baseUrl, identifier) {
  const client = new ApiClient(baseUrl);
  const res = await client.post('/api/auth/login', { identifier, password: DEMO_PASSWORD });
  assert.equal(res.status, 200, res.text);
  return client;
}

function itemByName(items, category, name) {
  const item = items.find((entry) => entry.category === category && entry.name === name);
  assert.ok(item, `Article introuvable : ${category}/${name}`);
  return item;
}

test('Boutique : migration d’une base existante (colonnes équipées, tables et catalogue de départ)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'funzone-shop-mig-'));
  const dbFile = path.join(tmpDir, 'ancienne-base.db');
  try {
    // Ancienne base : table users sans les colonnes d'équipement, aucune table boutique.
    const { DatabaseSync } = require('node:sqlite');
    const old = new DatabaseSync(dbFile);
    old.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'player',
        xp INTEGER NOT NULL DEFAULT 0,
        points INTEGER NOT NULL DEFAULT 0,
        banned INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO users (username, display_name, points) VALUES ('ancien', 'Ancien', 42);
    `);
    old.close();

    const script = `
      const { db } = require('./server/db.js');
      const { ensureShopCatalog } = require('./server/seed.js');
      const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
      const first = ensureShopCatalog();
      const count1 = db.prepare('SELECT COUNT(*) AS c FROM shop_items').get().c;
      const second = ensureShopCatalog();
      const count2 = db.prepare('SELECT COUNT(*) AS c FROM shop_items').get().c;
      const old = db.prepare("SELECT username, points FROM users WHERE username = 'ancien'").get();
      console.log(JSON.stringify({ cols, tables, first, second, count1, count2, old }));
    `;
    const res = spawnSync(process.execPath, ['-e', script], {
      cwd: ROOT,
      env: { ...process.env, DB_PATH: dbFile, NODE_ENV: 'test' },
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout.trim().split('\n').pop());
    for (const col of ['equipped_title_id', 'equipped_color_id', 'equipped_frame_id']) {
      assert.ok(out.cols.includes(col), `Colonne ${col} ajoutée`);
    }
    assert.ok(out.tables.includes('shop_items') && out.tables.includes('user_inventory'));
    assert.equal(out.first, true, 'Catalogue installé une première fois');
    assert.equal(out.count1, 20);
    assert.equal(out.second, false, 'Catalogue non réinstallé ensuite');
    assert.equal(out.count2, 20);
    assert.deepEqual(out.old, { username: 'ancien', points: 42 }, 'Les comptes existants sont conservés');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Boutique : catalogue, achat, équipement et solde de points', async () => {
  const srv = await startTestServer();
  try {
    const anon = new ApiClient(srv.baseUrl);
    assert.equal((await anon.get('/api/shop')).status, 401);
    assert.equal((await anon.post('/api/shop/purchase', { itemId: 1 })).status, 401);
    assert.equal((await anon.put('/api/shop/equipped', { slot: 'title', itemId: 1 })).status, 401);

    const nova = await login(srv.baseUrl, 'nova');
    const me = await nova.get('/api/auth/me');
    assert.equal(me.status, 200);
    const novaUser = me.json.user;
    assert.equal(novaUser.equipped.title.name, 'Légende de FUNZONE');
    assert.equal(novaUser.equipped.color.value, '#f472b6');
    assert.equal(novaUser.equipped.frame.value, 'galaxy');

    const catalog = await nova.get('/api/shop');
    assert.equal(catalog.status, 200);
    assert.equal(catalog.json.points, novaUser.points);
    assert.equal(catalog.json.items.length, 20, 'Catalogue de départ complet');
    assert.deepEqual(
      ['title', 'color', 'frame'].map((cat) => catalog.json.items.filter((i) => i.category === cat).length),
      [5, 7, 8]
    );
    assert.equal(catalog.json.items[0].category, 'title');
    assert.equal(catalog.json.items.at(-1).category, 'frame');
    assert.equal(catalog.json.equipped.title.value, 'Légende de FUNZONE');
    assert.equal(catalog.json.inventoryCount, 3, 'Collection de démonstration de Nova');
    for (const item of catalog.json.items) {
      assert.ok(item.price >= 1);
      assert.equal(typeof item.owned, 'boolean');
      assert.equal(typeof item.equipped, 'boolean');
      assert.equal(item.active, true);
    }

    const rookie = itemByName(catalog.json.items, 'title', 'Rookie');
    const violet = itemByName(catalog.json.items, 'color', 'Violet néon');
    const neon = itemByName(catalog.json.items, 'frame', 'Cadre Néon');
    const machine = itemByName(catalog.json.items, 'title', 'Machine à défis');
    assert.equal(rookie.owned, false);
    assert.equal(rookie.price, 60);

    // Achat d'un titre alors qu'un autre titre est déjà équipé : pas d'équipement automatique.
    const pointsBefore = novaUser.points;
    const bought = await nova.post('/api/shop/purchase', { itemId: rookie.id });
    assert.equal(bought.status, 200, bought.text);
    assert.equal(bought.json.ok, true);
    assert.equal(bought.json.autoEquipped, false);
    assert.equal(bought.json.user.points, pointsBefore - rookie.price);
    assert.equal(bought.json.user.equipped.title.name, 'Légende de FUNZONE');
    assert.match(bought.json.message, /rejoint ta collection/);

    const afterBuy = await nova.get('/api/auth/me');
    assert.equal(afterBuy.json.user.points, pointsBefore - rookie.price);

    // Achat en double refusé, sans nouveau débit.
    const duplicate = await nova.post('/api/shop/purchase', { itemId: rookie.id });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.json.code, 'already_owned');
    assert.equal((await nova.get('/api/auth/me')).json.user.points, pointsBefore - rookie.price);

    // La dépense apparaît dans l'historique du profil.
    const profile = await nova.get(`/api/users/${novaUser.id}`);
    assert.equal(profile.status, 200);
    assert.ok(
      profile.json.recentActivity.some((a) => a.reason === 'Achat boutique — Rookie' && a.points === -60 && a.category === 'shop'),
      'Transaction d’achat visible dans l’activité récente'
    );

    // Équipement d'un article possédé, puis retrait.
    const equip = await nova.put('/api/shop/equipped', { slot: 'title', itemId: rookie.id });
    assert.equal(equip.status, 200, equip.text);
    assert.equal(equip.json.user.equipped.title.value, 'Rookie');
    assert.equal(equip.json.equipped.title.value, 'Rookie');
    assert.match(equip.json.message, /Titre équipé/);
    assert.equal((await nova.get('/api/auth/me')).json.user.equipped.title.value, 'Rookie');

    const unequip = await nova.put('/api/shop/equipped', { slot: 'title', itemId: null });
    assert.equal(unequip.status, 200);
    assert.equal(unequip.json.user.equipped.title, null);
    assert.match(unequip.json.message, /Titre retiré/);

    // Article non possédé, mauvaise catégorie, emplacement ou article invalide.
    const notOwned = await nova.put('/api/shop/equipped', { slot: 'title', itemId: machine.id });
    assert.equal(notOwned.status, 403);
    assert.equal(notOwned.json.code, 'not_owned');
    const wrongCategory = await nova.put('/api/shop/equipped', { slot: 'color', itemId: rookie.id });
    assert.equal(wrongCategory.status, 400);
    assert.equal(wrongCategory.json.code, 'wrong_category');
    // Emplacements malformés ou hérités du prototype d'objet : 400, jamais 500.
    for (const badSlot of ['badge', '', 'toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      assert.equal((await nova.put('/api/shop/equipped', { slot: badSlot, itemId: rookie.id })).status, 400, `slot ${badSlot}`);
    }
    // Identifiants d'article stricts : ni texte mélangé, ni décimale, ni tableau.
    for (const badId of ['abc', '1abc', '1.9', '0', 0, -1, 1.5, [1], {}]) {
      assert.equal((await nova.post('/api/shop/purchase', { itemId: badId })).status, 400, `achat itemId ${JSON.stringify(badId)}`);
      assert.equal((await nova.put('/api/shop/equipped', { slot: 'title', itemId: badId })).status, 400, `équipement itemId ${JSON.stringify(badId)}`);
    }
    assert.equal((await nova.get('/api/auth/me')).json.user.points, pointsBefore - rookie.price, 'Aucun débit sur identifiant invalide');
    assert.equal((await nova.put('/api/shop/equipped', { slot: 'title', itemId: 99999 })).status, 404);
    assert.equal((await nova.post('/api/shop/purchase', { itemId: 99999 })).status, 404);

    // Achat couleur + cadre, équipement des trois catégories.
    const colorRes = await nova.post('/api/shop/purchase', { itemId: violet.id });
    assert.equal(colorRes.status, 200, colorRes.text);
    assert.equal(colorRes.json.autoEquipped, false);
    const frameRes = await nova.post('/api/shop/purchase', { itemId: neon.id });
    assert.equal(frameRes.status, 200, frameRes.text);
    assert.equal(frameRes.json.autoEquipped, false);

    const equipColor = await nova.put('/api/shop/equipped', { slot: 'color', itemId: violet.id });
    assert.equal(equipColor.status, 200);
    assert.equal(equipColor.json.user.equipped.color.value, '#a78bfa');
    assert.match(equipColor.json.message, /Couleur de profil équipée/);
    const equipFrame = await nova.put('/api/shop/equipped', { slot: 'frame', itemId: neon.id });
    assert.equal(equipFrame.status, 200);
    assert.equal(equipFrame.json.user.equipped.frame.value, 'neon');
    assert.match(equipFrame.json.message, /Cadre d’avatar équipé/);
    await nova.put('/api/shop/equipped', { slot: 'title', itemId: rookie.id });

    // Le look équipé est exposé dans le classement, l'accueil public et la boutique.
    const board = await anon.get('/api/leaderboard?period=all&limit=50');
    const novaEntry = board.json.top.find((entry) => entry.user.id === novaUser.id);
    assert.ok(novaEntry);
    assert.equal(novaEntry.user.equipped.title.value, 'Rookie');
    assert.equal(novaEntry.user.equipped.color.value, '#a78bfa');
    assert.equal(novaEntry.user.equipped.frame.value, 'neon');

    const overview = await anon.get('/api/public/overview');
    assert.equal(overview.json.topPlayers[0].equipped.frame.value, 'neon');

    const catalogAfter = await nova.get('/api/shop');
    const flags = Object.fromEntries(catalogAfter.json.items.map((item) => [item.id, item]));
    assert.equal(flags[rookie.id].owned, true);
    assert.equal(flags[rookie.id].equipped, true);
    assert.equal(flags[violet.id].equipped, true);
    assert.equal(flags[neon.id].equipped, true);
    assert.equal(catalogAfter.json.inventoryCount, 6);
    assert.equal(catalogAfter.json.points, pointsBefore - 60 - 100 - 150);

    // Le solde restant est cohérent avec l'historique des transactions de boutique.
    const spent = queryDb(srv.dbPath, "SELECT points FROM point_transactions WHERE user_id = ? AND category = 'shop' ORDER BY id", novaUser.id);
    assert.deepEqual(spent.map((row) => row.points), [-60, -100, -150]);
  } finally {
    await srv.stop();
  }
});

test('Boutique : points insuffisants, équipement automatique et solde exact', async () => {
  const srv = await startTestServer();
  try {
    const admin = await login(srv.baseUrl, 'admin@funzone.gg');
    const player = new ApiClient(srv.baseUrl);
    const user = await player.register('shopper');
    assert.equal(user.points, 0);

    const catalog = await player.get('/api/shop');
    assert.equal(catalog.status, 200);
    assert.equal(catalog.json.points, 0);
    assert.equal(catalog.json.inventoryCount, 0);
    const rookie = itemByName(catalog.json.items, 'title', 'Rookie');
    const shadow = itemByName(catalog.json.items, 'frame', 'Cadre Ombre');
    const neon = itemByName(catalog.json.items, 'frame', 'Cadre Néon');

    // Aucun point : achat refusé avec le montant manquant, aucune écriture.
    const refused = await player.post('/api/shop/purchase', { itemId: rookie.id });
    assert.equal(refused.status, 400);
    assert.equal(refused.json.code, 'insufficient_points');
    assert.equal(refused.json.missing, 60);
    assert.match(refused.json.error, /il te manque 60 points/);
    assert.equal((await player.get('/api/auth/me')).json.user.points, 0);
    assert.equal(queryDb(srv.dbPath, 'SELECT COUNT(*) AS c FROM user_inventory WHERE user_id = ?', user.id)[0].c, 0);
    assert.equal(queryDb(srv.dbPath, "SELECT COUNT(*) AS c FROM point_transactions WHERE user_id = ? AND category = 'shop'", user.id)[0].c, 0);

    // Solde exact : l'achat vide le compte sans jamais passer sous zéro et équipe le premier titre.
    assert.equal((await admin.patch(`/api/admin/users/${user.id}`, { points: 60 })).status, 200);
    const bought = await player.post('/api/shop/purchase', { itemId: rookie.id });
    assert.equal(bought.status, 200, bought.text);
    assert.equal(bought.json.autoEquipped, true);
    assert.equal(bought.json.user.points, 0);
    assert.equal(bought.json.user.equipped.title.value, 'Rookie');
    assert.match(bought.json.message, /rejoint ta collection et est équipé/);
    assert.equal((await player.get('/api/auth/me')).json.user.points, 0);

    // Un deuxième achat sans points est refusé.
    const broke = await player.post('/api/shop/purchase', { itemId: shadow.id });
    assert.equal(broke.status, 400);
    assert.equal(broke.json.code, 'insufficient_points');
    assert.equal(broke.json.missing, 80);

    // Deux cadres : le premier est équipé automatiquement, le second non.
    await admin.patch(`/api/admin/users/${user.id}`, { points: 500 });
    const frame1 = await player.post('/api/shop/purchase', { itemId: shadow.id });
    assert.equal(frame1.status, 200, frame1.text);
    assert.equal(frame1.json.autoEquipped, true);
    assert.equal(frame1.json.user.equipped.frame.value, 'shadow');
    assert.equal(frame1.json.user.points, 420);

    const frame2 = await player.post('/api/shop/purchase', { itemId: neon.id });
    assert.equal(frame2.status, 200, frame2.text);
    assert.equal(frame2.json.autoEquipped, false);
    assert.equal(frame2.json.user.equipped.frame.value, 'shadow');
    assert.equal(frame2.json.user.points, 270);

    const switched = await player.put('/api/shop/equipped', { slot: 'frame', itemId: neon.id });
    assert.equal(switched.status, 200);
    assert.equal(switched.json.user.equipped.frame.value, 'neon');
    assert.equal(switched.json.user.points, 270, 'Changer d’équipement ne coûte rien');

    const after = await player.get('/api/shop');
    const byId = Object.fromEntries(after.json.items.map((item) => [item.id, item]));
    assert.equal(byId[shadow.id].owned, true);
    assert.equal(byId[shadow.id].equipped, false);
    assert.equal(byId[neon.id].equipped, true);
    assert.equal(byId[rookie.id].equipped, true);

    const spent = queryDb(srv.dbPath, "SELECT points, reason FROM point_transactions WHERE user_id = ? AND category = 'shop' ORDER BY id", user.id);
    assert.deepEqual(spent.map((row) => row.points), [-60, -80, -150]);
    assert.equal(spent[0].reason, 'Achat boutique — Rookie');
    const paid = queryDb(srv.dbPath, 'SELECT item_id, price_paid FROM user_inventory WHERE user_id = ? ORDER BY purchased_at, item_id', user.id);
    assert.equal(paid.length, 3);
    assert.ok(paid.some((row) => row.item_id === rookie.id && row.price_paid === 60));
  } finally {
    await srv.stop();
  }
});

test('Administration de la boutique : CRUD, validation, désactivation et suppression protégée', async () => {
  const srv = await startTestServer();
  try {
    const anon = new ApiClient(srv.baseUrl);
    const player = await login(srv.baseUrl, 'nova');
    const admin = await login(srv.baseUrl, 'admin@funzone.gg');
    const kaito = await login(srv.baseUrl, 'kaito');

    assert.equal((await anon.get('/api/admin/shop-items')).status, 401);
    assert.equal((await player.get('/api/admin/shop-items')).status, 403);
    assert.equal((await player.post('/api/admin/shop-items', { category: 'title', name: 'Pirate', value: 'Pirate', price: 1 })).status, 403);
    assert.equal((await player.patch('/api/admin/shop-items/1', { price: 1 })).status, 403);
    assert.equal((await player.delete('/api/admin/shop-items/1')).status, 403);

    const initial = await admin.get('/api/admin/shop-items');
    assert.equal(initial.status, 200);
    assert.equal(initial.json.items.length, 20);
    assert.equal(initial.json.frames.length, 8);
    assert.deepEqual(initial.json.frames.map((frame) => frame.value), ['shadow', 'neon', 'frost', 'emerald', 'royal', 'flame', 'gold', 'galaxy']);
    assert.equal(initial.json.items[0].category, 'title');
    assert.equal(initial.json.items.at(-1).category, 'frame');
    assert.ok(initial.json.items.every((item) => typeof item.purchases === 'number'));
    assert.equal(itemByName(initial.json.items, 'title', 'Légende de FUNZONE').purchases, 1, 'Nova possède le titre de démo');

    // Validation de création.
    const base = { category: 'title', name: 'Article test', description: 'Description', price: 100, value: 'Test', rarity: 'common', active: true, sortOrder: 10 };
    for (const patch of [
      { category: 'badge' },
      { name: 'A' },
      { price: 0 },
      { price: -5 },
      { price: 1.5 },
      { rarity: 'mythique' },
      { value: 'x' },
      { value: 'Un titre beaucoup trop long pour être accepté' },
    ]) {
      const res = await admin.post('/api/admin/shop-items', { ...base, ...patch });
      assert.equal(res.status, 400, `Création refusée pour ${JSON.stringify(patch)} : ${res.text}`);
    }
    for (const patch of [
      { category: 'color', value: 'rouge' },
      { category: 'color', value: '#12345' },
      { category: 'frame', value: 'licorne' },
      { category: 'frame', value: '' },
    ]) {
      const res = await admin.post('/api/admin/shop-items', { ...base, ...patch });
      assert.equal(res.status, 400, `Création refusée pour ${JSON.stringify(patch)} : ${res.text}`);
    }

    // Création valide : titre, couleur (normalisée en minuscules) et cadre.
    const createdTitle = await admin.post('/api/admin/shop-items', { ...base, category: 'title', name: 'Testeur officiel', value: 'Testeur', price: 123, rarity: 'rare', sortOrder: 50 });
    assert.equal(createdTitle.status, 201, createdTitle.text);
    const titleId = createdTitle.json.id;
    const createdColor = await admin.post('/api/admin/shop-items', { ...base, category: 'color', name: 'Test couleur', value: '#ABCDEF', price: 50, rarity: 'epic', sortOrder: 51 });
    assert.equal(createdColor.status, 201, createdColor.text);
    const colorId = createdColor.json.id;
    const createdFrame = await admin.post('/api/admin/shop-items', { ...base, category: 'frame', name: 'Test galaxie', value: 'galaxy', price: 500, rarity: 'legendary', sortOrder: 52 });
    assert.equal(createdFrame.status, 201, createdFrame.text);
    const frameId = createdFrame.json.id;

    const listed = await admin.get('/api/admin/shop-items');
    const colorRow = listed.json.items.find((item) => item.id === colorId);
    assert.equal(colorRow.value, '#abcdef');
    const titleRow = listed.json.items.find((item) => item.id === titleId);
    assert.deepEqual(
      { category: titleRow.category, name: titleRow.name, price: titleRow.price, value: titleRow.value, rarity: titleRow.rarity, active: titleRow.active, purchases: titleRow.purchases },
      { category: 'title', name: 'Testeur officiel', price: 123, value: 'Testeur', rarity: 'rare', active: true, purchases: 0 }
    );

    // L'article créé apparaît dans la boutique du joueur.
    const playerCatalog = await player.get('/api/shop');
    assert.ok(playerCatalog.json.items.some((item) => item.id === titleId && item.category === 'title' && item.price === 123));

    // Modification.
    const patched = await admin.patch(`/api/admin/shop-items/${titleId}`, { name: 'Testeur vérifié', value: 'Vérifié', price: 150, description: 'Modifié' });
    assert.equal(patched.status, 200, patched.text);
    const afterPatch = (await admin.get('/api/admin/shop-items')).json.items.find((item) => item.id === titleId);
    assert.equal(afterPatch.name, 'Testeur vérifié');
    assert.equal(afterPatch.value, 'Vérifié');
    assert.equal(afterPatch.price, 150);
    assert.equal(afterPatch.description, 'Modifié');
    assert.equal((await admin.patch('/api/admin/shop-items/99999', { price: 10 })).status, 404);
    assert.equal((await admin.delete('/api/admin/shop-items/99999')).status, 404);

    // Désactivation : masqué pour les non-propriétaires, achat refusé.
    const off = await admin.patch(`/api/admin/shop-items/${titleId}`, { active: false });
    assert.equal(off.status, 200);
    assert.ok(!(await player.get('/api/shop')).json.items.some((item) => item.id === titleId));
    const buyInactive = await player.post('/api/shop/purchase', { itemId: titleId });
    assert.equal(buyInactive.status, 400);
    assert.equal(buyInactive.json.code, 'inactive');
    assert.equal((await admin.patch(`/api/admin/shop-items/${titleId}`, { active: true })).status, 200);
    assert.ok((await player.get('/api/shop')).json.items.some((item) => item.id === titleId));

    // Achat de la couleur créée par Nova.
    const bought = await player.post('/api/shop/purchase', { itemId: colorId });
    assert.equal(bought.status, 200, bought.text);
    const purchasesAfter = (await admin.get('/api/admin/shop-items')).json.items.find((item) => item.id === colorId).purchases;
    assert.equal(purchasesAfter, 1);

    // Un article acheté ne peut plus changer de catégorie ni être supprimé.
    const changeCategory = await admin.patch(`/api/admin/shop-items/${colorId}`, { category: 'frame', value: 'neon' });
    assert.equal(changeCategory.status, 400);
    assert.match(changeCategory.json.error, /catégorie/);
    const deleteOwned = await admin.delete(`/api/admin/shop-items/${colorId}`);
    assert.equal(deleteOwned.status, 409);
    assert.match(deleteOwned.json.error, /désactive-le/);
    const priceUpdate = await admin.patch(`/api/admin/shop-items/${colorId}`, { price: 75 });
    assert.equal(priceUpdate.status, 200, 'Le prix reste modifiable');
    const paidRow = queryDb(srv.dbPath, 'SELECT price_paid FROM user_inventory WHERE item_id = ?', colorId)[0];
    assert.equal(paidRow.price_paid, 50, 'Le prix payé par le joueur ne change pas');

    // Article possédé puis désactivé : toujours dans la collection du propriétaire, équipable, mais plus achetable.
    assert.equal((await admin.patch(`/api/admin/shop-items/${colorId}`, { active: false })).status, 200);
    const ownerCatalog = await player.get('/api/shop');
    const ownedInactive = ownerCatalog.json.items.find((item) => item.id === colorId);
    assert.ok(ownedInactive, 'L’article possédé reste visible même désactivé');
    assert.equal(ownedInactive.owned, true);
    assert.equal(ownedInactive.active, false);
    assert.equal((await player.put('/api/shop/equipped', { slot: 'color', itemId: colorId })).status, 200);
    assert.equal((await player.get('/api/auth/me')).json.user.equipped.color.value, '#abcdef');
    const otherBuy = await kaito.post('/api/shop/purchase', { itemId: colorId });
    assert.equal(otherBuy.status, 400);
    assert.equal(otherBuy.json.code, 'inactive');

    // Suppression d'un article jamais acheté.
    const removed = await admin.delete(`/api/admin/shop-items/${titleId}`);
    assert.equal(removed.status, 200, removed.text);
    assert.ok(!(await admin.get('/api/admin/shop-items')).json.items.some((item) => item.id === titleId));
    assert.ok(!(await player.get('/api/shop')).json.items.some((item) => item.id === titleId));

    // L'article supprimé n'a laissé aucune référence d'équipement orpheline.
    const orphan = queryDb(srv.dbPath, 'SELECT COUNT(*) AS c FROM users WHERE equipped_title_id = ? OR equipped_color_id = ? OR equipped_frame_id = ?', titleId, titleId, titleId)[0].c;
    assert.equal(orphan, 0);
  } finally {
    await srv.stop();
  }
});
