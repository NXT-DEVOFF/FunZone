import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, Check, CheckCircle2, Clock, Flame, Gift, Globe2, LoaderCircle, RefreshCw, Sparkles, Target, Users, Zap,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useLive } from '../context/LiveContext.jsx';
import { formatNumber } from '../utils.js';
import DynamicIcon from '../components/Icon.jsx';
import { PageHeader, RewardPills, Spinner } from '../components/UI.jsx';

const SCOPES = [
  { key: 'daily', title: 'Défis quotidiens', icon: CalendarDays, desc: 'De nouveaux objectifs chaque jour. Réinitialisation à minuit (heure UTC).', tone: 'cyan' },
  { key: 'weekly', title: 'Défis hebdomadaires', icon: Target, desc: 'Des objectifs plus ambitieux pour marquer la semaine. Réinitialisation chaque lundi.', tone: 'violet' },
  { key: 'community', title: 'Missions communautaires', icon: Globe2, desc: 'Toute la communauté avance ensemble. Chaque joueur peut réclamer la récompense une fois l’objectif atteint.', tone: 'amber' },
];

const STEP_ICONS = [Sparkles, LoaderCircle, CheckCircle2];

export default function Challenges() {
  const { setUser } = useAuth();
  const { toast } = useToast();
  const { liveVersion } = useLive();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [claiming, setClaiming] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      const res = await api('/challenges');
      setData(res);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
      else toast(err.message, 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  // Défi terminé en direct (notification Socket.IO) : la page se met à jour sans recharger.
  const liveSeen = useRef(liveVersion);
  useEffect(() => {
    if (liveVersion === liveSeen.current) return;
    liveSeen.current = liveVersion;
    load(true);
  }, [liveVersion, load]);

  const claim = async (ch) => {
    setClaiming(ch.id);
    try {
      const res = await api(`/challenges/${ch.id}/claim`, { method: 'POST' });
      toast(res.message, 'success');
      setData((prev) => ({
        ...prev,
        challenges: prev.challenges.map((c) => (c.id === res.challenge.id ? res.challenge : c)),
      }));
      setUser(res.user);
    } catch (err) {
      toast(err.message, 'error');
      load(true);
    } finally {
      setClaiming(null);
    }
  };

  const summary = useMemo(() => {
    const list = data?.challenges || [];
    return {
      total: list.length,
      claimable: list.filter((c) => c.claimable).length,
      claimed: list.filter((c) => c.claimed).length,
      potentialPoints: list.filter((c) => c.claimable).reduce((s, c) => s + c.rewardPoints, 0),
      potentialXp: list.filter((c) => c.claimable).reduce((s, c) => s + c.rewardXp, 0),
    };
  }, [data]);

  if (loading) return <div className="page-loading"><Spinner label="Chargement des défis…" /></div>;
  if (error || !data) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger les défis</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  return (
    <div className="challenges-page">
      <PageHeader
        eyebrow="Module 03 · Défis"
        title={<>Relève les défis. <span className="grad-text">Empoche les récompenses.</span></>}
        description="Tes actions en jeu font avancer tes défis automatiquement. Quand la barre est pleine, réclame tes points et ton XP."
        actions={
          <button type="button" className="btn btn-secondary" onClick={() => load(true)} disabled={refreshing}>
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} /> Actualiser
          </button>
        }
      />

      <section className="challenges-summary glass">
        <div className="cs-main">
          <span className="cs-icon"><Target size={26} /></span>
          <div>
            <span className="eyebrow">Tableau des défis</span>
            <h2>
              {summary.claimable > 0
                ? `${summary.claimable} récompense${summary.claimable > 1 ? 's' : ''} prête${summary.claimable > 1 ? 's' : ''} à être réclamée${summary.claimable > 1 ? 's' : ''} !`
                : summary.claimed === summary.total && summary.total > 0
                  ? 'Tous les défis disponibles sont réclamés. Beau travail !'
                  : 'Continue à jouer pour débloquer tes récompenses.'}
            </h2>
          </div>
        </div>
        <div className="cs-stats">
          <div><small>Défis actifs</small><strong>{summary.total}</strong></div>
          <div><small>À réclamer</small><strong className={summary.claimable > 0 ? 'glow' : ''}>{summary.claimable}</strong></div>
          <div><small>Déjà réclamés</small><strong>{summary.claimed}</strong></div>
          <div><small>Gains en attente</small><strong>{summary.claimable > 0 ? `+${formatNumber(summary.potentialPoints)} pts` : '—'}</strong><span>{summary.claimable > 0 ? `+${formatNumber(summary.potentialXp)} XP` : ''}</span></div>
        </div>
      </section>

      {SCOPES.map((scope) => {
        const list = data.challenges.filter((c) => c.scope === scope.key);
        return (
          <section className="challenge-section" key={scope.key}>
            <div className="section-title-row">
              <div className="section-title-left">
                <span className={`scope-ico scope-${scope.tone}`}><scope.icon size={21} /></span>
                <div>
                  <h2>{scope.title} <span className="count-badge">{list.length}</span></h2>
                  <p>{scope.desc}</p>
                </div>
              </div>
            </div>

            {list.length === 0 ? (
              <div className="panel empty-inline">Aucun défi {scope.key === 'community' ? 'communautaire' : scope.key === 'daily' ? 'quotidien' : 'hebdomadaire'} actif pour le moment.</div>
            ) : (
              <div className="challenge-grid">
                {list.map((c) => {
                  const pct = Math.min(100, Math.round((c.progress / c.target) * 100));
                  const remaining = Math.max(0, c.target - c.progress);
                  return (
                    <article key={c.id} className={`challenge-card glass scope-${scope.key} ${c.claimable ? 'claimable' : ''} ${c.claimed ? 'claimed' : ''}`}>
                      <div className="challenge-card-head">
                        <span className={`challenge-ico scope-${scope.key}`}><DynamicIcon name={c.icon} size={22} /></span>
                        <div className="challenge-rewards">
                          <RewardPills points={c.rewardPoints} xp={c.rewardXp} size="sm" />
                        </div>
                      </div>
                      <h3>{c.title}</h3>
                      <p className="challenge-desc">{c.description}</p>

                      <div className="challenge-progress-block">
                        <div className="challenge-progress-top">
                          <span>{scope.key === 'community' ? 'Progression de la communauté' : 'Ta progression'}</span>
                          <strong>{formatNumber(c.progress)} / {formatNumber(c.target)}</strong>
                        </div>
                        <div className="progress progress-lg">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="challenge-progress-bottom">
                          <span>{pct} %</span>
                          {c.completed ? <span className="ok-text"><CheckCircle2 size={13} /> Objectif atteint</span> : <span><Clock size={13} /> Encore {formatNumber(remaining)}</span>}
                        </div>
                      </div>

                      {c.claimed ? (
                        <div className="challenge-claimed"><Check size={17} /> Récompense réclamée</div>
                      ) : c.claimable ? (
                        <button type="button" className="btn btn-primary btn-block" onClick={() => claim(c)} disabled={claiming === c.id}>
                          {claiming === c.id ? <LoaderCircle size={17} className="spin" /> : <Gift size={17} />} Réclamer ma récompense
                        </button>
                      ) : (
                        <div className="challenge-wait">
                          {scope.key === 'community' ? <Users size={15} /> : <Flame size={15} />}
                          {scope.key === 'community' ? 'La communauté doit terminer ce défi' : 'Continue à jouer pour le terminer'}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}

      <section className="how-challenges glass">
        <div className="how-item">
          <span className="how-num">1</span>
          <div><strong>Joue normalement</strong><p>Quiz, mini-jeux, Blind Test, roulette ou parties en équipe : chaque action compte.</p></div>
        </div>
        <div className="how-item">
          <span className="how-num">2</span>
          <div><strong>La progression est automatique</strong><p>Les barres se remplissent en direct, sans rien activer.</p></div>
        </div>
        <div className="how-item">
          <span className="how-num">3</span>
          <div><strong>Réclame tes gains</strong><p>Points et XP sont crédités immédiatement sur ton profil et le classement.</p></div>
        </div>
        <Link to="/mini-jeux" className="btn btn-secondary">Trouver un jeu pour progresser <ArrowRight size={16} /></Link>
      </section>
    </div>
  );
}
