import Avatar from './Avatar.jsx';
import { frameLabel, isHexColor, rarityInfo } from '../shop.js';

export function TitleBadge({ title, className = '' }) {
  if (!title) return null;
  const rarity = rarityInfo(title.rarity).key;
  return (
    <span className={`profile-title-badge rarity-${rarity} ${className}`.trim()} title={title.name || title.value}>
      {title.value}
    </span>
  );
}

export function RarityBadge({ rarity }) {
  const info = rarityInfo(rarity);
  return <span className={`badge shop-rarity rarity-${info.key}`}>{info.label}</span>;
}

/** Aperçu d'un article de la boutique (carte joueur ou formulaire d'administration). */
export function ShopItemPreview({ item }) {
  if (item.category === 'color') {
    const color = isHexColor(item.value) ? item.value : '#a78bfa';
    return (
      <div className="shop-preview shop-preview-color">
        <span className="shop-color-swatch" style={{ background: color }} />
        <div className="shop-color-sample">
          <span className="scs-avatar" style={{ background: `color-mix(in srgb, ${color} 55%, #ffffff)` }}>N</span>
          <div>
            <strong className="scs-name-chip" style={{ background: `color-mix(in srgb, ${color} 32%, #ffffff)` }}>Nova</strong>
            <small>Couleur de profil</small>
          </div>
        </div>
      </div>
    );
  }
  if (item.category === 'frame') {
    return (
      <div className="shop-preview shop-preview-frame">
        <Avatar
          user={{ id: 'preview-frame', displayName: 'Nova', equipped: { frame: { value: item.value } } }}
          size={60}
        />
        <div>
          <strong>Nova</strong>
          <small>Cadre {frameLabel(item.value)}</small>
        </div>
      </div>
    );
  }
  return (
    <div className="shop-preview shop-preview-title">
      <div className="shop-title-sample">
        <span className="shop-title-name">Nova</span>
        <TitleBadge title={{ value: item.value || 'Ton titre', rarity: item.rarity }} />
      </div>
      <small>Aperçu du titre sur un profil</small>
    </div>
  );
}
