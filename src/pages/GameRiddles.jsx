import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Eye, Lightbulb, LoaderCircle, PartyPopper, RotateCcw, X } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { RewardPills } from '../components/UI.jsx';
import GameLayout, { useMiniGame } from './minigames/shared.jsx';

export default function GameRiddles() {
  const { setUser } = useAuth();
  const { toast } = useToast();
  const { data, setData, loading, error, reload } = useMiniGame('riddles');
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const inputRef = useRef(null);

  const riddles = data?.riddles || [];

  useEffect(() => {
    if (!data?.riddles) return;
    const firstUnsolved = data.riddles.findIndex((r) => !r.solved);
    setIndex(firstUnsolved === -1 ? 0 : firstUnsolved);
    setAnswer('');
    setFeedback(null);
    setShowHint(false);
  }, [data?.game?.id]); // à chaque chargement initial du jeu

  useEffect(() => {
    if (data?.riddles && !data.riddles.some((r) => !r.solved)) setIndex(0);
  }, [data?.riddles]);

  const current = riddles[index];
  const solvedCount = useMemo(() => riddles.filter((r) => r.solved).length, [riddles]);
  const allSolved = riddles.length > 0 && solvedCount === riddles.length;

  const goTo = (i) => {
    setIndex(i);
    setAnswer('');
    setFeedback(null);
    setShowHint(false);
    window.setTimeout(() => inputRef.current?.focus(), 50);
  };

  const nextUnsolved = () => {
    for (let step = 1; step <= riddles.length; step += 1) {
      const candidate = (index + step) % riddles.length;
      if (!riddles[candidate].solved) return candidate;
    }
    return -1;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!current || busy || !answer.trim()) return;
    setBusy(true);
    try {
      const res = await api('/minigames/riddles/answer', { method: 'POST', body: { riddleId: current.id, answer: answer.trim() } });
      if (res.correct) {
        setFeedback({ type: 'ok', message: res.message, alreadySolved: res.alreadySolved, points: res.pointsAwarded || 0, xp: res.xpAwarded || 0 });
        setData((prev) => ({
          ...prev,
          stats: res.stats,
          riddles: prev.riddles.map((r) => (r.id === current.id ? { ...r, solved: true } : r)),
        }));
        if (res.user) setUser(res.user);
        if (res.pointsAwarded || res.xpAwarded) {
          toast(`Devinette résolue : +${res.pointsAwarded} pts et +${res.xpAwarded} XP !`, 'success');
        }
      } else {
        setFeedback({ type: 'ko', message: res.message });
        setData((prev) => ({ ...prev, stats: res.stats }));
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const afterSolve = () => {
    const next = nextUnsolved();
    if (next === -1) {
      setFeedback(null);
      setAnswer('');
      setShowHint(false);
    } else {
      goTo(next);
    }
  };

  return (
    <GameLayout slug="riddles" data={data} loading={loading} error={error}>
      <div className="arena-card glass riddle-arena">
        <div className="arena-head">
          <span className="eyebrow"><Lightbulb size={14} /> Enigmes express</span>
          <span className="riddle-progress">{solvedCount} / {riddles.length} résolues</span>
        </div>

        {riddles.length === 0 ? (
          <div className="empty-inline">Aucune devinette active pour le moment. Reviens bientôt !</div>
        ) : allSolved && !feedback ? (
          <div className="riddle-complete">
            <div className="riddle-complete-ico"><PartyPopper size={38} /></div>
            <h2>Toutes les devinettes sont résolues !</h2>
            <p>Tu as fait tourner ton cerveau à plein régime. De nouvelles énigmes arriveront bientôt.</p>
            <div className="riddle-complete-actions">
              <button type="button" className="btn btn-secondary" onClick={() => goTo(0)}><RotateCcw size={16} /> Revoir les devinettes</button>
            </div>
          </div>
        ) : current ? (
          <>
            {allSolved && feedback && (
              <div className="riddle-all-done"><CheckCircle2 size={16} /> Toutes les devinettes sont résolues. Tu peux les revoir ci-dessous.</div>
            )}

            <div className="riddle-dots">
              {riddles.map((r, i) => (
                <button
                  type="button"
                  key={r.id}
                  className={`riddle-dot ${i === index ? 'current' : ''} ${r.solved ? 'solved' : ''}`}
                  onClick={() => goTo(i)}
                  aria-label={`Devinette ${i + 1}${r.solved ? ' (résolue)' : ''}`}
                >
                  {r.solved ? <Check size={13} /> : i + 1}
                </button>
              ))}
            </div>

            <div className="riddle-card">
              <div className="riddle-number">Devinette {index + 1} / {riddles.length}</div>
              <blockquote className="riddle-question">{current.question}</blockquote>

              {current.solved && !feedback ? (
                <div className="riddle-solved-note">
                  <span><CheckCircle2 size={17} /> Tu as déjà résolu cette devinette.</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={afterSolve}>Devinette suivante <ArrowRight size={15} /></button>
                </div>
              ) : feedback?.type === 'ok' ? (
                <div className="riddle-feedback ok">
                  <div className="riddle-feedback-head"><CheckCircle2 size={20} /><strong>{feedback.alreadySolved ? 'Bonne réponse !' : 'Bien joué !'}</strong></div>
                  <p>{feedback.message}</p>
                  {feedback.alreadySolved && <p className="riddle-answer">Réponse : <strong>{feedback.canonicalAnswer}</strong></p>}
                  <div className="riddle-feedback-actions">
                    {(feedback.points > 0 || feedback.xp > 0) && <RewardPills points={feedback.points} xp={feedback.xp} />}
                    <button type="button" className="btn btn-primary" onClick={afterSolve}>
                      {nextUnsolved() === -1 ? 'Terminer' : 'Devinette suivante'} <ArrowRight size={16} />
                    </button>
                  </div>
                </div>
              ) : (
                <form className="riddle-form" onSubmit={submit}>
                  <label className="field">
                    <span>Ta réponse</span>
                    <div className="riddle-input-row">
                      <input
                        ref={inputRef}
                        type="text"
                        value={answer}
                        onChange={(e) => { setAnswer(e.target.value); if (feedback?.type === 'ko') setFeedback(null); }}
                        placeholder="Écris ta réponse ici…"
                        maxLength={120}
                        autoComplete="off"
                      />
                      <button type="submit" className="btn btn-primary" disabled={busy || !answer.trim()}>
                        {busy ? <LoaderCircle size={17} className="spin" /> : 'Valider'}
                      </button>
                    </div>
                  </label>
                  {feedback?.type === 'ko' && (
                    <div className="riddle-wrong"><X size={16} /> {feedback.message}</div>
                  )}
                  <div className="riddle-help-row">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowHint((s) => !s)}>
                      <Eye size={15} /> {showHint ? 'Masquer l’indice' : 'Besoin d’un indice ?'}
                    </button>
                    {showHint && <span className="riddle-hint"><Lightbulb size={14} /> {current.hint}</span>}
                  </div>
                </form>
              )}
            </div>
          </>
        ) : (
          <div className="empty-inline">Chargement des devinettes…</div>
        )}
      </div>
    </GameLayout>
  );
}
