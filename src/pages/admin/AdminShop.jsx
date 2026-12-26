import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2, Frame, LoaderCircle, Palette, Pencil, Plus, RefreshCw, Save, ShoppingBag, Sparkles, Trash2, Type,
} from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatNumber } from '../../utils.js';
import { InlineLoader, Modal } from '../../components/UI.jsx';
import { RarityBadge, ShopItemPreview } from '../../components/ShopPreview.jsx';
import { FRAME_STYLES, SHOP_CATEGORIES, SHOP_CATEGORY_ORDER, categoryInfo, isHexColor } from '../../shop.js';

const EMPTY_ITEM = { category: 'title', name: '', description: '', price: 100, value: '', rarity: 'common', active: true, sortOrder: 0 };
const EMPTY_VALUES = { title: '', color: '#a78bfa', frame: FRAME_STYLES[0].value };
const CATEGORY_ICONS = { title: Type, color: Palette, frame: Frame };

function Switch({ checked, onChange, disabled, label }) {
  return (
    <label className={`switch ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} aria-label={label} />
      <span className="switch-slider" />
    </label>
  );
}

export default function AdminShop() {
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [frames, setFrames] = useState(FRAME_STYLES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [filter, setFilter] = useState('all');
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(EMPTY_ITEM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api('/admin/shop-items');
      setItems(res.items || []);
      if (Array.isArray(res.frames) && res.frames.length) setFrames(res.frames);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => {
    const category = SHOP_CATEGORIES[filter] ? filter : 'title';
    setForm({
      ...EMPTY_ITEM,
      category,
      value: category === 'frame' ? (frames[0]?.value || EMPTY_VALUES.frame) : EMPTY_VALUES[category],
      sortOrder: items.filter((item) => item.category === category).length + 1,
    });
    setFormError('');
    setModal({ mode: 'create' });
  };

  const openEdit = (item) => {
    setForm({
      category: item.category,
      name: item.name,
      description: item.description,
      price: item.price,
      value: item.value,
      rarity: item.rarity,
      active: item.active,
      sortOrder: item.sortOrder,
    });
    setFormError('');
    setModal({ mode: 'edit', item });
  };

  const changeCategory = (category) => {
    setForm((current) => {
      if (category === current.category) return current;
      let value = EMPTY_VALUES[category];
      if (category === 'color' && isHexColor(current.value)) value = current.value;
      if (category === 'frame' && frames.some((frame) => frame.value === current.value)) value = current.value;
      return { ...current, category, value };
    });
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const body = {
        ...form,
        name: form.name.trim(),
        description: form.description.trim(),
        value: String(form.value).trim(),
        price: Number(form.price),
        sortOrder: Number(form.sortOrder),
      };
      if (modal.mode === 'create') {
        await api('/admin/shop-items', { method: 'POST', body });
        toast('Article ajouté à la boutique.', 'success');
      } else {
        await api(`/admin/shop-items/${modal.item.id}`, { method: 'PATCH', body });
        toast('Article mis à jour.', 'success');
      }
      setModal(null);
      load(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (item) => {
    setBusyId(item.id);
    try {
      await api(`/admin/shop-items/${item.id}`, { method: 'PATCH', body: { active: !item.active } });
      toast(
        item.active
          ? 'Article retiré de la vente (les joueurs qui le possèdent le gardent).'
          : 'Article remis en vente.',
        'success'
      );
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const remove = async (item) => {
    if (!window.confirm(`Supprimer l’article « ${item.name} » de la boutique ?`)) return;
    setBusyId(item.id);
    try {
      await api(`/admin/shop-items/${item.id}`, { method: 'DELETE' });
      toast('Article supprimé.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  if (loading) return <div className="admin-loading"><InlineLoader label="Chargement de la boutique…" /></div>;
  if (error) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger la boutique</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  const visible = items.filter((item) => filter === 'all' || item.category === filter);
  const activeCount = items.filter((item) => item.active).length;
  const purchases = items.reduce((sum, item) => sum + item.purchases, 0);
  const editingLockedCategory = modal?.mode === 'edit' && modal.item.purchases > 0;

  return (
    <div className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Boutique</h2>
          <p>Gère les articles que les joueurs achètent avec leurs points : titres, couleurs de profil et cadres d’avatar.</p>
        </div>
        <div className="admin-head-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(true)}><RefreshCw size={15} /> Actualiser</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><Plus size={15} /> Ajouter un article</button>
        </div>
      </div>

      <div className="admin-mini-stats">
        <div className="glass"><ShoppingBag size={17} /><span>Articles</span><strong>{items.length}</strong></div>
        <div className="glass"><CheckCircle2 size={17} /><span>En vente</span><strong>{activeCount}</strong></div>
        <div className="glass"><Trash2 size={17} /><span>Retirés</span><strong>{items.length - activeCount}</strong></div>
        <div className="glass"><Sparkles size={17} /><span>Achats</span><strong>{purchases}</strong></div>
      </div>

      <div className="sub-tabs">
        <button type="button" className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}><ShoppingBag size={16} /> Tous</button>
        {SHOP_CATEGORY_ORDER.map((key) => {
          const Icon = CATEGORY_ICONS[key];
          return (
            <button type="button" key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>
              <Icon size={16} /> {categoryInfo(key).label}
            </button>
          );
        })}
      </div>

      <section className="admin-block">
        <div className="admin-block-title">
          <h3>Articles de la boutique <span className="count-badge">{visible.length}</span></h3>
          <p>Un article désactivé disparaît de la boutique mais reste dans la collection des joueurs qui l’ont déjà acheté. Un article déjà acheté ne peut pas être supprimé.</p>
        </div>

        {visible.length === 0 ? (
          <div className="panel empty-state">
            <div className="empty-icon"><ShoppingBag size={26} /></div>
            <h3>Aucun article dans cette catégorie</h3>
            <p>Ajoute un titre, une couleur de profil ou un cadre d’avatar pour enrichir la boutique.</p>
            <button type="button" className="btn btn-primary" onClick={openCreate}><Plus size={16} /> Ajouter un article</button>
          </div>
        ) : (
          <div className="admin-shop-grid">
            {visible.map((item) => {
              const Icon = CATEGORY_ICONS[item.category] || ShoppingBag;
              return (
                <article key={item.id} className={`admin-shop-card glass ${item.active ? '' : 'inactive'}`}>
                  <div className="asc-top">
                    <div className="asc-preview"><ShopItemPreview item={item} /></div>
                    <Switch checked={item.active} onChange={() => toggle(item)} disabled={busyId === item.id} label={`Activer ou désactiver ${item.name}`} />
                  </div>
                  <div className="asc-badges">
                    <span className="badge badge-neutral"><Icon size={12} /> {categoryInfo(item.category).singular}</span>
                    <RarityBadge rarity={item.rarity} />
                    {!item.active && <span className="badge badge-banned">Retiré de la vente</span>}
                  </div>
                  <h3>{item.name}</h3>
                  <p>{item.description || 'Pas de description.'}</p>
                  <div className="asc-meta">
                    <span><strong>{formatNumber(item.price)} pts</strong></span>
                    <span>Achats : <strong>{item.purchases}</strong></span>
                    <span>Ordre : <strong>{item.sortOrder}</strong></span>
                  </div>
                  <div className="aq-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(item)}><Pencil size={14} /> Modifier</button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm danger-text"
                      onClick={() => remove(item)}
                      disabled={busyId === item.id || item.purchases > 0}
                      title={item.purchases > 0 ? 'Déjà acheté : désactive-le pour le retirer de la vente.' : 'Supprimer'}
                    >
                      <Trash2 size={14} /> Supprimer
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.mode === 'edit' ? 'Modifier l’article' : 'Ajouter un article à la boutique'}
        subtitle="Catégorie, apparence, prix en points et disponibilité."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setModal(null)}>Annuler</button>
            <button type="submit" form="admin-shop-form" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} {modal?.mode === 'edit' ? 'Enregistrer' : 'Ajouter l’article'}
            </button>
          </>
        }
      >
        <form id="admin-shop-form" className="form-stack" onSubmit={save}>
          {formError && <div className="form-alert">{formError}</div>}
          <div className="field-row">
            <label className="field">
              <span>Catégorie</span>
              <select value={form.category} onChange={(e) => changeCategory(e.target.value)} disabled={editingLockedCategory}>
                {SHOP_CATEGORY_ORDER.map((key) => (
                  <option key={key} value={key}>{categoryInfo(key).label}</option>
                ))}
              </select>
              {editingLockedCategory && <small className="field-hint">Déjà acheté par des joueurs : la catégorie ne peut plus changer.</small>}
            </label>
            <label className="field">
              <span>Rareté</span>
              <select value={form.rarity} onChange={(e) => setForm((f) => ({ ...f, rarity: e.target.value }))}>
                <option value="common">Commun</option>
                <option value="rare">Rare</option>
                <option value="epic">Épique</option>
                <option value="legendary">Légendaire</option>
              </select>
            </label>
          </div>
          <div className="field-row">
            <label className="field">
              <span>Nom de l’article (32 caractères max)</span>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                maxLength={32}
                placeholder={form.category === 'title' ? 'Ex. Roi du Blind Test' : form.category === 'color' ? 'Ex. Violet néon' : 'Ex. Cadre Galaxie'}
              />
            </label>
            <label className="field">
              <span>Prix en points</span>
              <input type="number" min="1" max="1000000" value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} />
            </label>
          </div>
          <label className="field">
            <span>Description (160 caractères max)</span>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              maxLength={160}
              placeholder="Ce que le joueur obtient avec cet article."
            />
          </label>
          {form.category === 'title' && (
            <label className="field">
              <span>Texte du titre (2 à 24 caractères)</span>
              <input
                type="text"
                value={form.value}
                onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
                maxLength={24}
                placeholder="Ex. Roi du Blind Test"
              />
              <small className="field-hint">Ce texte s’affiche à côté du pseudo sur le profil et dans le classement.</small>
            </label>
          )}
          {form.category === 'color' && (
            <label className="field">
              <span>Couleur de profil</span>
              <div className="color-input-row">
                <input
                  type="color"
                  value={isHexColor(form.value) ? form.value : '#a78bfa'}
                  onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
                  aria-label="Choisir la couleur"
                />
                <input
                  type="text"
                  value={form.value}
                  onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
                  maxLength={7}
                  placeholder="#a78bfa"
                />
              </div>
            </label>
          )}
          {form.category === 'frame' && (
            <label className="field">
              <span>Style du cadre d’avatar</span>
              <select value={form.value} onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}>
                {frames.map((frame) => (
                  <option key={frame.value} value={frame.value}>Cadre {frame.label}</option>
                ))}
              </select>
              <small className="field-hint">Chaque style correspond à une bordure lumineuse autour de l’avatar.</small>
            </label>
          )}
          <div className="field-row">
            <label className="field">
              <span>Ordre d’affichage</span>
              <input type="number" min="0" max="9999" value={form.sortOrder} onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))} />
            </label>
            <label className="check-field inline">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
              <span>Article en vente</span>
            </label>
          </div>
          <div className="admin-shop-preview">
            <span className="eyebrow">Aperçu dans la boutique</span>
            <ShopItemPreview item={{ category: form.category, value: form.value, rarity: form.rarity }} />
          </div>
        </form>
      </Modal>
    </div>
  );
}

