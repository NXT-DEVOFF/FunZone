import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, Clock, Disc3, Headphones, HelpCircle, LoaderCircle,
  Music2, Pause, Play, RotateCcw, Sparkles, Timer, Trophy, Volume2, X, Zap,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { formatNumber } from '../utils.js';
import { PageHeader, Spinner, XPBar } from '../components/UI.jsx';

const LETTERS = ['A', 'B', 'C', 'D'];
const WAVE_BARS = Array.from({ length: 24 }, (_, i) => 22 + Math.round(Math.abs(Math.sin(i * 1.7)) * 58));

export default function BlindTest() {
  const { setUser, user } = useAuth();
  const { toast } = useToast();

  const [meta, setMeta] = useState(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [phase, setPhase] = useState('intro'); // intro | playing | feedback | result
  const [starting, setStarting] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [question, setQuestion] = useState(null);
  const [qNumber, setQNumber] = useState(0);
  const [total, setTotal] = useState(4);
  const [timeLeftMs, setTimeLeftMs] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [resultData, setResultData] = useState(null);
  const [runningScore, setRunningScore] = useState(0);
  const [runningCorrect, setRunningCorrect] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [chosen, setChosen] = useState(null);

  const [playing, setPlaying] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);

  const audioRef = useRef(null);
  const answeringRef = useRef(false);
  const submitRef = useRef(null);

  const loadMeta = useCallback(async () => {
    try {
      const res = await api('/blindtest/tracks');
      setMeta(res);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setMetaLoading(false);
    }
  }, [toast]);

  useEffect(() => { loadMeta(); }, [loadMeta]);

  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      try { audio.pause(); } catch { /* ignore */ }
    }
    setPlaying(false);
  }, []);

  useEffect(() => () => stopAudio(), [stopAudio]);

  const startGame = async () => {
    setStarting(true);
    stopAudio();
    try {
      const res = await api('/blindtest/start', { method: 'POST' });
      answeringRef.current = false;
      setSessionId(res.sessionId);
      setQuestion(res.question);
      setTotal(res.total);
      setQNumber(1);
      setFeedback(null);
      setResultData(null);
      setRunningScore(0);
      setRunningCorrect(0);
      setChosen(null);
      setSubmitting(false);
      setAudioProgress(0);
      setPhase('playing');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setStarting(false);
    }
  };

  const submitAnswer = useCallback(async (answer) => {
    if (answeringRef.current || !sessionId) return;
    answeringRef.current = true;
    stopAudio();
    setSubmitting(true);
    setChosen(answer);
    try {
      const res = await api('/blindtest/answer', { method: 'POST', body: { sessionId, answer: answer || '' } });
      setRunningScore((s) => s + (res.pointsEarned || 0));
      setRunningCorrect((c) => c + (res.correct ? 1 : 0));
      setSubmitting(false);
      if (res.finished) {
        setResultData(res.result);
        setUser(res.user);
        setPhase('result');
        setQuestion(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setFeedback(res);
        setPhase('feedback');
      }
    } catch (err) {
      answeringRef.current = false;
      setSubmitting(false);
      setChosen(null);
      toast(err.message, 'error');
    }
  }, [sessionId, setUser, stopAudio, toast]);

  submitRef.current = submitAnswer;

  // Chronomètre de la question
  useEffect(() => {
    if (phase !== 'playing' || !question) return undefined;
    const limit = question.timeLimitMs || 20000;
    const startedAt = Date.now();
    setTimeLeftMs(limit);
    const timer = window.setInterval(() => {
      const left = Math.max(0, limit - (Date.now() - startedAt));
      setTimeLeftMs(left);
      if (left <= 0) {
        window.clearInterval(timer);
        submitRef.current?.('');
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [phase, question]);

  const nextQuestion = () => {
    if (!feedback?.nextQuestion) return;
    setQuestion(feedback.nextQuestion);
    setQNumber((n) => n + 1);
    setFeedback(null);
    setChosen(null);
    setAudioProgress(0);
    setPlaying(false);
    setTimeLeftMs(feedback.nextQuestion.timeLimitMs || 20000);
    answeringRef.current = false;
    setPhase('playing');
  };

  const toggleAudio = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      try {
        await audio.play();
        setPlaying(true);
      } catch {
        toast('Impossible de lire l’extrait. Vérifie le volume ou recharge la page.', 'error');
      }
    } else {
      audio.pause();
      setPlaying(false);
    }
  };

  const quitGame = () => {
    if (phase === 'playing' || phase === 'feedback') {
      if (!window.confirm('Quitter le Blind Test en cours ? La partie ne sera pas enregistrée.')) return;
    }
    stopAudio();
    answeringRef.current = false;
    setPhase('intro');
    setQuestion(null);
    setFeedback(null);
    setSessionId(null);
    setResultData(null);
  };

  const secondsLeft = Math.ceil(timeLeftMs / 1000);
  const urgent = secondsLeft <= 5;
  const ratioLeft = question ? Math.max(0, Math.min(1, timeLeftMs / (question.timeLimitMs || 20000))) : 1;

  /* ---------------------------------- Résultat ---------------------------------- */
  if (phase === 'result' && resultData) {
    const pct = resultData.accuracy;
    return (
      <div className="blind-page">
        <PageHeader
          eyebrow="Module 05 · Blind Test"
          title={<>Blind Test <span className="grad-text">terminé</span></>}
          description="Voici ton score, tes gains et le détail de chaque extrait."
          actions={<button type="button" className="btn btn-secondary" onClick={quitGame}><ArrowLeft size={16} /> Retour</button>}
        />
        <section className="result-hero glass blind-result-hero">
          <div className="result-glow" />
          <div className="result-score-ring" style={{ '--pct': `${pct * 3.6}deg` }}>
            <div className="result-score-inner">
              <strong>{formatNumber(resultData.score)}</strong>
              <small>points</small>
            </div>
          </div>
          <div className="result-main">
            <span className="eyebrow">Résultat du Blind Test</span>
            <h2>{pct >= 75 ? 'Oreille absolue !' : pct >= 50 ? 'Belle oreille !' : 'Il faut entraîner cette oreille…'}</h2>
            <p>
              Tu as reconnu <strong>{resultData.correctCount} extrait{resultData.correctCount > 1 ? 's' : ''} sur {resultData.total}</strong>.
              Les points dépendent de la rapidité de tes réponses.
            </p>
            <div className="result-gains">
              <div className="gain-box points"><Sparkles size={18} /><div><small>Points gagnés</small><strong>+{formatNumber(resultData.pointsAwarded)}</strong></div></div>
              <div className="gain-box xp"><Zap size={18} /><div><small>XP gagnée</small><strong>+{formatNumber(resultData.xpAwarded)}</strong></div></div>
              <div className="gain-box neutral"><Music2 size={18} /><div><small>Extraits reconnus</small><strong>{resultData.correctCount}/{resultData.total}</strong></div></div>
            </div>
            {resultData.capped && (
              <div className="cap-warning">Limite quotidienne de {resultData.dailyLimit} parties récompensées atteinte : cette partie est enregistrée en mode entraînement, sans points ni XP.</div>
            )}
            {user && <div className="result-xp"><XPBar user={user} /></div>}
          </div>
          <div className="result-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={startGame} disabled={starting}>
              {starting ? <LoaderCircle size={18} className="spin" /> : <RotateCcw size={18} />} Rejouer
            </button>
            <Link to="/classement" className="btn btn-secondary btn-lg"><Trophy size={17} /> Classement</Link>
            <button type="button" className="btn btn-ghost" onClick={quitGame}>Retour</button>
          </div>
        </section>

        <section className="panel review-panel">
          <div className="panel-head">
            <div>
              <h2><Headphones size={19} /> Détail des extraits</h2>
              <p>Extraits originaux FunZone, libres de droits.</p>
            </div>
          </div>
          <div className="blind-review-grid">
            {resultData.answers.map((a, i) => (
              <article key={`${a.trackId}-${i}`} className={`blind-review-item ${a.correct ? 'ok' : 'ko'}`}>
                <div className="blind-review-head">
                  <span className={`review-status ${a.correct ? 'ok' : 'ko'}`}>{a.correct ? <Check size={16} /> : <X size={16} />}</span>
                  <div><small>Extrait {i + 1}</small><strong>{a.correctTitle}</strong></div>
                  <span className="blind-review-points">{a.correct ? `+${a.points} pts` : '+0 pt'}</span>
                </div>
                <div className="blind-review-lines">
                  <span>Ta réponse : <strong>{a.selected || 'Aucune réponse'}</strong></span>
                  <span>Temps de réponse : <strong>{(a.responseMs / 1000).toFixed(1)} s</strong></span>
                  {a.correct && <span>Bonus de rapidité : <strong>+{a.speedBonus} pts</strong></span>}
                  {a.timedOut && <span className="timed-out">Temps écoulé</span>}
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    );
  }

  /* ----------------------------------- En jeu ----------------------------------- */
  if ((phase === 'playing' || phase === 'feedback') && question) {
    return (
      <div className="blind-page">
        <div className="blind-topbar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={quitGame}><ArrowLeft size={16} /> Quitter</button>
          <div className="blind-topbar-title">
            <span className="eyebrow">Blind Test en cours</span>
            <strong>Extrait {qNumber} sur {total}</strong>
          </div>
          <div className="blind-running">
            <span><Music2 size={15} /> {runningCorrect} trouvé{runningCorrect > 1 ? 's' : ''}</span>
            <span><Sparkles size={15} /> {formatNumber(runningScore)} pts</span>
          </div>
        </div>

        <div className="blind-progress-row">
          <div className="quiz-dots">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={`quiz-dot ${i < qNumber - 1 ? 'done' : ''} ${i === qNumber - 1 ? 'current' : ''}`} />
            ))}
          </div>
          <span className="blind-progress-text">Réponds avant la fin du chrono : plus tu es rapide, plus tu marques de points.</span>
        </div>

        <audio
          ref={audioRef}
          src={question.audioUrl}
          preload="auto"
          onTimeUpdate={(e) => {
            const a = e.currentTarget;
            if (a.duration > 0) setAudioProgress((a.currentTime / a.duration) * 100);
          }}
          onEnded={() => setPlaying(false)}
          onPause={() => setPlaying(false)}
        />

        <section className="blind-player glass">
          <div className="blind-player-left">
            <div className="blind-timer" title="Temps restant">
              <svg width="74" height="74" viewBox="0 0 74 74">
                <circle cx="37" cy="37" r="30" className="timer-track" />
                <circle
                  cx="37" cy="37" r="30"
                  className={`timer-ring ${urgent ? 'urgent' : ''}`}
                  strokeDasharray={2 * Math.PI * 30}
                  strokeDashoffset={2 * Math.PI * 30 * (1 - ratioLeft)}
                />
              </svg>
              <span className={urgent ? 'urgent' : ''}>{secondsLeft}</span>
            </div>
            <div>
              <span className="eyebrow"><Timer size={13} /> Chronomètre</span>
              <h2>Écoute l’extrait</h2>
              <p>20 secondes pour reconnaître le titre. Tu peux réécouter l’extrait autant que tu veux avant de répondre.</p>
            </div>
          </div>

          <div className="blind-audio">
            <button type="button" className="blind-play-btn" onClick={toggleAudio} aria-label={playing ? 'Mettre en pause' : 'Lire l’extrait'} disabled={phase !== 'playing' || submitting}>
              {playing ? <Pause size={28} /> : <Play size={28} />}
            </button>
            <div className={`blind-vinyl ${playing ? 'spinning' : ''}`}>
              <Disc3 size={46} />
            </div>
            <div className="blind-wave-wrap">
              <div className="blind-wave">
                {WAVE_BARS.map((h, i) => (
                  <span
                    key={i}
                    className={playing ? 'dancing' : ''}
                    style={{ height: `${h}%`, animationDelay: `${(i % 8) * 0.08}s`, animationDuration: `${0.7 + (i % 5) * 0.12}s` }}
                  />
                ))}
              </div>
              <div className="blind-audio-bar"><div style={{ width: `${audioProgress}%` }} /></div>
              <div className="blind-audio-meta">
                <span><Volume2 size={13} /> {playing ? 'Lecture en cours…' : 'Clique sur play pour écouter'}</span>
                <span>Extrait original FunZone</span>
              </div>
            </div>
          </div>
        </section>

        <section className="blind-question glass">
          <div className="blind-question-head">
            <h3><HelpCircle size={19} /> Quel est le titre de cet extrait ?</h3>
            <span className="blind-question-hint">+100 pts par bonne réponse · bonus rapidité jusqu’à +100 pts</span>
          </div>

          {phase === 'feedback' && feedback ? (
            <div className={`blind-feedback ${feedback.correct ? 'ok' : 'ko'}`}>
              <div className="blind-feedback-main">
                <span className={`blind-feedback-ico ${feedback.correct ? 'ok' : 'ko'}`}>
                  {feedback.correct ? <CheckCircle2 size={32} /> : <X size={32} />}
                </span>
                <div>
                  <h3>{feedback.correct ? 'Bonne réponse !' : feedback.selected ? 'Raté !' : 'Temps écoulé !'}</h3>
                  <p>
                    {feedback.correct
                      ? <>Tu as reconnu <strong>{feedback.correctAnswer}</strong> en {(feedback.responseMs / 1000).toFixed(1)} s.</>
                      : <>La bonne réponse était <strong>{feedback.correctAnswer}</strong>{feedback.selected ? <> — tu avais répondu « {feedback.selected} ».</> : '.'}</>}
                  </p>
                  {feedback.correct && (
                    <div className="blind-breakdown">
                      <span>Base <strong>+100 pts</strong></span>
                      <span>Bonus rapidité <strong>+{feedback.speedBonus} pts</strong></span>
                      <span>XP <strong>+{feedback.xpEarned}</strong></span>
                    </div>
                  )}
                </div>
              </div>
              <button type="button" className="btn btn-primary btn-lg" onClick={nextQuestion}>
                {qNumber >= total ? 'Voir mon résultat' : 'Extrait suivant'} <ArrowRight size={18} />
              </button>
            </div>
          ) : (
            <>
              <div className="blind-choices">
                {question.choices.map((choice, idx) => (
                  <button
                    type="button"
                    key={choice}
                    className={`blind-choice ${chosen === choice ? 'selected' : ''}`}
                    onClick={() => submitAnswer(choice)}
                    disabled={submitting}
                  >
                    <span className="opt-letter">{LETTERS[idx]}</span>
                    <span>{choice}</span>
                    <span className="opt-check">{submitting && chosen === choice ? <LoaderCircle size={18} className="spin" /> : <ArrowRight size={17} />}</span>
                  </button>
                ))}
              </div>
              {submitting && <div className="blind-submitting"><LoaderCircle size={16} className="spin" /> Vérification de ta réponse…</div>}
            </>
          )}
        </section>
      </div>
    );
  }

  /* ----------------------------------- Intro ----------------------------------- */
  return (
    <div className="blind-page">
      <PageHeader
        eyebrow="Module 05 · Blind Test"
        title={<>Reconnais l’extrait. <span className="grad-text">Bats le chrono.</span></>}
        description="Un Blind Test musical 100 % original : écoute l’extrait, trouve le titre et marque un maximum de points grâce à ta rapidité."
        actions={<Link to="/classement" className="btn btn-secondary"><Trophy size={16} /> Classement</Link>}
      />

      {metaLoading ? (
        <div className="page-loading"><Spinner label="Accordage des enceintes…" /></div>
      ) : (
        <div className="blind-intro-grid">
          <section className="blind-intro-card glass">
            <div className="blind-intro-glow" />
            <div className="blind-intro-vinyl">
              <div className="blind-vinyl big spinning"><Disc3 size={64} /></div>
              <div className="blind-intro-notes"><span>♪</span><span>♫</span><span>♩</span></div>
            </div>
            <span className="eyebrow"><Headphones size={14} /> Prêt à écouter ?</span>
            <h2>Le Blind Test <span className="grad-text">FunZone</span></h2>
            <p>{meta?.rounds || 4} extraits tirés au sort parmi {meta?.trackCount || 0} créations originales. Chaque extrait dure quelques secondes… mais le chronomètre, lui, ne s’arrête pas.</p>
            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={startGame} disabled={starting || (meta?.trackCount || 0) < 4}>
              {starting ? <><LoaderCircle size={19} className="spin" /> Préparation de la partie…</> : <><Play size={19} /> Lancer le Blind Test</>}
            </button>
            {(meta?.trackCount || 0) < 4 && (
              <p className="cap-warning">Il faut au moins 4 extraits actifs. Un administrateur peut en ajouter dans le panneau admin.</p>
            )}
            <p className="blind-attribution"><Music2 size={13} /> {meta?.attribution || 'Extraits originaux FunZone, libres de droits.'}</p>
          </section>

          <div className="blind-rules-col">
            <div className="panel">
              <div className="panel-head compact"><div><h2><HelpCircle size={19} /> Comment ça marche ?</h2></div></div>
              <div className="blind-rules-list">
                <div className="blind-rule">
                  <span className="blind-rule-num">1</span>
                  <div><strong>Écoute l’extrait</strong><p>Lance la lecture autant de fois que nécessaire. Le titre n’est jamais affiché avant ta réponse.</p></div>
                </div>
                <div className="blind-rule">
                  <span className="blind-rule-num">2</span>
                  <div><strong>Choisis le bon titre</strong><p>Quatre propositions, une seule bonne réponse. Tu peux répondre dès que tu es sûr.</p></div>
                </div>
                <div className="blind-rule">
                  <span className="blind-rule-num">3</span>
                  <div><strong>Sois rapide !</strong><p>100 points par bonne réponse + un bonus de rapidité jusqu’à +100 points selon le temps restant.</p></div>
                </div>
              </div>
            </div>
            <div className="panel blind-scoring">
              <h2><Sparkles size={19} /> Barème des points</h2>
              <div className="blind-score-rows">
                <div><span><Clock size={15} /> Réponse en moins de 5 s</span><strong>+175 à +200 pts</strong></div>
                <div><span><Clock size={15} /> Réponse en moins de 10 s</span><strong>+150 à +175 pts</strong></div>
                <div><span><Clock size={15} /> Réponse en moins de 15 s</span><strong>+125 à +150 pts</strong></div>
                <div><span><Clock size={15} /> Avant la fin des 20 s</span><strong>+100 à +125 pts</strong></div>
                <div><span><Zap size={15} /> XP bonus</span><strong>40 à 80 XP par extrait</strong></div>
              </div>
              <p className="muted small">Le temps est mesuré côté serveur, de l’envoi de l’extrait à la réception de ta réponse.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
