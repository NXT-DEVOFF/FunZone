import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  ArrowLeft, Check, Clock, Copy, Crown, Hash, Info, Link2, LoaderCircle, LogOut, Play, RotateCcw,
  Search, Send, Sparkles, Swords, Target, Trophy, UserPlus, Users, WifiOff, X, Zap,
} from 'lucide-react';
import { api, socketAuthOptions } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { copyToClipboard, formatNumber } from '../utils.js';
import Avatar from '../components/Avatar.jsx';
import { InlineLoader, Modal, RewardPills, Spinner } from '../components/UI.jsx';

const LETTERS = ['A', 'B', 'C', 'D'];
const STATUS_LABEL = { lobby: 'Salle d’attente', playing: 'Partie en cours', finished: 'Partie terminée' };

function findUserAnswer(game, userId) {
  return game?.roundResult?.answers?.find((a) => a.userId === userId);
}

export default function Room() {
  const { code: rawCode } = useParams();
  const code = String(rawCode || '').toUpperCase();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fatal, setFatal] = useState('');
  const [connected, setConnected] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [teamNames, setTeamNames] = useState([]);
  const [teamsDirty, setTeamsDirty] = useState(false);
  const [savingTeams, setSavingTeams] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [picked, setPicked] = useState({ round: null, choiceIndex: null });
  const [answering, setAnswering] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [invitedIds, setInvitedIds] = useState([]);
  const [invitingId, setInvitingId] = useState(null);

  const socketRef = useRef(null);
  const offsetRef = useRef(0);

  /* --------------------------- Connexion au salon + Socket --------------------------- */

  useEffect(() => {
    let active = true;
    let socket = null;
    setLoading(true);
    setFatal('');
    setState(null);
    setConnected(false);
    setTeamsDirty(false);
    setPicked({ round: null, choiceIndex: null });
    setInviteOpen(false);

    async function boot() {
      let room = null;
      try {
        const res = await api(`/rooms/${code}`);
        room = res.room;
      } catch (err) {
        if (err.status === 403) {
          try {
            const joined = await api('/rooms/join', { method: 'POST', body: { code } });
            room = joined.room;
            if (active) toast(`Tu as rejoint le salon « ${room.name} ».`, 'success');
          } catch (joinErr) {
            if (active) {
              setFatal(joinErr.message || err.message);
              setLoading(false);
            }
            return;
          }
        } else {
          if (active) {
            setFatal(err.message || 'Salon introuvable.');
            setLoading(false);
          }
          return;
        }
      }
      if (!active || !room) return;
      offsetRef.current = (room.serverTime || Date.now()) - Date.now();
      setState(room);
      setTeamNames(room.teamNames);
      setNow(Date.now());
      setLoading(false);

      socket = io(socketAuthOptions());
      socketRef.current = socket;

      socket.on('connect', () => {
        if (!active) return;
        setConnected(true);
        socket.emit('room:join', { code }, (ack) => {
          if (!active) return;
          if (ack?.error) {
            toast(ack.error, 'error');
            return;
          }
          if (ack?.state) {
            offsetRef.current = (ack.state.serverTime || Date.now()) - Date.now();
            setState(ack.state);
            setNow(Date.now());
          }
        });
      });

      socket.on('disconnect', () => {
        if (active) setConnected(false);
      });

      socket.on('room:state', (s) => {
        if (!active || !s) return;
        offsetRef.current = (s.serverTime || Date.now()) - Date.now();
        setState(s);
        setNow(Date.now());
        if (!s.players.some((p) => p.id === user.id)) {
          setFatal('Tu n’es plus membre de ce salon.');
          socket.disconnect();
        }
      });

      socket.on('connect_error', (err) => {
        if (!active) return;
        setConnected(false);
        if (err?.message === 'unauthorized') setFatal('Ta session a expiré. Reconnecte-toi pour rejoindre le salon.');
      });
    }

    boot();
    return () => {
      active = false;
      if (socket) socket.disconnect();
      socketRef.current = null;
    };
  }, [code, user.id, toast]);

  const teamKey = state?.teamNames?.join('||') || '';
  useEffect(() => {
    if (!teamsDirty && state) setTeamNames(state.teamNames);
  }, [teamKey, teamsDirty, state]);

  const inQuestion = state?.status === 'playing' && state?.game?.phase === 'question';
  useEffect(() => {
    if (!inQuestion) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [inQuestion]);

  useEffect(() => {
    if (!inviteOpen) return undefined;
    let active = true;
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      api(`/users/search?q=${encodeURIComponent(search.trim())}`)
        .then((res) => { if (active) setSearchResults(res.users || []); })
        .catch(() => { if (active) setSearchResults([]); })
        .finally(() => { if (active) setSearchLoading(false); });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [inviteOpen, search]);

  const applyRoom = useCallback((room) => {
    if (!room) return;
    offsetRef.current = (room.serverTime || Date.now()) - Date.now();
    setState(room);
    setNow(Date.now());
  }, []);

  /* --------------------------------- Actions REST --------------------------------- */

  const saveTeams = async () => {
    if (teamNames.some((n) => !n.trim())) {
      toast('Chaque équipe doit avoir un nom.', 'error');
      return;
    }
    setSavingTeams(true);
    try {
      const res = await api(`/rooms/${code}/teams`, { method: 'PATCH', body: { teamNames: teamNames.map((n) => n.trim()) } });
      setTeamsDirty(false);
      setTeamNames(res.room.teamNames);
      applyRoom(res.room);
      toast('Noms des équipes mis à jour.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingTeams(false);
    }
  };

  const movePlayer = async (playerId, team) => {
    try {
      const res = await api(`/rooms/${code}/players/${playerId}/team`, { method: 'PATCH', body: { team } });
      applyRoom(res.room);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const kickPlayer = async (player) => {
    if (!window.confirm(`Retirer ${player.displayName} du salon ?`)) return;
    try {
      const res = await api(`/rooms/${code}/players/${player.id}`, { method: 'DELETE' });
      applyRoom(res.room);
      toast(`${player.displayName} a été retiré du salon.`, 'info');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const startGame = async () => {
    setBusyAction('start');
    try {
      const res = await api(`/rooms/${code}/start`, { method: 'POST' });
      applyRoom(res.room);
      setPicked({ round: null, choiceIndex: null });
      toast('La partie commence ! Bonne chance à toutes les équipes.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyAction('');
    }
  };

  const restartGame = async () => {
    setBusyAction('restart');
    try {
      const res = await api(`/rooms/${code}/restart`, { method: 'POST' });
      applyRoom(res.room);
      setPicked({ round: null, choiceIndex: null });
      toast('Salon remis en salle d’attente. À vous de jouer !', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyAction('');
    }
  };

  const leaveRoom = async () => {
    const isHost = state?.hostId === user.id;
    const msg = isHost && state.players.length > 1
      ? 'Tu es l’hôte : en partant, le rôle d’hôte passera à un autre joueur. Quitter le salon ?'
      : 'Quitter ce salon ?';
    if (!window.confirm(msg)) return;
    setBusyAction('leave');
    try {
      await api(`/rooms/${code}/leave`, { method: 'POST' });
      toast('Tu as quitté le salon.', 'info');
      navigate('/equipes');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyAction('');
    }
  };

  const copyCode = async () => {
    const ok = await copyToClipboard(state?.code || code);
    toast(ok ? 'Code du salon copié !' : 'Copie impossible sur ce navigateur.', ok ? 'success' : 'error');
  };

  const copyLink = async () => {
    const link = `${window.location.origin}/equipes/${state?.code || code}`;
    const ok = await copyToClipboard(link);
    toast(ok ? 'Lien d’invitation copié !' : 'Copie impossible sur ce navigateur.', ok ? 'success' : 'error');
  };

  const inviteUser = async (userId) => {
    setInvitingId(userId);
    try {
      const res = await api(`/rooms/${code}/invite`, { method: 'POST', body: { userId } });
      setInvitedIds((ids) => [...ids, userId]);
      toast(res.message || 'Invitation envoyée.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setInvitingId(null);
    }
  };

  const submitAnswer = (choiceIndex) => {
    const game = state?.game;
    if (!game || game.phase !== 'question' || answering) return;
    const socket = socketRef.current;
    if (!socket || !socket.connected) {
      toast('Connexion temps réel perdue. Reconnexion en cours…', 'error');
      return;
    }
    if (picked.round === game.round || (game.answeredUserIds || []).includes(user.id)) return;
    setAnswering(true);
    socket.emit('room:answer', { code, choiceIndex, round: game.round }, (ack) => {
      setAnswering(false);
      if (ack?.error) {
        toast(ack.error, 'error');
      } else {
        setPicked({ round: game.round, choiceIndex });
      }
    });
  };

  /* ---------------------------------- Rendu ---------------------------------- */

  if (loading) return <div className="page-loading"><Spinner label="Connexion au salon…" /></div>;
  if (fatal || !state) {
    return (
      <div className="panel error-panel room-fatal">
        <div className="empty-icon"><Swords size={28} /></div>
        <h2>Impossible d’ouvrir ce salon</h2>
        <p>{fatal || 'Salon introuvable.'}</p>
        <Link to="/equipes" className="btn btn-primary"><ArrowLeft size={16} /> Retour aux salons</Link>
      </div>
    );
  }

  const isHost = state.hostId === user.id;
  const players = state.players;
  const hostPlayer = players.find((p) => p.isHost);
  const hostName = hostPlayer?.displayName || 'l’hôte';
  const myPlayer = players.find((p) => p.id === user.id);
  const game = state.game;
  const round = game?.round;
  const teams = state.teamNames.map((name, index) => {
    const members = players.filter((p) => p.team === index);
    return { index, name, players: members, score: members.reduce((sum, p) => sum + p.score, 0) };
  });

  const remainingMs = inQuestion && game?.deadline ? Math.max(0, game.deadline - (now + offsetRef.current)) : 0;
  const totalMs = game?.durationMs || 15000;
  const timePct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const iAnswered = Boolean(game?.phase === 'question' && (picked.round === round || (game.answeredUserIds || []).includes(user.id)));
  const selectedChoice = picked.round === round ? picked.choiceIndex : null;
  const myResultAnswer = findUserAnswer(game, user.id);
  const myTeamName = teams.find((t) => t.index === myPlayer?.team)?.name || 'ton équipe';

  const inviteModal = (
    <Modal
      open={inviteOpen}
      onClose={() => setInviteOpen(false)}
      title="Inviter un membre"
      subtitle="Le joueur recevra une invitation et pourra rejoindre ce salon."
      footer={<button type="button" className="btn btn-secondary" onClick={() => setInviteOpen(false)}>Fermer</button>}
    >
      <div className="invite-modal-search">
        <Search size={17} />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher un pseudo…"
          autoFocus
          aria-label="Rechercher un joueur"
        />
      </div>
      {searchLoading ? (
        <InlineLoader label="Recherche des joueurs…" />
      ) : searchResults.length === 0 ? (
        <div className="empty-inline">Aucun joueur trouvé.</div>
      ) : (
        <div className="invite-user-list">
          {searchResults.map((u) => {
            const inRoom = players.some((p) => p.id === u.id);
            const invited = invitedIds.includes(u.id);
            return (
              <div className="invite-user-row" key={u.id}>
                <Avatar user={u} size={38} />
                <div className="invite-user-info">
                  <strong>{u.displayName}</strong>
                  <span>@{u.username} · Niveau {u.level}</span>
                </div>
                {inRoom ? (
                  <span className="status-chip done">Dans le salon</span>
                ) : invited ? (
                  <span className="status-chip done"><Check size={14} /> Invité</span>
                ) : (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => inviteUser(u.id)} disabled={invitingId === u.id}>
                    {invitingId === u.id ? <LoaderCircle size={14} className="spin" /> : <Send size={14} />} Inviter
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );

  return (
    <div className="room-page">
      <div className="room-header glass">
        <div className="room-header-left">
          <Link to="/equipes" className="icon-btn" aria-label="Retour aux salons"><ArrowLeft size={19} /></Link>
          <div>
            <span className="eyebrow">Salon de jeu · {STATUS_LABEL[state.status]}</span>
            <h1>{state.name}</h1>
          </div>
        </div>
        <div className="room-header-right">
          <span className="room-code-chip big"><Hash size={15} /> {state.code}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={copyCode}><Copy size={15} /> Copier le code</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={copyLink}><Link2 size={15} /> Copier le lien</button>
        </div>
      </div>

      {!connected && (
        <div className="reconnect-banner"><WifiOff size={16} /> Connexion temps réel interrompue — reconnexion automatique…</div>
      )}

      {state.status === 'lobby' && (
        <div className="room-layout">
          <div className="room-main">
            <div className="teams-board">
              {teams.map((t) => (
                <section className={`team-card glass team-tone-${t.index}`} key={t.index}>
                  <div className="team-card-head">
                    {isHost ? (
                      <input
                        className="team-name-input"
                        value={teamNames[t.index] ?? ''}
                        onChange={(e) => {
                          const next = [...teamNames];
                          next[t.index] = e.target.value;
                          setTeamNames(next);
                          setTeamsDirty(true);
                        }}
                        maxLength={20}
                        aria-label={`Nom de l’équipe ${t.index + 1}`}
                      />
                    ) : (
                      <h2>{t.name}</h2>
                    )}
                    <span className="team-count">{t.players.length} joueur{t.players.length > 1 ? 's' : ''}</span>
                  </div>
                  <div className="team-players">
                    {t.players.length === 0 && <div className="team-empty">Aucun joueur pour l’instant.<br />Invite quelqu’un ou déplace un joueur ici.</div>}
                    {t.players.map((p) => (
                      <div className={`team-player ${p.id === user.id ? 'me' : ''}`} key={p.id}>
                        <Avatar user={p} size={36} />
                        <div className="team-player-info">
                          <strong>
                            {p.displayName}
                            {p.isHost && <Crown size={13} className="host-crown" />}
                            {p.id === user.id && <em>toi</em>}
                          </strong>
                          <span>Niv. {p.level} · @{p.username}</span>
                        </div>
                        {isHost && (
                          <div className="team-player-actions">
                            <select value={p.team} onChange={(e) => movePlayer(p.id, Number(e.target.value))} aria-label={`Déplacer ${p.displayName}`}>
                              {state.teamNames.map((n, i) => <option key={i} value={i}>{n || `Équipe ${i + 1}`}</option>)}
                            </select>
                            {p.id !== user.id && (
                              <button type="button" className="icon-btn sm danger" onClick={() => kickPlayer(p)} title="Retirer du salon" aria-label={`Retirer ${p.displayName}`}>
                                <X size={14} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            {isHost && teamsDirty && (
              <div className="team-save-bar glass">
                <span><Sparkles size={15} /> Les noms d’équipes ont été modifiés.</span>
                <div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setTeamsDirty(false); setTeamNames(state.teamNames); }}>Annuler</button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={saveTeams} disabled={savingTeams}>
                    {savingTeams ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} Enregistrer les équipes
                  </button>
                </div>
              </div>
            )}
          </div>

          <aside className="room-side">
            <div className="panel room-info-panel">
              <h2><Swords size={18} /> Informations</h2>
              <div className="room-info-list">
                <div><span>Hôte</span><strong>{hostName}</strong></div>
                <div><span>Joueurs</span><strong>{players.length}/{state.maxPlayers}</strong></div>
                <div><span>Équipes</span><strong>{state.teamCount}</strong></div>
                <div><span>Format</span><strong>5 questions · 15 s</strong></div>
              </div>
              <div className="room-rewards-note">
                <Sparkles size={15} /> 20 pts + 50 XP pour tous · +40 pts + 100 XP pour l’équipe gagnante.
              </div>
              {isHost ? (
                <button type="button" className="btn btn-primary btn-lg btn-block" onClick={startGame} disabled={busyAction === 'start' || !connected}>
                  {busyAction === 'start' ? <LoaderCircle size={18} className="spin" /> : <Play size={18} />} Lancer la partie
                </button>
              ) : (
                <div className="room-waiting"><span className="live-dot" /> En attente du lancement par {hostName}…</div>
              )}
              <p className="room-start-note">
                {isHost
                  ? 'Tu peux lancer la partie dès maintenant ou attendre d’autres joueurs. Chaque bonne réponse rapide rapporte jusqu’à 150 points à ton équipe.'
                  : 'L’hôte lance la partie quand tout le monde est prêt. Tu peux déjà inviter des membres ou préparer ta stratégie.'}
              </p>
            </div>

            <div className="panel room-invite-panel">
              <h2><UserPlus size={18} /> Inviter des membres</h2>
              <p>Partage le code ou le lien du salon. Les joueurs invités reçoivent une notification.</p>
              <div className="room-invite-code">
                <span>{state.code}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={copyCode}><Copy size={15} /> Copier</button>
              </div>
              {isHost && (
                <button type="button" className="btn btn-primary btn-block" onClick={() => { setSearch(''); setInvitedIds([]); setSearchResults([]); setInviteOpen(true); }}>
                  <UserPlus size={17} /> Inviter un membre
                </button>
              )}
              <div className="room-invite-hint"><Users size={14} /> {players.length} membre{players.length > 1 ? 's' : ''} dans le salon · {state.maxPlayers - players.length} place{state.maxPlayers - players.length > 1 ? 's' : ''} libre{state.maxPlayers - players.length > 1 ? 's' : ''}</div>
            </div>

            <button type="button" className="btn btn-ghost btn-block leave-btn" onClick={leaveRoom} disabled={busyAction === 'leave'}>
              {busyAction === 'leave' ? <LoaderCircle size={16} className="spin" /> : <LogOut size={16} />} Quitter le salon
            </button>
          </aside>
        </div>
      )}

      {state.status === 'playing' && game && (
        <div className="room-layout playing-layout">
          <div className="room-main">
            <div className="live-scoreboard">
              {teams.map((t) => (
                <div className={`live-team team-tone-${t.index} ${t.index === myPlayer?.team ? 'mine' : ''}`} key={t.index}>
                  <span>{t.name} {t.index === myPlayer?.team && <em>ton équipe</em>}</span>
                  <strong>{formatNumber(t.score)} <small>pts</small></strong>
                </div>
              ))}
            </div>

            {game.phase === 'question' && game.question && (
              <section className="team-question glass">
                <div className="tq-head">
                  <span className="eyebrow"><Zap size={14} /> Question {game.round + 1} sur {game.totalRounds}</span>
                  <div className={`tq-timer ${secondsLeft <= 5 ? 'urgent' : ''}`}><Clock size={16} /> {secondsLeft} s</div>
                </div>
                <div className="tq-timerbar"><div className={secondsLeft <= 5 ? 'urgent' : ''} style={{ width: `${timePct}%` }} /></div>
                <h2>{game.question.prompt}</h2>
                <div className="tq-options" role="group" aria-label="Propositions">
                  {game.question.options.map((opt, idx) => {
                    const isPicked = selectedChoice === idx;
                    return (
                      <button
                        type="button"
                        key={idx}
                        className={`tq-option ${isPicked ? 'picked' : ''} ${iAnswered ? 'locked' : ''}`}
                        onClick={() => submitAnswer(idx)}
                        disabled={iAnswered || answering || !connected}
                      >
                        <span className="opt-letter">{LETTERS[idx]}</span>
                        <span className="tq-opt-text">{opt}</span>
                        {isPicked && <span className="tq-picked-mark"><Check size={17} /></span>}
                      </button>
                    );
                  })}
                </div>
                {iAnswered ? (
                  <div className="tq-answered"><Check size={17} /> Réponse envoyée ! En attente des autres joueurs…</div>
                ) : (
                  <div className="tq-help">{answering ? 'Envoi de ta réponse…' : 'Plus tu réponds vite, plus tu marques de points : 100 à 150 pts par bonne réponse.'}</div>
                )}
              </section>
            )}

            {game.phase === 'result' && game.question && (
              <section className="team-question glass tq-result-phase">
                <div className="tq-head">
                  <span className="eyebrow"><Check size={14} /> Réponse révélée</span>
                  <span className="tq-next-note"><LoaderCircle size={14} className="spin" /> Question suivante dans un instant…</span>
                </div>
                <h2>{game.question.prompt}</h2>
                <div className="tq-options">
                  {game.question.options.map((opt, idx) => {
                    const isCorrect = idx === game.roundResult?.correctIndex;
                    const mine = myResultAnswer?.choiceIndex === idx;
                    return (
                      <div key={idx} className={`tq-option readonly ${isCorrect ? 'correct' : ''} ${mine && !isCorrect ? 'wrong' : ''} ${mine ? 'mine' : ''}`}>
                        <span className="opt-letter">{LETTERS[idx]}</span>
                        <span className="tq-opt-text">{opt}</span>
                        {isCorrect && <em className="tq-mark correct"><Check size={15} /> Bonne réponse</em>}
                        {mine && <em className="tq-mark mine"><StarDot /> Ta réponse</em>}
                      </div>
                    );
                  })}
                </div>
                <div className="tq-round-summary">
                  {myResultAnswer ? (
                    myResultAnswer.correct ? (
                      <span className="ok"><Sparkles size={15} /> Bonne réponse ! +{myResultAnswer.points} pts pour {myTeamName}</span>
                    ) : (
                      <span className="ko"><X size={15} /> Pas cette fois… 0 pt pour cette manche.</span>
                    )
                  ) : (
                    <span><Clock size={15} /> Tu n’as pas répondu à temps.</span>
                  )}
                  <span className="tq-scorers">
                    {game.roundResult?.answers?.filter((a) => a.points > 0).map((a) => {
                      const p = players.find((pl) => pl.id === a.userId);
                      return <span key={a.userId}>+{a.points} {p?.displayName || 'Joueur'}</span>;
                    })}
                  </span>
                </div>
              </section>
            )}
          </div>

          <aside className="room-side">
            <div className="panel room-live-panel">
              <h2><Trophy size={18} /> Scores en direct</h2>
              <div className="live-rank-list">
                {teams.map((t) => (
                  <div className="live-rank-row" key={t.index}>
                    <span><i className={`team-dot team-tone-${t.index}`} /> {t.name}</span>
                    <strong>{formatNumber(t.score)} pts</strong>
                  </div>
                ))}
              </div>
              <div className="live-players-title">Joueurs</div>
              <div className="live-players-list">
                {[...players].sort((a, b) => b.score - a.score).map((p) => (
                  <div className="live-player-row" key={p.id}>
                    <Avatar user={p} size={28} />
                    <span>{p.displayName}{p.id === user.id ? ' (toi)' : ''}</span>
                    <strong>{formatNumber(p.score)}</strong>
                  </div>
                ))}
              </div>
            </div>
            <div className="panel room-format-panel">
              <p><Info size={15} /> Impossible de quitter pendant une partie. Chaque question dure 15 secondes maximum : les joueurs déconnectés ne bloquent pas la suite.</p>
            </div>
          </aside>
        </div>
      )}

      {state.status === 'finished' && (
        <FinishedRoom
          state={state}
          teams={teams}
          players={players}
          teamNames={state.teamNames}
          user={user}
          isHost={isHost}
          busyAction={busyAction}
          onRestart={restartGame}
          onLeave={leaveRoom}
          onCopyCode={copyCode}
          onCopyLink={copyLink}
          hostName={hostName}
        />
      )}

      {inviteModal}
    </div>
  );
}

function StarDot() {
  return <span className="star-dot">★</span>;
}

function FinishedRoom({ state, teams, players, teamNames, user, isHost, busyAction, onRestart, onLeave, onCopyCode, onCopyLink, hostName }) {
  const result = useMemo(() => {
    if (state.result) return state.result;
    return {
      rounds: 5,
      teamScores: teams.map((t) => ({ team: t.index, name: t.name, score: t.score })),
      winnerTeams: [],
      mvp: null,
    };
  }, [state.result, teams]);

  const sortedTeams = useMemo(() => [...result.teamScores].sort((a, b) => b.score - a.score), [result]);
  const winners = result.teamScores.filter((t) => (result.winnerTeams || []).includes(t.team));
  const winnersLabel = winners.map((w) => w.name).join(' & ');
  const maxScore = Math.max(1, ...sortedTeams.map((t) => t.score));
  const sortedPlayers = useMemo(() => [...players].sort((a, b) => b.score - a.score), [players]);

  return (
    <div className="room-layout">
      <div className="room-main">
        <section className="room-final glass">
          <div className="final-glow" />
          <div className="final-trophy"><Trophy size={46} /></div>
          <span className="eyebrow">Partie terminée · {result.rounds || 5} questions</span>
          <h2>
            {winners.length > 0 ? <>Victoire de <span className="grad-text">{winnersLabel}</span> !</> : 'Match nul !'}
          </h2>
          <p>
            {winners.length === 1 && `${winners[0].name} remporte la partie avec ${formatNumber(winners[0].score)} points. `}
            {winners.length > 1 && 'Les équipes à égalité se partagent la victoire. '}
            {winners.length === 0 && 'Aucune équipe n’a marqué de points sur cette partie. '}
            {result.mvp?.score > 0 && <>MVP de la partie : <strong>{result.mvp.displayName}</strong> ({result.mvp.score} pts).</>}
          </p>

          <div className="final-teams">
            {sortedTeams.map((t) => (
              <div className="final-team-row" key={t.team}>
                <span className="final-team-name">{t.name}</span>
                <div className="final-bar"><div className={`final-bar-fill team-bg-${t.team}`} style={{ width: `${Math.max(4, (t.score / maxScore) * 100)}%` }} /></div>
                <strong>{formatNumber(t.score)} pts</strong>
              </div>
            ))}
          </div>

          <div className="final-rewards">
            <span><RewardPills points={20} xp={50} size="sm" /> chaque joueur</span>
            <span><RewardPills points={40} xp={100} size="sm" /> équipe gagnante</span>
          </div>

          <div className="final-actions">
            {isHost ? (
              <button type="button" className="btn btn-primary btn-lg" onClick={onRestart} disabled={busyAction === 'restart'}>
                {busyAction === 'restart' ? <LoaderCircle size={18} className="spin" /> : <RotateCcw size={18} />} Relancer une partie
              </button>
            ) : (
              <span className="final-wait"><Clock size={15} /> {hostName} peut relancer une nouvelle partie dans ce salon.</span>
            )}
            <Link to="/equipes" className="btn btn-secondary btn-lg">Retour aux salons</Link>
          </div>
        </section>

        <section className="panel final-ranking">
          <div className="panel-head compact">
            <div>
              <h2><Target size={18} /> Classement des joueurs</h2>
              <p>Scores individuels de la partie.</p>
            </div>
          </div>
          <div className="final-player-list">
            {sortedPlayers.map((p, i) => (
              <div className={`final-player-row ${p.id === user.id ? 'me' : ''}`} key={p.id}>
                <span className={`final-pos pos-${i + 1}`}>{i + 1}</span>
                <Avatar user={p} size={36} />
                <div className="final-player-info">
                  <strong>{p.displayName} {p.id === user.id && <em>toi</em>}</strong>
                  <span>{teamNames[p.team] || `Équipe ${p.team + 1}`}</span>
                </div>
                <strong className="final-player-score">{formatNumber(p.score)} pts</strong>
              </div>
            ))}
          </div>
        </section>
      </div>

      <aside className="room-side">
        <div className="panel room-info-panel">
          <h2><Swords size={18} /> Infos du salon</h2>
          <div className="room-info-list">
            <div><span>Hôte</span><strong>{hostName}</strong></div>
            <div><span>Joueurs</span><strong>{players.length}</strong></div>
            <div><span>Questions</span><strong>{result.rounds || 5}</strong></div>
            <div><span>Statut</span><strong>Terminée</strong></div>
          </div>
          <div className="room-rewards-note"><Sparkles size={15} /> Les récompenses ont été créditées sur vos profils et le classement.</div>
          <div className="room-invite-code">
            <span>{state.code}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onCopyCode}><Copy size={15} /> Copier</button>
          </div>
          <button type="button" className="btn btn-secondary btn-block" onClick={onCopyLink}><Link2 size={16} /> Copier le lien du salon</button>
        </div>
        <button type="button" className="btn btn-ghost btn-block leave-btn" onClick={onLeave} disabled={busyAction === 'leave'}>
          {busyAction === 'leave' ? <LoaderCircle size={16} className="spin" /> : <LogOut size={16} />} Quitter le salon
        </button>
      </aside>
    </div>
  );
}
