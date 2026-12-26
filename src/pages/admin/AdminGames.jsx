import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, Gamepad2, Lightbulb, LoaderCircle, Pencil, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatNumber } from '../../utils.js';
import DynamicIcon from '../../components/Icon.jsx';
import { InlineLoader, Modal, RewardPills } from '../../components/UI.jsx';

const EMPTY_GAME = { name: '', tagline: '', description: '', rewardPoints: 10, rewardXp: 20, active: true };
const EMPTY_RIDDLE = { question: '', answer: '', hint: '', active: true };
const GAME_TONES = ['pink', 'amber', 'violet', 'cyan', 'blue'];

function Switch({ checked, onChange, disabled, label }) {
  return (
    <label className={`switch ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} aria-label={label} />
      <span className="switch-slider" />
    </label>
  );
}

export default function AdminGames() {
  const { toast } = useToast();
  const [games, setGames] = useState([]);
  const [riddles, setRiddles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const [gameModal, setGameModal] = useState(null);
  const [gameForm, setGameForm] = useState(EMPTY_GAME);
  const [riddleModal, setRiddleModal] = useState(null);
  const [riddleForm, setRiddleForm] = useState(EMPTY_RIDDLE);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [g, r] = await Promise.all([api('/admin/minigames'), api('/admin/riddles')]);
      setGames(g.games);
      setRiddles(r.riddles);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  /* ------------------------------ Mini-jeux ------------------------------ */

  const openEditGame = (game) => {
    setGameForm({ name: game.name, tagline: game.tagline, description: game.description, rewardPoints: game.rewardPoints, rewardXp: game.rewardXp, active: game.active });
    setFormError('');
    setGameModal({ game });
  };

  const saveGame = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      await api(`/admin/minigames/${gameModal.game.id}`, {
        method: 'PATCH',
        body: {
          name: gameForm.name, tagline: gameForm.tagline, description: gameForm.description,
          rewardPoints: Number(gameForm.rewardPoints), rewardXp: Number(gameForm.rewardXp), active: gameForm.active,
        },
      });
      toast('Mini-jeu mis à jour.', 'success');
      setGameModal(null);
      load(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleGame = async (game) => {
    setBusyId(`game-${game.id}`);
    try {
      await api(`/admin/minigames/${game.id}`, { method: 'PATCH', body: { active: !game.active } });
      toast(game.active ? `${game.name} désactivé.` : `${game.name} activé.`, 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  /* ------------------------------ Devinettes ------------------------------ */

  const openCreateRiddle = () => {
    setRiddleForm(EMPTY_RIDDLE);
    setFormError('');
    setRiddleModal({ mode: 'create' });
  };

  const openEditRiddle = (riddle) => {
    setRiddleForm({ question: riddle.question, answer: riddle.answer, hint: riddle.hint, active: riddle.active });
    setFormError('');
    setRiddleModal({ mode: 'edit', riddle });
  };

  const saveRiddle = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      if (riddleModal.mode === 'create') {
        await api('/admin/riddles', { method: 'POST', body: riddleForm });
        toast('Devinette ajoutée.', 'success');
      } else {
        await api(`/admin/riddles/${riddleModal.riddle.id}`, { method: 'PATCH', body: riddleForm });
        toast('Devinette mise à jour.', 'success');
      }
      setRiddleModal(null);
      load(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleRiddle = async (riddle) => {
    setBusyId(`riddle-${riddle.id}`);
    try {
      await api(`/admin/riddles/${riddle.id}`, { method: 'PATCH', body: { active: !riddle.active } });
      toast(riddle.active ? 'Devinette désactivée.' : 'Devinette activée.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const deleteRiddle = async (riddle) => {
    if (!window.confirm('Supprimer définitivement cette devinette ?')) return;
    setBusyId(`riddle-${riddle.id}`);
    try {
      await api(`/admin/riddles/${riddle.id}`, { method: 'DELETE' });
      toast('Devinette supprimée.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  if (loading) return <div className="admin-loading"><InlineLoader label="Chargement des mini-jeux…" /></div>;
  if (error) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger les mini-jeux</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  return (
    <div className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Gestion des mini-jeux</h2>
          <p>Active ou désactive un mini-jeu, ajuste ses récompenses et gère la banque de devinettes.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(true)}><RefreshCw size={15} /> Actualiser</button>
      </div>

      <section className="admin-block">
        <div className="admin-block-title">
          <h3>Les 5 mini-jeux <span className="count-badge">{games.length}</span></h3>
          <p>Un mini-jeu désactivé disparaît du hub joueur et ses routes de jeu sont bloquées.</p>
        </div>
        <div className="admin-games-grid">
          {games.map((g, i) => (
            <article key={g.id} className={`admin-game-card glass tone-${GAME_TONES[i % GAME_TONES.length]} ${g.active ? '' : 'inactive'}`}>
              <div className="ag-top">
                <span className="ag-icon"><DynamicIcon name={g.icon} size={26} /></span>
                <div className="ag-top-right">
                  <span className={`badge ${g.active ? 'badge-live' : 'badge-neutral'}`}>{g.active ? 'Actif' : 'Désactivé'}</span>
                  <Switch checked={g.active} onChange={() => toggleGame(g)} disabled={busyId === `game-${g.id}`} label={`Activer ou désactiver ${g.name}`} />
                </div>
              </div>
              <h3>{g.name}</h3>
              <span className="ag-tagline">{g.tagline}</span>
              <p>{g.description}</p>
              <div className="ag-stats">
                <div><small>Parties jouées</small><strong>{formatNumber(g.totalPlays)}</strong></div>
                <div><small>Récompense max.</small><strong><RewardPills points={g.rewardPoints} xp={g.rewardXp} size="sm" /></strong></div>
              </div>
              <div className="ag-meta">
                <span><Gamepad2 size={13} /> slug : <code>{g.slug}</code></span>
                {busyId === `game-${g.id}` && <span><LoaderCircle size={13} className="spin" /> Mise à jour…</span>}
              </div>
              <button type="button" className="btn btn-secondary btn-block" onClick={() => openEditGame(g)}><Pencil size={15} /> Modifier le mini-jeu</button>
            </article>
          ))}
        </div>
      </section>

      <section className="admin-block">
        <div className="admin-block-title row">
          <div>
            <h3><Lightbulb size={18} /> Banque de devinettes <span className="count-badge">{riddles.length}</span></h3>
            <p>Utilisée par le mini-jeu « Devinettes ». Sépare les réponses acceptées par une barre verticale <code>|</code>.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={openCreateRiddle}><Plus size={16} /> Ajouter une devinette</button>
        </div>

        {riddles.length === 0 ? (
          <div className="panel empty-state">
            <div className="empty-icon"><Lightbulb size={26} /></div>
            <h3>Aucune devinette enregistrée</h3>
            <p>Ajoute une première devinette pour que les joueurs puissent s’amuser.</p>
            <button type="button" className="btn btn-primary" onClick={openCreateRiddle}><Plus size={16} /> Ajouter une devinette</button>
          </div>
        ) : (
          <div className="admin-riddle-list">
            {riddles.map((r) => (
              <article key={r.id} className={`admin-riddle-card glass ${r.active ? '' : 'inactive'}`}>
                <div className="arc-main">
                  <div className="arc-tags">
                    <span className={`badge ${r.active ? 'badge-live' : 'badge-neutral'}`}>{r.active ? 'Active' : 'Désactivée'}</span>
                    <span className="badge badge-neutral">{r.solves} résolution{r.solves > 1 ? 's' : ''}</span>
                  </div>
                  <h4>{r.question}</h4>
                  <div className="arc-answers">
                    <span><strong>Réponses acceptées :</strong> {r.answer.split('|').map((a) => a.trim()).join(' · ')}</span>
                    {r.hint && <span><strong>Indice :</strong> {r.hint}</span>}
                  </div>
                </div>
                <div className="arc-actions">
                  <Switch checked={r.active} onChange={() => toggleRiddle(r)} disabled={busyId === `riddle-${r.id}`} label={`Activer ou désactiver la devinette`} />
                  <button type="button" className="icon-btn sm" onClick={() => openEditRiddle(r)} title="Modifier"><Pencil size={15} /></button>
                  <button type="button" className="icon-btn sm danger" onClick={() => deleteRiddle(r)} disabled={busyId === `riddle-${r.id}`} title="Supprimer"><Trash2 size={15} /></button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={Boolean(gameModal)}
        onClose={() => setGameModal(null)}
        title="Modifier le mini-jeu"
        subtitle="Nom, description et récompenses affichés côté joueurs."
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setGameModal(null)}>Annuler</button>
            <button type="submit" form="admin-game-form" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} Enregistrer
            </button>
          </>
        }
      >
        <form id="admin-game-form" className="form-stack" onSubmit={saveGame}>
          {formError && <div className="form-alert">{formError}</div>}
          <label className="field">
            <span>Nom du mini-jeu</span>
            <input type="text" value={gameForm.name} onChange={(e) => setGameForm((f) => ({ ...f, name: e.target.value }))} maxLength={40} />
          </label>
          <label className="field">
            <span>Accroche</span>
            <input type="text" value={gameForm.tagline} onChange={(e) => setGameForm((f) => ({ ...f, tagline: e.target.value }))} maxLength={80} />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea rows={3} value={gameForm.description} onChange={(e) => setGameForm((f) => ({ ...f, description: e.target.value }))} maxLength={300} />
          </label>
          <div className="field-row">
            <label className="field">
              <span>Récompense en points</span>
              <input type="number" min="0" max="1000" value={gameForm.rewardPoints} onChange={(e) => setGameForm((f) => ({ ...f, rewardPoints: e.target.value }))} />
            </label>
            <label className="field">
              <span>Récompense en XP</span>
              <input type="number" min="0" max="5000" value={gameForm.rewardXp} onChange={(e) => setGameForm((f) => ({ ...f, rewardXp: e.target.value }))} />
            </label>
          </div>
          <label className="check-field">
            <input type="checkbox" checked={gameForm.active} onChange={(e) => setGameForm((f) => ({ ...f, active: e.target.checked }))} />
            <span>Mini-jeu actif et visible par les joueurs</span>
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(riddleModal)}
        onClose={() => setRiddleModal(null)}
        title={riddleModal?.mode === 'edit' ? 'Modifier la devinette' : 'Ajouter une devinette'}
        subtitle="Les joueurs répondent en texte libre (accents et majuscules ignorés)."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setRiddleModal(null)}>Annuler</button>
            <button type="submit" form="admin-riddle-form" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} {riddleModal?.mode === 'edit' ? 'Enregistrer' : 'Ajouter'}
            </button>
          </>
        }
      >
        <form id="admin-riddle-form" className="form-stack" onSubmit={saveRiddle}>
          {formError && <div className="form-alert">{formError}</div>}
          <label className="field">
            <span>Question / énigme</span>
            <textarea rows={3} value={riddleForm.question} onChange={(e) => setRiddleForm((f) => ({ ...f, question: e.target.value }))} maxLength={300} placeholder="Ex. Plus j’en prends, plus j’en laisse derrière moi. Qui suis-je ?" />
          </label>
          <label className="field">
            <span>Réponses acceptées <small>séparées par |</small></span>
            <input type="text" value={riddleForm.answer} onChange={(e) => setRiddleForm((f) => ({ ...f, answer: e.target.value }))} maxLength={200} placeholder="les pas|pas|un pas|mes pas" />
            <small className="field-hint">La première réponse sert de réponse de référence. Exemple : <code>un peigne|le peigne|peigne</code>.</small>
          </label>
          <label className="field">
            <span>Indice <small>facultatif</small></span>
            <input type="text" value={riddleForm.hint} onChange={(e) => setRiddleForm((f) => ({ ...f, hint: e.target.value }))} maxLength={200} placeholder="Un petit coup de pouce sans donner la réponse…" />
          </label>
          <label className="check-field">
            <input type="checkbox" checked={riddleForm.active} onChange={(e) => setRiddleForm((f) => ({ ...f, active: e.target.checked }))} />
            <span>Devinette active</span>
          </label>
        </form>
      </Modal>
    </div>
  );
}
