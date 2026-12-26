'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestServer,
  ApiClient,
  queryDb,
  DEMO_PASSWORD,
} = require('./helpers/server.cjs');

let server;
let admin;

before(async () => {
  server = await startTestServer();
  admin = new ApiClient(server.baseUrl);
  const login = await admin.post('/api/auth/login', { identifier: 'admin@funzone.gg', password: DEMO_PASSWORD });
  assert.equal(login.status, 200, login.text);
});

after(async () => {
  if (server) await server.stop();
});

function upload(client, endpoint, { quizId, content, fileName = 'questions.csv', type } = {}) {
  const form = new FormData();
  if (quizId !== undefined) form.append('quizId', String(quizId));
  if (content !== undefined) {
    const mime = type || (fileName.endsWith('.json') ? 'application/json' : 'text/csv');
    form.append('file', new Blob([content], { type: mime }), fileName);
  }
  return client.post(endpoint, form);
}

function preview(options) {
  return upload(admin, '/api/admin/questions/import/preview', options);
}

function confirmImport(options) {
  return upload(admin, '/api/admin/questions/import', options);
}

async function createQuiz(title, difficulty = 'medium') {
  const res = await admin.post('/api/admin/quizzes', {
    title,
    description: 'Quiz pour les tests d’import',
    difficulty,
    icon: 'brain',
    timePerQuestion: 20,
    pointsPerCorrect: 10,
    xpPerCorrect: 20,
    active: true,
  });
  assert.equal(res.status, 201, res.text);
  return res.json.id;
}

function countQuestions(quizId) {
  return queryDb(server.dbPath, 'SELECT COUNT(*) AS c FROM questions WHERE quiz_id = ?', quizId)[0].c;
}

test('Import de questions : accès réservé aux admins et fichiers refusés proprement', { timeout: 30000 }, async () => {
  const quizId = await createQuiz('Quiz garde import');
  const anon = new ApiClient(server.baseUrl);
  const player = new ApiClient(server.baseUrl);
  await player.register('importplayer');
  const validCsv = 'question,option_a,option_b,option_c,option_d,correct\nQuelle est la bonne réponse ?,Un,Deux,Trois,Quatre,A\n';

  assert.equal((await upload(anon, '/api/admin/questions/import/preview', { quizId, content: validCsv })).status, 401);
  assert.equal((await upload(anon, '/api/admin/questions/import', { quizId, content: validCsv })).status, 401);
  assert.equal((await upload(player, '/api/admin/questions/import/preview', { quizId, content: validCsv })).status, 403);
  assert.equal((await upload(player, '/api/admin/questions/import', { quizId, content: validCsv })).status, 403);

  // Fichier ou quiz manquant.
  assert.equal((await preview({ quizId })).status, 400);
  const fd = new FormData();
  fd.append('file', new Blob([validCsv], { type: 'text/csv' }), 'questions.csv');
  assert.equal((await admin.post('/api/admin/questions/import/preview', fd)).status, 400, 'Quiz manquant');
  assert.equal((await preview({ quizId: 999999, content: validCsv })).status, 400, 'Quiz inexistant');
  assert.equal((await preview({ quizId: 'abc', content: validCsv })).status, 400, 'Quiz invalide');

  // Format, taille, encodage, structure.
  const notSupported = await preview({ quizId, content: validCsv, fileName: 'questions.txt', type: 'text/plain' });
  assert.equal(notSupported.status, 400);
  assert.match(notSupported.json.error, /\.csv ou \.json/);
  const empty = await preview({ quizId, content: '' });
  assert.equal(empty.status, 400);
  assert.match(empty.json.error, /vide/);
  const binary = await preview({ quizId, content: 'question,option_a\0,option_b,option_c,option_d,correct\n' });
  assert.equal(binary.status, 400);
  assert.match(binary.json.error, /illisible/);
  const badEncoding = await preview({ quizId, content: 'question,option_a,option_b,option_c,option_d,correct\nQuelle est la r\u00e9ponse ?,Un,Deux,Trois,Quatre,A\n'.replace('é', '\uFFFD') });
  assert.equal(badEncoding.status, 400);
  assert.match(badEncoding.json.error, /UTF-8/);
  const tooBig = await preview({ quizId, content: 'a'.repeat(1024 * 1024 + 10), fileName: 'questions.csv' });
  assert.equal(tooBig.status, 413);
  assert.match(tooBig.json.error, /1 Mo/);

  const missingColumns = await preview({ quizId, content: 'question,option_a,option_b,correct\nQuelle est la bonne réponse ?,Un,Deux,A\n' });
  assert.equal(missingColumns.status, 400);
  assert.match(missingColumns.json.error, /Colonnes obligatoires manquantes/);
  const noRows = await preview({ quizId, content: 'question,option_a,option_b,option_c,option_d,correct\n' });
  assert.equal(noRows.status, 400);
  assert.match(noRows.json.error, /aucune question/);
  const unclosed = await preview({ quizId, content: 'question,option_a,option_b,option_c,option_d,correct\n"Question jamais fermée,Un,Deux,Trois,Quatre,A\n' });
  assert.equal(unclosed.status, 400);
  assert.match(unclosed.json.error, /guillemet/);

  const header = 'question,option_a,option_b,option_c,option_d,correct\n';
  const row = 'Quelle est la bonne réponse ?,Un,Deux,Trois,Quatre,A\n';
  const tooMany = await preview({ quizId, content: header + row.repeat(501) });
  assert.equal(tooMany.status, 400);
  assert.match(tooMany.json.error, /500 maximum/);

  assert.equal(countQuestions(quizId), 0, 'Aucune question enregistrée par les requêtes refusées');
});

test('Import CSV : vérification sans écriture, aperçu, import atomique puis doublons refusés', { timeout: 30000 }, async () => {
  const quizId = await createQuiz('Quiz import CSV', 'medium');
  const csv = [
    '\uFEFFquestion,option_a,option_b,option_c,option_d,correct,explanation,difficulty,active',
    '"Quelle est la capitale, déjà ?",Paris,Lyon,Marseille,Toulouse,A,"Paris, évidemment.",,true',
    'Combien font deux et deux ?,3,4,5,6,2,,"",false',
    'Quel est le bon choix ?,"Choix ""spécial""",La réponse B,Autre,Rien,La réponse B,,facile,oui',
    '',
  ].join('\r\n');

  const checked = await preview({ quizId, content: csv });
  assert.equal(checked.status, 200, checked.text);
  const report = checked.json;
  assert.equal(report.format, 'csv');
  assert.equal(report.fileName, 'questions.csv');
  assert.equal(report.quizId, quizId);
  assert.equal(report.quizTitle, 'Quiz import CSV');
  assert.equal(report.total, 3);
  assert.equal(report.validCount, 3);
  assert.equal(report.errorCount, 0);
  assert.equal(report.valid, true);
  assert.deepEqual(report.errors, []);
  assert.equal(report.questions.length, 3);

  const [first, second, third] = report.questions;
  assert.equal(first.row, 2);
  assert.equal(first.prompt, 'Quelle est la capitale, déjà ?');
  assert.deepEqual(first.options, ['Paris', 'Lyon', 'Marseille', 'Toulouse']);
  assert.equal(first.correctIndex, 0);
  assert.equal(first.explanation, 'Paris, évidemment.');
  assert.equal(first.difficulty, 'medium', 'Difficulté vide : celle du quiz');
  assert.equal(first.active, true);
  assert.equal(second.row, 3);
  assert.equal(second.correctIndex, 2, 'Numéro 2 = troisième proposition');
  assert.equal(second.difficulty, 'medium', 'Difficulté vide : celle du quiz');
  assert.equal(second.active, false);
  assert.equal(third.row, 4);
  assert.equal(third.options[0], 'Choix "spécial"');
  assert.deepEqual(third.options, ['Choix "spécial"', 'La réponse B', 'Autre', 'Rien']);
  assert.equal(third.correctIndex, 1, 'Texte exact d’une proposition');
  assert.equal(third.difficulty, 'easy', 'facile → easy');
  assert.equal(third.active, true, 'oui → true');
  assert.equal(countQuestions(quizId), 0, 'La vérification n’écrit rien en base');

  const imported = await confirmImport({ quizId, content: csv });
  assert.equal(imported.status, 201, imported.text);
  assert.equal(imported.json.imported, 3);
  assert.equal(imported.json.quizId, quizId);
  assert.equal(imported.json.quizTitle, 'Quiz import CSV');
  assert.match(imported.json.message, /3 questions importées dans « Quiz import CSV »/);
  assert.equal(countQuestions(quizId), 3);

  const rows = queryDb(server.dbPath, 'SELECT prompt, options, correct_index, explanation, difficulty, active FROM questions WHERE quiz_id = ? ORDER BY id', quizId);
  assert.equal(rows[0].prompt, 'Quelle est la capitale, déjà ?');
  assert.deepEqual(JSON.parse(rows[0].options), ['Paris', 'Lyon', 'Marseille', 'Toulouse']);
  assert.equal(rows[0].correct_index, 0);
  assert.equal(rows[0].explanation, 'Paris, évidemment.');
  assert.equal(rows[0].difficulty, 'medium');
  assert.equal(rows[0].active, 1);
  assert.equal(rows[1].correct_index, 2);
  assert.equal(rows[1].active, 0);
  assert.equal(rows[2].prompt, 'Quel est le bon choix ?');
  assert.equal(rows[2].difficulty, 'easy');

  const listed = await admin.get(`/api/admin/questions?quizId=${quizId}`);
  assert.equal(listed.status, 200);
  assert.equal(listed.json.questions.length, 3);
  assert.equal(listed.json.questions[1].prompt, 'Combien font deux et deux ?');

  // Réimporter le même fichier : tout est signalé comme déjà présent, rien n'est ajouté.
  const again = await preview({ quizId, content: csv });
  assert.equal(again.status, 200);
  assert.equal(again.json.valid, false);
  assert.equal(again.json.validCount, 0);
  assert.equal(again.json.errorCount, 3);
  assert.ok(again.json.errors.every((err) => /existe déjà dans ce quiz/.test(err.message)));
  assert.deepEqual(again.json.errors.map((err) => err.row), [2, 3, 4]);
  const againConfirm = await confirmImport({ quizId, content: csv });
  assert.equal(againConfirm.status, 400);
  assert.match(againConfirm.json.error, /aucune question n’a été enregistrée/);
  assert.equal(countQuestions(quizId), 3, 'Aucun doublon créé');
});

test('Import CSV : séparateur point-virgule, alias français et rapport d’erreurs ligne par ligne', { timeout: 30000 }, async () => {
  const quizId = await createQuiz('Quiz import erreurs', 'easy');
  const broken = [
    'Question;Option A;Option B;Option C;Option D;Bonne réponse;Explication;Difficulté;Actif',
    '"Quelle heure est-il ; ici ?";Midi;Minuit;Aube;Crépuscule;B;Une explication;difficile;non',
    'Non;Un;Deux;Trois;Quatre;A;;;',
    'Question sans quatrième proposition ?;Un;Deux;Trois;;A;;;',
    'Quelle est la bonne lettre ?;Un;Deux;Trois;Quatre;Z;;;',
    'Quelle est la bonne difficulté ?;Un;Deux;Trois;Quatre;A;;expertissime;',
    'Quelle est la bonne activité ?;Un;Deux;Trois;Quatre;A;;;peut-être',
    '"Quelle heure est-il ; ici ?";Midi;Minuit;Aube;Crépuscule;C;;;',
    '',
  ].join('\n');

  const checked = await preview({ quizId, content: broken });
  assert.equal(checked.status, 200, checked.text);
  const report = checked.json;
  assert.equal(report.format, 'csv');
  assert.equal(report.total, 7);
  assert.equal(report.validCount, 1);
  assert.equal(report.valid, false);
  assert.equal(report.questions.length, 1);
  const firstValid = report.questions[0];
  assert.equal(firstValid.row, 2);
  assert.equal(firstValid.prompt, 'Quelle heure est-il ; ici ?');
  assert.equal(firstValid.correctIndex, 1);
  assert.equal(firstValid.difficulty, 'hard');
  assert.equal(firstValid.active, false);

  const errorsFor = (row) => report.errors.filter((err) => err.row === row).map((err) => err.message);
  assert.match(errorsFor(3).join(' | '), /5 à 400 caractères/);
  assert.match(errorsFor(4).join(' | '), /4 propositions/);
  assert.match(errorsFor(5).join(' | '), /Bonne réponse invalide/);
  assert.match(errorsFor(6).join(' | '), /Difficulté invalide/);
  assert.match(errorsFor(7).join(' | '), /« active » invalide/);
  assert.match(errorsFor(8).join(' | '), /Doublon dans le fichier.*position 2/);
  assert.equal(report.errorCount, report.errors.length);

  // Un fichier avec erreurs ne peut jamais être enregistré.
  const refused = await confirmImport({ quizId, content: broken });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /aucune question n’a été enregistrée/);
  assert.equal(refused.json.valid, false);
  assert.ok(refused.json.errors.length >= 6);
  assert.equal(countQuestions(quizId), 0);

  // Même structure en point-virgule avec alias, mais valide : import accepté.
  const valid = [
    'Question;Option A;Option B;Option C;Option D;Bonne réponse;Explication;Difficulté;Actif',
    '"Quelle heure est-il ; ici ?";Midi;Minuit;Aube;Crépuscule;B;Une explication;difficile;non',
    '',
  ].join('\r\n');
  const okCheck = await preview({ quizId, content: valid });
  assert.equal(okCheck.status, 200, okCheck.text);
  assert.equal(okCheck.json.valid, true);
  assert.equal(okCheck.json.validCount, 1);
  const okImport = await confirmImport({ quizId, content: valid });
  assert.equal(okImport.status, 201, okImport.text);
  assert.equal(okImport.json.imported, 1);
  assert.equal(countQuestions(quizId), 1);
});

test('Import JSON : tableau ou objet questions, validation complète et import', { timeout: 30000 }, async () => {
  const quizId = await createQuiz('Quiz import JSON', 'medium');
  const payload = {
    questions: [
      {
        question: 'Quelle est la première lettre de l’alphabet ?',
        options: ['A', 'B', 'C', 'D'],
        correct: 'A',
        explanation: 'La lettre A ouvre l’alphabet.',
        difficulty: 'easy',
        active: true,
      },
      {
        prompt: 'Combien de côtés a un hexagone ?',
        option_a: '5',
        option_b: '6',
        option_c: '7',
        option_d: '8',
        correctIndex: 1,
        active: false,
      },
      {
        question: 'Quelle est la couleur du ciel par temps clair ?',
        options: ['Rouge', 'Vert', 'Bleu', 'Noir'],
        correct: 'Bleu',
      },
    ],
  };

  const checked = await preview({ quizId, content: JSON.stringify(payload), fileName: 'questions.json' });
  assert.equal(checked.status, 200, checked.text);
  const report = checked.json;
  assert.equal(report.format, 'json');
  assert.equal(report.fileName, 'questions.json');
  assert.equal(report.total, 3);
  assert.equal(report.validCount, 3);
  assert.equal(report.valid, true);
  assert.deepEqual(report.errors, []);
  const [first, second, third] = report.questions;
  assert.equal(first.row, 1);
  assert.equal(first.correctIndex, 0);
  assert.equal(first.difficulty, 'easy');
  assert.equal(first.active, true);
  assert.equal(second.row, 2);
  assert.deepEqual(second.options, ['5', '6', '7', '8']);
  assert.equal(second.correctIndex, 1);
  assert.equal(second.difficulty, 'medium', 'Difficulté absente : celle du quiz');
  assert.equal(second.active, false);
  assert.equal(third.correctIndex, 2, 'Texte exact d’une option');
  assert.equal(third.active, true, 'Actif par défaut');
  assert.equal(countQuestions(quizId), 0, 'La vérification n’écrit rien');

  const imported = await confirmImport({ quizId, content: JSON.stringify(payload), fileName: 'questions.json' });
  assert.equal(imported.status, 201, imported.text);
  assert.equal(imported.json.imported, 3);
  assert.equal(countQuestions(quizId), 3);

  // Tableau JSON avec erreurs : rapport par entrée, aucun enregistrement.
  const badArray = [
    { question: 'Non', options: ['A', 'B', 'C', 'D'], correct: 'A' },
    { question: 'Question avec seulement trois options ?', options: ['Un', 'Deux', 'Trois'], correct: 'A' },
    { question: 'Question avec une lettre inconnue ?', options: ['Un', 'Deux', 'Trois', 'Quatre'], correct: 'E' },
    'pas un objet',
    { question: 'Quelle est la première lettre de l’alphabet ?', options: ['A', 'B', 'C', 'D'], correct: 'A' },
  ];
  const badCheck = await preview({ quizId, content: JSON.stringify(badArray), fileName: 'bad.json' });
  assert.equal(badCheck.status, 200, badCheck.text);
  assert.equal(badCheck.json.valid, false);
  assert.equal(badCheck.json.total, 5);
  assert.equal(badCheck.json.validCount, 0);
  assert.equal(badCheck.json.questions.length, 0);
  const badErrorsFor = (row) => badCheck.json.errors.filter((err) => err.row === row).map((err) => err.message);
  assert.match(badErrorsFor(1).join(' | '), /5 à 400 caractères/);
  assert.match(badErrorsFor(2).join(' | '), /4 propositions/);
  assert.match(badErrorsFor(3).join(' | '), /Bonne réponse invalide/);
  assert.match(badErrorsFor(4).join(' | '), /objet JSON/);
  assert.match(badErrorsFor(5).join(' | '), /existe déjà dans ce quiz/);
  const badConfirm = await confirmImport({ quizId, content: JSON.stringify(badArray), fileName: 'bad.json' });
  assert.equal(badConfirm.status, 400);
  assert.equal(badConfirm.json.valid, false);
  assert.equal(countQuestions(quizId), 3, 'Aucune question ajoutée par le fichier invalide');

  // Structures JSON refusées proprement.
  for (const [label, content] of [
    ['syntaxe', '{ "questions": [ }'],
    ['racine', JSON.stringify({ foo: 'bar' })],
    ['vide', '[]'],
    ['questions vide', JSON.stringify({ questions: [] })],
    ['trop nombreuses', JSON.stringify(Array.from({ length: 501 }, (_, i) => ({ question: `Question numéro ${i} valide ?`, options: ['A', 'B', 'C', 'D'], correct: 'A' })))],
  ]) {
    const res = await preview({ quizId, content, fileName: 'questions.json' });
    assert.equal(res.status, 400, `${label} : ${res.text}`);
    assert.ok(res.json.error, `${label} : message d’erreur attendu`);
  }

  // Un tableau JSON simple (sans enveloppe) est accepté.
  const arrayImport = await confirmImport({
    quizId,
    content: JSON.stringify([{ question: 'Question ajoutée depuis un tableau JSON ?', options: ['Oui', 'Non', 'Peut-être', 'Jamais'], correct: 'A' }]),
    fileName: 'tableau.json',
  });
  assert.equal(arrayImport.status, 201, arrayImport.text);
  assert.equal(arrayImport.json.imported, 1);
  assert.equal(countQuestions(quizId), 4);
});

test('Import JSON : types stricts refusés (objets, tableaux, nombres) sans aucune écriture', { timeout: 30000 }, async () => {
  const quizId = await createQuiz('Quiz import types stricts', 'easy');
  const invalidItems = [
    { question: { texte: 'objet' }, options: ['A', 'B', 'C', 'D'], correct: 'A' },
    { question: 'Question avec des propositions objets ?', options: [{}, {}, {}, {}], correct: 'A' },
    { question: 'Question avec une explication objet ?', options: ['A', 'B', 'C', 'D'], correct: 'A', explanation: { x: 1 } },
    { question: 'Question avec une activation tableau ?', options: ['A', 'B', 'C', 'D'], correct: 'A', active: [] },
    { question: 'Question avec une bonne réponse tableau ?', options: ['A', 'B', 'C', 'D'], correct: [0] },
    { question: 'Question avec une difficulté tableau ?', options: ['A', 'B', 'C', 'D'], correct: 'A', difficulty: [] },
    { question: 123456, options: ['A', 'B', 'C', 'D'], correct: 'A' },
    { question: 'Question avec une proposition nombre ?', options: ['A', 2, 'C', 'D'], correct: 'A' },
    { question: 'Question avec une activation objet ?', options: ['A', 'B', 'C', 'D'], correct: 'A', active: {} },
    { question: 'Question avec une explication tableau ?', options: ['A', 'B', 'C', 'D'], correct: 'A', explanation: [] },
  ];
  const checked = await preview({ quizId, content: JSON.stringify(invalidItems), fileName: 'types.json' });
  assert.equal(checked.status, 200, checked.text);
  const report = checked.json;
  assert.equal(report.valid, false);
  assert.equal(report.validCount, 0);
  assert.equal(report.questions.length, 0);
  assert.equal(report.total, invalidItems.length);
  assert.deepEqual(report.errors.map((err) => err.row).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const messagesFor = (row) => report.errors.filter((err) => err.row === row).map((err) => err.message).join(' | ');
  assert.match(messagesFor(1), /question doit être un texte/);
  assert.match(messagesFor(2), /Chaque proposition doit être un texte/);
  assert.match(messagesFor(3), /explication doit être un texte/);
  assert.match(messagesFor(4), /« active » invalide/);
  assert.match(messagesFor(5), /bonne réponse doit être une lettre/);
  assert.match(messagesFor(6), /Difficulté invalide/);
  assert.match(messagesFor(7), /question doit être un texte/);
  assert.match(messagesFor(8), /Chaque proposition doit être un texte/);
  assert.match(messagesFor(9), /« active » invalide/);
  assert.match(messagesFor(10), /explication doit être un texte/);

  const refused = await confirmImport({ quizId, content: JSON.stringify(invalidItems), fileName: 'types.json' });
  assert.equal(refused.status, 400);
  assert.equal(refused.json.valid, false);
  assert.match(refused.json.error, /aucune question n’a été enregistrée/);
  assert.equal(countQuestions(quizId), 0);
  assert.equal(queryDb(server.dbPath, "SELECT COUNT(*) AS c FROM questions WHERE prompt LIKE '%[object Object]%'")[0].c, 0);
});

test('Import CSV : champ multiligne, ligne d’erreur exacte et séparateur tabulation', { timeout: 30000 }, async () => {
  const quizId = await createQuiz('Quiz import multiligne', 'medium');
  const csv = [
    'question,option_a,option_b,option_c,option_d,correct,explanation,difficulty,active',
    '"Question sur plusieurs lignes\navec un retour à la ligne ?",Un,Deux,Trois,Quatre,A,"Explication\nsur deux lignes",easy,true',
    'Non,Un,Deux,Trois,Quatre,A,,,',
    '',
  ].join('\n');
  const checked = await preview({ quizId, content: csv });
  assert.equal(checked.status, 200, checked.text);
  const report = checked.json;
  assert.equal(report.valid, false);
  assert.equal(report.total, 2);
  assert.equal(report.validCount, 1);
  assert.equal(report.questions.length, 1);
  assert.equal(report.questions[0].row, 2);
  assert.equal(report.questions[0].prompt, 'Question sur plusieurs lignes\navec un retour à la ligne ?');
  assert.equal(report.questions[0].explanation, 'Explication\nsur deux lignes');
  assert.equal(report.errors.length, 1);
  assert.equal(report.errors[0].row, 5, 'Ligne physique exacte malgré les retours à la ligne dans les guillemets');
  assert.match(report.errors[0].message, /5 à 400 caractères/);
  assert.equal(countQuestions(quizId), 0);

  const tabbed = [
    'question\toption_a\toption_b\toption_c\toption_d\tcorrect\texplanation\tdifficulty\tactive',
    'Quelle est la première lettre de l’alphabet ?\tA\tB\tC\tD\tA\tLa lettre A.\teasy\ttrue',
    '',
  ].join('\n');
  const tabCheck = await preview({ quizId, content: tabbed });
  assert.equal(tabCheck.status, 200, tabCheck.text);
  assert.equal(tabCheck.json.valid, true);
  assert.equal(tabCheck.json.validCount, 1);
  assert.equal(tabCheck.json.questions[0].prompt, 'Quelle est la première lettre de l’alphabet ?');
  assert.equal(tabCheck.json.questions[0].correctIndex, 0);
});
