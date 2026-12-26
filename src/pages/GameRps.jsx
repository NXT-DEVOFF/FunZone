import { useState } from 'react';
import { LoaderCircle, RotateCcw, Swords } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { RewardPills } from '../components/UI.jsx';
import GameLayout, { useMiniGame } from './minigames/shared.jsx';

const CHOICES = [
  { key: 'rock', emoji: '✊', label: 'Pierre', beats: 'scissors' },
  { key: 'paper', emoji: '✋', label: 'Feuille', beats: 'rock' },
  { key: 'scissors', emoji: '✌️', label: 'Ciseaux', beats: 'paper' },
];
const LABEL = Object.fromEntries(CHOICES.map((c) => [c.key, c]));
const RESULT_TEXT = { win: 'Victoire !', draw: 'Match nul', lose: 'Défaite…' };

export default function GameRps() {
  const { setUser } = useAuth();
  const { toast } = useToast();
  const { data, setData, loading, error } = useMiniGame('rps');
  const [busy, setBusy] = useState(null);
  const [round, setRound] = useState(null);
  const [score, setScore] = useState({ wins: 0, draws: 0, losses: 0 });
  const [history, setHistory] = useState([]);

  const play = async (choice) => {
    if (busy) return;
    setBusy(choice);
    try {
      const res = await api('/minigames/rps/play', { method: 'POST', body: { choice } });
      setRound(res);
      setScore((s) => ({
        wins: s.wins + (res.result === 'win' ? 1 : 0),
        draws: s.draws + (res.result === 'draw' ? 1 : 0),
        losses: s.losses + (res.result === 'lose' ? 1 : 0),
      }));
      setHistory((h) => [{ id: Date.now(), player: choice, bot: res.botChoice, result: res.result }, ...h].slice(0, 6));
      setData((prev) => ({ ...prev, stats: res.stats }));
      setUser(res.user);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <GameLayout slug="rps" data={data} loading={loading} error={error}>
      <div className="arena-card glass">
        <div className="arena-head">
          <span className="eyebrow"><Swords size={14} /> Duel contre l’IA</span>
          <div className="local-score">
            <span className="win">V {score.wins}</span>
            <span className="draw">N {score.draws}</span>
            <span className="lose">D {score.losses}</span>
          </div>
        </div>

        <div className={`rps-arena ${round ? `res-${round.result}` : ''}`}>
          <div className="rps-side">
            <span className="rps-who">Toi</span>
            <div className={`rps-hand player ${busy ? 'shaking' : ''}`}>
              {round ? LABEL[round.playerChoice].emoji : '❔'}
            </div>
            <strong>{round ? LABEL[round.playerChoice].label : 'À toi de jouer'}</strong>
          </div>
          <div className="rps-vs">
            <span>VS</span>
            {round && <div className={`rps-result-badge ${round.result}`}>{RESULT_TEXT[round.result]}</div>}
          </div>
          <div className="rps-side">
            <span className="rps-who">IA FunZone</span>
            <div className={`rps-hand bot ${busy ? 'shaking' : ''}`}>
              {round ? LABEL[round.botChoice].emoji : '🤖'}
            </div>
            <strong>{round ? LABEL[round.botChoice].label : 'Elle attend ton choix'}</strong>
          </div>
        </div>

        {round && (
          <div className="rps-outcome">
            <p>
              {round.result === 'win' && 'Bien joué, tu remportes la manche !'}
              {round.result === 'draw' && 'Égalité parfaite, les esprits se sont alignés.'}
              {round.result === 'lose' && 'L’IA a lu dans tes pensées… Prends ta revanche !'}
            </p>
            <RewardPills points={round.pointsAwarded} xp={round.xpAwarded} />
            {round.capped && <span className="cap-warning">Plafond quotidien atteint : cette manche ne rapporte pas de récompense.</span>}
          </div>
        )}

        <div className="rps-choices">
          {CHOICES.map((c) => (
            <button type="button" key={c.key} className={`rps-choice ${round?.playerChoice === c.key ? 'active' : ''}`} onClick={() => play(c.key)} disabled={Boolean(busy)}>
              <span className="rps-emoji">{c.emoji}</span>
              <span>{c.label}</span>
              {busy === c.key && <LoaderCircle size={16} className="spin" />}
            </button>
          ))}
        </div>
        <p className="arena-tip">Pierre bat ciseaux, ciseaux bat feuille, feuille bat pierre. Une victoire rapporte la récompense complète, un nul la moitié.</p>

        {history.length > 0 && (
          <div className="rps-history">
            <span className="rps-history-title"><RotateCcw size={13} /> Dernières manches</span>
            <div className="rps-history-list">
              {history.map((h) => (
                <span key={h.id} className={`rps-hist-chip ${h.result}`} title={RESULT_TEXT[h.result]}>
                  {LABEL[h.player].emoji} {h.result === 'win' ? '✓' : h.result === 'draw' ? '=' : '✕'} {LABEL[h.bot].emoji}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </GameLayout>
  );
}
