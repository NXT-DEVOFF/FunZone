import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Download, Eye, EyeOff, LoaderCircle, Pencil, Plus, RefreshCw, Save, Trash2, Upload } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { difficultyInfo, formatNumber } from '../../utils.js';
import DynamicIcon from '../../components/Icon.jsx';
import { DifficultyBadge, InlineLoader, Modal } from '../../components/UI.jsx';

const QUIZ_ICONS = ['gamepad', 'disc', 'crown', 'brain', 'music', 'target', 'trophy', 'sparkles', 'riddle', 'zap'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const LETTERS = ['A', 'B', 'C', 'D'];

const EMPTY_QUIZ = {
  title: '', description: '', difficulty: 'easy', icon: 'gamepad',
  timePerQuestion: 20, pointsPerCorrect: 10, xpPerCorrect: 20, active: true,
};
const EMPTY_QUESTION = {
  quizId: '', prompt: '', options: ['', '', '', ''], correctIndex: 0,
  explanation: '', difficulty: 'easy', active: true,
};

const CSV_TEMPLATE = `question,option_a,option_b,option_c,option_d,correct,explanation,difficulty,active
"Dans quel jeu incarne-t-on un plombier moustachu nommé Mario ?",Super Mario,Zelda,Metroid,Kirby,A,"Mario est la mascotte de Nintendo.",easy,true
"Quelle est la capitale de la France ?",Lyon,Marseille,Paris,Toulouse,C,"Paris est la capitale de la France.",easy,true
`;
const JSON_TEMPLATE = `${JSON.stringify([
  {
    question: 'Dans quel jeu incarne-t-on un plombier moustachu nommé Mario ?',
    options: ['Super Mario', 'Zelda', 'Metroid', 'Kirby'],
    correct: 'A',
    explanation: 'Mario est la mascotte de Nintendo.',
    difficulty: 'easy',
    active: true,
  },
  {
    question: 'Quelle est la capitale de la France ?',
    options: ['Lyon', 'Marseille', 'Paris', 'Toulouse'],
    correctIndex: 2,
    explanation: 'Paris est la capitale de la France.',
    difficulty: 'easy',
    active: true,
  },
], null, 2)}\n`;

export default function AdminQuestions() {
  const { toast } = useToast();
  const [quizzes, setQuizzes] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [selectedQuiz, setSelectedQuiz] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const [quizModal, setQuizModal] = useState(null);
  const [quizForm, setQuizForm] = useState(EMPTY_QUIZ);
  const [questionModal, setQuestionModal] = useState(null);
  const [questionForm, setQuestionForm] = useState(EMPTY_QUESTION);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [importModal, setImportModal] = useState(false);
  const [importQuizId, setImportQuizId] = useState('');
  const [importFile, setImportFile] = useState(null);
  const [importInputKey, setImportInputKey] = useState(0);
  const [importPreview, setImportPreview] = useState(null);
  const [importError, setImportError] = useState('');
  const [importBusy, setImportBusy] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [qz, qs] = await Promise.all([api('/admin/quizzes'), api('/admin/questions')]);
      setQuizzes(qz.quizzes);
      setQuestions(qs.questions);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filteredQuestions = useMemo(
    () => (selectedQuiz === 'all' ? questions : questions.filter((q) => q.quizId === selectedQuiz)),
    [questions, selectedQuiz]
  );

  /* --------------------------------- Quiz --------------------------------- */

  const openCreateQuiz = () => {
    setQuizForm(EMPTY_QUIZ);
    setFormError('');
    setQuizModal({ mode: 'create' });
  };

  const openEditQuiz = (quiz) => {
    setQuizForm({
      title: quiz.title, description: quiz.description, difficulty: quiz.difficulty, icon: quiz.icon,
      timePerQuestion: quiz.timePerQuestion, pointsPerCorrect: quiz.pointsPerCorrect, xpPerCorrect: quiz.xpPerCorrect, active: quiz.active,
    });
    setFormError('');
    setQuizModal({ mode: 'edit', quiz });
  };

  const saveQuiz = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const body = {
        ...quizForm,
        timePerQuestion: Number(quizForm.timePerQuestion),
        pointsPerCorrect: Number(quizForm.pointsPerCorrect),
        xpPerCorrect: Number(quizForm.xpPerCorrect),
      };
      if (quizModal.mode === 'create') {
        await api('/admin/quizzes', { method: 'POST', body });
        toast('Quiz créé. Ajoute-lui des questions !', 'success');
      } else {
        await api(`/admin/quizzes/${quizModal.quiz.id}`, { method: 'PATCH', body });
        toast('Quiz mis à jour.', 'success');
      }
      setQuizModal(null);
      load(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleQuiz = async (quiz) => {
    setBusyId(`quiz-${quiz.id}`);
    try {
      await api(`/admin/quizzes/${quiz.id}`, { method: 'PATCH', body: { active: !quiz.active } });
      toast(quiz.active ? 'Quiz désactivé : il n’apparaît plus côté joueurs.' : 'Quiz activé.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const deleteQuiz = async (quiz) => {
    if (!window.confirm(`Supprimer définitivement le quiz « ${quiz.title} » et ses questions ?`)) return;
    setBusyId(`quiz-${quiz.id}`);
    try {
      await api(`/admin/quizzes/${quiz.id}`, { method: 'DELETE' });
      toast('Quiz supprimé.', 'success');
      if (selectedQuiz === quiz.id) setSelectedQuiz('all');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  /* ------------------------------- Questions ------------------------------- */

  const openCreateQuestion = (presetQuizId = null) => {
    const defaultQuiz = presetQuizId || (selectedQuiz !== 'all' ? selectedQuiz : quizzes[0]?.id) || '';
    setQuestionForm({ ...EMPTY_QUESTION, options: ['', '', '', ''], quizId: defaultQuiz });
    setFormError('');
    setQuestionModal({ mode: 'create' });
  };

  const openEditQuestion = (question) => {
    setQuestionForm({
      quizId: question.quizId, prompt: question.prompt, options: [...question.options], correctIndex: question.correctIndex,
      explanation: question.explanation, difficulty: question.difficulty, active: question.active,
    });
    setFormError('');
    setQuestionModal({ mode: 'edit', question });
  };

  const setOption = (idx, value) => {
    setQuestionForm((f) => {
      const next = [...f.options];
      next[idx] = value;
      return { ...f, options: next };
    });
  };

  const saveQuestion = async (e) => {
    e.preventDefault();
    if (questionForm.options.some((o) => !o.trim())) {
      setFormError('Remplis les 4 propositions avant d’enregistrer.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const body = { ...questionForm, quizId: Number(questionForm.quizId), correctIndex: Number(questionForm.correctIndex) };
      if (questionModal.mode === 'create') {
        await api('/admin/questions', { method: 'POST', body });
        toast('Question ajoutée au quiz.', 'success');
      } else {
        await api(`/admin/questions/${questionModal.question.id}`, { method: 'PATCH', body });
        toast('Question mise à jour.', 'success');
      }
      setQuestionModal(null);
      load(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleQuestion = async (question) => {
    setBusyId(`q-${question.id}`);
    try {
      await api(`/admin/questions/${question.id}`, { method: 'PATCH', body: { active: !question.active } });
      toast(question.active ? 'Question masquée aux joueurs.' : 'Question activée.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const deleteQuestion = async (question) => {
    if (!window.confirm('Supprimer cette question ? Cette action est définitive.')) return;
    setBusyId(`q-${question.id}`);
    try {
      await api(`/admin/questions/${question.id}`, { method: 'DELETE' });
      toast('Question supprimée.', 'success');
      load(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  /* --------------------------- Import en masse --------------------------- */

  const openImport = () => {
    const defaultQuiz = selectedQuiz !== 'all' ? selectedQuiz : quizzes[0]?.id || '';
    setImportQuizId(defaultQuiz ? String(defaultQuiz) : '');
    setImportFile(null);
    setImportPreview(null);
    setImportError('');
    setImportInputKey((key) => key + 1);
    setImportModal(true);
  };

  const buildImportForm = (file, quizId) => {
    const fd = new FormData();
    fd.append('quizId', String(quizId));
    fd.append('file', file);
    return fd;
  };

  const rejectImportFile = (message) => {
    setImportFile(null);
    // Vide aussi le champ fichier pour ne pas laisser affiché un nom refusé.
    setImportInputKey((key) => key + 1);
    setImportError(message);
  };

  const onImportFileChange = (e) => {
    const file = e.target.files?.[0] || null;
    setImportPreview(null);
    setImportError('');
    if (!file) { setImportFile(null); return; }
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!['csv', 'json'].includes(ext)) { rejectImportFile('Format non supporté : choisis un fichier .csv ou .json.'); return; }
    if (file.size === 0) { rejectImportFile('Le fichier est vide.'); return; }
    if (file.size > 1024 * 1024) { rejectImportFile('Fichier trop volumineux (1 Mo maximum).'); return; }
    setImportFile(file);
  };

  const checkImport = async (e) => {
    e?.preventDefault();
    if (!importQuizId) { setImportError('Choisis le quiz de destination.'); return; }
    if (!importFile) { setImportError('Choisis un fichier CSV ou JSON.'); return; }
    setImportBusy('check');
    setImportError('');
    setImportPreview(null);
    try {
      const report = await api('/admin/questions/import/preview', { method: 'POST', body: buildImportForm(importFile, importQuizId) });
      setImportPreview(report);
    } catch (err) {
      setImportError(err.message);
    } finally {
      setImportBusy('');
    }
  };

  const confirmImport = async () => {
    if (!importFile || !importPreview?.valid || importBusy) return;
    setImportBusy('import');
    setImportError('');
    try {
      const res = await api('/admin/questions/import', { method: 'POST', body: buildImportForm(importFile, importQuizId) });
      toast(res.message || 'Questions importées.', 'success');
      setSelectedQuiz(Number(importQuizId));
      setImportModal(false);
      load(true);
    } catch (err) {
      setImportError(err.message);
      if (Array.isArray(err.data?.errors)) setImportPreview(err.data);
      else setImportPreview(null);
    } finally {
      setImportBusy('');
    }
  };

  const downloadTemplate = (kind) => {
    const content = kind === 'csv' ? `\uFEFF${CSV_TEMPLATE}` : JSON_TEMPLATE;
    const blob = new Blob([content], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `modele-questions-funzone.${kind}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  if (loading) return <div className="admin-loading"><InlineLoader label="Chargement des quiz et questions…" /></div>;
  if (error) {
    return (
      <div className="panel error-panel">
        <h2>Impossible de charger les quiz</h2>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => load()}><RefreshCw size={16} /> Réessayer</button>
      </div>
    );
  }

  return (
    <div className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Quiz & questions</h2>
          <p>Ajoute, modifie, active ou supprime les quiz et leurs questions à choix multiples.</p>
        </div>
        <div className="admin-head-actions">
          <button type="button" className="btn btn-secondary" onClick={openCreateQuiz}><Plus size={17} /> Nouveau quiz</button>
          <button type="button" className="btn btn-secondary" onClick={openImport} disabled={quizzes.length === 0}><Upload size={17} /> Importer CSV / JSON</button>
          <button type="button" className="btn btn-primary" onClick={() => openCreateQuestion()} disabled={quizzes.length === 0}><Plus size={17} /> Nouvelle question</button>
        </div>
      </div>

      <section className="admin-block">
        <div className="admin-block-title">
          <h3>Les quiz <span className="count-badge">{quizzes.length}</span></h3>
          <p>Chaque quiz possède sa difficulté, son temps par question et ses récompenses.</p>
        </div>
        {quizzes.length === 0 ? (
          <div className="panel empty-state">
            <div className="empty-icon"><DynamicIcon name="brain" size={26} /></div>
            <h3>Aucun quiz pour le moment</h3>
            <p>Crée ton premier quiz pour pouvoir ajouter des questions.</p>
            <button type="button" className="btn btn-primary" onClick={openCreateQuiz}><Plus size={16} /> Créer un quiz</button>
          </div>
        ) : (
          <div className="admin-quiz-grid">
            {quizzes.map((quiz) => (
              <article key={quiz.id} className={`admin-quiz-card glass ${quiz.active ? '' : 'inactive'}`}>
                <div className="aq-top">
                  <span className={`quiz-icon diff-bg-${difficultyInfo(quiz.difficulty).className}`}><DynamicIcon name={quiz.icon} size={23} /></span>
                  <div className="aq-badges">
                    <DifficultyBadge difficulty={quiz.difficulty} />
                    <span className={`badge ${quiz.active ? 'badge-live' : 'badge-neutral'}`}>{quiz.active ? 'Actif' : 'Désactivé'}</span>
                  </div>
                </div>
                <h3>{quiz.title}</h3>
                <p>{quiz.description || 'Pas de description.'}</p>
                <div className="aq-meta">
                  <span><strong>{quiz.activeCount}</strong>/{quiz.questionCount} questions actives</span>
                  <span><strong>{formatNumber(quiz.attempts)}</strong> partie{quiz.attempts > 1 ? 's' : ''}</span>
                </div>
                <div className="aq-rewards">
                  <span>+{quiz.pointsPerCorrect} pts / bonne réponse</span>
                  <span>+{quiz.xpPerCorrect} XP · {quiz.timePerQuestion} s</span>
                </div>
                <div className="aq-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditQuiz(quiz)}><Pencil size={14} /> Modifier</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setSelectedQuiz(quiz.id); window.scrollTo({ top: 500, behavior: 'smooth' }); }}>
                    Questions ({quiz.questionCount})
                  </button>
                  <button type="button" className="icon-btn sm" onClick={() => toggleQuiz(quiz)} disabled={busyId === `quiz-${quiz.id}`} title={quiz.active ? 'Désactiver' : 'Activer'}>
                    {busyId === `quiz-${quiz.id}` ? <LoaderCircle size={15} className="spin" /> : quiz.active ? <Eye size={16} /> : <EyeOff size={16} />}
                  </button>
                  <button type="button" className="icon-btn sm danger" onClick={() => deleteQuiz(quiz)} disabled={busyId === `quiz-${quiz.id}`} title="Supprimer">
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="admin-block">
        <div className="admin-block-title row">
          <div>
            <h3>Questions <span className="count-badge">{filteredQuestions.length}</span></h3>
            <p>La bonne réponse est mise en évidence en vert. Les questions inactives ne sont pas proposées aux joueurs.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => openCreateQuestion()} disabled={quizzes.length === 0}><Plus size={16} /> Ajouter une question</button>
        </div>

        <div className="filter-row admin-filter-row">
          <button type="button" className={`filter-pill ${selectedQuiz === 'all' ? 'active' : ''}`} onClick={() => setSelectedQuiz('all')}>
            Tous les quiz ({questions.length})
          </button>
          {quizzes.map((q) => (
            <button type="button" key={q.id} className={`filter-pill ${selectedQuiz === q.id ? 'active' : ''}`} onClick={() => setSelectedQuiz(q.id)}>
              {q.title} ({questions.filter((qq) => qq.quizId === q.id).length})
            </button>
          ))}
        </div>

        {filteredQuestions.length === 0 ? (
          <div className="panel empty-state">
            <div className="empty-icon"><CheckCircle2 size={26} /></div>
            <h3>Aucune question {selectedQuiz !== 'all' ? 'dans ce quiz' : 'pour le moment'}</h3>
            <p>Ajoute une question à choix multiples pour enrichir l’expérience de jeu.</p>
            <button type="button" className="btn btn-primary" onClick={() => openCreateQuestion()}><Plus size={16} /> Ajouter une question</button>
          </div>
        ) : (
          <div className="admin-question-list">
            {filteredQuestions.map((q) => (
              <article key={q.id} className={`admin-question-card glass ${q.active ? '' : 'inactive'}`}>
                <div className="aqc-head">
                  <div className="aqc-tags">
                    <span className="badge badge-neutral"><DynamicIcon name={quizzes.find((z) => z.id === q.quizId)?.icon || 'brain'} size={12} /> {q.quizTitle}</span>
                    <DifficultyBadge difficulty={q.difficulty} />
                    <span className={`badge ${q.active ? 'badge-live' : 'badge-neutral'}`}>{q.active ? 'Active' : 'Inactive'}</span>
                  </div>
                  <div className="aqc-actions">
                    <button type="button" className="icon-btn sm" onClick={() => toggleQuestion(q)} disabled={busyId === `q-${q.id}`} title={q.active ? 'Désactiver' : 'Activer'}>
                      {q.active ? <Eye size={16} /> : <EyeOff size={16} />}
                    </button>
                    <button type="button" className="icon-btn sm" onClick={() => openEditQuestion(q)} title="Modifier"><Pencil size={15} /></button>
                    <button type="button" className="icon-btn sm danger" onClick={() => deleteQuestion(q)} disabled={busyId === `q-${q.id}`} title="Supprimer"><Trash2 size={15} /></button>
                  </div>
                </div>
                <h4>{q.prompt}</h4>
                <div className="aqc-options">
                  {q.options.map((opt, idx) => (
                    <div key={idx} className={`aqc-option ${idx === q.correctIndex ? 'correct' : ''}`}>
                      <span className="opt-letter">{LETTERS[idx]}</span>
                      <span>{opt}</span>
                      {idx === q.correctIndex && <em><Check size={14} /> Bonne réponse</em>}
                    </div>
                  ))}
                </div>
                {q.explanation && <p className="aqc-explanation"><strong>Explication :</strong> {q.explanation}</p>}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Modal Quiz */}
      <Modal
        open={Boolean(quizModal)}
        onClose={() => setQuizModal(null)}
        title={quizModal?.mode === 'edit' ? 'Modifier le quiz' : 'Créer un quiz'}
        subtitle="Les récompenses sont attribuées pour chaque bonne réponse."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setQuizModal(null)}>Annuler</button>
            <button type="submit" form="admin-quiz-form" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} {quizModal?.mode === 'edit' ? 'Enregistrer' : 'Créer le quiz'}
            </button>
          </>
        }
      >
        <form id="admin-quiz-form" className="form-stack" onSubmit={saveQuiz}>
          {formError && <div className="form-alert">{formError}</div>}
          <label className="field">
            <span>Titre du quiz</span>
            <input type="text" value={quizForm.title} onChange={(e) => setQuizForm((f) => ({ ...f, title: e.target.value }))} maxLength={80} placeholder="Ex. Culture Gaming — Échauffement" />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea rows={2} value={quizForm.description} onChange={(e) => setQuizForm((f) => ({ ...f, description: e.target.value }))} maxLength={300} placeholder="Ce que les joueurs vont découvrir dans ce quiz…" />
          </label>
          <div className="field-row three">
            <label className="field">
              <span>Difficulté</span>
              <select value={quizForm.difficulty} onChange={(e) => setQuizForm((f) => ({ ...f, difficulty: e.target.value }))}>
                <option value="easy">Facile</option>
                <option value="medium">Intermédiaire</option>
                <option value="hard">Difficile</option>
              </select>
            </label>
            <label className="field">
              <span>Icône</span>
              <select value={quizForm.icon} onChange={(e) => setQuizForm((f) => ({ ...f, icon: e.target.value }))}>
                {QUIZ_ICONS.map((ic) => <option key={ic} value={ic}>{ic}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Temps / question (s)</span>
              <input type="number" min="5" max="120" value={quizForm.timePerQuestion} onChange={(e) => setQuizForm((f) => ({ ...f, timePerQuestion: e.target.value }))} />
            </label>
          </div>
          <div className="field-row">
            <label className="field">
              <span>Points par bonne réponse</span>
              <input type="number" min="1" max="500" value={quizForm.pointsPerCorrect} onChange={(e) => setQuizForm((f) => ({ ...f, pointsPerCorrect: e.target.value }))} />
            </label>
            <label className="field">
              <span>XP par bonne réponse</span>
              <input type="number" min="1" max="2000" value={quizForm.xpPerCorrect} onChange={(e) => setQuizForm((f) => ({ ...f, xpPerCorrect: e.target.value }))} />
            </label>
          </div>
          <label className="check-field">
            <input type="checkbox" checked={quizForm.active} onChange={(e) => setQuizForm((f) => ({ ...f, active: e.target.checked }))} />
            <span>Quiz visible par les joueurs</span>
          </label>
        </form>
      </Modal>

      {/* Modal Question */}
      <Modal
        open={Boolean(questionModal)}
        onClose={() => setQuestionModal(null)}
        title={questionModal?.mode === 'edit' ? 'Modifier la question' : 'Ajouter une question'}
        subtitle="Quatre propositions, une seule bonne réponse."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setQuestionModal(null)}>Annuler</button>
            <button type="submit" form="admin-question-form" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} {questionModal?.mode === 'edit' ? 'Enregistrer' : 'Ajouter la question'}
            </button>
          </>
        }
      >
        <form id="admin-question-form" className="form-stack" onSubmit={saveQuestion}>
          {formError && <div className="form-alert">{formError}</div>}
          <div className="field-row">
            <label className="field">
              <span>Quiz</span>
              <select value={questionForm.quizId} onChange={(e) => setQuestionForm((f) => ({ ...f, quizId: Number(e.target.value) }))}>
                <option value="">Choisir un quiz…</option>
                {quizzes.map((q) => <option key={q.id} value={q.id}>{q.title}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Difficulté</span>
              <select value={questionForm.difficulty} onChange={(e) => setQuestionForm((f) => ({ ...f, difficulty: e.target.value }))}>
                <option value="easy">Facile</option>
                <option value="medium">Intermédiaire</option>
                <option value="hard">Difficile</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Question</span>
            <textarea rows={2} value={questionForm.prompt} onChange={(e) => setQuestionForm((f) => ({ ...f, prompt: e.target.value }))} maxLength={400} placeholder="Ex. Dans quel jeu incarne-t-on un plombier moustachu nommé Mario ?" />
          </label>
          <div className="form-options-edit">
            {questionForm.options.map((opt, idx) => (
              <label key={idx} className={`option-edit-row ${questionForm.correctIndex === idx ? 'correct' : ''}`}>
                <input
                  type="radio"
                  name="admin-correct-option"
                  checked={questionForm.correctIndex === idx}
                  onChange={() => setQuestionForm((f) => ({ ...f, correctIndex: idx }))}
                  aria-label={`Définir la proposition ${LETTERS[idx]} comme bonne réponse`}
                />
                <span className="opt-letter">{LETTERS[idx]}</span>
                <input
                  type="text"
                  value={opt}
                  onChange={(e) => setOption(idx, e.target.value)}
                  placeholder={`Proposition ${LETTERS[idx]}`}
                  maxLength={120}
                />
                {questionForm.correctIndex === idx && <em><Check size={14} /> Correcte</em>}
              </label>
            ))}
          </div>
          <p className="field-hint">Coche le bouton radio à gauche de la bonne réponse.</p>
          <label className="field">
            <span>Explication <small>affichée après le quiz</small></span>
            <textarea rows={2} value={questionForm.explanation} onChange={(e) => setQuestionForm((f) => ({ ...f, explanation: e.target.value }))} maxLength={400} placeholder="Pourquoi cette réponse est-elle la bonne ?" />
          </label>
          <label className="check-field">
            <input type="checkbox" checked={questionForm.active} onChange={(e) => setQuestionForm((f) => ({ ...f, active: e.target.checked }))} />
            <span>Question active (utilisée dans les quiz et les parties en équipe)</span>
          </label>
        </form>
      </Modal>

      {/* Modal Import en masse */}
      <Modal
        open={importModal}
        onClose={() => { if (!importBusy) setImportModal(false); }}
        title="Importer des questions"
        subtitle="Fichier CSV ou JSON vérifié avant tout enregistrement."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setImportModal(false)} disabled={importBusy === 'import'}>Fermer</button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={checkImport}
              disabled={Boolean(importBusy) || !importFile || !importQuizId}
            >
              {importBusy === 'check' ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />} Vérifier le fichier
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={confirmImport}
              disabled={Boolean(importBusy) || !importPreview?.valid}
            >
              {importBusy === 'import' ? <LoaderCircle size={16} className="spin" /> : <Upload size={16} />}{' '}
              {importPreview?.valid
                ? `Importer ${importPreview.validCount} question${importPreview.validCount > 1 ? 's' : ''}`
                : 'Importer'}
            </button>
          </>
        }
      >
        <form className="form-stack" onSubmit={checkImport}>
          {importError && <div className="form-alert">{importError}</div>}
          <div className="field-row">
            <label className="field">
              <span>Quiz de destination</span>
              <select
                value={importQuizId}
                onChange={(e) => { setImportQuizId(e.target.value); setImportPreview(null); setImportError(''); }}
              >
                <option value="">Choisir un quiz…</option>
                {quizzes.map((q) => <option key={q.id} value={q.id}>{q.title}</option>)}
              </select>
            </label>
            <div className="field">
              <span>Fichier .csv ou .json <small>1 Mo max</small></span>
              <div className="file-field">
                <Upload size={17} />
                <input
                  key={importInputKey}
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  onChange={onImportFileChange}
                  aria-label="Fichier de questions à importer"
                />
              </div>
            </div>
          </div>
          <p className="field-hint">
            Toutes les questions du fichier sont ajoutées au quiz choisi (500 questions maximum). Rien n’est enregistré avant la vérification et ta confirmation.
          </p>
          <div className="question-import-help">
            <strong>Format attendu <small>UTF-8</small></strong>
            <p>
              <strong>CSV</strong> : entête <code>question,option_a,option_b,option_c,option_d,correct,explanation,difficulty,active</code> (séparateur virgule, point-virgule ou tabulation). <code>correct</code> accepte A à D, un numéro de 0 à 3 ou le texte exact d’une proposition. <code>difficulty</code> : easy, medium ou hard (facultatif). <code>active</code> : true ou false (facultatif). <code>explanation</code> est facultatif.
            </p>
            <p>
              <strong>JSON</strong> : tableau de questions ou <code>{'{ "questions": [...] }'}</code>. Champs : <code>question</code> (ou <code>prompt</code>), <code>options</code> (4 textes) et <code>correct</code> (ou <code>correctIndex</code> de 0 à 3) ; <code>explanation</code>, <code>difficulty</code> et <code>active</code> sont facultatifs.
            </p>
            <div className="question-import-templates">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadTemplate('csv')}><Download size={14} /> Modèle CSV</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadTemplate('json')}><Download size={14} /> Modèle JSON</button>
            </div>
          </div>
        </form>

        {importPreview && (
          <div className="question-import-report">
            {importPreview.valid ? (
              <div className="import-summary success">
                <CheckCircle2 size={18} />
                <div>
                  <strong>Fichier valide : {importPreview.validCount} question{importPreview.validCount > 1 ? 's' : ''} prête{importPreview.validCount > 1 ? 's' : ''} à être importée{importPreview.validCount > 1 ? 's' : ''}.</strong>
                  <span>Quiz : {importPreview.quizTitle} · format {importPreview.format.toUpperCase()} · {importPreview.total} ligne{importPreview.total > 1 ? 's' : ''} lue{importPreview.total > 1 ? 's' : ''}</span>
                </div>
              </div>
            ) : (
              <div className="import-summary error">
                <AlertTriangle size={18} />
                <div>
                  <strong>{importPreview.errorCount} erreur{importPreview.errorCount > 1 ? 's' : ''} détectée{importPreview.errorCount > 1 ? 's' : ''} : aucune question ne sera enregistrée.</strong>
                  <span>Corrige le fichier puis clique à nouveau sur « Vérifier le fichier ».</span>
                </div>
              </div>
            )}

            {importPreview.errors?.length > 0 && (
              <ul className="import-error-list">
                {importPreview.errors.map((err, idx) => (
                  <li key={`${err.row}-${idx}`}>
                    <strong>{importPreview.format === 'csv' ? 'Ligne' : 'Entrée'} {err.row}</strong> — {err.message}
                  </li>
                ))}
              </ul>
            )}

            {importPreview.questions?.length > 0 && (
              <div className="import-preview">
                <h4>Aperçu des questions valides <span className="count-badge">{importPreview.questions.length}</span></h4>
                <div className="import-preview-list">
                  {importPreview.questions.slice(0, 12).map((q) => (
                    <div className="import-preview-item" key={`${q.row}-${q.prompt}`}>
                      <div className="import-preview-top">
                        <strong>{q.prompt}</strong>
                        <DifficultyBadge difficulty={q.difficulty} />
                      </div>
                      <div className="import-preview-options">
                        {q.options.map((opt, idx) => (
                          <span key={idx} className={idx === q.correctIndex ? 'correct' : ''}><em>{LETTERS[idx]}</em> {opt}</span>
                        ))}
                      </div>
                    </div>
                  ))}
                  {importPreview.questions.length > 12 && (
                    <p className="field-hint">… et {importPreview.questions.length - 12} autre{importPreview.questions.length - 12 > 1 ? 's' : ''} question{importPreview.questions.length - 12 > 1 ? 's' : ''} valide{importPreview.questions.length - 12 > 1 ? 's' : ''}.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
