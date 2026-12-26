import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Check, CheckCircle2, Frame, LoaderCircle, Palette, RefreshCw, ShoppingBag, Sparkles, Type, Undo2,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { formatNumber } from '../utils.js';
import Avatar from '../components/Avatar.jsx';
import { PageHeader, Spinner } from '../components/UI.jsx';
import { RarityBadge, ShopItemPreview, TitleBadge } from '../components/ShopPreview.jsx';
import { SHOP_CATEGORY_ORDER, categoryInfo, isHexColor } from '../shop.js';

const TABS = [
  { key: 'all', label: 'Tout', icon: ShoppingBag },
  { key: 'title', label: 'Titres', icon: Type },
  { key: 'color', label: 'Couleurs', icon: Palette },
  { key: 'frame', label: 'Cadres', icon: Frame },
  { key: 'owned', label: 'Ma collection', icon: CheckCircle2 },
];

const SLOT_ICONS = { title: Type, color: Palette, frame: Frame };

export default function Shop() {
  const { user, setUser } = useAuth();
  const { toast } = useToast();
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('all');
  const [busy, setBusy] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api('/shop');
      setCatalog(res);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const buy = async (item) => {
    if (!window.confirm(`Acheter « ${item.name} » pour ${formatNumber(item.price)} points ?`)) return;
    setBusy(`buy-${item.id}`);
    try {
      const res = await api('/shop/purchase', { method: 'POST', body: { itemId: item.id } });
      if (res.user) setUser(res.user);
      toast(res.message || 'Achat effectué !', 'success');
      await load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const setEquipped = async (slot, item) => {
    setBusy(`equip-${slot}-${item ? item.id : 'none'}`);
    try {
      const res = await api('/shop/equipped', { method: 'PUT', body: { slot, itemId: item ? item.id : null } });
      if (res.user) setUser(res.user);
      toast(res.message || (item ? 'Article équipé !' : 'Équipement retiré.'), 'success');
      await load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  if (loading) return <div className="page-loading"><Spinner label="Chargement de la boutique…" /></div>;
  if (error || !catalog) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger la boutique</h2>
        <p>{error || 'La boutique est momentanément indisponible.'}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  const items = catalog.items || [];
  const points = catalog.points ?? user?.points ?? 0;
  const equipped = catalog.equipped || { title: null, color: null, frame: null };
  const ownedCount = items.filter((item) => item.owned).length;
  const visible = items.filter((item) => {
    if (tab === 'owned') return item.owned;
    if (tab === 'all') return true;
    return item.category === tab;
  });
  const accentColor = isHexColor(equipped.color?.value) ? equipped.color.value : null;
  const previewUser = {
    id: user?.id,
    displayName: user?.displayName,
    username: user?.username,
    avatarUrl: user?.avatarUrl,
    equipped,
  };
  const tabCount = (key) => {
    if (key === 'all') return items.length;
    if (key === 'owned') return ownedCount;
    return items.filter((item) => item.category === key).length;
  };

  return (
    <div className="shop-page">
      <PageHeader
        eyebrow="Boutique FUNZONE"
        title={<>Dépense tes points <span className="grad-text">avec style</span></>}
        description="Achète des titres, des couleurs de profil et des cadres d’avatar avec les points gagnés en jouant. Les articles achetés restent dans ta collection pour toujours."
        actions={
          <div className="shop-balance">
            <span className="shop-balance-ico"><Sparkles size={19} /></span>
            <div>
              <small>Solde disponible</small>
              <strong>{formatNumber(points)} <em>pts</em></strong>
            </div>
          </div>
        }
      />

      <div className="filter-row shop-tabs" role="tablist" aria-label="Catégories de la boutique">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={`filter-pill ${tab === t.key ? 'active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            <t.icon size={15} /> {t.label} <span className="shop-tab-count">{tabCount(t.key)}</span>
          </button>
        ))}
      </div>

      <div className="shop-layout">
        <div className="shop-main">
          {tab !== 'all' && tab !== 'owned' && (
            <div className="info-strip shop-category-note">
              <Sparkles size={16} />
              <span><strong>{categoryInfo(tab).label} :</strong> {categoryInfo(tab).description}</span>
            </div>
          )}

          {visible.length === 0 ? (
            <div className="panel empty-state">
              <div className="empty-icon"><ShoppingBag size={28} /></div>
              <h3>{tab === 'owned' ? 'Ta collection est vide' : 'Aucun article dans cette catégorie'}</h3>
              <p>
                {tab === 'owned'
                  ? 'Gagne des points en jouant, puis offre-toi un premier article dans la boutique.'
                  : 'L’administration n’a pas encore ajouté d’article ici. Reviens bientôt !'}
              </p>
              {tab === 'owned' && (
                <button type="button" className="btn btn-primary" onClick={() => setTab('all')}>
                  Découvrir la boutique <ArrowRight size={16} />
                </button>
              )}
            </div>
          ) : (
            <div className="shop-grid">
              {visible.map((item) => {
                const missing = item.price - points;
                const buyBusy = busy === `buy-${item.id}`;
                const equipBusy = busy === `equip-${item.category}-${item.id}` || busy === `equip-${item.category}-none`;
                return (
                  <article
                    key={item.id}
                    className={`shop-card glass ${item.owned ? 'owned' : ''} ${item.equipped ? 'equipped' : ''} ${item.active ? '' : 'inactive'}`}
                  >
                    <div className="shop-card-preview">
                      <ShopItemPreview item={item} />
                    </div>
                    <div className="shop-card-badges">
                      <RarityBadge rarity={item.rarity} />
                      {item.equipped && <span className="badge badge-live"><Check size={12} /> Équipé</span>}
                      {item.owned && !item.equipped && <span className="badge badge-neutral">Possédé</span>}
                      {!item.active && <span className="badge badge-banned">Retiré de la vente</span>}
                    </div>
                    <div className="shop-card-body">
                      <h3>{item.name}</h3>
                      <p>{item.description || 'Pas de description.'}</p>
                    </div>
                    <div className="shop-card-foot">
                      {item.owned ? (
                        item.equipped ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm btn-block"
                            onClick={() => setEquipped(item.category, null)}
                            disabled={equipBusy}
                          >
                            {equipBusy ? <LoaderCircle size={15} className="spin" /> : <Undo2 size={15} />} Déséquiper
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm btn-block"
                            onClick={() => setEquipped(item.category, item)}
                            disabled={equipBusy}
                          >
                            {equipBusy ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} Équiper
                          </button>
                        )
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm btn-block"
                            onClick={() => buy(item)}
                            disabled={buyBusy || !item.active || missing > 0}
                          >
                            {buyBusy ? <LoaderCircle size={15} className="spin" /> : <ShoppingBag size={15} />} Acheter · {formatNumber(item.price)} pts
                          </button>
                          {missing > 0 && item.active && (
                            <span className="shop-missing">Il te manque {formatNumber(missing)} pt{missing > 1 ? 's' : ''}</span>
                          )}
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <aside className="shop-aside">
          <section className="panel shop-look-card">
            <div className="panel-head compact">
              <div>
                <h2><Sparkles size={19} /> Mon look actuel</h2>
                <p>Ce que les autres joueurs voient sur ton profil et au classement.</p>
              </div>
            </div>
            <div
              className={`shop-look-preview ${accentColor ? 'has-accent' : ''}`}
              style={accentColor ? { '--user-accent': accentColor } : undefined}
            >
              <div className="shop-look-avatar"><Avatar user={previewUser} size={88} /></div>
              <strong className="shop-look-name">{user?.displayName || 'Joueur'}</strong>
              <TitleBadge title={equipped.title} />
              <span className="shop-look-username">@{user?.username}</span>
            </div>
            <div className="shop-look-list">
              {SHOP_CATEGORY_ORDER.map((slot) => {
                const item = equipped[slot];
                const Icon = SLOT_ICONS[slot];
                const busyRow = busy === `equip-${slot}-none` || (item && busy === `equip-${slot}-${item.id}`);
                return (
                  <div className="shop-look-row" key={slot}>
                    <span className="shop-look-ico"><Icon size={15} /></span>
                    <div>
                      <small>{categoryInfo(slot).singular}</small>
                      <strong>{item ? item.name : 'Aucun'}</strong>
                    </div>
                    {item && (
                      <button
                        type="button"
                        className="icon-btn sm"
                        onClick={() => setEquipped(slot, null)}
                        disabled={busyRow}
                        title={`Retirer : ${categoryInfo(slot).singular}`}
                        aria-label={`Retirer ${categoryInfo(slot).singular}`}
                      >
                        {busyRow ? <LoaderCircle size={14} className="spin" /> : <Undo2 size={14} />}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <Link to="/profil" className="btn btn-secondary btn-block">Voir mon profil <ArrowRight size={15} /></Link>
          </section>

          <section className="panel shop-info-card">
            <h2><Sparkles size={18} /> Comment ça marche ?</h2>
            <ul>
              <li>Gagne des points en jouant : quiz, mini-jeux, Blind Test, roulette, défis et jeux en équipe.</li>
              <li>Chaque article acheté rejoint définitivement ta collection.</li>
              <li>Tu peux équiper un seul titre, une seule couleur et un seul cadre à la fois.</li>
              <li>Le premier article acheté dans une catégorie vide est équipé automatiquement.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
