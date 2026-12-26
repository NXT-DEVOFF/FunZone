import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Circle, Clock, Gift, History, LoaderCircle, RefreshCw, Sparkles, Target, Ticket, Trophy, Zap,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { formatNumber, timeAgo } from '../utils.js';
import DynamicIcon from '../components/Icon.jsx';
import { PageHeader, RewardPills, Spinner } from '../components/UI.jsx';

const KIND_META = {
  bonus: { icon: 'sparkles', label: 'Bonus' },
  xp: { icon: 'zap', label: 'Expérience' },
  challenge: { icon: 'target', label: 'Défi' },
  jackpot: { icon: 'trophy', label: 'Jackpot' },
};

// La roue garde les couleurs configurées par l'administrateur, éclaircies en pastel
// pour rester lisibles avec le thème cartoon (texte encre sur les étiquettes).
function pastelColor(hex, weight = 0.55) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!match) return '#ffcb45';
  const value = parseInt(match[1], 16);
  const mix = (channel, target) => Math.round(channel * weight + target * (1 - weight));
  const toHex = (v) => v.toString(16).padStart(2, '0');
  return `#${toHex(mix((value >> 16) & 255, 255))}${toHex(mix((value >> 8) & 255, 253))}${toHex(mix(value & 255, 248))}`;
}

export default function Roulette() {
  const { setUser, user } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);

  const rotationRef = useRef(0);
  const timeoutsRef = useRef([]);
  const resultRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api('/roulette');
      setData(res);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    return () => { timeoutsRef.current.forEach((t) => window.clearTimeout(t)); };
  }, [load]);

  const segments = useMemo(() => {
    const slices = data?.slices || [];
    const totalWeight = slices.reduce((sum, s) => sum + Math.max(0, s.weight), 0) || 1;
    let acc = 0;
    return slices.map((s, index) => {
      const start = (acc / totalWeight) * 360;
      acc += Math.max(0, s.weight);
      const end = (acc / totalWeight) * 360;
      return { ...s, color: pastelColor(s.color), index, start, end, center: (start + end) / 2, span: end - start };
    });
  }, [data?.slices]);

  const gradient = useMemo(
    () => segments.map((s) => `${s.color} ${s.start}deg ${s.end}deg`).join(', '),
    [segments]
  );

  const spin = async () => {
    if (spinning || !data || data.spinsRemaining <= 0) return;
    setSpinning(true);
    setShowResult(false);
    setResult(null);
    try {
      const res = await api('/roulette/spin', { method: 'POST' });
      const winnerSeg = segments.find((s) => s.index === res.index) || segments[res.index];
      const center = winnerSeg?.center ?? ((res.index + 0.5) * 360) / Math.max(1, segments.length);
      const current = rotationRef.current;
      const targetMod = ((360 - (center % 360)) % 360 + 360) % 360;
      const currentMod = ((current % 360) + 360) % 360;
      const delta = (targetMod - currentMod + 360) % 360;
      const finalRotation = current + 360 * 5 + delta;
      rotationRef.current = finalRotation;

      setData((prev) => ({
        ...prev,
        slices: res.slices || prev.slices,
        dailyLimit: res.dailyLimit ?? prev.dailyLimit,
        spinsToday: res.spinsToday ?? prev.spinsToday,
        spinsRemaining: res.spinsRemaining ?? prev.spinsRemaining,
        history: res.history || prev.history,
      }));
      setUser(res.user);
      resultRef.current = { index: res.index, slice: res.slice, pointsAwarded: res.pointsAwarded, xpAwarded: res.xpAwarded, historyEntry: res.spin };

      // Petit délai pour laisser le navigateur démarrer la transition, puis rotation.
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setRotation(finalRotation));
      });
      const reveal = window.setTimeout(() => {
        setResult(resultRef.current);
        setShowResult(true);
        setSpinning(false);
      }, 4350);
      timeoutsRef.current.push(reveal, raf);
    } catch (err) {
      setSpinning(false);
      toast(err.message, 'error');
      if (err.data?.spinsRemaining !== undefined) {
        setData((prev) => prev ? { ...prev, ...err.data, user: undefined } : prev);
      }
      load();
    }
  };

  if (loading) return <div className="page-loading"><Spinner label="La roue se prépare…" /></div>;
  if (error || !data) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger la roue</h2>
        <p>{error || 'Une erreur est survenue.'}</p>
        <button type="button" className="btn btn-primary" onClick={load}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  const { slices, dailyLimit, spinsToday, spinsRemaining, history } = data;
  const canSpin = spinsRemaining > 0 && !spinning && slices.length > 0;
  const resultMeta = result ? KIND_META[result.slice.kind] || KIND_META.bonus : null;
  const historyColor = (label) => segments.find((s) => s.label === label)?.color || '#ffcb45';

  return (
    <div className="roulette-page">
      <PageHeader
        eyebrow="Module 07 · Roulette de défis"
        title={<>Lance la roue. <span className="grad-text">Tente ta chance.</span></>}
        description="Chaque case est un défi aléatoire ou un bonus. Les récompenses varient selon la case : points, XP, coffre surprise ou jackpot."
        actions={<Link to="/defis" className="btn btn-secondary"><Target size={16} /> Défis quotidiens</Link>}
      />

      <div className="roulette-layout">
        <section className="wheel-panel glass">
          <div className="wheel-top">
            <div className="wheel-tickets">
              <span className="eyebrow"><Ticket size={14} /> Tours du jour</span>
              <div className="ticket-row">
                {Array.from({ length: dailyLimit }, (_, i) => (
                  <span key={i} className={`ticket ${i < spinsRemaining ? 'available' : 'used'}`} title={i < spinsRemaining ? 'Tour disponible' : 'Tour utilisé'}>
                    {i < spinsRemaining ? <Sparkles size={14} /> : <Clock size={14} />}
                  </span>
                ))}
                <strong>{spinsRemaining}/{dailyLimit}</strong>
              </div>
            </div>
            <span className="wheel-limit-note">Réinitialisation chaque jour</span>
          </div>

          {slices.length === 0 ? (
            <div className="empty-inline">Aucune case active sur la roue. Un administrateur doit configurer les récompenses.</div>
          ) : (
            <>
              <div className="wheel-stage">
                <div className="wheel-pointer"><span /></div>
                <div className="wheel-outer-glow" />
                <div
                  className={`wheel ${spinning ? 'spinning' : ''}`}
                  style={{
                    background: `conic-gradient(from 0deg, ${gradient})`,
                    transform: `rotate(${rotation}deg)`,
                  }}
                >
                  <div className="wheel-rim" />
                  {segments.map((s) => (
                    <div
                      key={s.id}
                      className={`wheel-label ${result?.slice?.id === s.id && showResult ? 'winner' : ''}`}
                      style={{ transform: `rotate(${s.center}deg) translateY(calc(var(--wheel-size) * -0.31))` }}
                    >
                      <span>{s.label}</span>
                    </div>
                  ))}
                  <div className="wheel-dots" />
                </div>
                <button
                  type="button"
                  className={`wheel-hub ${canSpin ? '' : 'disabled'}`}
                  onClick={spin}
                  disabled={!canSpin}
                  aria-label={spinning ? 'La roue tourne' : 'Lancer la roue'}
                >
                  {spinning ? <LoaderCircle size={26} className="spin" /> : spinsRemaining > 0 ? <><Zap size={22} /><span>LANCER</span></> : <><Clock size={22} /><span>DEMAIN</span></>}
                </button>
              </div>

              <div className="wheel-bottom">
                {spinning ? (
                  <div className="wheel-status spinning-status"><LoaderCircle size={17} className="spin" /> La roue tourne… suspense !</div>
                ) : showResult && result ? (
                  <div className={`wheel-result kind-${result.slice.kind}`}>
                    <span className="wheel-result-ico"><DynamicIcon name={resultMeta.icon} size={26} /></span>
                    <div className="wheel-result-text">
                      <span className="eyebrow">{resultMeta.label} · case {result.slice.label}</span>
                      <h3>{result.slice.label}</h3>
                      <p>{result.slice.description}</p>
                      {result.pointsAwarded === 0 && result.xpAwarded === 0 ? (
                        <span className="cap-warning">Aucune récompense sur cette case.</span>
                      ) : (
                        <RewardPills points={result.pointsAwarded} xp={result.xpAwarded} />
                      )}
                    </div>
                  </div>
                ) : spinsRemaining <= 0 ? (
                  <div className="wheel-status empty-status"><Clock size={17} /> Tu as utilisé tous tes tours du jour. Reviens demain pour retenter ta chance !</div>
                ) : (
                  <div className="wheel-status"><Sparkles size={17} /> Clique sur « LANCER » pour découvrir ton défi. {user ? `Tu as ${formatNumber(user.points)} points au compteur.` : ''}</div>
                )}
              </div>
            </>
          )}
        </section>

        <aside className="roulette-aside">
          <div className="panel wheel-legend-panel">
            <div className="panel-head compact">
              <div>
                <h2><Gift size={18} /> Les cases de la roue</h2>
                <p>Récompenses variables — chaque case a sa propre probabilité.</p>
              </div>
            </div>
            <div className="wheel-legend">
              {segments.map((s) => (
                <div key={s.id} className={`wheel-legend-row ${showResult && result?.slice?.id === s.id ? 'winner' : ''}`}>
                  <span className="legend-dot" style={{ background: s.color }} />
                  <div className="legend-info">
                    <strong>{s.label}</strong>
                    <span>{KIND_META[s.kind]?.label || 'Bonus'}</span>
                  </div>
                  <div className="legend-rewards">
                    {s.points > 0 && <span className="gain pts">+{s.points} pts</span>}
                    {s.xp > 0 && <span className="gain xp">+{s.xp} XP</span>}
                    {s.points === 0 && s.xp === 0 && <span className="muted small">—</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel wheel-history-panel">
            <div className="panel-head compact">
              <div>
                <h2><History size={18} /> Historique des défis</h2>
                <p>Tes {history.length} derniers lancers.</p>
              </div>
            </div>
            {history.length === 0 ? (
              <div className="empty-inline">Aucun lancer pour le moment. La roue n’attend que toi !</div>
            ) : (
              <div className="wheel-history">
                {history.map((h) => (
                  <div className="wheel-history-row" key={h.id}>
                    <span className="legend-dot" style={{ background: historyColor(h.label) }} />
                    <div className="wheel-history-info">
                      <strong>{h.label}</strong>
                      <span><Clock size={12} /> {timeAgo(h.createdAt)}</span>
                    </div>
                    <div className="legend-rewards">
                      {h.points > 0 && <span className="gain pts">+{h.points} pts</span>}
                      {h.xp > 0 && <span className="gain xp">+{h.xp} XP</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
