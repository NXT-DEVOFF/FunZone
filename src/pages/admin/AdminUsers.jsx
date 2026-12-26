import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban, CheckCircle2, Crown, LoaderCircle, Pencil, RefreshCw, Save, Search, ShieldCheck, UserCheck, Users, X,
} from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { formatDate, formatNumber, timeAgo } from '../../utils.js';
import Avatar from '../../components/Avatar.jsx';
import { InlineLoader, Modal } from '../../components/UI.jsx';

export default function AdminUsers() {
  const { user: me } = useAuth();
  const { toast } = useToast();
  const [users, setUsers] = useState([]);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({ displayName: '', role: 'player', points: 0, xp: 0, banned: false });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async (search = appliedSearch, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api(`/admin/users?search=${encodeURIComponent(search)}`);
      setUsers(res.users);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [appliedSearch]);

  useEffect(() => { load(appliedSearch); }, [appliedSearch, load]);

  const submitSearch = (e) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const clearSearch = () => {
    setSearchInput('');
    setAppliedSearch('');
  };

  const openEdit = (u) => {
    setForm({ displayName: u.displayName, role: u.role, points: u.points, xp: u.xp, banned: u.banned });
    setFormError('');
    setModal({ user: u });
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const editing = modal.user;
      const body = {
        displayName: form.displayName,
        points: Number(form.points),
        xp: Number(form.xp),
      };
      if (editing.id !== me.id) {
        body.role = form.role;
        body.banned = form.banned;
      }
      const res = await api(`/admin/users/${editing.id}`, { method: 'PATCH', body });
      toast(res.message || 'Utilisateur mis à jour.', 'success');
      setModal(null);
      load(appliedSearch, true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const counts = useMemo(() => ({
    total: users.length,
    admins: users.filter((u) => u.role === 'admin').length,
    banned: users.filter((u) => u.banned).length,
    activeToday: users.filter((u) => u.lastSeenAt && u.lastSeenAt.slice(0, 10) === new Date().toISOString().slice(0, 10)).length,
  }), [users]);

  return (
    <div className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Gestion des utilisateurs</h2>
          <p>Recherche un joueur, consulte son activité, ajuste ses points ou son XP, change son rôle ou suspends son compte.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(appliedSearch, true)}><RefreshCw size={15} /> Actualiser</button>
      </div>

      <div className="admin-mini-stats">
        <div className="glass"><Users size={18} /><span>Comptes affichés</span><strong>{counts.total}</strong></div>
        <div className="glass"><ShieldCheck size={18} /><span>Administrateurs</span><strong>{counts.admins}</strong></div>
        <div className="glass"><UserCheck size={18} /><span>Actifs aujourd’hui</span><strong>{counts.activeToday}</strong></div>
        <div className="glass"><Ban size={18} /><span>Suspendus</span><strong>{counts.banned}</strong></div>
      </div>

      <form className="admin-search-row" onSubmit={submitSearch}>
        <div className="search-input">
          <Search size={18} />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Rechercher par pseudo, nom ou e-mail…"
            aria-label="Rechercher un utilisateur"
          />
          {searchInput && <button type="button" className="icon-btn sm" onClick={clearSearch} aria-label="Effacer la recherche"><X size={15} /></button>}
        </div>
        <button type="submit" className="btn btn-primary"><Search size={16} /> Rechercher</button>
      </form>

      {loading ? (
        <div className="admin-loading"><InlineLoader label="Chargement des utilisateurs…" /></div>
      ) : error ? (
        <div className="panel error-panel">
          <h2>Impossible de charger les utilisateurs</h2>
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => load(appliedSearch)}><RefreshCw size={16} /> Réessayer</button>
        </div>
      ) : users.length === 0 ? (
        <div className="panel empty-state">
          <div className="empty-icon"><Users size={28} /></div>
          <h3>Aucun utilisateur trouvé</h3>
          <p>Aucun compte ne correspond à « {appliedSearch} ». Essaie une autre recherche.</p>
          <button type="button" className="btn btn-secondary" onClick={clearSearch}>Effacer la recherche</button>
        </div>
      ) : (
        <div className="panel admin-table-panel">
          <div className="admin-table-wrap">
            <table className="admin-table admin-users-table">
              <thead>
                <tr>
                  <th>Joueur</th>
                  <th>E-mail</th>
                  <th>Rôle</th>
                  <th>Niveau</th>
                  <th>XP</th>
                  <th>Points</th>
                  <th>Activité</th>
                  <th>Dernière connexion</th>
                  <th>Statut</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className={u.banned ? 'row-banned' : ''}>
                    <td>
                      <div className="admin-user-cell">
                        <Avatar user={u} size={36} />
                        <div>
                          <strong>{u.displayName} {u.id === me.id && <em className="self-tag">toi</em>}</strong>
                          <span>@{u.username}{u.isDemo ? ' · démo' : ''}</span>
                        </div>
                      </div>
                    </td>
                    <td>{u.email || <span className="muted">—</span>}</td>
                    <td>
                      <span className={`badge ${u.role === 'admin' ? 'badge-admin' : 'badge-neutral'}`}>
                        {u.role === 'admin' ? <><Crown size={12} /> Admin</> : 'Joueur'}
                      </span>
                    </td>
                    <td><span className="badge badge-level">Niv. {u.level}</span></td>
                    <td><strong>{formatNumber(u.xp)}</strong></td>
                    <td><strong>{formatNumber(u.points)}</strong></td>
                    <td>
                      <div className="user-activity-cell">
                        <span>Quiz <strong>{u.stats.quizAttempts}</strong></span>
                        <span>Mini-jeux <strong>{u.stats.miniPlays}</strong></span>
                        <span>Blind <strong>{u.stats.blindPlays}</strong></span>
                      </div>
                    </td>
                    <td>
                      <span title={u.lastSeenAt ? formatDate(u.lastSeenAt, { hour: '2-digit', minute: '2-digit' }) : ''}>
                        {u.lastSeenAt ? timeAgo(u.lastSeenAt) : '—'}
                      </span>
                    </td>
                    <td>
                      {u.banned
                        ? <span className="badge badge-banned"><Ban size={12} /> Suspendu</span>
                        : <span className="badge badge-live"><CheckCircle2 size={12} /> Actif</span>}
                    </td>
                    <td>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(u)}><Pencil size={14} /> Modifier</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title="Modifier l’utilisateur"
        subtitle={modal ? `@${modal.user.username} · ${modal.user.email || 'sans e-mail'}` : ''}
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setModal(null)}>Annuler</button>
            <button type="submit" form="admin-user-form" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} Enregistrer
            </button>
          </>
        }
      >
        {modal && (
          <form id="admin-user-form" className="form-stack" onSubmit={save}>
            {formError && <div className="form-alert">{formError}</div>}
            <div className="edit-avatar-preview">
              <Avatar user={{ ...modal.user, displayName: form.displayName || modal.user.displayName }} size={60} />
              <div>
                <strong>{form.displayName || modal.user.displayName}</strong>
                <span>@{modal.user.username} · membre depuis {formatDate(modal.user.createdAt)}</span>
              </div>
            </div>
            <div className="field-row">
              <label className="field">
                <span>Nom affiché</span>
                <input type="text" value={form.displayName} onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))} maxLength={24} />
              </label>
              <label className="field">
                <span>Rôle {modal.user.id === me.id && <small>non modifiable pour ton compte</small>}</span>
                <select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))} disabled={modal.user.id === me.id}>
                  <option value="player">Joueur</option>
                  <option value="admin">Administrateur</option>
                </select>
              </label>
            </div>
            <div className="field-row">
              <label className="field">
                <span>Points (solde total)</span>
                <input type="number" min="0" max="100000000" value={form.points} onChange={(e) => setForm((f) => ({ ...f, points: e.target.value }))} />
              </label>
              <label className="field">
                <span>XP totale</span>
                <input type="number" min="0" max="100000000" value={form.xp} onChange={(e) => setForm((f) => ({ ...f, xp: e.target.value }))} />
              </label>
            </div>
            <p className="field-hint">Les différences de points et d’XP sont enregistrées dans l’historique comme « Ajustement administrateur ». Le niveau est recalculé automatiquement à partir de l’XP.</p>
            <label className={`check-field danger-check ${modal.user.id === me.id ? 'disabled' : ''}`}>
              <input
                type="checkbox"
                checked={form.banned}
                onChange={(e) => setForm((f) => ({ ...f, banned: e.target.checked }))}
                disabled={modal.user.id === me.id}
              />
              <span><strong>Suspendre ce compte</strong> — le joueur sera déconnecté et ne pourra plus se connecter. {modal.user.id === me.id && 'Impossible pour ton propre compte.'}</span>
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
}
