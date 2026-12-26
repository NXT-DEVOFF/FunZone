import { useCallback, useEffect, useRef, useState } from 'react';
import { Brain, CheckCircle2, Clock, LoaderCircle, RefreshCw, Sparkles } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { RewardPills } from '../components/UI.jsx';
import GameLayout, { useMiniGame } from './minigames/shared.jsx';

function fmtTime(ms) {
  const total = Math.max(0, ms);
  const sec = Math.floor(total / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function GameMemory() {
  const { setUser } = useAuth();
  const { toast } = useToast();
  const { data, setData, loading, error } = useMiniGame('memory');

  const [cards, setCards] = useState([]);
  const [revealed, setRevealed] = useState({});
  const [gameId, setGameId] = useState(null);
  const [matched, setMatched] = useState(() => new Set());
  const [flipped, setFlipped] = useState([]);
  const [moves, setMoves] = useState(0);
  const [locked, setLocked] = useState(false);
  const [phase, setPhase] = useState('loading'); // loading | idle | playing | done | error
  const [startError, setStartError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState(null);

  const matchedRef = useRef(new Set());
  const flippedRef = useRef([]);
  const startedRef = useRef(false);
  const startTimeRef = useRef(0);
  const busyRef = useRef(false);
  const genRef = useRef(0);
  const timeoutsRef = useRef([]);

  const clearTimeouts = () => {
    timeoutsRef.current.forEach((t) => window.clearTimeout(t));
    timeoutsRef.current = [];
  };

  const newGame = useCallback(async () => {
    clearTimeouts();
    const gen = genRef.current + 1;
    genRef.current = gen;
    busyRef.current = false;
    startedRef.current = false;
    matchedRef.current = new Set();
    flippedRef.current = [];
    setMatched(new Set());
    setFlipped([]);
    setRevealed({});
    setMoves(0);
    setLocked(false);
    setElapsed(0);
    setResult(null);
    setStartError('');
    setCards([]);
    setGameId(null);
    setPhase('loading');
    try {
      const res = await api('/minigames/memory/start', { method: 'POST' });
      if (genRef.current !== gen) return;
      setCards(res.cards);
      setGameId(res.gameId);
      setPhase('idle');
    } catch (err) {
      if (genRef.current !== gen) return;
      setStartError(err.message);
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    newGame();
    return () => {
      genRef.current += 1;
      timeoutsRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, [newGame]);

  useEffect(() => {
    if (phase !== 'playing') return undefined;
    const timer = window.setInterval(() => setElapsed(Date.now() - startTimeRef.current), 200);
    return () => window.clearInterval(timer);
  }, [phase]);

  const flip = async (card) => {
    if (phase === 'done' || phase === 'loading' || phase === 'error' || locked || busyRef.current || !gameId) return;
    if (matchedRef.current.has(card.index) || flippedRef.current.includes(card.index)) return;

    const gen = genRef.current;
    busyRef.current = true;
    if (!startedRef.current) {
      startedRef.current = true;
      startTimeRef.current = Date.now();
      setPhase('playing');
    }
    const firstIndex = flippedRef.current.length === 1 ? flippedRef.current[0] : null;

    try {
      const res = await api('/minigames/memory/flip', { method: 'POST', body: { gameId, index: card.index } });
      if (genRef.current !== gen) return;
      busyRef.current = false;
      setMoves(res.moves);

      if (res.phase === 'first') {
        setRevealed((prev) => ({ ...prev, [card.index]: res.card.icon }));
        flippedRef.current = [card.index];
        setFlipped([card.index]);
        return;
      }

      setRevealed((prev) => ({ ...prev, [card.index]: res.card.icon }));
      const pair = [firstIndex ?? card.index, card.index];
      flippedRef.current = pair;
      setFlipped(pair);

      if (res.matched) {
        const t = window.setTimeout(() => {
          if (genRef.current !== gen) return;
          const next = new Set(matchedRef.current);
          res.matchedIndices.forEach((i) => next.add(i));
          matchedRef.current = next;
          setMatched(next);
          flippedRef.current = [];
          setFlipped([]);
          if (res.finished && res.result) {
            setElapsed(res.result.durationMs);
            setResult(res.result);
            setPhase('done');
            setData((prev) => ({ ...prev, stats: res.result.stats }));
            setUser(res.result.user);
            toast(`Jeu de mémoire terminé : +${res.result.pointsAwarded} pts et +${res.result.xpAwarded} XP !`, 'success');
          }
        }, 380);
        timeoutsRef.current.push(t);
      } else {
        setLocked(true);
        const t = window.setTimeout(() => {
          if (genRef.current !== gen) return;
          flippedRef.current = [];
          setFlipped([]);
          setLocked(false);
        }, 760);
        timeoutsRef.current.push(t);
      }
    } catch (err) {
      if (genRef.current !== gen) return;
      busyRef.current = false;
      setLocked(false);
      toast(err.message, 'error');
      if (/introuvable|terminée/i.test(err.message)) newGame();
    }
  };

  const matchedPairs = matched.size / 2;
  const totalPairs = cards.length ? cards.length / 2 : 6;

  return (
    <GameLayout slug="memory" data={data} loading={loading} error={error}>
      <div className="arena-card glass memory-arena">
        <div className="arena-head">
          <span className="eyebrow"><Brain size={14} /> Retrouve les 6 paires</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={newGame} disabled={phase === 'loading'}>
            <RefreshCw size={15} /> Nouvelle partie
          </button>
        </div>

        <div className="memory-hud">
          <div><small>Coups</small><strong>{moves}</strong></div>
          <div><small>Temps</small><strong><Clock size={15} /> {fmtTime(elapsed)}</strong></div>
          <div><small>Paires</small><strong>{matchedPairs}/{totalPairs}</strong></div>
          <div><small>Récompense max.</small><strong><RewardPills points={data?.game?.rewardPoints || 0} xp={data?.game?.rewardXp || 0} size="sm" /></strong></div>
        </div>

        {phase === 'done' && result && (
          <div className="memory-result">
            <div className="memory-result-title"><CheckCircle2 size={22} /> <span>Bravo, toutes les paires sont retrouvées !</span></div>
            <div className="memory-result-stats">
              <span><strong>{result.moves}</strong> coups</span>
              <span><strong>{fmtTime(result.durationMs)}</strong></span>
              <span><strong>{result.score}</strong> pts de score</span>
            </div>
            <RewardPills points={result.pointsAwarded} xp={result.xpAwarded} />
            {result.capped && <span className="cap-warning">Plafond quotidien atteint : aucune récompense sur cette partie.</span>}
            <button type="button" className="btn btn-secondary" onClick={newGame}><RefreshCw size={15} /> Rejouer</button>
          </div>
        )}

        {phase === 'error' && (
          <div className="memory-result">
            <strong>Impossible de lancer la partie.</strong>
            <p>{startError}</p>
            <button type="button" className="btn btn-primary" onClick={newGame}><RefreshCw size={16} /> Réessayer</button>
          </div>
        )}

        {phase === 'loading' && (
          <div className="memory-hint"><LoaderCircle size={15} className="spin" /> Préparation de la grille…</div>
        )}

        {phase === 'idle' && (
          <div className="memory-hint"><Sparkles size={15} /> Clique sur une première carte pour lancer le chronomètre.</div>
        )}

        {cards.length > 0 && (
          <div className={`memory-grid ${locked ? 'locked' : ''}`}>
            {cards.map((card) => {
              const isUp = matched.has(card.index) || flipped.includes(card.index);
              const isMatched = matched.has(card.index);
              const icon = revealed[card.index];
              return (
                <button
                  type="button"
                  key={card.index}
                  className={`memory-card ${isUp ? 'flipped' : ''} ${isMatched ? 'matched' : ''}`}
                  onClick={() => flip(card)}
                  disabled={phase === 'done' || phase === 'loading' || phase === 'error'}
                  aria-label={isUp && icon ? `Carte ${icon}` : 'Carte cachée'}
                >
                  <span className="memory-inner">
                    <span className="memory-face memory-front"><Brain size={24} /></span>
                    <span className="memory-face memory-back">{isUp ? icon : ''}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <p className="arena-tip">Moins de coups et un temps rapide augmentent la récompense. La grille, les coups et la durée sont contrôlés par le serveur. Les cartes restent visibles une fois associées.</p>
      </div>
    </GameLayout>
  );
}
