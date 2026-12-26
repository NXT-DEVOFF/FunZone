// Métadonnées d'affichage de la boutique (les valeurs valides sont aussi validées côté serveur).
export const SHOP_CATEGORIES = {
  title: {
    key: 'title',
    label: 'Titres',
    singular: 'Titre',
    description: 'Un titre affiché à côté de ton pseudo sur ton profil et dans le classement.',
  },
  color: {
    key: 'color',
    label: 'Couleurs de profil',
    singular: 'Couleur de profil',
    description: 'Une couleur qui illumine ton nom et la couverture de ton profil.',
  },
  frame: {
    key: 'frame',
    label: 'Cadres d’avatar',
    singular: 'Cadre d’avatar',
    description: 'Une bordure lumineuse autour de ton avatar, visible sur ton profil, au classement et dans l’en-tête du site.',
  },
};
export const SHOP_CATEGORY_ORDER = ['title', 'color', 'frame'];

export const RARITIES = {
  common: { key: 'common', label: 'Commun' },
  rare: { key: 'rare', label: 'Rare' },
  epic: { key: 'epic', label: 'Épique' },
  legendary: { key: 'legendary', label: 'Légendaire' },
};

export const FRAME_STYLES = [
  { value: 'shadow', label: 'Ombre' },
  { value: 'neon', label: 'Néon' },
  { value: 'frost', label: 'Givre' },
  { value: 'emerald', label: 'Émeraude' },
  { value: 'royal', label: 'Royal' },
  { value: 'flame', label: 'Flamme' },
  { value: 'gold', label: 'Or' },
  { value: 'galaxy', label: 'Galaxie' },
];

export function categoryInfo(key) {
  return SHOP_CATEGORIES[key] || SHOP_CATEGORIES.title;
}

export function rarityInfo(key) {
  return RARITIES[key] || RARITIES.common;
}

export function frameLabel(value) {
  return FRAME_STYLES.find((frame) => frame.value === value)?.label || value;
}

export function isHexColor(value) {
  return /^#[0-9a-fA-F]{6}$/.test(String(value || ''));
}
