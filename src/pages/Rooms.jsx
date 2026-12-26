import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight, Check, Clock, Crown, DoorOpen, Gamepad2, Hash, LoaderCircle, Plus, RefreshCw, Sparkles,
  Swords, UserPlus, Users, X, Zap,
} from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../context/ToastContext.jsx';
import { useLive } from '../context/LiveContext.jsx';
import { formatDateTime, timeAgo } from '../utils.js';
import Avatar from '../components/Avatar.jsx';
import { PageHeader, Spinner } from '../components/UI.jsx';

const STATUS_META = {
  lobby: { label: 'En attente', cls: 'lobby' },
  playing: { label: 'En cours', cls: 'playing' },
  finished: { label: 'Terminée', cls: 'finished' },
};

export default function Rooms() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { invites, refreshInvites } = useLive();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createForm, setCreateForm] = useState({ name: '', teamCount: 2, maxPlayers: 8 });
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState('');
  const [responding, setResponding] = useState(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const my = await api('/rooms/my');
      setRooms(my.rooms);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); refreshInvites(); }, [load, refreshInvites]);

  const createRoom = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (createForm.name.trim().length < 3) {
      toast('Donne un nom à ton salon (3 caractères minimum).', 'error');
      return;
    }
    setBusy('create');
    try {
      const res = await api('/rooms', { method: 'POST', body: { ...createForm, name: createForm.name.trim() } });
      toast('Salon créé ! Invite tes membres et lance la partie.', 'success');
      navigate(`/equipes/${res.room.code}`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const joinRoom = async (e) => {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!code) return;
    if (busy) return;
    setBusy('join');
    try {
      const res = await api('/rooms/join', { method: 'POST', body: { code } });
      navigate(`/equipes/${res.room.code}`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const respondInvite = async (invite, accept) => {
    setResponding(`${invite.id}-${accept ? 'yes' : 'no'}`);
    try {
      const res = await api(`/rooms/invites/${invite.id}/respond`, { method: 'POST', body: { accept } });
      refreshInvites();
      if (accept && res.room) {
        navigate(`/equipes/${res.room.code}`);
      } else {
        toast(accept ? 'Invitation acceptée.' : 'Invitation refusée.', accept ? 'success' : 'info');
        load(true);
      }
    } catch (err) {
      toast(err.message, 'error');
      refreshInvites();
      load(true);
    } finally {
      setResponding(null);
    }
  };

  if (loading) return <div className="page-loading"><Spinner label="Chargement des salons…" /></div>;

  return (
    <div className="rooms-page">
      <PageHeader
        eyebrow="Module 06 · Jeux en équipe"
        title={<>Crée un salon. <span className="grad-text">Défie ta communauté.</span></>}
        description="Invite tes membres, compose tes équipes et affrontez-vous sur des questions de quiz en temps réel. Les scores se mettent à jour à chaque réponse."
        actions={<button type="button" className="btn btn-secondary" onClick={() => load(true)}><RefreshCw size={16} /> Actualiser</button>}
      />

      {error && (
        <div className="form-alert">{error} <button type="button" className="btn btn-ghost btn-sm" onClick={() => load()}>Réessayer</button></div>
      )}

      {invites.length > 0 && (
        <section className="invites-list">
          <div className="section-title-row">
            <div className="section-title-left">
              <span className="scope-ico scope-cyan"><UserPlus size={21} /></span>
              <div>
                <h2>Invitations reçues <span className="count-badge">{invites.length}</span></h2>
                <p>Un membre t’a invité à rejoindre son salon. Accepte pour entrer dans l’équipe.</p>
              </div>
            </div>
          </div>
          <div className="invite-cards">
            {invites.map((inv) => (
              <article className="invite-card glass" key={inv.id}>
                <span className="invite-card-ico"><Swords size={22} /></span>
                <div className="invite-card-body">
                  <div className="invite-card-top">
                    <h3>{inv.name}</h3>
                    <span className="room-code-chip"><Hash size={13} /> {inv.code}</span>
                  </div>
                  <p><strong>{inv.hostName}</strong> t’invite · {inv.playerCount} joueur{inv.playerCount > 1 ? 's' : ''} · {inv.teamCount} équipes</p>
                  <div className="invite-teams">
                    {inv.teamNames.map((t) => <span key={t}>{t}</span>)}
                  </div>
                  <small><Clock size={12} /> Reçue {timeAgo(inv.invitedAt)}</small>
                </div>
                <div className="invite-card-actions">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => respondInvite(inv, true)} disabled={Boolean(responding)}>
                    {responding === `${inv.id}-yes` ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} Accepter
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => respondInvite(inv, false)} disabled={Boolean(responding)}>
                    {responding === `${inv.id}-no` ? <LoaderCircle size={15} className="spin" /> : <X size={15} />} Refuser
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <div className="rooms-top-grid">
        <section className="panel room-create-panel">
          <div className="panel-head compact">
            <div>
              <h2><Plus size={19} /> Créer un salon</h2>
              <p>Choisis un nom, le nombre d’équipes et lance les invitations.</p>
            </div>
          </div>
          <form className="form-stack" onSubmit={createRoom}>
            <label className="field">
              <span>Nom du salon</span>
              <input
                type="text"
                value={createForm.name}
                onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Ex. Clash du vendredi soir"
                maxLength={40}
              />
            </label>
            <div className="field-row">
              <div className="field">
                <span>Nombre d’équipes</span>
                <div className="segmented">
                  {[2, 3, 4].map((n) => (
                    <button type="button" key={n} className={createForm.teamCount === n ? 'active' : ''} onClick={() => setCreateForm((f) => ({ ...f, teamCount: n }))}>
                      {n} équipes
                    </button>
                  ))}
                </div>
              </div>
              <label className="field">
                <span>Joueurs max.</span>
                <select value={createForm.maxPlayers} onChange={(e) => setCreateForm((f) => ({ ...f, maxPlayers: Number(e.target.value) }))}>
                  {[4, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n} joueurs</option>)}
                </select>
              </label>
            </div>
            <button type="submit" className="btn btn-primary btn-lg" disabled={busy === 'create'}>
              {busy === 'create' ? <LoaderCircle size={18} className="spin" /> : <Plus size={18} />} Créer mon salon
            </button>
          </form>
        </section>

        <section className="panel room-join-panel">
          <div className="panel-head compact">
            <div>
              <h2><DoorOpen size={19} /> Rejoindre avec un code</h2>
              <p>Un ami t’a partagé un code à 6 caractères ? Entre-le ici.</p>
            </div>
          </div>
          <form className="join-form" onSubmit={joinRoom}>
            <div className="join-input-wrap">
              <Hash size={20} />
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
                placeholder="CODE"
                aria-label="Code du salon"
                autoCapitalize="characters"
              />
            </div>
            <button type="submit" className="btn btn-secondary btn-lg" disabled={busy === 'join' || joinCode.trim().length < 4}>
              {busy === 'join' ? <LoaderCircle size={18} className="spin" /> : <ArrowRight size={18} />} Rejoindre
            </button>
          </form>
          <div className="room-how">
            <div><span className="how-num">1</span><p><strong>Crée ou rejoins</strong> un salon en attente.</p></div>
            <div><span className="how-num">2</span><p><strong>Invite</strong> des membres ou partage le code.</p></div>
            <div><span className="how-num">3</span><p><strong>L’hôte lance la partie</strong> : 5 questions, 15 s chacune, scores en direct.</p></div>
          </div>
          <div className="room-rewards-note">
            <Sparkles size={15} /> Chaque joueur gagne <strong>20 pts + 50 XP</strong>. L’équipe gagnante ajoute <strong>40 pts + 100 XP</strong>.
          </div>
        </section>
      </div>

      <section className="panel my-rooms-panel">
        <div className="panel-head">
          <div>
            <h2><Users size={19} /> Mes salons</h2>
            <p>Retrouve les salons en attente, les parties en cours et tes derniers résultats.</p>
          </div>
        </div>
        {rooms.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><Gamepad2 size={28} /></div>
            <h3>Aucun salon pour le moment</h3>
            <p>Crée ton premier salon ci-dessus, puis invite tes coéquipiers pour une partie endiablée.</p>
          </div>
        ) : (
          <div className="rooms-grid">
            {rooms.map((room) => {
              const st = STATUS_META[room.status] || STATUS_META.lobby;
              return (
                <article key={room.id} className={`room-card glass status-${room.status}`}>
                  <div className="room-card-head">
                    <span className={`badge badge-room ${st.cls}`}>
                      {room.status === 'playing' && <span className="live-dot" />}
                      {st.label}
                    </span>
                    <span className="room-code-chip"><Hash size={13} /> {room.code}</span>
                  </div>
                  <h3>{room.name}</h3>
                  <div className="room-card-meta">
                    <span><Crown size={14} /> Hôte : {room.hostName}</span>
                    <span><Users size={14} /> {room.playerCount}/{room.maxPlayers} joueurs</span>
                    <span><Swords size={14} /> {room.teamCount} équipes</span>
                  </div>
                  <div className="invite-teams">
                    {room.teamNames.map((t, i) => <span key={`${t}-${i}`}>{t}</span>)}
                  </div>
                  {room.status === 'finished' && room.result?.teamScores && (
                    <div className="room-card-result">
                      <Zap size={14} />
                      {room.result.winnerTeams?.length > 0
                        ? <>Vainqueur : <strong>{room.result.teamScores.find((t) => t.team === room.result.winnerTeams[0])?.name}</strong></>
                        : <>Match nul</>}
                      <span>· {formatDateTime(room.finishedAt)}</span>
                    </div>
                  )}
                  <div className="room-card-foot">
                    <small>Créé {timeAgo(room.createdAt)}</small>
                    <Link to={`/equipes/${room.code}`} className="btn btn-primary btn-sm">
                      {room.status === 'finished' ? 'Voir les résultats' : room.status === 'playing' ? 'Rejoindre la partie' : 'Ouvrir le salon'} <ArrowRight size={15} />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
