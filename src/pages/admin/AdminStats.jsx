import { useCallback, useEffect, useState } from 'react';
import { Activity, BarChart3, CheckCircle2, RefreshCw, Sparkles, Target, TrendingUp, Trophy, Users, Zap } from 'lucide-react';
import { api } from '../../api.js';
import { formatDateTime, formatNumber, signed, timeAgo, CATEGORY_META } from '../../utils.js';
import Avatar from '../../components/Avatar.jsx';
import DynamicIcon from '../../components/Icon.jsx';
import { InlineLoader } from '../../components/UI.jsx';

export default function AdminStats() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api('/admin/stats');
      setStats(res);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <div className="admin-loading"><InlineLoader label="Calcul des statistiques…" /></div>;
  if (error || !stats) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger les statistiques</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={load}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  const { totals, activityByDay, gamePopularity, recentActivity, recentUsers, topPlayers } = stats;
  const maxXp = Math.max(1, ...activityByDay.map((d) => d.xp));
  const maxCount = Math.max(1, ...activityByDay.map((d) => d.actions));
  const totalGamePlays = Math.max(1, gamePopularity.reduce((s, g) => s + g.count, 0));

  const kpis = [
    { label: 'Comptes créés', value: formatNumber(totals.users), sub: `${totals.newUsers7d} nouveaux sur 7 jours`, icon: Users, tone: 'violet' },
    { label: 'Joueurs actifs (7 j)', value: formatNumber(totals.activeUsers7d), sub: `${totals.activeToday} actifs aujourd’hui`, icon: Activity, tone: 'cyan' },
    { label: 'Parties au total', value: formatNumber(totals.gamesPlayed), sub: `${totals.teamGames} parties en équipe`, icon: BarChart3, tone: 'blue' },
    { label: 'Précision moyenne aux quiz', value: `${totals.quizAccuracy} %`, sub: `${formatNumber(totals.quizAttempts)} quiz terminés`, icon: Target, tone: 'amber' },
    { label: 'XP distribuée', value: formatNumber(totals.xpDistributed), sub: `${formatNumber(totals.pointsDistributed)} points distribués`, icon: Zap, tone: 'green' },
    { label: 'Défis réclamés', value: formatNumber(totals.claims), sub: `${totals.challenges} défis actifs`, icon: CheckCircle2, tone: 'pink' },
  ];

  return (
    <div className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Statistiques détaillées</h2>
          <p>Analyse l’activité, la popularité des modules et la progression des joueurs.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}><RefreshCw size={15} /> Actualiser</button>
      </div>

      <div className="admin-kpi-grid three">
        {kpis.map((k) => (
          <div className={`admin-kpi glass tone-${k.tone}`} key={k.label}>
            <span className="admin-kpi-ico"><k.icon size={22} /></span>
            <div><small>{k.label}</small><strong>{k.value}</strong><span>{k.sub}</span></div>
          </div>
        ))}
      </div>

      <div className="admin-grid two">
        <section className="panel admin-chart-panel">
          <div className="panel-head compact">
            <div>
              <h2><TrendingUp size={18} /> Activité quotidienne (7 jours)</h2>
              <p>Barres : XP distribuée · Ligne : nombre d’actions récompensées.</p>
            </div>
          </div>
          <div className="admin-bar-chart tall">
            {activityByDay.map((d) => (
              <div className="admin-bar-col" key={d.date}>
                <div className="admin-bar-value">{formatNumber(d.xp)}</div>
                <div className="admin-bar-track">
                  <div className="admin-bar-fill" style={{ height: `${Math.max(3, (d.xp / maxXp) * 100)}%` }}>
                    <span className="admin-bar-tip">{d.date} · {d.actions} actions · {formatNumber(d.xp)} XP</span>
                  </div>
                  <span className="admin-bar-marker" style={{ bottom: `${Math.min(100, (d.actions / maxCount) * 100)}%` }} title={`${d.actions} actions`} />
                </div>
                <span className="admin-bar-label">{d.label}</span>
              </div>
            ))}
          </div>
          <div className="admin-chart-foot">
            <span><span className="marker-dot" /> Actions : {formatNumber(activityByDay.reduce((s, d) => s + d.actions, 0))}</span>
            <span><span className="bar-dot" /> XP : {formatNumber(activityByDay.reduce((s, d) => s + d.xp, 0))}</span>
            <span><Sparkles size={14} /> Points : {formatNumber(activityByDay.reduce((s, d) => s + d.points, 0))}</span>
          </div>
        </section>

        <section className="panel admin-popularity-panel">
          <div className="panel-head compact">
            <div>
              <h2><BarChart3 size={18} /> Répartition des parties</h2>
              <p>{formatNumber(totalGamePlays)} parties enregistrées, tous modules confondus.</p>
            </div>
          </div>
          <div className="admin-pop-list">
            {gamePopularity.map((g) => (
              <div className="admin-pop-row" key={g.key}>
                <span className="admin-pop-label">{g.label}</span>
                <div className="admin-pop-track"><div style={{ width: `${Math.max(2, (g.count / totalGamePlays) * 100)}%` }} /></div>
                <strong>{formatNumber(g.count)} <small>{Math.round((g.count / totalGamePlays) * 100)} %</small></strong>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="admin-grid two">
        <section className="panel">
          <div className="panel-head compact">
            <div><h2><Trophy size={18} /> Meilleurs joueurs</h2><p>Classement général par XP.</p></div>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>#</th><th>Joueur</th><th>Niveau</th><th>XP</th><th>Points</th></tr></thead>
              <tbody>
                {topPlayers.map((p) => (
                  <tr key={p.id}>
                    <td><span className={`rank-badge rank-${p.rank}`}>{p.rank}</span></td>
                    <td><div className="admin-user-cell"><Avatar user={p} size={30} /><div><strong>{p.displayName}</strong><span>@{p.username}</span></div></div></td>
                    <td>Niv. {p.level}</td>
                    <td><strong>{formatNumber(p.xp)}</strong></td>
                    <td>{formatNumber(p.points)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head compact">
            <div><h2><Activity size={18} /> Dernières récompenses</h2><p>Flux des transactions de points et d’XP.</p></div>
          </div>
          <div className="activity-list admin-activity-list">
            {recentActivity.slice(0, 9).map((a) => (
              <div className="activity-row" key={a.id}>
                <span className={`activity-ico cat-${a.category}`}><DynamicIcon name={CATEGORY_META[a.category]?.icon || 'sparkles'} size={15} /></span>
                <div className="activity-text">
                  <strong>{a.reason}</strong>
                  <span>{a.user.displayName} · {formatDateTime(a.createdAt)}</span>
                </div>
                <div className="activity-gains">
                  {a.points !== 0 && <span className={`gain ${a.points > 0 ? 'pts' : 'neg'}`}>{signed(a.points)} pts</span>}
                  {a.xp !== 0 && <span className={`gain ${a.xp > 0 ? 'xp' : 'neg'}`}>{signed(a.xp)} XP</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head compact">
          <div><h2><Users size={18} /> Derniers comptes créés</h2><p>Les 6 inscriptions les plus récentes.</p></div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Joueur</th><th>E-mail</th><th>Rôle</th><th>Inscription</th><th>Dernière activité</th></tr></thead>
            <tbody>
              {recentUsers.map((u) => (
                <tr key={u.id}>
                  <td><div className="admin-user-cell"><Avatar user={u} size={30} /><div><strong>{u.displayName}</strong><span>@{u.username}</span></div></div></td>
                  <td>{u.email || '—'}</td>
                  <td><span className={`badge ${u.role === 'admin' ? 'badge-admin' : 'badge-neutral'}`}>{u.role === 'admin' ? 'Admin' : 'Joueur'}</span></td>
                  <td>{timeAgo(u.createdAt)}</td>
                  <td>{u.lastSeenAt ? timeAgo(u.lastSeenAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
