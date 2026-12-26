import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, Award, BarChart3, Bot, Brain, CalendarDays, CheckCircle2, Clock, Copy, Edit3, Flame, Gamepad2, Link2, Lock,
  Medal, Music2, Pencil, RefreshCw, Save, ShoppingBag, Sparkles, Target, Trophy, Users, X, Zap,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { copyToClipboard, formatDate, formatNumber, signed, timeAgo, CATEGORY_META } from '../utils.js';
import Avatar from '../components/Avatar.jsx';
import DynamicIcon from '../components/Icon.jsx';
import { TitleBadge } from '../components/ShopPreview.jsx';
import { isHexColor } from '../shop.js';
import { Modal, Spinner, XPBar } from '../components/UI.jsx';

export default function Profile() {
  const { id: idParam } = useParams();
  const { user: authUser, setUser } = useAuth();
  const { toast } = useToast();
  const targetId = idParam ? parseInt(idParam, 10) : authUser.id;
  const isSelf = targetId === authUser.id;

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState({ displayName: '', bio: '', avatarUrl: '' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [linkCode, setLinkCode] = useState(null);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await api(`/users/${targetId}`);
      setProfile(res);
      if (isSelf) {
        setForm({ displayName: res.user.displayName || '', bio: res.user.bio || '', avatarUrl: res.user.avatarUrl || '' });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [targetId, isSelf]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setLinkCode(null); setLinkError(''); }, [targetId]);

  const openEdit = () => {
    setForm({ displayName: profile.user.displayName || '', bio: profile.user.bio || '', avatarUrl: profile.user.avatarUrl || '' });
    setFormError('');
    setEditOpen(true);
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const res = await api('/users/me', {
        method: 'PATCH',
        body: { displayName: form.displayName.trim(), bio: form.bio.trim(), avatarUrl: form.avatarUrl.trim() },
      });
      setUser(res.user);
      toast('Profil mis à jour !', 'success');
      setEditOpen(false);
      load(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const generateLinkCode = async () => {
    setLinkLoading(true);
    setLinkError('');
    try {
      const res = await api('/users/me/discord-link-code', { method: 'POST' });
      setLinkCode(res);
    } catch (err) {
      setLinkError(err.message);
      setLinkCode(null);
    } finally {
      setLinkLoading(false);
    }
  };

  const copyLinkText = async (text, label) => {
    const ok = await copyToClipboard(text);
    toast(ok ? `${label} copié !` : 'Copie impossible sur ce navigateur.', ok ? 'success' : 'error');
  };

  if (loading) return <div className="page-loading"><Spinner label="Chargement du profil…" /></div>;
  if (error || !profile) {
    return (
      <div className="panel error-panel">
        <div className="empty-icon"><Users size={28} /></div>
        <h2>Profil introuvable</h2>
        <p>{error || 'Ce joueur n’existe pas ou a été retiré du classement.'}</p>
        <Link to="/classement" className="btn btn-primary"><ArrowLeft size={16} /> Retour au classement</Link>
      </div>
    );
  }

  const { user, rank, stats, weeklyXp, badges, recentActivity } = profile;
  const equipped = user.equipped || { title: null, color: null, frame: null };
  const accentColor = isHexColor(equipped.color?.value) ? equipped.color.value : null;
  const maxWeeklyXp = Math.max(1, ...weeklyXp.map((d) => d.xp));
  const weeklyTotal = weeklyXp.reduce((s, d) => s + d.xp, 0);
  const earnedBadges = badges.filter((b) => b.earned).length;

  const gameStats = [
    { label: 'Quiz joués', value: formatNumber(stats.quizzesPlayed), icon: Brain, tone: 'violet' },
    { label: 'Précision aux quiz', value: `${stats.accuracy} %`, sub: `${stats.totalCorrect}/${stats.totalQuestions} bonnes réponses`, icon: Target, tone: 'cyan' },
    { label: 'Meilleur quiz', value: formatNumber(stats.bestQuiz), sub: 'bonnes réponses sur un quiz', icon: Trophy, tone: 'amber' },
    { label: 'Mini-jeux joués', value: formatNumber(stats.miniGamesPlayed), sub: stats.favoriteGame ? `Préféré : ${stats.favoriteGame}` : null, icon: Gamepad2, tone: 'pink' },
    { label: 'Victoires mini-jeux', value: formatNumber(stats.miniGameWins), sub: `${stats.riddlesSolved} devinette${stats.riddlesSolved > 1 ? 's' : ''} résolue${stats.riddlesSolved > 1 ? 's' : ''}`, icon: Award, tone: 'green' },
    { label: 'Meilleur temps de réflexes', value: stats.bestReflex ? `${stats.bestReflex} ms` : '—', sub: stats.bestReflex && stats.bestReflex <= 250 ? 'Réflexes éclair ⚡' : 'À améliorer', icon: Zap, tone: 'cyan' },
    { label: 'Blind Test joués', value: formatNumber(stats.blindPlays), sub: `Meilleur score : ${formatNumber(stats.bestBlindScore)} pts`, icon: Music2, tone: 'violet' },
    { label: 'Tours de roulette', value: formatNumber(stats.rouletteSpins), sub: 'Récompenses variables', icon: Sparkles, tone: 'pink' },
    { label: 'Parties en équipe', value: formatNumber(stats.teamGames), sub: 'Parties terminées', icon: Users, tone: 'blue' },
    { label: 'Défis réclamés', value: formatNumber(stats.challengesClaimed), sub: 'Toutes périodes confondues', icon: CheckCircle2, tone: 'green' },
  ];

  return (
    <div className="profile-page">
      <div className="profile-top-links">
        <Link to="/classement" className="btn btn-ghost btn-sm"><ArrowLeft size={16} /> Classement</Link>
        {isSelf && (
          <div className="profile-top-actions">
            <Link to="/boutique" className="btn btn-secondary btn-sm"><ShoppingBag size={15} /> Boutique</Link>
            <button type="button" className="btn btn-secondary btn-sm" onClick={openEdit}><Pencil size={15} /> Modifier le profil</button>
          </div>
        )}
      </div>

      <section
        className={`profile-hero glass ${accentColor ? 'has-accent' : ''}`}
        style={accentColor ? { '--user-accent': accentColor } : undefined}
      >
        <div className="profile-cover">
          <div className="profile-cover-grid" />
          <div className="profile-cover-glow one" />
          <div className="profile-cover-glow two" />
        </div>
        <div className="profile-identity">
          <div className="profile-avatar-wrap">
            <Avatar user={user} size={104} />
            <span className="profile-level-badge"><Zap size={13} /> {user.level}</span>
          </div>
          <div className="profile-identity-text">
            <div className="profile-name-row">
              <h1>{user.displayName}</h1>
              <TitleBadge title={equipped.title} />
              {user.role === 'admin' && <span className="badge badge-admin">Administrateur</span>}
              {user.discordId && <span className="badge badge-discord">Discord lié</span>}
              {user.isDemo && <span className="badge badge-neutral">Compte démo</span>}
            </div>
            <span className="profile-username">@{user.username} {user.discordUsername ? `· Discord : ${user.discordUsername}` : ''}</span>
            <p className="profile-bio">{user.bio || (isSelf ? 'Ajoute une bio pour présenter ton style de joueur.' : 'Ce joueur n’a pas encore écrit de bio.')}</p>
            <span className="profile-since"><CalendarDays size={14} /> Membre depuis {formatDate(user.createdAt)}</span>
          </div>
          {isSelf && (
            <button type="button" className="btn btn-secondary profile-edit-btn" onClick={openEdit}><Edit3 size={16} /> Modifier</button>
          )}
        </div>
        <div className="profile-quick-stats">
          <div className="pq-card rank">
            <span className="pq-icon"><Trophy size={20} /></span>
            <div><small>Classement général</small><strong>#{rank?.rank ?? '—'} <em>/ {rank?.total ?? '—'}</em></strong></div>
          </div>
          <div className="pq-card points">
            <span className="pq-icon"><Sparkles size={20} /></span>
            <div><small>Points FunZone</small><strong>{formatNumber(user.points)}</strong></div>
          </div>
          <div className="pq-card xp">
            <span className="pq-icon"><Zap size={20} /></span>
            <div><small>XP totale</small><strong>{formatNumber(user.xp)}</strong></div>
          </div>
          <div className="pq-card week">
            <span className="pq-icon"><Flame size={20} /></span>
            <div><small>XP cette semaine</small><strong>+{formatNumber(stats.weeklyXpTotal)}</strong></div>
          </div>
        </div>
        <div className="profile-xp-bar">
          <XPBar user={user} />
        </div>
      </section>

      <div className="profile-grid">
        <div className="profile-main">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2><BarChart3 size={19} /> Statistiques de jeu</h2>
                <p>Toutes tes performances enregistrées sur FunZone.</p>
              </div>
            </div>
            <div className="profile-stats-grid">
              {gameStats.map((s) => (
                <div className="profile-stat-card" key={s.label}>
                  <span className={`ps-icon tone-${s.tone}`}><s.icon size={19} /></span>
                  <div>
                    <small>{s.label}</small>
                    <strong>{s.value}</strong>
                    {s.sub && <span>{s.sub}</span>}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2><BarChart3 size={19} /> XP sur les 7 derniers jours</h2>
                <p>{weeklyTotal > 0 ? `${formatNumber(weeklyTotal)} XP gagnée cette semaine.` : 'Aucune XP gagnée sur les 7 derniers jours.'}</p>
              </div>
            </div>
            <div className="xp-chart" role="img" aria-label="Graphique de l’XP gagnée sur les 7 derniers jours">
              {weeklyXp.map((d) => {
                const h = Math.max(4, Math.round((d.xp / maxWeeklyXp) * 100));
                return (
                  <div className="xp-chart-col" key={d.date}>
                    <span className="xp-chart-value">{d.xp > 0 ? formatNumber(d.xp) : ''}</span>
                    <div className="xp-chart-track">
                      <div className={`xp-chart-bar ${d.xp === 0 ? 'empty' : ''}`} style={{ height: `${h}%` }} title={`${d.label} : ${d.xp} XP`} />
                    </div>
                    <span className="xp-chart-label">{d.label}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2><Clock size={19} /> Activité récente</h2>
                <p>Les derniers gains de points et d’XP.</p>
              </div>
            </div>
            {recentActivity.length === 0 ? (
              <div className="empty-inline">Aucune activité enregistrée pour le moment.</div>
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
                      {a.points !== 0 && <span className={`gain ${a.points > 0 ? 'pts' : 'neg'}`}>{signed(a.points)} pts</span>}
                      {a.xp !== 0 && <span className={`gain ${a.xp > 0 ? 'xp' : 'neg'}`}>{signed(a.xp)} XP</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="profile-aside">
          {isSelf && (
            <section className="panel profile-style-panel">
              <div className="panel-head compact">
                <div>
                  <h2><ShoppingBag size={19} /> Mon style</h2>
                  <p>Personnalise ton profil avec les points gagnés en jouant.</p>
                </div>
              </div>
              <div className="profile-style-list">
                <div>
                  <small>Titre</small>
                  <strong>{equipped.title ? equipped.title.value : 'Aucun'}</strong>
                </div>
                <div>
                  <small>Couleur de profil</small>
                  <strong>
                    {equipped.color ? (
                      <span className="profile-style-color"><i style={{ background: equipped.color.value }} /> {equipped.color.name}</span>
                    ) : 'Aucune'}
                  </strong>
                </div>
                <div>
                  <small>Cadre d’avatar</small>
                  <strong>{equipped.frame ? equipped.frame.name : 'Aucun'}</strong>
                </div>
              </div>
              <Link to="/boutique" className="btn btn-primary btn-block"><ShoppingBag size={16} /> Ouvrir la boutique</Link>
            </section>
          )}

          {isSelf && (
            <section className="panel profile-discord-link">
              <div className="panel-head compact">
                <div>
                  <h2><Bot size={19} /> Lier Discord</h2>
                  <p>Relie ton compte Discord pour utiliser /profil et /defis avec le bot FUNZONE. La commande /classement reste accessible à tous.</p>
                </div>
              </div>

              {user.discordId ? (
                <div className="discord-link-status linked">
                  <CheckCircle2 size={17} />
                  <div>
                    <strong>Discord lié{user.discordUsername ? ` : @${user.discordUsername}` : ''}</strong>
                    <span>Le bot retrouve automatiquement ton compte FUNZONE. Pour changer de compte Discord, génère un nouveau code ci-dessous.</span>
                  </div>
                </div>
              ) : (
                <div className="discord-link-status">
                  <Link2 size={17} />
                  <div>
                    <strong>Compte Discord non lié</strong>
                    <span>Génère un code à usage unique, puis tape la commande dans Discord. Le code expire au bout de 10 minutes.</span>
                  </div>
                </div>
              )}

              {linkError && <div className="form-alert" role="alert">{linkError}</div>}

              {linkCode ? (
                <div className="discord-code-box">
                  <span className="eyebrow">Code de liaison · valable 10 minutes</span>
                  <strong className="discord-code">{linkCode.code}</strong>
                  <code className="discord-code-cmd">/lier code:{linkCode.code}</code>
                  <div className="discord-code-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyLinkText(linkCode.code, 'Code')}><Copy size={14} /> Copier le code</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyLinkText(`/lier code:${linkCode.code}`, 'Commande')}><Copy size={14} /> Copier la commande</button>
                  </div>
                  <small>Dans Discord, tape la commande ci-dessus. Recharge cette page après la liaison pour voir le badge « Discord lié ».</small>
                </div>
              ) : (
                <button type="button" className="btn btn-primary btn-block" onClick={generateLinkCode} disabled={linkLoading}>
                  {linkLoading ? <><RefreshCw size={16} className="spin" /> Génération…</> : <><Bot size={16} /> {user.discordId ? 'Générer un nouveau code' : 'Générer mon code de liaison'}</>}
                </button>
              )}
            </section>
          )}

          <section className="panel badges-panel">
            <div className="panel-head compact">
              <div>
                <h2><Medal size={19} /> Badges</h2>
                <p>{earnedBadges} badge{earnedBadges > 1 ? 's' : ''} sur {badges.length} débloqué{earnedBadges > 1 ? 's' : ''}.</p>
              </div>
            </div>
            <div className="badges-list">
              {badges.map((b) => (
                <div className={`badge-item ${b.earned ? 'earned' : 'locked'}`} key={b.id}>
                  <span className="badge-ico">
                    {b.earned ? <DynamicIcon name={b.icon} size={19} /> : <Lock size={17} />}
                  </span>
                  <div>
                    <strong>{b.label}</strong>
                    <span>{b.hint}</span>
                  </div>
                  {b.earned && <CheckCircle2 size={17} className="badge-check" />}
                </div>
              ))}
            </div>
          </section>

          <section className="panel profile-next">
            <h2><Target size={18} /> {isSelf ? 'Envie de progresser ?' : 'Défie ce joueur'}</h2>
            <p>{isSelf ? 'Chaque partie et chaque défi te rapproche du niveau suivant et du sommet du classement.' : 'Compare tes scores et tente de dépasser sa place au classement.'}</p>
            <Link to="/defis" className="btn btn-primary btn-block"><Target size={16} /> Voir les défis</Link>
            <Link to="/classement" className="btn btn-secondary btn-block"><Trophy size={16} /> Voir le classement</Link>
          </section>
        </aside>
      </div>

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Modifier mon profil"
        subtitle="Ces informations sont visibles par les autres joueurs."
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEditOpen(false)}>Annuler</button>
            <button type="submit" form="profile-form" className="btn btn-primary" disabled={saving}>
              {saving ? <RefreshCw size={16} className="spin" /> : <Save size={16} />} Enregistrer
            </button>
          </>
        }
      >
        <form id="profile-form" className="form-stack" onSubmit={saveProfile}>
          {formError && <div className="form-alert">{formError}</div>}
          <div className="edit-avatar-preview">
            <Avatar user={{ ...user, displayName: form.displayName || user.displayName, avatarUrl: form.avatarUrl || null }} size={64} />
            <div>
              <strong>{form.displayName || user.displayName}</strong>
              <span>@{user.username}</span>
            </div>
          </div>
          <label className="field">
            <span>Nom affiché</span>
            <input type="text" value={form.displayName} onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))} maxLength={24} placeholder="Ton nom de joueur" />
          </label>
          <label className="field">
            <span>Bio <small>{form.bio.length}/180</small></span>
            <textarea rows={3} value={form.bio} onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))} maxLength={180} placeholder="Ton style de jeu, tes records, ta devise…" />
          </label>
          <label className="field">
            <span>URL de l’avatar <small>facultatif</small></span>
            <input type="url" value={form.avatarUrl} onChange={(e) => setForm((f) => ({ ...f, avatarUrl: e.target.value }))} placeholder="https://exemple.fr/mon-avatar.png" />
            <small className="field-hint">Laisse vide pour utiliser ton avatar généré. Une URL d’image (https) fonctionne aussi.</small>
          </label>
        </form>
      </Modal>
    </div>
  );
}
