'use strict';

const { db } = require('./db');

const SHOP_CATEGORIES = ['title', 'color', 'frame'];
const SHOP_RARITIES = ['common', 'rare', 'epic', 'legendary'];
const SHOP_SLOTS = {
  title: 'equipped_title_id',
  color: 'equipped_color_id',
  frame: 'equipped_frame_id',
};
const SLOT_LABELS = {
  title: 'Titre',
  color: 'Couleur de profil',
  frame: 'Cadre d’avatar',
};
// Styles de cadres connus : la valeur stockée en base est une clé, le rendu est fait par le CSS (.frame-<clé>).
const FRAME_STYLES = [
  { value: 'shadow', label: 'Ombre' },
  { value: 'neon', label: 'Néon' },
  { value: 'frost', label: 'Givre' },
  { value: 'emerald', label: 'Émeraude' },
  { value: 'royal', label: 'Royal' },
  { value: 'flame', label: 'Flamme' },
  { value: 'gold', label: 'Or' },
  { value: 'galaxy', label: 'Galaxie' },
];
const FRAME_VALUES = FRAME_STYLES.map((frame) => frame.value);

function serializeShopItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    category: row.category,
    name: row.name,
    description: row.description || '',
    price: row.price,
    value: row.value,
    rarity: row.rarity || 'common',
    active: Boolean(row.active),
    sortOrder: row.sort_order ?? 0,
    createdAt: row.created_at || null,
  };
}

/**
 * Articles équipés d'un utilisateur : { title, color, frame } (objets réduits ou null).
 * Tolère les lignes sans colonnes équipées (anciennes requêtes ciblées).
 */
function getEquippedItems(row) {
  const result = { title: null, color: null, frame: null };
  if (!row) return result;
  const ids = [];
  for (const category of SHOP_CATEGORIES) {
    const id = row[SHOP_SLOTS[category]];
    if (Number.isInteger(id) && id > 0) ids.push(id);
  }
  if (!ids.length) return result;
  const unique = [...new Set(ids)];
  const placeholders = unique.map(() => '?').join(', ');
  const rows = db.prepare(`SELECT id, category, name, value, rarity FROM shop_items WHERE id IN (${placeholders})`).all(...unique);
  const byId = new Map(rows.map((item) => [item.id, item]));
  for (const category of SHOP_CATEGORIES) {
    const item = byId.get(row[SHOP_SLOTS[category]]);
    if (item && item.category === category) {
      result[category] = { id: item.id, name: item.name, value: item.value, rarity: item.rarity };
    }
  }
  return result;
}

module.exports = {
  SHOP_CATEGORIES,
  SHOP_RARITIES,
  SHOP_SLOTS,
  SLOT_LABELS,
  FRAME_STYLES,
  FRAME_VALUES,
  serializeShopItem,
  getEquippedItems,
};
