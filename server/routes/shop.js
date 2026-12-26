const express = require('express');
const { db, nowIso, transaction } = require('../db');
const { serializeUser } = require('../game');
const { requireAuth } = require('../auth');
const { SHOP_SLOTS, SLOT_LABELS, serializeShopItem, getEquippedItems } = require('../shop');

const router = express.Router();
router.use(requireAuth);

const UNEQUIP_MESSAGES = {
  title: 'Titre retiré.',
  color: 'Couleur de profil retirée.',
  frame: 'Cadre d’avatar retiré.',
};

function getUserRow(userId) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
}

// Identifiant d'article strict : entier positif uniquement (nombre ou chaîne de chiffres).
function parseItemId(raw) {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw > 0 ? raw : NaN;
  if (typeof raw === 'string' && /^[1-9]\d{0,14}$/.test(raw.trim())) return Number(raw.trim());
  return NaN;
}

function catalogForUser(userId) {
  const user = getUserRow(userId);
  const ownedRows = db.prepare('SELECT item_id, price_paid, purchased_at FROM user_inventory WHERE user_id = ?').all(userId);
  const owned = new Map(ownedRows.map((row) => [row.item_id, row]));
  const rows = db
    .prepare(
      `SELECT * FROM shop_items
       ORDER BY CASE category WHEN 'title' THEN 0 WHEN 'color' THEN 1 ELSE 2 END, sort_order ASC, price ASC, id ASC`
    )
    .all();
  const equipped = getEquippedItems(user);
  const equippedIds = new Set([equipped.title?.id, equipped.color?.id, equipped.frame?.id].filter(Boolean));
  const items = rows
    .filter((row) => row.active || owned.has(row.id))
    .map((row) => ({
      ...serializeShopItem(row),
      owned: owned.has(row.id),
      equipped: equippedIds.has(row.id),
      purchasedAt: owned.get(row.id)?.purchased_at || null,
    }));
  return { points: user.points, items, equipped, inventoryCount: owned.size };
}

router.get('/', (req, res) => {
  res.json(catalogForUser(req.user.id));
});

// Achat d'un article : débit des points, ajout à la collection, équipement automatique
// si aucun article de la même catégorie n'est déjà équipé.
router.post('/purchase', (req, res) => {
  const itemId = parseItemId(req.body?.itemId);
  if (!Number.isInteger(itemId)) return res.status(400).json({ error: 'Article invalide.' });

  const result = transaction(() => {
    const item = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(itemId);
    if (!item) return { status: 404, body: { error: 'Cet article n’existe pas ou plus.', code: 'not_found' } };
    if (!item.active) return { status: 400, body: { error: 'Cet article n’est plus en vente.', code: 'inactive' } };
    const user = getUserRow(req.user.id);
    if (!user) return { status: 404, body: { error: 'Compte introuvable.' } };
    const already = db.prepare('SELECT 1 AS x FROM user_inventory WHERE user_id = ? AND item_id = ?').get(user.id, item.id);
    if (already) return { status: 409, body: { error: 'Tu possèdes déjà cet article.', code: 'already_owned' } };
    if (user.points < item.price) {
      const missing = item.price - user.points;
      return {
        status: 400,
        body: {
          error: `Pas assez de points : il te manque ${missing} point${missing > 1 ? 's' : ''}.`,
          code: 'insufficient_points',
          missing,
        },
      };
    }

    if (!Object.hasOwn(SHOP_SLOTS, item.category)) {
      return { status: 500, body: { error: 'Article mal configuré.' } };
    }
    const column = SHOP_SLOTS[item.category];
    const autoEquip = !user[column];
    const now = nowIso();
    db.prepare(`UPDATE users SET points = ?, ${column} = ? WHERE id = ?`).run(
      user.points - item.price,
      autoEquip ? item.id : user[column],
      user.id
    );
    db.prepare('INSERT INTO user_inventory (user_id, item_id, price_paid, purchased_at) VALUES (?, ?, ?, ?)').run(
      user.id,
      item.id,
      item.price,
      now
    );
    db.prepare(
      `INSERT INTO point_transactions (user_id, points, xp, reason, category, ref_type, ref_id, created_at)
       VALUES (?, ?, 0, ?, 'shop', 'shop_item', ?, ?)`
    ).run(user.id, -item.price, `Achat boutique — ${item.name}`, String(item.id), now);

    const updated = getUserRow(user.id);
    return {
      status: 200,
      body: {
        ok: true,
        message: autoEquip
          ? `Achat effectué : « ${item.name} » rejoint ta collection et est équipé !`
          : `Achat effectué : « ${item.name} » rejoint ta collection !`,
        autoEquipped: autoEquip,
        item: serializeShopItem(item),
        user: serializeUser(updated, { includeEmail: true }),
        equipped: getEquippedItems(updated),
      },
    };
  });
  res.status(result.status).json(result.body);
});

// Équipe un article possédé (title, color ou frame) ou le retire si itemId est null.
router.put('/equipped', (req, res) => {
  const slot = typeof req.body?.slot === 'string' ? req.body.slot : '';
  if (!Object.hasOwn(SHOP_SLOTS, slot)) {
    return res.status(400).json({ error: 'Emplacement invalide (title, color ou frame).' });
  }
  const column = SHOP_SLOTS[slot];

  const raw = req.body?.itemId;
  const itemId = raw === null || raw === undefined || raw === '' ? null : parseItemId(raw);
  if (itemId !== null && !Number.isInteger(itemId)) return res.status(400).json({ error: 'Article invalide.' });

  let message = UNEQUIP_MESSAGES[slot];
  if (itemId !== null) {
    const item = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(itemId);
    if (!item) return res.status(404).json({ error: 'Article introuvable.', code: 'not_found' });
    if (item.category !== slot) {
      return res.status(400).json({ error: `Cet article n’est pas un article de type « ${SLOT_LABELS[slot]} ».`, code: 'wrong_category' });
    }
    const owned = db.prepare('SELECT 1 AS x FROM user_inventory WHERE user_id = ? AND item_id = ?').get(req.user.id, item.id);
    if (!owned) return res.status(403).json({ error: 'Tu ne possèdes pas cet article. Achète-le dans la boutique.', code: 'not_owned' });
    message = `${SLOT_LABELS[slot]} équipé${slot === 'color' ? 'e' : ''} : « ${item.name} ».`;
  }

  db.prepare(`UPDATE users SET ${column} = ? WHERE id = ?`).run(itemId, req.user.id);
  const updated = getUserRow(req.user.id);
  res.json({
    ok: true,
    message,
    user: serializeUser(updated, { includeEmail: true }),
    equipped: getEquippedItems(updated),
  });
});

module.exports = router;
