import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, Crown, Medal, RefreshCw, Sparkles, Target, Trophy, Zap,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatNumber, formatDateTime } from '../utils.js';
import Avatar from '../components/Avatar.jsx';
import { TitleBadge } from '../components/ShopPreview.jsx';
import { PageHeader, RewardPills, Spinner } from '../components/UI.jsx';

const PERIODS = [
  { key: 'all', label: 'Général', icon: Trophy },
  { key: 'week', label: 'Cette semaine', icon: CalendarDays },
  { key: 'month', label: 'Ce mois-ci', icon: Medal },
];

const PERIOD_TEXT = {
  all: { title: 'Classement général', sub: 'Le Top 10 de tous les temps, basé sur l’XP totale.' },
  week: { title: 'Classement hebdomadaire', sub: 'Le Top 10 de la semaine. Les compteurs repartent chaque lundi.' },
  month: { title: 'Classement mensuel', sub: 'Le Top 10 du mois en cours. Les compteurs repartent le 1er de chaque mois.' },
};

function nameStyle(user) {
  const color = user?.equipped?.color?.value;
  return /^#[0-9a-fA-F]{6}$/.test(String(color || '')) ? { color } : undefined;
}

function RankAvatar({ entry, size = 46 }) {
  return (
    <Link to={`/profil/${entry.user.id}`} className="rank-avatar-link">
      <Avatar user={entry.user} size={size} />
    </Link>
  );
}

export default function Leaderboard() {
  const { user } = useAuth();
  const [period, setPeriod] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api(`/leaderboard?period=${period}&limit=10`)
      .then((res) => { if (active) setData(res); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period, tick]);

  const top = data?.top || [];
  const podium = top.slice(0, 3);
  const rest = top.slice(3);
  const me = data?.me;
  const isPeriod = period !== 'all';
  const xpLabel = isPeriod ? 'XP sur la période' : 'XP totale';
  const ptsLabel = isPeriod ? 'Points gagnés' : 'Points';

  return (
    <div className="leaderboard-page">
      <PageHeader
        eyebrow="Module 04 · Classement"
        title={<>Le sommet de <span className="grad-text">l’arène</span></>}
        description="Compare ta progression aux meilleurs joueurs de la FunZone. Clique sur un joueur pour découvrir son profil et ses statistiques."
        actions={<Link to="/defis" className="btn btn-secondary"><Target size={16} /> Gagner de l’XP</Link>}
      />

      <div className="period-tabs" role="tablist" aria-label="Période du classement">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={period === p.key}
            className={`period-tab ${period === p.key ? 'active' : ''}`}
            onClick={() => setPeriod(p.key)}
          >
            <p.icon size={16} /> {p.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="page-loading"><Spinner label="Mise à jour du classement…" /></div>
      ) : error ? (
        <div className="panel error-panel">
          <h2>Impossible de charger le classement</h2>
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => setTick((t) => t + 1)}><RefreshCw size={16} /> Réessayer</button>
        </div>
      ) : (
        <>
          <div className="lb-context">
            <div>
              <h2>{PERIOD_TEXT[period].title}</h2>
              <p>{PERIOD_TEXT[period].sub}</p>
            </div>
            <span className="lb-updated"><RefreshCw size={13} /> Mis à jour {formatDateTime(data.updatedAt)}</span>
          </div>

          {top.length === 0 ? (
            <div className="panel empty-state">
              <div className="empty-icon"><Trophy size={28} /></div>
              <h3>Personne n’est encore classé sur cette période</h3>
              <p>Lance une partie dès maintenant et sois le premier à inscrire ton nom !</p>
              <Link to="/quiz" className="btn btn-primary">Jouer un quiz <ArrowRight size={16} /></Link>
            </div>
          ) : (
            <div className="lb-layout">
              <div className="lb-main">
                {podium.length > 0 && (
                  <section className="podium glass" aria-label="Podium">
                    <div className="podium-glow" />
                    <div className={`podium-slot slot-${podium[1] ? 2 : podium[0]?.rank || 1}`} style={{ order: podium[1] ? 1 : 2 }}>
                      {podium[1] && (
                        <>
                          <div className="podium-avatar-wrap">
                            <RankAvatar entry={podium[1]} size={68} />
                            <span className="podium-medal silver">2</span>
                          </div>
                          <div className="podium-name">
                            <strong style={nameStyle(podium[1].user)}>{podium[1].user.displayName}</strong>
                            <TitleBadge title={podium[1].user.equipped?.title} className="lb-title-tag" />
                            <span>@{podium[1].user.username}</span>
                          </div>
                          <div className="podium-xp"><strong>{formatNumber(podium[1].periodXp)}</strong><span>XP</span></div>
                          <div className="podium-bar bar-2"><span>2<sup>e</sup></span></div>
                        </>
                      )}
                    </div>
                    <div className={`podium-slot slot-1 ${podium[0]?.user.id === user?.id ? 'is-me' : ''}`} style={{ order: 2 }}>
                      {podium[0] && (
                        <>
                          <Crown className="podium-crown" size={30} />
                          <div className="podium-avatar-wrap">
                            <RankAvatar entry={podium[0]} size={84} />
                            <span className="podium-medal gold">1</span>
                          </div>
                          <div className="podium-name">
                            <strong style={nameStyle(podium[0].user)}>{podium[0].user.displayName}</strong>
                            <TitleBadge title={podium[0].user.equipped?.title} className="lb-title-tag" />
                            <span>@{podium[0].user.username} · Niveau {podium[0].user.level}</span>
                          </div>
                          <div className="podium-xp"><strong>{formatNumber(podium[0].periodXp)}</strong><span>XP</span></div>
                          <div className="podium-bar bar-1"><span>1<sup>er</sup></span></div>
                        </>
                      )}
                    </div>
                    <div className={`podium-slot slot-3 ${podium[2]?.user.id === user?.id ? 'is-me' : ''}`} style={{ order: 3 }}>
                      {podium[2] && (
                        <>
                          <div className="podium-avatar-wrap">
                            <RankAvatar entry={podium[2]} size={68} />
                            <span className="podium-medal bronze">3</span>
                          </div>
                          <div className="podium-name">
                            <strong style={nameStyle(podium[2].user)}>{podium[2].user.displayName}</strong>
                            <TitleBadge title={podium[2].user.equipped?.title} className="lb-title-tag" />
                            <span>@{podium[2].user.username}</span>
                          </div>
                          <div className="podium-xp"><strong>{formatNumber(podium[2].periodXp)}</strong><span>XP</span></div>
                          <div className="podium-bar bar-3"><span>3<sup>e</sup></span></div>
                        </>
                      )}
                    </div>
                  </section>
                )}

                <section className="panel lb-table-panel">
                  <div className="panel-head">
                    <div>
                      <h2><Trophy size={19} /> Top 10 {period === 'all' ? 'général' : period === 'week' ? 'de la semaine' : 'du mois'}</h2>
                      <p>{isPeriod ? 'Seules les récompenses gagnées sur la période sont comptées.' : 'XP totale et points actuels de chaque joueur.'}</p>
                    </div>
                  </div>
                  {top.length <= 3 && (
                    <div className="lb-note">Seulement {top.length} joueur{top.length > 1 ? 's' : ''} classé{top.length > 1 ? 's' : ''} pour l’instant sur cette période.</div>
                  )}
                  {top.length > 0 && (
                    <div className="lb-table">
                      <div className="lb-row lb-head-row">
                        <span>Rang</span>
                        <span>Joueur</span>
                        <span>Niveau</span>
                        <span className="num">{xpLabel}</span>
                        <span className="num">{ptsLabel}</span>
                        <span />
                      </div>
                      {top.map((entry) => {
                        const isMe = entry.user.id === user?.id;
                        return (
                          <Link to={`/profil/${entry.user.id}`} className={`lb-row ${isMe ? 'is-me' : ''} ${entry.rank <= 3 ? 'top-three' : ''}`} key={entry.user.id}>
                            <span className={`lb-rank rank-${entry.rank}`}>
                              {entry.rank === 1 ? <Crown size={17} /> : entry.rank <= 3 ? <Medal size={17} /> : `#${entry.rank}`}
                            </span>
                            <span className="lb-player">
                              <Avatar user={entry.user} size={40} />
                              <span className="lb-player-text">
                                <strong style={nameStyle(entry.user)}>
                                  {entry.user.displayName} {isMe && <em>toi</em>}
                                  <TitleBadge title={entry.user.equipped?.title} className="lb-title-tag" />
                                </strong>
                                <small>@{entry.user.username}</small>
                              </span>
                            </span>
                            <span><span className="badge badge-level"><Zap size={12} /> Niv. {entry.user.level}</span></span>
                            <span className="num lb-xp">{formatNumber(entry.periodXp)} <small>XP</small></span>
                            <span className="num lb-pts">{formatNumber(entry.periodPoints)} <small>pts</small></span>
                            <span className="lb-arrow"><ArrowRight size={16} /></span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>

              <aside className="lb-aside">
                <div className="panel my-rank-card">
                  <div className="panel-head compact">
                    <div><h2><Target size={18} /> Ta position</h2></div>
                  </div>
                  {me ? (
                    <>
                      <div className="my-rank-top">
                        <div className="my-rank-number">{me.rank ? `#${me.rank}` : '—'}</div>
                        <div>
                          <strong>{me.rank ? (isPeriod ? 'Sur cette période' : 'Au classement général') : 'Pas encore classé'}</strong>
                          <span>{me.rank ? `sur ${data.totalRanked} joueur${data.totalRanked > 1 ? 's' : ''}` : 'Joue pour apparaître ici'}</span>
                        </div>
                      </div>
                      <div className="my-rank-user">
                        <Avatar user={me.user} size={42} />
                        <div>
                          <strong style={nameStyle(me.user)}>
                            {me.user.displayName}
                            <TitleBadge title={me.user.equipped?.title} className="lb-title-tag" />
                          </strong>
                          <span>Niveau {me.user.level}</span>
                        </div>
                      </div>
                      <div className="my-rank-stats">
                        <div><small>{isPeriod ? 'XP période' : 'XP totale'}</small><strong>{formatNumber(me.periodXp)}</strong></div>
                        <div><small>{isPeriod ? 'Points période' : 'Points'}</small><strong>{formatNumber(me.periodPoints)}</strong></div>
                      </div>
                      {me.inTop ? (
                        <div className="my-rank-ok"><Sparkles size={15} /> Tu es dans le Top 10, continue !</div>
                      ) : me.rank ? (
                        <div className="my-rank-tip">Encore un effort pour entrer dans le Top 10 !</div>
                      ) : (
                        <Link to="/quiz" className="btn btn-primary btn-block">Lancer une partie <ArrowRight size={16} /></Link>
                      )}
                    </>
                  ) : (
                    <p className="muted">Connecte-toi pour voir ta position.</p>
                  )}
                </div>

                <div className="panel lb-how">
                  <h2><Zap size={18} /> Comment gagner de l’XP ?</h2>
                  <ul className="lb-how-list">
                    <li><strong>Quiz</strong><span>10 à 25 XP par bonne réponse</span></li>
                    <li><strong>Mini-jeux</strong><span>20 à 50 XP par partie</span></li>
                    <li><strong>Blind Test</strong><span>Jusqu’à 80 XP par extrait trouvé</span></li>
                    <li><strong>Défis</strong><span>40 à 400 XP par récompense</span></li>
                    <li><strong>Jeux en équipe</strong><span>50 XP par partie + 100 XP pour l’équipe gagnante</span></li>
                  </ul>
                  <div className="lb-how-cta">
                    <RewardPills points={0} xp={100} size="sm" />
                    <Link to="/mini-jeux" className="link-more">Jouer maintenant <ArrowRight size={14} /></Link>
                  </div>
                </div>
              </aside>
            </div>
          )}
        </>
      )}
    </div>
  );
}
