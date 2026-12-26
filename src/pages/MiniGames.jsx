import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Gamepad2, Info, Lock, Play, Trophy, Zap } from 'lucide-react';
import { api } from '../api.js';
import DynamicIcon from '../components/Icon.jsx';
import { PageHeader, RewardPills, Spinner } from '../components/UI.jsx';
import { bestLabel } from './minigames/shared.jsx';

const TONES = ['pink', 'amber', 'violet', 'cyan', 'blue'];

export default function MiniGames() {
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api('/minigames')
      .then((res) => { if (active) setGames(res.games); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  if (loading) return <div className="page-loading"><Spinner label="Chargement des mini-jeux…" /></div>;

  return (
    <div className="minigames-page">
      <PageHeader
        eyebrow="Module 02 · Mini-jeux"
        title={<>Des parties courtes. <span className="grad-text">Du fun immédiat.</span></>}
        description="Cinq mini-jeux accessibles en un clic. Chaque partie terminée rapporte des points, de l’XP et fait avancer tes défis."
        actions={<Link to="/defis" className="btn btn-secondary"><Trophy size={16} /> Voir mes défis</Link>}
      />

      <div className="info-strip">
        <Info size={16} />
        <span>Les récompenses sont versées automatiquement à la fin de chaque partie, dans la limite de 30 parties récompensées par jour et par jeu.</span>
      </div>

      {error && <div className="form-alert">{error}</div>}

      <div className="minigames-grid">
        {games.map((g, i) => {
          const stats = g.userStats;
          const tone = TONES[i % TONES.length];
          return (
            <article className={`mg-card glass tone-${tone} ${!g.active ? 'disabled' : ''}`} key={g.slug}>
              <div className="mg-card-glow" />
              <div className="mg-card-top">
                <span className="mg-icon"><DynamicIcon name={g.icon} size={30} /></span>
                {g.active ? (
                  <span className="badge badge-live"><span className="live-dot" /> Disponible</span>
                ) : (
                  <span className="badge badge-neutral"><Lock size={12} /> Désactivé</span>
                )}
              </div>
              <h2>{g.name}</h2>
              <span className="mg-tagline">{g.tagline}</span>
              <p>{g.description}</p>

              <div className="mg-rewards">
                <RewardPills points={g.rewardPoints} xp={g.rewardXp} size="sm" />
                <span className="mg-reward-note">max. par partie</span>
              </div>

              <div className="mg-stats">
                <div><span>Parties</span><strong>{stats?.plays ?? 0}</strong></div>
                <div><span>Record</span><strong>{stats?.plays ? bestLabel(g.slug, stats) : '—'}</strong></div>
                <div><span>Total joué</span><strong>{g.totalPlays}</strong></div>
              </div>

              {g.active ? (
                <Link to={`/mini-jeux/${g.slug}`} className="btn btn-primary btn-block">
                  <Play size={16} /> Jouer maintenant
                </Link>
              ) : (
                <button type="button" className="btn btn-secondary btn-block" disabled><Lock size={15} /> Indisponible</button>
              )}
              <span className="mg-card-corner"><Gamepad2 size={64} /></span>
            </article>
          );
        })}
        {games.length === 0 && !error && (
          <div className="panel empty-state">
            <div className="empty-icon"><Gamepad2 size={26} /></div>
            <h3>Aucun mini-jeu configuré</h3>
            <p>Un administrateur peut ajouter et activer des mini-jeux depuis le panneau d’administration.</p>
          </div>
        )}
      </div>

      <div className="mg-footer-cta glass">
        <div>
          <span className="eyebrow"><Zap size={13} /> Envie de plus de compétition ?</span>
          <h2>Défie ta communauté dans un salon en temps réel.</h2>
        </div>
        <Link to="/equipes" className="btn btn-secondary">Découvrir les jeux en équipe <ArrowRight size={16} /></Link>
      </div>
    </div>
  );
}
