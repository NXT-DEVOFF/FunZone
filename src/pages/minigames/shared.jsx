import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BarChart3, Gamepad2, Info, Trophy } from 'lucide-react';
import { api } from '../../api.js';
import DynamicIcon from '../../components/Icon.jsx';
import { PageHeader, RewardPills, Spinner } from '../../components/UI.jsx';
import { formatNumber } from '../../utils.js';
import { useAuth } from '../../context/AuthContext.jsx';

export function useMiniGame(slug) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const res = await api(`/minigames/${slug}`);
      setData(res);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    setLoading(true);
    setData(null);
    reload();
  }, [reload]);

  return { data, setData, loading, error, reload };
}

export function bestLabel(slug, stats) {
  if (!stats || stats.best === null || stats.best === undefined) return '—';
  if (slug === 'reflex') return `${stats.best} ms`;
  if (slug === 'rps' || slug === 'tictactoe') return `${stats.wins} victoire${stats.wins > 1 ? 's' : ''}`;
  if (slug === 'riddles') return `${stats.wins} résolue${stats.wins > 1 ? 's' : ''}`;
  return formatNumber(stats.best);
}

export function GameStatsPanel({ slug, stats, game }) {
  const items = [
    { label: 'Parties jouées', value: formatNumber(stats?.plays || 0) },
    { label: slug === 'reflex' ? 'Meilleur temps' : slug === 'riddles' ? 'Devinettes résolues' : slug === 'memory' ? 'Meilleur score' : 'Victoires', value: bestLabel(slug, stats) },
    { label: 'Aujourd’hui', value: `${stats?.todayPlays || 0} partie${(stats?.todayPlays || 0) > 1 ? 's' : ''}` },
    { label: 'Points gagnés', value: formatNumber(stats?.totalPoints || 0) },
    { label: 'XP gagnée', value: formatNumber(stats?.totalXp || 0) },
  ];
  return (
    <aside className="game-aside">
      <div className="panel game-stats-panel">
        <div className="panel-head compact">
          <div><h2><BarChart3 size={18} /> Tes statistiques</h2></div>
        </div>
        <div className="game-stats-list">
          {items.map((it) => (
            <div key={it.label}><span>{it.label}</span><strong>{it.value}</strong></div>
          ))}
        </div>
        {game && (
          <div className="game-reward-box">
            <span className="game-reward-title"><Trophy size={15} /> Récompenses configurées</span>
            <RewardPills points={game.rewardPoints} xp={game.rewardXp} size="sm" />
          </div>
        )}
        <p className="game-cap-note"><Info size={13} /> Les récompenses sont plafonnées à 30 parties par jour et par jeu.</p>
      </div>
      <div className="panel game-help-panel">
        <h2><Gamepad2 size={18} /> Les autres mini-jeux</h2>
        <Link to="/mini-jeux" className="link-more">Voir les 5 mini-jeux</Link>
      </div>
    </aside>
  );
}

export default function GameLayout({ slug, data, loading, error, children, stats }) {
  const { user } = useAuth();
  const { game, stats: fetchedStats } = data || {};
  const currentStats = stats || fetchedStats;

  if (loading) return <div className="page-loading"><Spinner label="Chargement du mini-jeu…" /></div>;
  if (error || !data) {
    return (
      <div className="panel error-panel">
        <h2>Mini-jeu indisponible</h2>
        <p>{error || 'Impossible de charger ce mini-jeu.'}</p>
        <Link to="/mini-jeux" className="btn btn-primary"><ArrowLeft size={16} /> Retour aux mini-jeux</Link>
      </div>
    );
  }

  return (
    <div className="game-page">
      <PageHeader
        eyebrow={`Mini-jeu · ${game.tagline || 'FunZone'}`}
        title={game.name}
        description={game.description}
        actions={<Link to="/mini-jeux" className="btn btn-secondary"><ArrowLeft size={16} /> Tous les mini-jeux</Link>}
      />

      {!game.active ? (
        <div className="panel error-panel">
          <div className="empty-icon"><DynamicIcon name={game.icon} size={28} /></div>
          <h2>Ce mini-jeu est momentanément désactivé</h2>
          <p>Un administrateur l’a mis en pause. En attendant, essaie un autre mini-jeu !</p>
          <Link to="/mini-jeux" className="btn btn-primary">Découvrir les autres jeux</Link>
        </div>
      ) : (
        <div className="game-layout">
          <div className="game-stage">{children}</div>
          <GameStatsPanel slug={slug} stats={currentStats} game={game} />
        </div>
      )}
    </div>
  );
}
