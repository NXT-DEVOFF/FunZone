import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Brain, Check, CheckCircle2, ChevronRight, Clock, LoaderCircle, Play, RotateCcw, Sparkles, Timer, Trophy, X, Zap,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { difficultyInfo, formatNumber } from '../utils.js';
import DynamicIcon from '../components/Icon.jsx';
import { DifficultyBadge, PageHeader, Spinner, XPBar } from '../components/UI.jsx';

const LETTERS = ['A', 'B', 'C', 'D'];

export default function Quiz() {
  const { user, setUser } = useAuth();
  const { toast } = useToast();
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [starting, setStarting] = useState(null);

  const [active, setActive] = useState(null);
  const [qIndex, setQIndex] = useState(0);
  const [selected, setSelected] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [timeLeftMs, setTimeLeftMs] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [result, setResult] = useState(null);

  const selectedRef = useRef(null);
  const qIndexRef = useRef(0);
  const answersRef = useRef([]);
  const lockedRef = useRef(false);
  const questionStartRef = useRef(0);
  const startedAtRef = useRef(0);
  const submitRef = useRef(null);

  const loadQuizzes = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api('/quizzes');
      setQuizzes(data.quizzes);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { loadQuizzes(); }, [loadQuizzes]);

  const startQuiz = async (quizId) => {
    setStarting(quizId);
    setError('');
    try {
      const data = await api(`/quizzes/${quizId}`);
      setActive(data);
      setResult(null);
      setQIndex(0);
      setSelected(null);
      setAnswers([]);
      qIndexRef.current = 0;
      selectedRef.current = null;
      answersRef.current = [];
      lockedRef.current = false;
      questionStartRef.current = Date.now();
      startedAtRef.current = Date.now();
      setTimeLeftMs(data.quiz.timePerQuestion * 1000);
      setSubmitError('');
      setSubmitting(false);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setStarting(null);
    }
  };

  const backToList = () => {
    if (active && !result && !window.confirm('Quitter le quiz en cours ? Ta progression ne sera pas enregistrée.')) return;
    setActive(null);
    setResult(null);
    setQIndex(0);
    setSelected(null);
    setAnswers([]);
    setSubmitError('');
    setSubmitting(false);
    loadQuizzes(true);
  };

  const finishQuiz = useCallback(async (allAnswers) => {
    if (!active) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await api(`/quizzes/${active.quiz.id}/submit`, {
        method: 'POST',
        body: { answers: allAnswers, durationMs: Math.max(0, Date.now() - startedAtRef.current) },
      });
      setResult(res.result);
      setUser(res.user);
      setSubmitting(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      loadQuizzes(true);
    } catch (err) {
      setSubmitting(false);
      setSubmitError(err.message);
    }
  }, [active, loadQuizzes, setUser]);

  const validate = useCallback(() => {
    if (!active || lockedRef.current || result) return;
    lockedRef.current = true;
    const q = active.questions[qIndexRef.current];
    const entry = {
      questionId: q.id,
      selectedIndex: Number.isInteger(selectedRef.current) ? selectedRef.current : null,
      timeMs: Math.max(0, Date.now() - questionStartRef.current),
    };
    const next = [...answersRef.current, entry];
    answersRef.current = next;
    setAnswers(next);

    if (qIndexRef.current + 1 < active.questions.length) {
      qIndexRef.current += 1;
      setQIndex(qIndexRef.current);
      selectedRef.current = null;
      setSelected(null);
      questionStartRef.current = Date.now();
      setTimeLeftMs(active.quiz.timePerQuestion * 1000);
      lockedRef.current = false;
    } else {
      finishQuiz(next);
    }
  }, [active, finishQuiz, result]);

  submitRef.current = validate;

  // Chronomètre par question
  useEffect(() => {
    if (!active || result) return undefined;
    const limit = active.quiz.timePerQuestion * 1000;
    const tick = () => {
      const left = Math.max(0, limit - (Date.now() - questionStartRef.current));
      setTimeLeftMs(left);
      if (left <= 0) submitRef.current?.();
    };
    tick();
    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, [active, qIndex, result]);

  const choose = (idx) => {
    if (lockedRef.current || submitting || result) return;
    selectedRef.current = idx;
    setSelected(idx);
  };

  const filtered = useMemo(
    () => (filter === 'all' ? quizzes : quizzes.filter((q) => q.difficulty === filter)),
    [quizzes, filter]
  );

  if (loading) return <div className="page-loading"><Spinner label="Chargement des quiz…" /></div>;

  /* ------------------------------- Écran résultats ------------------------------- */
  if (active && result) {
    const pct = result.accuracy;
    const title = pct >= 80 ? 'Impressionnant !' : pct >= 50 ? 'Bien joué !' : 'Continue comme ça !';
    return (
      <div className="quiz-page">
        <PageHeader
          eyebrow="Quiz terminé"
          title={active.quiz.title}
          description="Voici ton résultat et le détail de tes réponses."
          actions={<button type="button" className="btn btn-secondary" onClick={backToList}><ArrowLeft size={16} /> Tous les quiz</button>}
        />

        <section className="result-hero glass">
          <div className="result-glow" />
          <div className="result-score-ring" style={{ '--pct': `${pct * 3.6}deg` }}>
            <div className="result-score-inner">
              <strong>{result.correctCount}<span>/{result.totalCount}</span></strong>
              <small>bonnes réponses</small>
            </div>
          </div>
          <div className="result-main">
            <span className="eyebrow">Résultat</span>
            <h2>{title}</h2>
            <p>Tu as obtenu <strong>{pct} %</strong> de bonnes réponses. {pct === 100 ? 'Sans faute, quelle performance !' : 'Chaque partie t’apporte de l’XP et fait avancer tes défis.'}</p>
            <div className="result-gains">
              <div className="gain-box points"><Sparkles size={18} /><div><small>Points gagnés</small><strong>+{formatNumber(result.pointsAwarded)}</strong></div></div>
              <div className="gain-box xp"><Zap size={18} /><div><small>XP gagnée</small><strong>+{formatNumber(result.xpAwarded)}</strong></div></div>
              <div className="gain-box neutral"><Trophy size={18} /><div><small>Précision</small><strong>{pct} %</strong></div></div>
            </div>
            {result.capped && (
              <div className="cap-warning">Limite quotidienne de {result.dailyLimit} parties récompensées atteinte : cette partie est enregistrée en mode entraînement, sans points ni XP.</div>
            )}
            {user && <div className="result-xp"><XPBar user={user} /></div>}
          </div>
          <div className="result-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => startQuiz(active.quiz.id)} disabled={starting === active.quiz.id}>
              {starting === active.quiz.id ? <LoaderCircle size={18} className="spin" /> : <RotateCcw size={18} />} Rejouer
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={backToList}>Autres quiz <ChevronRight size={17} /></button>
            <Link to="/classement" className="btn btn-ghost">Voir le classement</Link>
          </div>
        </section>

        <section className="panel review-panel">
          <div className="panel-head">
            <div>
              <h2><CheckCircle2 size={19} /> Correction détaillée</h2>
              <p>Retiens les explications pour faire encore mieux la prochaine fois.</p>
            </div>
          </div>
          <div className="review-list">
            {result.details.map((d, i) => {
              const selected = d.selectedIndex;
              return (
                <article className={`review-item ${d.correct ? 'is-correct' : 'is-wrong'}`} key={d.questionId}>
                  <div className="review-head">
                    <span className={`review-status ${d.correct ? 'ok' : 'ko'}`}>{d.correct ? <Check size={16} /> : <X size={16} />}</span>
                    <h3><span>Q{i + 1}.</span> {d.prompt}</h3>
                  </div>
                  <div className="review-options">
                    {d.options.map((opt, idx) => {
                      const isCorrect = idx === d.correctIndex;
                      const isSelected = idx === selected;
                      return (
                        <div key={idx} className={`review-option ${isCorrect ? 'correct' : ''} ${isSelected && !isCorrect ? 'wrong' : ''} ${isSelected ? 'selected' : ''}`}>
                          <span className="opt-letter">{LETTERS[idx]}</span>
                          <span>{opt}</span>
                          {isCorrect && <em><Check size={14} /> Bonne réponse</em>}
                          {isSelected && !isCorrect && <em><X size={14} /> Ta réponse</em>}
                          {isSelected && isCorrect && <em><Check size={14} /> Ta réponse</em>}
                        </div>
                      );
                    })}
                  </div>
                  {selected === null && <div className="review-note">Sans réponse (temps écoulé).</div>}
                  {d.explanation && <div className="review-explanation"><strong>Le savais-tu ?</strong> {d.explanation}</div>}
                </article>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  /* --------------------------------- Écran de jeu --------------------------------- */
  if (active) {
    const quiz = active.quiz;
    const question = active.questions[qIndex];
    const limit = quiz.timePerQuestion * 1000;
    const secondsLeft = Math.ceil(timeLeftMs / 1000);
    const ratioLeft = Math.max(0, Math.min(1, timeLeftMs / limit));
    const urgent = secondsLeft <= 5;
    const R = 26;
    const C = 2 * Math.PI * R;

    return (
      <div className="quiz-page quiz-playing">
        <div className="quiz-topbar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={backToList}><ArrowLeft size={16} /> Quitter</button>
          <div className="quiz-topbar-title">
            <span className="eyebrow">Quiz en cours</span>
            <strong>{quiz.title}</strong>
          </div>
          <div className="quiz-topbar-meta">
            <DifficultyBadge difficulty={quiz.difficulty} />
            <span className="badge badge-neutral"><Clock size={12} /> {quiz.timePerQuestion} s / question</span>
          </div>
        </div>

        <div className="quiz-progress-row">
          <span>Question <strong>{qIndex + 1}</strong> sur {active.questions.length}</span>
          <div className="quiz-dots">
            {active.questions.map((_, i) => (
              <span key={i} className={`quiz-dot ${i < qIndex ? 'done' : ''} ${i === qIndex ? 'current' : ''}`} />
            ))}
          </div>
          <span className="quiz-points-info"><Sparkles size={13} /> +{quiz.pointsPerCorrect} pts · +{quiz.xpPerCorrect} XP / bonne réponse</span>
        </div>

        <section className="quiz-card glass">
          <div className="quiz-timer" title="Temps restant">
            <svg width="68" height="68" viewBox="0 0 68 68">
              <circle cx="34" cy="34" r={R} className="timer-track" />
              <circle
                cx="34" cy="34" r={R}
                className={`timer-ring ${urgent ? 'urgent' : ''}`}
                strokeDasharray={C}
                strokeDashoffset={C * (1 - ratioLeft)}
              />
            </svg>
            <span className={urgent ? 'urgent' : ''}>{secondsLeft}</span>
          </div>

          <div className="quiz-question">
            <span className="quiz-question-label"><Brain size={15} /> Question {qIndex + 1}</span>
            <h2>{question.prompt}</h2>
          </div>

          <div className="quiz-options" role="group" aria-label="Propositions">
            {question.options.map((opt, idx) => (
              <button
                key={idx}
                type="button"
                className={`quiz-option ${selected === idx ? 'selected' : ''}`}
                onClick={() => choose(idx)}
                disabled={submitting}
                aria-pressed={selected === idx}
              >
                <span className="opt-letter">{LETTERS[idx]}</span>
                <span className="opt-text">{opt}</span>
                <span className="opt-check">{selected === idx && <Check size={17} />}</span>
              </button>
            ))}
          </div>

          {submitError && (
            <div className="form-alert quiz-submit-error">
              {submitError}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => finishQuiz(answersRef.current)} disabled={submitting}>
                {submitting ? <LoaderCircle size={15} className="spin" /> : <RotateCcw size={15} />} Réessayer l’envoi
              </button>
            </div>
          )}

          <div className="quiz-actions">
            <button type="button" className="btn btn-ghost" onClick={() => { selectedRef.current = null; setSelected(null); validate(); }} disabled={submitting || selected !== null}>
              Passer
            </button>
            <button type="button" className="btn btn-primary btn-lg" onClick={validate} disabled={selected === null || submitting}>
              {submitting ? <><LoaderCircle size={18} className="spin" /> Calcul du score…</> : qIndex + 1 === active.questions.length ? <>Voir mon résultat <Trophy size={18} /></> : <>Valider la réponse <ArrowRight size={18} /></>}
            </button>
          </div>
          <p className="quiz-tip"><Timer size={13} /> Le chronomètre se déclenche à l’affichage de chaque question. Sans réponse à temps, la question est passée.</p>
        </section>
      </div>
    );
  }

  /* --------------------------------- Liste des quiz --------------------------------- */
  const filters = [
    { key: 'all', label: 'Tous' },
    { key: 'easy', label: 'Facile' },
    { key: 'medium', label: 'Intermédiaire' },
    { key: 'hard', label: 'Difficile' },
  ];

  return (
    <div className="quiz-page">
      <PageHeader
        eyebrow="Module 01 · Quiz"
        title={<>Teste ta <span className="grad-text">culture gaming</span></>}
        description="Choisis ton niveau, réponds avant la fin du chronomètre et empoche points et XP à chaque bonne réponse."
        actions={<Link to="/classement" className="btn btn-secondary"><Trophy size={16} /> Classement</Link>}
      />

      <div className="filter-row">
        {filters.map((f) => (
          <button key={f.key} type="button" className={`filter-pill ${filter === f.key ? 'active' : ''}`} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>

      {error && <div className="form-alert">{error}</div>}

      {filtered.length === 0 ? (
        <div className="panel empty-state">
          <div className="empty-icon"><Brain size={26} /></div>
          <h3>Aucun quiz dans cette catégorie</h3>
          <p>Change de filtre ou reviens plus tard : de nouveaux quiz arrivent régulièrement.</p>
        </div>
      ) : (
        <div className="quiz-grid">
          {filtered.map((q) => {
            const diff = difficultyInfo(q.difficulty);
            return (
              <article className={`quiz-card-list glass diff-border-${diff.className}`} key={q.id}>
                <div className="quiz-card-top">
                  <span className={`quiz-icon diff-bg-${diff.className}`}><DynamicIcon name={q.icon} size={26} /></span>
                  <DifficultyBadge difficulty={q.difficulty} />
                </div>
                <h2>{q.title}</h2>
                <p>{q.description}</p>
                <div className="quiz-meta">
                  <span><Brain size={14} /> {q.questionCount} questions</span>
                  <span><Clock size={14} /> {q.timePerQuestion} s / question</span>
                </div>
                <div className="quiz-rewards">
                  <span className="reward-line"><Sparkles size={14} /> +{q.pointsPerCorrect} pts / bonne réponse</span>
                  <span className="reward-line"><Zap size={14} /> +{q.xpPerCorrect} XP / bonne réponse</span>
                </div>
                {q.attempts > 0 && (
                  <div className="quiz-record"><Trophy size={14} /> Ton record : <strong>{q.best}/{q.questionCount}</strong> · {q.attempts} partie{q.attempts > 1 ? 's' : ''}</div>
                )}
                <button type="button" className="btn btn-primary btn-block" onClick={() => startQuiz(q.id)} disabled={Boolean(starting)}>
                  {starting === q.id ? <><LoaderCircle size={17} className="spin" /> Préparation…</> : <><Play size={17} /> {q.attempts > 0 ? 'Rejouer' : 'Jouer'} </>}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
