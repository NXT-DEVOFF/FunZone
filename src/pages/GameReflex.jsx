import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Gauge, RefreshCw, RotateCcw, Timer, Zap } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { RewardPills } from '../components/UI.jsx';
import GameLayout, { useMiniGame } from './minigames/shared.jsx';

const ROUNDS = 3;
const POLL_INTERVAL_MS = 30;

export default function GameReflex() {
  const { setUser } = useAuth();
  const { toast } = useToast();
  const { data, setData, loading, error } = useMiniGame('reflex');

  const [phase, setPhase] = useState('idle'); // idle | waiting | ready | tooSoon | between | done | error
  const [attempts, setAttempts] = useState([]);
  const [lastReaction, setLastReaction] = useState(null);
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const phaseRef = useRef('idle');
  const gameIdRef = useRef(null);
  const genRef = useRef(0);
  const busyRef = useRef(false);
  const pollTimerRef = useRef(null);
  const timersRef = useRef([]);
  const attemptsRef = useRef([]);

  const changePhase = (next) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const clearTimers = () => {
    if (pollTimerRef.current) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  };

  useEffect(() => () => {
    genRef.current += 1;
    clearTimers();
  }, []);

  async function pollOnce(gen) {
    if (genRef.current !== gen || phaseRef.current !== 'waiting' || !gameIdRef.current) return;
    try {
      const res = await api(`/minigames/reflex/${gameIdRef.current}/state`);
      if (genRef.current !== gen || phaseRef.current !== 'waiting') return;
      if (res.ready) {
        changePhase('ready');
        return;
      }
    } catch (err) {
      if (genRef.current !== gen) return;
      genRef.current += 1;
      gameIdRef.current = null;
      setErrorMsg(err.message);
      changePhase('error');
      return;
    }
    schedulePoll(gen);
  }

  function schedulePoll(gen) {
    window.clearTimeout(pollTimerRef.current);
    pollTimerRef.current = window.setTimeout(() => { pollOnce(gen); }, POLL_INTERVAL_MS);
  }

  const start = async () => {
    clearTimers();
    genRef.current += 1;
    const gen = genRef.current;
    busyRef.current = true;
    gameIdRef.current = null;
    attemptsRef.current = [];
    setAttempts([]);
    setLastReaction(null);
    setResult(null);
    setErrorMsg('');
    changePhase('waiting');
    try {
      const res = await api('/minigames/reflex/start', { method: 'POST' });
      if (genRef.current !== gen) return;
      gameIdRef.current = res.gameId;
      busyRef.current = false;
      schedulePoll(gen);
    } catch (err) {
      if (genRef.current !== gen) return;
      busyRef.current = false;
      setErrorMsg(err.message);
      changePhase('error');
    }
  };

  const sendClick = async () => {
    if (busyRef.current || !gameIdRef.current) return;
    const gen = genRef.current;
    const gameId = gameIdRef.current;
    busyRef.current = true;
    try {
      const res = await api('/minigames/reflex/click', { method: 'POST', body: { gameId } });
      if (genRef.current !== gen) return;
      busyRef.current = false;
      attemptsRef.current = res.attempts || [];
      setAttempts(res.attempts || []);

      if (res.tooSoon) {
        changePhase('tooSoon');
        timersRef.current.push(window.setTimeout(() => {
          if (genRef.current !== gen) return;
          changePhase('waiting');
          schedulePoll(gen);
        }, 1100));
        return;
      }

      setLastReaction(res.reaction);
      if (res.finished) {
        window.clearTimeout(pollTimerRef.current);
        gameIdRef.current = null;
        setResult(res);
        changePhase('done');
        setData((prev) => ({ ...prev, stats: res.stats }));
        setUser(res.user);
        toast(`Test de réflexes terminé : ${res.averageMs} ms en moyenne !`, 'success');
      } else {
        changePhase('between');
        timersRef.current.push(window.setTimeout(() => {
          if (genRef.current !== gen) return;
          changePhase('waiting');
          schedulePoll(gen);
        }, 1000));
      }
    } catch (err) {
      if (genRef.current !== gen) return;
      busyRef.current = false;
      genRef.current += 1;
      gameIdRef.current = null;
      window.clearTimeout(pollTimerRef.current);
      setErrorMsg(err.message);
      toast(err.message, 'error');
      changePhase('error');
    }
  };

  const handlePad = () => {
    if (busyRef.current) return;
    if (phase === 'idle' || phase === 'error') { start(); return; }
    if (phase === 'waiting' || phase === 'ready') sendClick();
  };

  const roundNumber = Math.min(ROUNDS, attempts.length + 1);
  const padClass = phase === 'ready' ? 'ready' : phase === 'waiting' ? 'waiting' : phase === 'tooSoon' ? 'tooSoon' : phase === 'between' ? 'between' : 'idle';

  return (
    <GameLayout slug="reflex" data={data} loading={loading} error={error}>
      <div className="arena-card glass reflex-arena">
        <div className="arena-head">
          <span className="eyebrow"><Zap size={14} /> 3 manches · 1 moyenne</span>
          <div className="reflex-dots">
            {Array.from({ length: ROUNDS }, (_, i) => (
              <span key={i} className={`reflex-dot ${i < attempts.length ? 'done' : ''} ${phase !== 'idle' && phase !== 'done' && phase !== 'error' && i === attempts.length ? 'current' : ''}`}>
                {attempts[i] !== undefined ? `${attempts[i]} ms` : i + 1}
              </span>
            ))}
          </div>
        </div>

        {phase === 'done' && result ? (
          <div className="reflex-result">
            <div className="reflex-result-ico"><Gauge size={34} /></div>
            <span className="eyebrow">Ta moyenne sur 3 manches</span>
            <div className="reflex-average"><strong>{result.averageMs}</strong><span>ms</span></div>
            <div className="reflex-rating">{result.rating}</div>
            <div className="reflex-attempts">
              {result.attempts.map((a, i) => <span key={i}>Manche {i + 1} : <strong>{a} ms</strong></span>)}
            </div>
            <div className="reflex-reward-row">
              <RewardPills points={result.pointsAwarded} xp={result.xpAwarded} />
            </div>
            {result.capped && <span className="cap-warning">Plafond quotidien atteint : aucune récompense sur cette partie.</span>}
            <div className="reflex-result-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={start}><RotateCcw size={18} /> Rejouer</button>
            </div>
          </div>
        ) : phase === 'error' ? (
          <div className="reflex-loading">
            <AlertTriangle size={30} />
            <p>{errorMsg || 'L’envoi a échoué. Relance une partie.'}</p>
            <button type="button" className="btn btn-primary" onClick={start}><RefreshCw size={16} /> Réessayer</button>
          </div>
        ) : (
          <>
            <button
              type="button"
              className={`reflex-pad ${padClass}`}
              onPointerDown={(e) => { e.preventDefault(); handlePad(); }}
              onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); handlePad(); } }}
              aria-label="Zone de réaction"
            >
              {phase === 'idle' && (
                <>
                  <span className="reflex-pad-icon"><Timer size={34} /></span>
                  <strong>Clique pour commencer</strong>
                  <span>Attends que la zone devienne verte, puis clique le plus vite possible.</span>
                </>
              )}
              {phase === 'waiting' && (
                <>
                  <span className="reflex-pulse" />
                  <strong>Attends le vert…</strong>
                  <span>Manche {roundNumber} sur {ROUNDS} — ne clique pas trop tôt !</span>
                </>
              )}
              {phase === 'ready' && (
                <>
                  <span className="reflex-pad-icon"><Zap size={36} /></span>
                  <strong>CLIQUE !</strong>
                  <span>Maintenant !</span>
                </>
              )}
              {phase === 'tooSoon' && (
                <>
                  <span className="reflex-pad-icon"><AlertTriangle size={32} /></span>
                  <strong>Trop tôt !</strong>
                  <span>Cette manche est relancée dans un instant…</span>
                </>
              )}
              {phase === 'between' && (
                <>
                  <strong>{lastReaction} ms</strong>
                  <span>Manche {attempts.length} enregistrée. Prépare-toi pour la suivante…</span>
                </>
              )}
            </button>
            <p className="arena-tip">Le délai d’apparition du vert et le temps de réaction sont mesurés côté serveur. Un clic trop tôt annule la manche et la relance. Ton clavier (Espace ou Entrée) fonctionne aussi.</p>
          </>
        )}
      </div>
    </GameLayout>
  );
}
