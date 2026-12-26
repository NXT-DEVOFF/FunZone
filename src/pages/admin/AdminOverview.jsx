import { useCallback, useEffect, useState } from 'react';
import {
  Activity, ArrowRight, BarChart3, Bot, Brain, CheckCircle2, Gamepad2, RefreshCw, Sparkles, Target,
  TrendingUp, Trophy, UserPlus, Users, Zap,
} from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatDateTime, formatNumber, signed, timeAgo, CATEGORY_META } from '../../utils.js';
import Avatar from '../../components/Avatar.jsx';
import DynamicIcon from '../../components/Icon.jsx';
import { InlineLoader } from '../../components/UI.jsx';

export default function AdminOverview({ onNavigate }) {
  const { toast } = useToast();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api('/admin/stats');
      setStats(res);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <div className="admin-loading"><InlineLoader label="Chargement des statistiques…" /></div>;
  if (error || !stats) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger les statistiques</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  const { totals, activityByDay, gamePopularity, recentActivity, recentUsers, topPlayers } = stats;
  const maxActions = Math.max(1, ...activityByDay.map((d) => d.actions));
  const maxGame = Math.max(1, ...gamePopularity.map((g) => g.count));

  const kpis = [
    { label: 'Joueurs inscrits', value: formatNumber(totals.users), sub: `${totals.activeToday} actif${totals.activeToday > 1 ? 's' : ''} aujourd’hui · +${totals.newUsers7d} sur 7 j`, icon: Users, tone: 'violet' },
    { label: 'Parties jouées', value: formatNumber(totals.gamesPlayed), sub: `Quiz ${formatNumber(totals.quizAttempts)} · Mini-jeux ${formatNumber(totals.miniPlays)}`, icon: Gamepad2, tone: 'cyan' },
    { label: 'XP distribuée', value: formatNumber(totals.xpDistributed), sub: `${formatNumber(totals.pointsDistributed)} points distribués`, icon: Zap, tone: 'green' },
    { label: 'Défis réclamés', value: formatNumber(totals.claims), sub: `${totals.challenges} défi${totals.challenges > 1 ? 's' : ''} actif${totals.challenges > 1 ? 's' : ''}`, icon: Target, tone: 'amber' },
  ];

  return (
    <div className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Vue d’ensemble</h2>
          <p>L’activité de la plateforme en un coup d’œil.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(true)}><RefreshCw size={15} /> Actualiser</button>
      </div>

      <div className="admin-kpi-grid">
        {kpis.map((k) => (
          <div className={`admin-kpi glass tone-${k.tone}`} key={k.label}>
            <span className="admin-kpi-ico"><k.icon size={22} /></span>
            <div>
              <small>{k.label}</small>
              <strong>{k.value}</strong>
              <span>{k.sub}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="admin-grid two">
        <section className="panel admin-chart-panel">
          <div className="panel-head compact">
            <div>
              <h2><BarChart3 size={18} /> Activité des 7 derniers jours</h2>
              <p>Récompenses versées par jour (nombre d’actions et XP).</p>
            </div>
          </div>
          <div className="admin-bar-chart">
            {activityByDay.map((d) => (
              <div className="admin-bar-col" key={d.date}>
                <div className="admin-bar-value">{d.actions > 0 ? formatNumber(d.xp) : ''}</div>
                <div className="admin-bar-track">
                  <div className="admin-bar-fill" style={{ height: `${Math.max(3, (d.actions / maxActions) * 100)}%` }}>
                    <span className="admin-bar-tip">{d.label} : {d.actions} actions · {formatNumber(d.xp)} XP</span>
                  </div>
                </div>
                <span className="admin-bar-label">{d.label}</span>
              </div>
            ))}
          </div>
          <div className="admin-chart-foot">
            <span><Activity size={14} /> {formatNumber(activityByDay.reduce((s, d) => s + d.actions, 0))} actions sur 7 jours</span>
            <span><TrendingUp size={14} /> {formatNumber(activityByDay.reduce((s, d) => s + d.xp, 0))} XP distribuée</span>
          </div>
        </section>

        <section className="panel admin-popularity-panel">
          <div className="panel-head compact">
            <div>
              <h2><Sparkles size={18} /> Jeux les plus joués</h2>
              <p>Nombre de parties enregistrées par module.</p>
            </div>
          </div>
          <div className="admin-pop-list">
            {gamePopularity.map((g) => (
              <div className="admin-pop-row" key={g.key}>
                <span className="admin-pop-label">{g.label}</span>
                <div className="admin-pop-track"><div style={{ width: `${Math.max(2, (g.count / maxGame) * 100)}%` }} /></div>
                <strong>{formatNumber(g.count)}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="admin-grid two">
        <section className="panel">
          <div className="panel-head compact">
            <div>
              <h2><Activity size={18} /> Activité récente</h2>
              <p>Dernières récompenses créditées.</p>
            </div>
            <button type="button" className="link-more" onClick={() => onNavigate('stats')}>Détails <ArrowRight size={14} /></button>
          </div>
          <div className="activity-list admin-activity-list">
            {recentActivity.slice(0, 7).map((a) => (
              <div className="activity-row" key={a.id}>
                <span className={`activity-ico cat-${a.category}`}><DynamicIcon name={CATEGORY_META[a.category]?.icon || 'sparkles'} size={15} /></span>
                <div className="activity-text">
                  <strong>{a.reason}</strong>
                  <span>{a.user.displayName} · {timeAgo(a.createdAt)}</span>
                </div>
                <div className="activity-gains">
                  {a.points !== 0 && <span className={`gain ${a.points > 0 ? 'pts' : 'neg'}`}>{signed(a.points)} pts</span>}
                  {a.xp !== 0 && <span className={`gain ${a.xp > 0 ? 'xp' : 'neg'}`}>{signed(a.xp)} XP</span>}
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="admin-side-stack">
          <section className="panel">
            <div className="panel-head compact">
              <div><h2><Trophy size={18} /> Top joueurs</h2></div>
              <button type="button" className="link-more" onClick={() => onNavigate('users')}>Gérer <ArrowRight size={14} /></button>
            </div>
            <div className="admin-top-list">
              {topPlayers.map((p) => (
                <div className="admin-top-row" key={p.id}>
                  <span className={`rank-badge rank-${p.rank}`}>{p.rank}</span>
                  <Avatar user={p} size={32} />
                  <div><strong>{p.displayName}</strong><span>Niv. {p.level} · @{p.username}</span></div>
                  <strong className="admin-top-xp">{formatNumber(p.xp)} XP</strong>
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head compact">
              <div><h2><UserPlus size={18} /> Derniers inscrits</h2></div>
            </div>
            <div className="admin-top-list">
              {recentUsers.map((u) => (
                <div className="admin-top-row" key={u.id}>
                  <Avatar user={u} size={32} />
                  <div><strong>{u.displayName}</strong><span>{u.email || u.username}</span></div>
                  <small className="admin-top-date">{timeAgo(u.createdAt)}</small>
                </div>
              ))}
            </div>
          </section>

          <section className="panel admin-quick">
            <h2><Sparkles size={18} /> Actions rapides</h2>
            <div className="admin-quick-grid">
              <button type="button" onClick={() => onNavigate('questions')}><Brain size={18} /><span>Ajouter une question</span></button>
              <button type="button" onClick={() => onNavigate('challenges')}><Target size={18} /><span>Créer un défi</span></button>
              <button type="button" onClick={() => onNavigate('rewards')}><Sparkles size={18} /><span>Modifier les récompenses</span></button>
              <button type="button" onClick={() => onNavigate('discord')}><Bot size={18} /><span>Configurer Discord</span></button>
            </div>
          </section>
        </div>
      </div>

      <div className="admin-footer-note">
        <CheckCircle2 size={15} /> Dernière actualisation : {formatDateTime(new Date().toISOString())} · Les données affichées proviennent directement de la base SQLite.
      </div>
    </div>
  );
}
