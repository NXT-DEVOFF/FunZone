import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, Check, Clock, Crown, Gift, LoaderCircle, RefreshCw, Sparkles, Target, Trophy, Users, Zap,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useLive } from '../context/LiveContext.jsx';
import { formatNumber, formatDate, signed, timeAgo, CATEGORY_META } from '../utils.js';
import Avatar from '../components/Avatar.jsx';
import DynamicIcon from '../components/Icon.jsx';
import { RewardPills, Spinner } from '../components/UI.jsx';

function greeting() {
  const h = new Date().getHours();
  if (h < 6) return 'Bonne nuit';
  if (h < 18) return 'Bon retour';
  return 'Bonsoir';
}

export default function Home() {
  const { setUser } = useAuth();
  const { toast } = useToast();
  const { liveVersion } = useLive();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [claiming, setClaiming] = useState(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await api('/dashboard');
      setData(res);
      setUser(res.user);
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [setUser]);

  useEffect(() => { load(); }, [load]);

  // Invitations et défis poussés en direct : le tableau de bord se met à jour sans recharger.
  const liveSeen = useRef(liveVersion);
  useEffect(() => {
    if (liveVersion === liveSeen.current) return;
    liveSeen.current = liveVersion;
    load(true);
  }, [liveVersion, load]);

  useEffect(() => {
    if (params.get('auth') === 'discord_success') {
      toast('Connexion Discord réussie. Bienvenue dans l’arène !', 'success');
      const next = new URLSearchParams(params);
      next.delete('auth');
      setParams(next, { replace: true });
    }
  }, [params, setParams, toast]);

  const claim = async (challenge) => {
    setClaiming(challenge.id);
    try {
      const res = await api(`/challenges/${challenge.id}/claim`, { method: 'POST' });
      toast(res.message, 'success');
      setData((prev) => prev ? {
        ...prev,
        user: res.user,
        challenges: prev.challenges.map((c) => (c.id === res.challenge.id ? res.challenge : c)),
      } : prev);
      setUser(res.user);
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setClaiming(null);
    }
  };

  if (loading) {
    return <div className="page-loading"><Spinner label="Chargement de ton tableau de bord…" /></div>;
  }
  if (error || !data) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger le tableau de bord</h2>
        <p>{error || 'Une erreur est survenue.'}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  const { user, rank, weeklyXp, challenges, topPlayers, popular, invites, recentActivity } = data;
  const today = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const claimableCount = challenges.filter((c) => c.claimable).length;
  const visibleChallenges = challenges.slice(0, 5);

  return (
    <div className="dash-page">
      {invites > 0 && (
        <Link to="/equipes" className="invite-banner">
          <span className="invite-banner-icon"><Users size={18} /></span>
          <span><strong>{invites} invitation{invites > 1 ? 's' : ''} en attente</strong> — rejoins tes coéquipiers dans un salon de jeu.</span>
          <span className="invite-banner-link">Voir mes invitations <ArrowRight size={15} /></span>
        </Link>
      )}

      <section className="dash-hero glass">
        <div className="dash-hero-glow" />
        <div className="dash-hero-main">
          <div className="eyebrow"><span className="live-dot" /> {today}</div>
          <h1>{greeting()}, <span className="grad-text">{user.displayName}</span> 👋</h1>
          <p className="dash-sub">
            {claimableCount > 0
              ? `Tu as ${claimableCount} défi${claimableCount > 1 ? 's' : ''} à réclamer. Continue sur ta lancée !`
              : 'Prêt à enchaîner les parties ? Tes défis du jour et de la semaine t’attendent.'}
          </p>
          <div className="dash-profile-line">
            <Link to="/profil" className="dash-profile-avatar"><Avatar user={user} size={52} /></Link>
            <div className="dash-profile-xp">
              <div className="dash-profile-name">
                <strong>{user.displayName}</strong>
                <span>@{user.username}</span>
                {user.role === 'admin' && <span className="badge badge-admin">Admin</span>}
              </div>
              <div className="xp-wrap">
                <div className="xp-top">
                  <span className="xp-level"><Zap size={13} /> Niveau {user.level}</span>
                  <span className="xp-numbers">{formatNumber(user.xpIntoLevel)} / {formatNumber(user.xpForNext)} XP</span>
                </div>
                <div className="xp-track"><div className="xp-fill" style={{ width: `${user.xpProgress}%` }} /></div>
              </div>
            </div>
          </div>
          <div className="dash-hero-actions">
            <Link to="/quiz" className="btn btn-primary"><DynamicIcon name="brain" size={17} /> Lancer un quiz</Link>
            <Link to="/defis" className="btn btn-secondary"><Target size={17} /> Voir les défis</Link>
          </div>
        </div>

        <div className="dash-hero-stats">
          <div className="hero-stat stat-points">
            <span className="hero-stat-icon"><Sparkles size={19} /></span>
            <small>Mes points</small>
            <strong>{formatNumber(user.points)}</strong>
            <span className="hero-stat-foot">à dépenser… ou à exposer</span>
          </div>
          <div className="hero-stat">
            <span className="hero-stat-icon cyan"><Zap size={19} /></span>
            <small>Niveau</small>
            <strong>{user.level}</strong>
            <span className="hero-stat-foot">{formatNumber(user.xp)} XP au total</span>
          </div>
          <div className="hero-stat">
            <span className="hero-stat-icon amber"><Trophy size={19} /></span>
            <small>Classement général</small>
            <strong>#{rank?.rank ?? '—'}</strong>
            <span className="hero-stat-foot">sur {rank?.total ?? '—'} joueurs</span>
          </div>
          <div className="hero-stat">
            <span className="hero-stat-icon green"><Crown size={19} /></span>
            <small>XP cette semaine</small>
            <strong>+{formatNumber(weeklyXp)}</strong>
            <span className="hero-stat-foot">grimpe au classement hebdo</span>
          </div>
        </div>
      </section>

      <div className="dash-grid">
        <div className="dash-col">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2><Target size={19} /> Défis disponibles</h2>
                <p>Quotidiens et hebdomadaires — réclame tes récompenses dès qu’ils sont terminés.</p>
              </div>
              <Link to="/defis" className="link-more">Tous les défis <ArrowRight size={15} /></Link>
            </div>
            {visibleChallenges.length === 0 ? (
              <div className="empty-inline">Aucun défi actif pour le moment. Reviens bientôt !</div>
            ) : (
              <div className="dash-challenges">
                {visibleChallenges.map((c) => (
                  <div className={`dash-challenge ${c.claimable ? 'claimable' : ''} ${c.claimed ? 'done' : ''}`} key={c.id}>
                    <span className={`challenge-ico scope-${c.scope}`}><DynamicIcon name={c.icon} size={19} /></span>
                    <div className="dash-challenge-body">
                      <div className="dash-challenge-top">
                        <strong>{c.title}</strong>
                        <span className={`badge badge-scope scope-${c.scope}`}>{c.scope === 'daily' ? 'Quotidien' : 'Hebdo'}</span>
                      </div>
                      <p>{c.description}</p>
                      <div className="mini-progress-row">
                        <div className="progress"><div className="progress-fill" style={{ width: `${Math.min(100, (c.progress / c.target) * 100)}%` }} /></div>
                        <span>{c.progress}/{c.target}</span>
                      </div>
                    </div>
                    <div className="dash-challenge-side">
                      <RewardPills points={c.rewardPoints} xp={c.rewardXp} size="sm" />
                      {c.claimed ? (
                        <span className="status-chip done"><Check size={14} /> Réclamé</span>
                      ) : c.claimable ? (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => claim(c)} disabled={claiming === c.id}>
                          {claiming === c.id ? <LoaderCircle size={15} className="spin" /> : <Gift size={15} />} Réclamer
                        </button>
                      ) : (
                        <span className="status-chip"><Clock size={14} /> En cours</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2><Sparkles size={19} /> Jeux populaires</h2>
                <p>Choisis ton terrain de jeu et commence à gagner de l’XP.</p>
              </div>
            </div>
            <div className="popular-grid">
              {popular.map((g) => (
                <Link to={g.route} className={`popular-card tone-${g.tone}`} key={g.key}>
                  <span className="popular-icon"><DynamicIcon name={g.icon} size={24} /></span>
                  <div className="popular-info">
                    <strong>{g.title}</strong>
                    <span>{g.description}</span>
                    <small>{g.stat}</small>
                  </div>
                  <span className="popular-arrow"><ArrowRight size={17} /></span>
                </Link>
              ))}
            </div>
          </section>
        </div>

        <div className="dash-col side">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2><Trophy size={19} /> Meilleurs joueurs</h2>
                <p>Le top 5 de l’arène en ce moment.</p>
              </div>
              <Link to="/classement" className="link-more">Classement <ArrowRight size={15} /></Link>
            </div>
            <div className="home-ranking">
              {topPlayers.map((p) => (
                <Link to={`/profil/${p.id}`} className={`home-rank-row ${p.id === user.id ? 'me' : ''}`} key={p.id}>
                  <span className={`rank-badge rank-${p.rank}`}>{p.rank}</span>
                  <Avatar user={p} size={38} />
                  <div className="home-rank-info">
                    <strong>{p.displayName} {p.id === user.id && <em>toi</em>}</strong>
                    <span>Niveau {p.level} · @{p.username}</span>
                  </div>
                  <div className="home-rank-xp">
                    <strong>{formatNumber(p.xp)}</strong>
                    <span>XP</span>
                  </div>
                </Link>
              ))}
            </div>
            {rank?.rank > 5 && (
              <div className="your-rank-note">
                <span>Ta position actuelle</span>
                <strong>#{rank.rank} <small>/ {rank.total}</small></strong>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2><Clock size={19} /> Activité récente</h2>
                <p>Tes derniers gains de points et d’XP.</p>
              </div>
              <Link to="/profil" className="link-more">Profil <ArrowRight size={15} /></Link>
            </div>
            {recentActivity.length === 0 ? (
              <div className="empty-inline">Aucune activité pour le moment. Lance ton premier jeu !</div>
            ) : (
              <div className="activity-list">
                {recentActivity.map((a) => (
                  <div className="activity-row" key={a.id}>
                    <span className={`activity-ico cat-${a.category}`}><DynamicIcon name={CATEGORY_META[a.category]?.icon || 'sparkles'} size={16} /></span>
                    <div className="activity-text">
                      <strong>{a.reason}</strong>
                      <span>{timeAgo(a.createdAt)} · {formatDate(a.createdAt)}</span>
                    </div>
                    <div className="activity-gains">
                      {a.points > 0 && <span className="gain pts">+{formatNumber(a.points)} pts</span>}
                      {a.xp > 0 && <span className="gain xp">{signed(a.xp)} XP</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
