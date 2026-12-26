import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, Globe2, LoaderCircle, Pencil, Plus, RefreshCw, Save, Target, Trash2 } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { EVENT_LABELS, SCOPE_LABELS, formatNumber } from '../../utils.js';
import DynamicIcon from '../../components/Icon.jsx';
import { InlineLoader, Modal, RewardPills } from '../../components/UI.jsx';

const ICON_CHOICES = ['target', 'brain', 'gamepad', 'music', 'users', 'flame', 'joystick', 'circle', 'trophy', 'sparkles', 'zap', 'riddle', 'rps'];
const EMPTY = {
  title: '', description: '', scope: 'daily', event: 'quiz_complete', target: 1,
  rewardPoints: 20, rewardXp: 40, icon: 'target', active: true,
};

function Switch({ checked, onChange, disabled, label }) {
  return (
    <label className={`switch ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} aria-label={label} />
      <span className="switch-slider" />
    </label>
  );
}

export default function AdminChallenges() {
  const { toast } = useToast();
  const [challenges, setChallenges] = useState([]);
  const [events, setEvents] = useState(Object.keys(EVENT_LABELS));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api('/admin/challenges');
      setChallenges(res.challenges);
      if (res.events?.length) setEvents(res.events);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => {
    setForm(EMPTY);
    setFormError('');
    setModal({ mode: 'create' });
  };

  const openEdit = (ch) => {
    setForm({
      title: ch.title, description: ch.description, scope: ch.scope, event: ch.event, target: ch.target,
      rewardPoints: ch.rewardPoints, rewardXp: ch.rewardXp, icon: ch.icon, active: ch.active,
    });
    setFormError('');
    setModal({ mode: 'edit', challenge: ch });
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const body = {
        ...form,
        target: Number(form.target),
        rewardPoints: Number(form.rewardPoints),
        rewardXp: Number(form.rewardXp),
      };
      if (modal.mode === 'create') {
        await api('/admin/challenges', { method: 'POST', body });
        toast('Défi créé et publié !', 'success');
      } else {
        await api(`/admin/challenges/${modal.challenge.id}`, { method: 'PATCH', body });
        toast('Défi mis à jour.', 'success');
      }
      setModal(null);
      load(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (ch) => {
    setBusyId(ch.id);
    try {
      await api(`/admin/challenges/${ch.id}`, { method: 'PATCH', body: { active: !ch.active } });
      toast(ch.active ? 'Défi désactivé.' : 'Défi activé.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const remove = async (ch) => {
    if (!window.confirm(`Supprimer le défi « ${ch.title} » ainsi que la progression associée ?`)) return;
    setBusyId(ch.id);
    try {
      await api(`/admin/challenges/${ch.id}`, { method: 'DELETE' });
      toast('Défi supprimé.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  if (loading) return <div className="admin-loading"><InlineLoader label="Chargement des défis…" /></div>;
  if (error) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger les défis</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  const counts = {
    daily: challenges.filter((c) => c.scope === 'daily').length,
    weekly: challenges.filter((c) => c.scope === 'weekly').length,
    community: challenges.filter((c) => c.scope === 'community').length,
    active: challenges.filter((c) => c.active).length,
  };

  return (
    <div className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Créer et gérer les défis</h2>
          <p>Défis quotidiens, hebdomadaires et missions communautaires. La progression est mise à jour automatiquement selon l’événement choisi.</p>
        </div>
        <div className="admin-head-actions">
          <button type="button" className="btn btn-secondary" onClick={() => load(true)}><RefreshCw size={16} /> Actualiser</button>
          <button type="button" className="btn btn-primary" onClick={openCreate}><Plus size={17} /> Créer un défi</button>
        </div>
      </div>

      <div className="admin-mini-stats">
        <div className="glass"><Target size={18} /><span>Quotidiens</span><strong>{counts.daily}</strong></div>
        <div className="glass"><Target size={18} /><span>Hebdomadaires</span><strong>{counts.weekly}</strong></div>
        <div className="glass"><Globe2 size={18} /><span>Communautaires</span><strong>{counts.community}</strong></div>
        <div className="glass"><Eye size={18} /><span>Actifs</span><strong>{counts.active}</strong></div>
      </div>

      {challenges.length === 0 ? (
        <div className="panel empty-state">
          <div className="empty-icon"><Target size={28} /></div>
          <h3>Aucun défi configuré</h3>
          <p>Crée ton premier défi pour motiver ta communauté.</p>
          <button type="button" className="btn btn-primary" onClick={openCreate}><Plus size={16} /> Créer un défi</button>
        </div>
      ) : (
        <div className="admin-challenge-list">
          {challenges.map((ch) => (
            <article key={ch.id} className={`admin-challenge-card glass scope-${ch.scope} ${ch.active ? '' : 'inactive'}`}>
              <span className={`challenge-ico scope-${ch.scope}`}><DynamicIcon name={ch.icon} size={22} /></span>
              <div className="acc-main">
                <div className="acc-title-row">
                  <h3>{ch.title}</h3>
                  <span className={`badge badge-scope scope-${ch.scope}`}>{SCOPE_LABELS[ch.scope]}</span>
                  {!ch.active && <span className="badge badge-neutral">Désactivé</span>}
                </div>
                <p>{ch.description}</p>
                <div className="acc-meta">
                  <span><strong>Déclencheur :</strong> {EVENT_LABELS[ch.event] || ch.event} <code>{ch.event}</code></span>
                  <span><strong>Objectif :</strong> {formatNumber(ch.target)}</span>
                  {ch.scope === 'community' && (
                    <span><strong>Progression communauté :</strong> {formatNumber(ch.communityProgress || 0)} / {formatNumber(ch.target)}</span>
                  )}
                </div>
              </div>
              <div className="acc-rewards">
                <RewardPills points={ch.rewardPoints} xp={ch.rewardXp} size="sm" />
              </div>
              <div className="acc-actions">
                <Switch checked={ch.active} onChange={() => toggle(ch)} disabled={busyId === ch.id} label={`Activer ou désactiver le défi ${ch.title}`} />
                <button type="button" className="icon-btn sm" onClick={() => openEdit(ch)} title="Modifier"><Pencil size={15} /></button>
                <button type="button" className="icon-btn sm danger" onClick={() => remove(ch)} disabled={busyId === ch.id} title="Supprimer">
                  {busyId === ch.id ? <LoaderCircle size={15} className="spin" /> : <Trash2 size={15} />}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.mode === 'edit' ? 'Modifier le défi' : 'Créer un défi'}
        subtitle="Choisis un déclencheur : le défi progressera automatiquement quand les joueurs feront cette action."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setModal(null)}>Annuler</button>
            <button type="submit" form="admin-challenge-form" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} {modal?.mode === 'edit' ? 'Enregistrer' : 'Créer le défi'}
            </button>
          </>
        }
      >
        <form id="admin-challenge-form" className="form-stack" onSubmit={save}>
          {formError && <div className="form-alert">{formError}</div>}
          <label className="field">
            <span>Titre du défi</span>
            <input type="text" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} maxLength={80} placeholder="Ex. Marathon du week-end" />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea rows={2} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={300} placeholder="Ce que le joueur doit faire, expliqué simplement." />
          </label>
          <div className="field-row three">
            <label className="field">
              <span>Périodicité</span>
              <select value={form.scope} onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value }))}>
                <option value="daily">Quotidien</option>
                <option value="weekly">Hebdomadaire</option>
                <option value="community">Communautaire</option>
              </select>
            </label>
            <label className="field">
              <span>Déclencheur</span>
              <select value={form.event} onChange={(e) => setForm((f) => ({ ...f, event: e.target.value }))}>
                {events.map((ev) => <option key={ev} value={ev}>{EVENT_LABELS[ev] || ev} ({ev})</option>)}
              </select>
            </label>
            <label className="field">
              <span>Objectif (nombre)</span>
              <input type="number" min="1" max="1000000" value={form.target} onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))} />
            </label>
          </div>
          <div className="field-row three">
            <label className="field">
              <span>Récompense en points</span>
              <input type="number" min="0" max="100000" value={form.rewardPoints} onChange={(e) => setForm((f) => ({ ...f, rewardPoints: e.target.value }))} />
            </label>
            <label className="field">
              <span>Récompense en XP</span>
              <input type="number" min="0" max="1000000" value={form.rewardXp} onChange={(e) => setForm((f) => ({ ...f, rewardXp: e.target.value }))} />
            </label>
            <label className="field">
              <span>Icône</span>
              <select value={form.icon} onChange={(e) => setForm((f) => ({ ...f, icon: e.target.value }))}>
                {ICON_CHOICES.map((ic) => <option key={ic} value={ic}>{ic}</option>)}
              </select>
            </label>
          </div>
          <div className="challenge-preview">
            <span className={`challenge-ico scope-${form.scope}`}><DynamicIcon name={form.icon} size={20} /></span>
            <div>
              <strong>{form.title || 'Titre du défi'}</strong>
              <span>
                {SCOPE_LABELS[form.scope]} · {EVENT_LABELS[form.event] || form.event} × {form.target || 0}
                {form.scope === 'daily' && ' · se réinitialise chaque jour'}
                {form.scope === 'weekly' && ' · se réinitialise chaque lundi'}
                {form.scope === 'community' && ' · objectif collectif, récompense unique par joueur'}
              </span>
            </div>
            <RewardPills points={Number(form.rewardPoints) || 0} xp={Number(form.rewardXp) || 0} size="sm" />
          </div>
          <label className="check-field">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
            <span>Défi actif et visible par les joueurs</span>
          </label>
        </form>
      </Modal>
    </div>
  );
}
