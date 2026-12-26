import { useCallback, useEffect, useState } from 'react';
import {
  Clock, Disc3, Gift, LoaderCircle, Music2, Pencil, Plus, RefreshCw, Save, ShieldCheck, Trash2, Upload,
} from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatNumber } from '../../utils.js';
import DynamicIcon from '../../components/Icon.jsx';
import { DifficultyBadge, InlineLoader, Modal, RewardPills } from '../../components/UI.jsx';

const KIND_META = {
  bonus: { icon: 'sparkles', label: 'Bonus' },
  xp: { icon: 'zap', label: 'Expérience' },
  challenge: { icon: 'target', label: 'Défi' },
  jackpot: { icon: 'trophy', label: 'Jackpot' },
};
const EMPTY_SLICE = { label: '', description: '', kind: 'bonus', points: 10, xp: 20, weight: 10, color: '#7c3aed', active: true, sortOrder: 0 };
const EMPTY_TRACK = { title: '', artist: 'FunZone Originals', durationSeconds: 10, difficulty: 'medium', active: true, audioUrl: '' };

function Switch({ checked, onChange, disabled, label }) {
  return (
    <label className={`switch ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} aria-label={label} />
      <span className="switch-slider" />
    </label>
  );
}

export default function AdminRewards() {
  const { toast } = useToast();
  const [subTab, setSubTab] = useState('roulette');
  const [slices, setSlices] = useState([]);
  const [dailyLimit, setDailyLimit] = useState(5);
  const [limitInput, setLimitInput] = useState('5');
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [savingLimit, setSavingLimit] = useState(false);

  const [sliceModal, setSliceModal] = useState(null);
  const [sliceForm, setSliceForm] = useState(EMPTY_SLICE);
  const [trackModal, setTrackModal] = useState(null);
  const [trackForm, setTrackForm] = useState(EMPTY_TRACK);
  const [trackFile, setTrackFile] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [s, t] = await Promise.all([api('/admin/roulette-slices'), api('/admin/blind-tracks')]);
      setSlices(s.slices);
      setDailyLimit(s.dailyLimit);
      setLimitInput(String(s.dailyLimit));
      setTracks(t.tracks);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  /* ------------------------------- Roulette ------------------------------- */

  const saveLimit = async (e) => {
    e.preventDefault();
    setSavingLimit(true);
    try {
      const res = await api('/admin/settings/roulette', { method: 'PUT', body: { dailyLimit: Number(limitInput) } });
      setDailyLimit(res.dailyLimit);
      setLimitInput(String(res.dailyLimit));
      toast(res.message || 'Limite mise à jour.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingLimit(false);
    }
  };

  const openCreateSlice = () => {
    setSliceForm({ ...EMPTY_SLICE, sortOrder: slices.length + 1 });
    setFormError('');
    setSliceModal({ mode: 'create' });
  };

  const openEditSlice = (s) => {
    setSliceForm({
      label: s.label, description: s.description, kind: s.kind, points: s.points, xp: s.xp,
      weight: s.weight, color: s.color, active: s.active, sortOrder: s.sortOrder,
    });
    setFormError('');
    setSliceModal({ mode: 'edit', slice: s });
  };

  const saveSlice = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const body = {
        ...sliceForm,
        points: Number(sliceForm.points), xp: Number(sliceForm.xp), weight: Number(sliceForm.weight), sortOrder: Number(sliceForm.sortOrder),
      };
      if (sliceModal.mode === 'create') {
        await api('/admin/roulette-slices', { method: 'POST', body });
        toast('Case ajoutée à la roue.', 'success');
      } else {
        await api(`/admin/roulette-slices/${sliceModal.slice.id}`, { method: 'PATCH', body });
        toast('Case mise à jour.', 'success');
      }
      setSliceModal(null);
      load(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleSlice = async (s) => {
    setBusyId(`slice-${s.id}`);
    try {
      await api(`/admin/roulette-slices/${s.id}`, { method: 'PATCH', body: { active: !s.active } });
      toast(s.active ? 'Case masquée sur la roue.' : 'Case activée.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const deleteSlice = async (s) => {
    if (!window.confirm(`Supprimer la case « ${s.label} » de la roue ? L’historique des lancers est conservé.`)) return;
    setBusyId(`slice-${s.id}`);
    try {
      await api(`/admin/roulette-slices/${s.id}`, { method: 'DELETE' });
      toast('Case supprimée.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  /* ------------------------------- Blind Test ------------------------------- */

  const openCreateTrack = () => {
    setTrackForm(EMPTY_TRACK);
    setTrackFile(null);
    setFileInputKey((k) => k + 1);
    setFormError('');
    setTrackModal({ mode: 'create' });
  };

  const openEditTrack = (t) => {
    setTrackForm({ title: t.title, artist: t.artist, durationSeconds: t.durationSeconds, difficulty: t.difficulty, active: t.active, audioUrl: t.audioUrl });
    setTrackFile(null);
    setFileInputKey((k) => k + 1);
    setFormError('');
    setTrackModal({ mode: 'edit', track: t });
  };

  const saveTrack = async (e) => {
    e.preventDefault();
    setFormError('');
    if (trackModal.mode === 'create' && !trackFile && !trackForm.audioUrl.trim()) {
      setFormError('Ajoute un fichier audio ou renseigne une URL audio.');
      return;
    }
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('title', trackForm.title);
      fd.append('artist', trackForm.artist);
      fd.append('durationSeconds', String(trackForm.durationSeconds));
      fd.append('difficulty', trackForm.difficulty);
      fd.append('active', trackForm.active ? '1' : '0');
      if (trackForm.audioUrl.trim()) fd.append('audioUrl', trackForm.audioUrl.trim());
      if (trackFile) fd.append('audio', trackFile);
      if (trackModal.mode === 'create') {
        await api('/admin/blind-tracks', { method: 'POST', body: fd });
        toast('Extrait ajouté au Blind Test.', 'success');
      } else {
        await api(`/admin/blind-tracks/${trackModal.track.id}`, { method: 'PATCH', body: fd });
        toast('Extrait mis à jour.', 'success');
      }
      setTrackModal(null);
      load(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleTrack = async (t) => {
    setBusyId(`track-${t.id}`);
    try {
      await api(`/admin/blind-tracks/${t.id}`, { method: 'PATCH', body: { active: !t.active } });
      toast(t.active ? 'Extrait désactivé.' : 'Extrait activé.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const deleteTrack = async (t) => {
    if (!window.confirm(`Supprimer l’extrait « ${t.title} » ? Le fichier audio envoyé sera aussi supprimé.`)) return;
    setBusyId(`track-${t.id}`);
    try {
      await api(`/admin/blind-tracks/${t.id}`, { method: 'DELETE' });
      toast('Extrait supprimé.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  if (loading) return <div className="admin-loading"><InlineLoader label="Chargement des récompenses…" /></div>;
  if (error) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger les récompenses</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  const totalWeight = slices.filter((s) => s.active).reduce((sum, s) => sum + s.weight, 0);

  return (
    <div className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Récompenses</h2>
          <p>Configure les cases de la roulette de défis et les extraits musicaux du Blind Test.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(true)}><RefreshCw size={15} /> Actualiser</button>
      </div>

      <div className="sub-tabs">
        <button type="button" className={subTab === 'roulette' ? 'active' : ''} onClick={() => setSubTab('roulette')}><Gift size={16} /> Roulette de défis</button>
        <button type="button" className={subTab === 'blindtest' ? 'active' : ''} onClick={() => setSubTab('blindtest')}><Music2 size={16} /> Blind Test</button>
      </div>

      {subTab === 'roulette' && (
        <>
          <section className="panel admin-limit-panel">
            <div>
              <h3><Clock size={18} /> Limite de tours par jour</h3>
              <p>Nombre maximum de lancers quotidiens par joueur (actuellement {dailyLimit}).</p>
            </div>
            <form className="admin-limit-form" onSubmit={saveLimit}>
              <input type="number" min="1" max="50" value={limitInput} onChange={(e) => setLimitInput(e.target.value)} aria-label="Tours par jour" />
              <button type="submit" className="btn btn-primary" disabled={savingLimit}>
                {savingLimit ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} Enregistrer
              </button>
            </form>
          </section>

          <section className="admin-block">
            <div className="admin-block-title row">
              <div>
                <h3>Cases de la roue <span className="count-badge">{slices.length}</span></h3>
                <p>Le tirage est pondéré par le poids de chaque case active (total actuel : {totalWeight}). Les cases inactives n’apparaissent plus sur la roue.</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={openCreateSlice}><Plus size={16} /> Ajouter une case</button>
            </div>

            {slices.length === 0 ? (
              <div className="panel empty-state">
                <div className="empty-icon"><Gift size={26} /></div>
                <h3>Aucune case configurée</h3>
                <p>Ajoute au moins une case pour que la roue fonctionne.</p>
                <button type="button" className="btn btn-primary" onClick={openCreateSlice}><Plus size={16} /> Ajouter une case</button>
              </div>
            ) : (
              <div className="admin-slice-list">
                {slices.map((s) => {
                  const meta = KIND_META[s.kind] || KIND_META.bonus;
                  const probability = s.active && totalWeight > 0 ? Math.round((s.weight / totalWeight) * 100) : null;
                  return (
                    <article key={s.id} className={`admin-slice-card glass ${s.active ? '' : 'inactive'}`}>
                      <span className="slice-color-bar" style={{ background: s.color }} />
                      <span className="slice-preview-dot" style={{ background: s.color }}><DynamicIcon name={meta.icon} size={19} /></span>
                      <div className="slice-main">
                        <div className="slice-title-row">
                          <h3>{s.label}</h3>
                          <span className="badge badge-neutral">{meta.label}</span>
                          {!s.active && <span className="badge badge-neutral">Inactive</span>}
                        </div>
                        <p>{s.description || 'Pas de description.'}</p>
                        <div className="slice-meta">
                          <RewardPills points={s.points} xp={s.xp} size="sm" />
                          <span>Poids <strong>{s.weight}</strong></span>
                          {probability !== null && <span>Probabilité <strong>≈ {probability} %</strong></span>}
                          <span>Ordre <strong>{s.sortOrder}</strong></span>
                        </div>
                      </div>
                      <div className="acc-actions">
                        <Switch checked={s.active} onChange={() => toggleSlice(s)} disabled={busyId === `slice-${s.id}`} label={`Activer ou désactiver ${s.label}`} />
                        <button type="button" className="icon-btn sm" onClick={() => openEditSlice(s)} title="Modifier"><Pencil size={15} /></button>
                        <button type="button" className="icon-btn sm danger" onClick={() => deleteSlice(s)} disabled={busyId === `slice-${s.id}`} title="Supprimer"><Trash2 size={15} /></button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {subTab === 'blindtest' && (
        <>
          <div className="info-strip">
            <ShieldCheck size={16} />
            <span>Utilise uniquement des extraits libres de droits, originaux, ou fournis par l’administrateur. Formats acceptés : MP3, WAV, OGG, M4A (10 Mo max). Les titres ne sont jamais montrés avant la réponse.</span>
          </div>

          <section className="admin-block">
            <div className="admin-block-title row">
              <div>
                <h3>Extraits du Blind Test <span className="count-badge">{tracks.length}</span></h3>
                <p>Il faut au moins 4 extraits actifs pour lancer une partie. Les joueurs entendent un extrait tiré au sort parmi les actifs.</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={openCreateTrack}><Plus size={16} /> Ajouter un extrait</button>
            </div>

            {tracks.length === 0 ? (
              <div className="panel empty-state">
                <div className="empty-icon"><Music2 size={26} /></div>
                <h3>Aucun extrait enregistré</h3>
                <p>Ajoute des extraits audio pour permettre aux joueurs de disputer un Blind Test.</p>
                <button type="button" className="btn btn-primary" onClick={openCreateTrack}><Plus size={16} /> Ajouter un extrait</button>
              </div>
            ) : (
              <div className="admin-track-grid">
                {tracks.map((t) => (
                  <article key={t.id} className={`admin-track-card glass ${t.active ? '' : 'inactive'}`}>
                    <div className="at-top">
                      <span className="at-icon"><Disc3 size={24} /></span>
                      <div className="at-badges">
                        <DifficultyBadge difficulty={t.difficulty} />
                        <span className={`badge ${t.active ? 'badge-live' : 'badge-neutral'}`}>{t.active ? 'Actif' : 'Désactivé'}</span>
                      </div>
                      <Switch checked={t.active} onChange={() => toggleTrack(t)} disabled={busyId === `track-${t.id}`} label={`Activer ou désactiver ${t.title}`} />
                    </div>
                    <h3>{t.title}</h3>
                    <span className="at-artist">{t.artist} · {t.durationSeconds} s</span>
                    <audio controls preload="none" src={t.audioUrl} className="admin-audio">Votre navigateur ne lit pas l’audio.</audio>
                    <span className="at-url" title={t.audioUrl}>{t.audioUrl}</span>
                    <div className="aq-actions">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditTrack(t)}><Pencil size={14} /> Modifier</button>
                      <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={() => deleteTrack(t)} disabled={busyId === `track-${t.id}`}><Trash2 size={14} /> Supprimer</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Modal case de roulette */}
      <Modal
        open={Boolean(sliceModal)}
        onClose={() => setSliceModal(null)}
        title={sliceModal?.mode === 'edit' ? 'Modifier la case' : 'Ajouter une case à la roue'}
        subtitle="Libellé, récompenses, probabilité et couleur de la case."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setSliceModal(null)}>Annuler</button>
            <button type="submit" form="admin-slice-form" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} {sliceModal?.mode === 'edit' ? 'Enregistrer' : 'Ajouter la case'}
            </button>
          </>
        }
      >
        <form id="admin-slice-form" className="form-stack" onSubmit={saveSlice}>
          {formError && <div className="form-alert">{formError}</div>}
          <div className="field-row">
            <label className="field">
              <span>Libellé (24 caractères max)</span>
              <input type="text" value={sliceForm.label} onChange={(e) => setSliceForm((f) => ({ ...f, label: e.target.value }))} maxLength={24} placeholder="Ex. Coffre surprise" />
            </label>
            <label className="field">
              <span>Type de case</span>
              <select value={sliceForm.kind} onChange={(e) => setSliceForm((f) => ({ ...f, kind: e.target.value }))}>
                <option value="bonus">Bonus</option>
                <option value="xp">Expérience</option>
                <option value="challenge">Défi</option>
                <option value="jackpot">Jackpot</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Description affichée après le tirage</span>
            <textarea rows={2} value={sliceForm.description} onChange={(e) => setSliceForm((f) => ({ ...f, description: e.target.value }))} maxLength={160} placeholder="Ex. Un coffre bien garni tombe entre tes mains." />
          </label>
          <div className="field-row four">
            <label className="field">
              <span>Points</span>
              <input type="number" min="0" max="100000" value={sliceForm.points} onChange={(e) => setSliceForm((f) => ({ ...f, points: e.target.value }))} />
            </label>
            <label className="field">
              <span>XP</span>
              <input type="number" min="0" max="1000000" value={sliceForm.xp} onChange={(e) => setSliceForm((f) => ({ ...f, xp: e.target.value }))} />
            </label>
            <label className="field">
              <span>Poids (probabilité)</span>
              <input type="number" min="1" max="1000" value={sliceForm.weight} onChange={(e) => setSliceForm((f) => ({ ...f, weight: e.target.value }))} />
            </label>
            <label className="field">
              <span>Ordre d’affichage</span>
              <input type="number" min="0" max="9999" value={sliceForm.sortOrder} onChange={(e) => setSliceForm((f) => ({ ...f, sortOrder: e.target.value }))} />
            </label>
          </div>
          <div className="field-row">
            <label className="field">
              <span>Couleur de la case</span>
              <div className="color-input-row">
                <input type="color" value={sliceForm.color} onChange={(e) => setSliceForm((f) => ({ ...f, color: e.target.value }))} aria-label="Choisir la couleur" />
                <input type="text" value={sliceForm.color} onChange={(e) => setSliceForm((f) => ({ ...f, color: e.target.value }))} maxLength={7} placeholder="#7c3aed" />
              </div>
            </label>
            <div className="field">
              <span>Aperçu</span>
              <div className="slice-preview-pill" style={{ background: sliceForm.color }}>
                <DynamicIcon name={(KIND_META[sliceForm.kind] || KIND_META.bonus).icon} size={16} />
                <span>{sliceForm.label || 'Libellé'}</span>
              </div>
            </div>
          </div>
          <label className="check-field">
            <input type="checkbox" checked={sliceForm.active} onChange={(e) => setSliceForm((f) => ({ ...f, active: e.target.checked }))} />
            <span>Case active sur la roue</span>
          </label>
        </form>
      </Modal>

      {/* Modal extrait Blind Test */}
      <Modal
        open={Boolean(trackModal)}
        onClose={() => setTrackModal(null)}
        title={trackModal?.mode === 'edit' ? 'Modifier l’extrait' : 'Ajouter un extrait au Blind Test'}
        subtitle="Envoie un fichier audio autorisé ou utilise une URL vers un extrait libre de droits."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setTrackModal(null)}>Annuler</button>
            <button type="submit" form="admin-track-form" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} {trackModal?.mode === 'edit' ? 'Enregistrer' : 'Ajouter l’extrait'}
            </button>
          </>
        }
      >
        <form id="admin-track-form" className="form-stack" onSubmit={saveTrack}>
          {formError && <div className="form-alert">{formError}</div>}
          <div className="field-row">
            <label className="field">
              <span>Titre de l’extrait</span>
              <input type="text" value={trackForm.title} onChange={(e) => setTrackForm((f) => ({ ...f, title: e.target.value }))} maxLength={80} placeholder="Ex. Néon Minuit" />
            </label>
            <label className="field">
              <span>Artiste / source</span>
              <input type="text" value={trackForm.artist} onChange={(e) => setTrackForm((f) => ({ ...f, artist: e.target.value }))} maxLength={60} placeholder="FunZone Originals" />
            </label>
          </div>
          <div className="field-row three">
            <label className="field">
              <span>Durée (secondes)</span>
              <input type="number" min="1" max="300" value={trackForm.durationSeconds} onChange={(e) => setTrackForm((f) => ({ ...f, durationSeconds: e.target.value }))} />
            </label>
            <label className="field">
              <span>Difficulté</span>
              <select value={trackForm.difficulty} onChange={(e) => setTrackForm((f) => ({ ...f, difficulty: e.target.value }))}>
                <option value="easy">Facile</option>
                <option value="medium">Intermédiaire</option>
                <option value="hard">Difficile</option>
              </select>
            </label>
            <label className="check-field inline">
              <input type="checkbox" checked={trackForm.active} onChange={(e) => setTrackForm((f) => ({ ...f, active: e.target.checked }))} />
              <span>Extrait actif</span>
            </label>
          </div>

          <label className="field">
            <span>Fichier audio {trackModal?.mode === 'edit' && <small>laisser vide pour conserver l’audio actuel</small>}</span>
            <div className="file-field">
              <Upload size={17} />
              <input
                key={fileInputKey}
                type="file"
                accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm,.flac,.aac"
                onChange={(e) => setTrackFile(e.target.files?.[0] || null)}
              />
            </div>
            {trackFile && <small className="field-hint">Fichier sélectionné : <strong>{trackFile.name}</strong> ({(trackFile.size / 1024 / 1024).toFixed(2)} Mo)</small>}
          </label>

          <label className="field">
            <span>Ou URL audio {trackModal?.mode === 'edit' && <small>remplacer l’URL actuelle</small>}</span>
            <input type="text" value={trackForm.audioUrl} onChange={(e) => setTrackForm((f) => ({ ...f, audioUrl: e.target.value }))} maxLength={500} placeholder="/audio/blindtest/mon-extrait.wav ou https://…" />
            <small className="field-hint">Un fichier envoyé est prioritaire sur l’URL. Les fichiers uploadés sont stockés dans <code>data/uploads/audio</code> avec un nom aléatoire.</small>
          </label>

          {!trackFile && trackForm.audioUrl && (
            <div className="track-audio-preview">
              <span className="eyebrow"><Music2 size={13} /> Aperçu audio</span>
              <audio controls preload="none" src={trackForm.audioUrl} className="admin-audio" />
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}
