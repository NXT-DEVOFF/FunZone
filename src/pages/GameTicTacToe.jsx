import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, LoaderCircle, RefreshCw, Swords, UserRound } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { RewardPills } from '../components/UI.jsx';
import GameLayout, { useMiniGame } from './minigames/shared.jsx';

const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

function getWinningLine(board) {
  for (const line of LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return line;
  }
  return [];
}

export default function GameTicTacToe() {
  const { setUser } = useAuth();
  const { toast } = useToast();
  const { data, setData, loading, error } = useMiniGame('tictactoe');

  const [gameId, setGameId] = useState(null);
  const [board, setBoard] = useState(Array(9).fill(null));
  const [status, setStatus] = useState('idle'); // idle | starting | playing | thinking | won | draw | lost
  const [highlights, setHighlights] = useState({ player: null, bot: null, line: [] });
  const [result, setResult] = useState(null);
  const [starting, setStarting] = useState(false);
  const startedOnce = useRef(false);

  const startGame = useCallback(async () => {
    setStarting(true);
    setResult(null);
    setHighlights({ player: null, bot: null, line: [] });
    try {
      const res = await api('/minigames/tictactoe/start', { method: 'POST' });
      setGameId(res.gameId);
      setBoard(res.board);
      setStatus('playing');
    } catch (err) {
      toast(err.message, 'error');
      setStatus('idle');
    } finally {
      setStarting(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!loading && data?.game && !startedOnce.current) {
      startedOnce.current = true;
      startGame();
    }
  }, [loading, data, startGame]);

  const move = async (cell) => {
    if (status !== 'playing' || !gameId || board[cell]) return;
    const optimistic = [...board];
    optimistic[cell] = 'X';
    setBoard(optimistic);
    setHighlights({ player: cell, bot: null, line: [] });
    setStatus('thinking');
    try {
      const res = await api('/minigames/tictactoe/move', { method: 'POST', body: { gameId, cell } });
      setBoard(res.board);
      setHighlights({ player: cell, bot: res.botCell ?? null, line: res.winningLine || getWinningLine(res.board) });
      if (res.status === 'playing') {
        setStatus('playing');
      } else {
        setStatus(res.status);
        setResult(res);
        setData((prev) => ({ ...prev, stats: res.stats }));
        setUser(res.user);
      }
    } catch (err) {
      toast(err.message, 'error');
      setBoard(board);
      setStatus('playing');
      if (err.status === 409) startGame();
    }
  };

  const finished = ['won', 'draw', 'lost'].includes(status);
  const bannerText = status === 'playing'
    ? 'À toi de jouer — tu es les X'
    : status === 'thinking'
      ? 'L’IA réfléchit…'
      : status === 'won'
        ? 'Victoire ! Tu as battu l’IA.'
        : status === 'draw'
          ? 'Match nul, bien joué !'
          : status === 'lost'
            ? 'L’IA remporte cette manche.'
            : 'Prépare-toi…';

  return (
    <GameLayout slug="tictactoe" data={data} loading={loading} error={error}>
      <div className="arena-card glass ttt-arena">
        <div className="arena-head">
          <span className="eyebrow"><Swords size={14} /> Morpion contre l’IA</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={startGame} disabled={starting || status === 'thinking'}>
            {starting ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />} Nouvelle partie
          </button>
        </div>

        <div className="ttt-players">
          <div className={`ttt-player x ${status === 'playing' ? 'active' : ''}`}>
            <span className="ttt-mark">X</span>
            <div><strong>Toi</strong><small>Joueur · commence toujours</small></div>
          </div>
          <div className="ttt-vs">VS</div>
          <div className={`ttt-player o ${status === 'thinking' ? 'active' : ''}`}>
            <span className="ttt-mark">O</span>
            <div><strong>IA FunZone</strong><small><Bot size={12} /> Réfléchit vite</small></div>
          </div>
        </div>

        <div className={`ttt-status status-${status}`}>
          {status === 'thinking' && <LoaderCircle size={16} className="spin" />}
          {status === 'won' && <UserRound size={16} />}
          {status === 'lost' && <Bot size={16} />}
          {bannerText}
        </div>

        <div className="ttt-board" role="grid" aria-label="Grille de morpion">
          {board.map((cell, i) => (
            <button
              type="button"
              key={i}
              role="gridcell"
              className={`ttt-cell ${cell ? `mark-${cell.toLowerCase()}` : ''} ${highlights.bot === i ? 'bot-cell' : ''} ${highlights.player === i ? 'player-cell' : ''} ${highlights.line.includes(i) ? 'winning' : ''}`}
              onClick={() => move(i)}
              disabled={Boolean(cell) || status !== 'playing'}
              aria-label={`Case ${i + 1}${cell ? ` : ${cell}` : ' : vide'}`}
            >
              {cell === 'X' && <span className="ttt-x">X</span>}
              {cell === 'O' && <span className="ttt-o">O</span>}
            </button>
          ))}
        </div>

        {finished && result && (
          <div className={`ttt-result ${status}`}>
            <strong>{bannerText}</strong>
            <RewardPills points={result.pointsAwarded} xp={result.xpAwarded} />
            {result.capped && <span className="cap-warning">Plafond quotidien atteint : aucune récompense sur cette partie.</span>}
            <button type="button" className="btn btn-primary" onClick={startGame} disabled={starting}>
              {starting ? <LoaderCircle size={16} className="spin" /> : <RotateCcwIcon />} Rejouer
            </button>
          </div>
        )}
        <p className="arena-tip">Aligne trois X horizontalement, verticalement ou en diagonale. L’IA est coriace, mais elle laisse parfois passer une ouverture.</p>
      </div>
    </GameLayout>
  );
}

function RotateCcwIcon() {
  return <RefreshCw size={16} />;
}
