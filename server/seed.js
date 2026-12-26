require('dotenv').config({ quiet: true });
const bcrypt = require('bcryptjs');
const { db, nowIso, periodKeyFor, getSetting, setSetting } = require('./db');

const DEMO_PASSWORD = 'Funzone2026!';

function mulberry32(seed) {
  let a = seed;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted(items, rand) {
  const total = items.reduce((s, it) => s + it.weight, 0);
  let r = rand() * total;
  for (const it of items) {
    r -= it.weight;
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

function isoDaysAgo(days, rand = Math.random) {
  const now = Date.now();
  const today = new Date();
  const startToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (days <= 0) {
    return new Date(startToday + rand() * Math.max(1000, now - startToday - 1000)).toISOString();
  }
  const start = startToday - days * 86400000;
  return new Date(start + rand() * 86400000 * 0.96).toISOString();
}

const QUIZZES = [
  {
    title: 'Culture Gaming — Échauffement',
    description: 'Les bases du jeu vidéo : consoles, héros et classiques. Parfait pour lancer ta soirée.',
    difficulty: 'easy',
    icon: 'gamepad',
    time_per_question: 20,
    points_per_correct: 10,
    xp_per_correct: 20,
    questions: [
      {
        prompt: 'Dans quelle série de jeux incarne-t-on un plombier moustachu nommé Mario ?',
        options: ['Minecraft', 'Super Mario', 'The Legend of Zelda', 'Sonic the Hedgehog'],
        correct_index: 1,
        explanation: 'Mario est la mascotte de Nintendo depuis Donkey Kong (1981) et Super Mario Bros. (1985).',
      },
      {
        prompt: 'Quelle entreprise a créé la console PlayStation ?',
        options: ['Nintendo', 'Sega', 'Sony', 'Microsoft'],
        correct_index: 2,
        explanation: 'La PlayStation est une console Sony, lancée au Japon en décembre 1994.',
      },
      {
        prompt: 'Quel jeu consiste à empiler des briques qui tombent pour compléter des lignes ?',
        options: ['Tetris', 'Pac-Man', 'Pong', 'Doom'],
        correct_index: 0,
        explanation: 'Tetris a été créé en 1984 par Alekseï Pajitnov.',
      },
      {
        prompt: 'Quel personnage jaune avale des pac-gommes dans un labyrinthe ?',
        options: ['Sonic', 'Pac-Man', 'Kirby', 'Pikachu'],
        correct_index: 1,
        explanation: 'Pac-Man est apparu en 1980 chez Namco.',
      },
      {
        prompt: 'Quelle entreprise fabrique la Nintendo Switch ?',
        options: ['Sony', 'Microsoft', 'Nintendo', 'Valve'],
        correct_index: 2,
        explanation: 'La Switch est une console hybride de Nintendo, sortie en mars 2017.',
      },
      {
        prompt: 'Combien de cases comporte un échiquier classique ?',
        options: ['36', '49', '64', '81'],
        correct_index: 2,
        explanation: 'Un échiquier compte 8 lignes de 8 cases, soit 64 cases.',
      },
    ],
  },
  {
    title: 'Nostalgie 2000 — Niveau intermédiaire',
    description: 'Consoles portables, hits en ligne et souvenirs des années 2000. Attention aux pièges !',
    difficulty: 'medium',
    icon: 'disc',
    time_per_question: 20,
    points_per_correct: 15,
    xp_per_correct: 30,
    questions: [
      {
        prompt: 'Quelle console portable de Nintendo est sortie en 2001 ?',
        options: ['Game Boy Color', 'Game Boy Advance', 'Nintendo DS', 'PSP'],
        correct_index: 1,
        explanation: 'La Game Boy Advance est sortie en 2001, avec ses boutons L et R et son écran large.',
      },
      {
        prompt: 'Quel jeu de tir tactique de Valve est sorti en 2012 ?',
        options: ['Counter-Strike: Source', 'Counter-Strike: Global Offensive', 'Half-Life 2', 'Team Fortress Classic'],
        correct_index: 1,
        explanation: 'CS:GO est sorti en août 2012 sur PC, puis sur consoles.',
      },
      {
        prompt: 'Quel est le nom du hérisson bleu rapide de Sega ?',
        options: ['Tails', 'Knuckles', 'Sonic', 'Shadow'],
        correct_index: 2,
        explanation: 'Sonic the Hedgehog est la mascotte de Sega depuis 1991.',
      },
      {
        prompt: 'Sur quelle plateforme The Legend of Zelda: Ocarina of Time est-il d’abord sorti ?',
        options: ['Nintendo 64', 'PlayStation', 'Dreamcast', 'GameCube'],
        correct_index: 0,
        explanation: 'Ocarina of Time est sorti sur Nintendo 64 en 1998.',
      },
      {
        prompt: 'Quelle série de jeux de rythme utilise un tapis de danse avec des flèches ?',
        options: ['Guitar Hero', 'Dance Dance Revolution', 'Rock Band', 'Beat Saber'],
        correct_index: 1,
        explanation: 'Dance Dance Revolution (DDR) de Konami se joue avec un tapis à quatre flèches.',
      },
      {
        prompt: 'Quel battle royale a popularisé les constructions et les danses en 2017-2018 ?',
        options: ['PUBG', 'Fortnite', 'Apex Legends', 'Among Us'],
        correct_index: 1,
        explanation: 'Fortnite est sorti en 2017 et est devenu un phénomène mondial en 2018.',
      },
    ],
  },
  {
    title: 'Maître du Game — Expert',
    description: 'Pour les vrais passionnés : histoire, studios et grands noms du jeu vidéo.',
    difficulty: 'hard',
    icon: 'crown',
    time_per_question: 25,
    points_per_correct: 25,
    xp_per_correct: 50,
    questions: [
      {
        prompt: 'En quelle année la toute première PlayStation est-elle sortie au Japon ?',
        options: ['1991', '1994', '1996', '2000'],
        correct_index: 1,
        explanation: 'La PlayStation originale est sortie au Japon le 3 décembre 1994.',
      },
      {
        prompt: 'Quel créateur japonais a imaginé Mario, Zelda et Donkey Kong ?',
        options: ['Hironobu Sakaguchi', 'Shigeru Miyamoto', 'Hidetaka Miyazaki', 'Yu Suzuki'],
        correct_index: 1,
        explanation: 'Shigeru Miyamoto est le père de Mario, Zelda et Donkey Kong chez Nintendo.',
      },
      {
        prompt: 'Quel était le nom de code de la Xbox 360 pendant son développement ?',
        options: ['Xenon', 'Durango', 'Scorpio', 'Infinity'],
        correct_index: 0,
        explanation: 'La Xbox 360 était connue sous le nom de code Xenon. Durango était la Xbox One.',
      },
      {
        prompt: 'Dans The Witcher 3, comment s’appelle la fille adoptive de Geralt ?',
        options: ['Yennefer', 'Triss', 'Ciri', 'Shani'],
        correct_index: 2,
        explanation: 'Ciri, la Lionne de Cintra, est liée à Geralt par la Loi de la Surprise.',
      },
      {
        prompt: 'Quel studio a développé le jeu Hades (2020) ?',
        options: ['Supergiant Games', 'Klei Entertainment', 'Team Cherry', 'Devolver Digital'],
        correct_index: 0,
        explanation: 'Hades est développé par Supergiant Games, aussi connu pour Bastion et Transistor.',
      },
      {
        prompt: 'Quel jeu a remporté le titre de Game of the Year aux Game Awards 2022 ?',
        options: ['Elden Ring', 'God of War Ragnarök', 'Stray', 'Horizon Forbidden West'],
        correct_index: 0,
        explanation: 'Elden Ring, développé par FromSoftware, a remporté le titre suprême en 2022.',
      },
    ],
  },
];

const MINIGAMES = [
  {
    slug: 'rps',
    name: 'Pierre-Feuille-Ciseaux',
    tagline: 'Défie l’IA en un clic',
    description: 'Choisis ton coup, l’ordinateur choisit le sien. Gagne la manche pour empocher la récompense complète.',
    icon: 'rps',
    reward_points: 15,
    reward_xp: 25,
    config: {},
    sort_order: 1,
  },
  {
    slug: 'riddles',
    name: 'Devinettes',
    tagline: 'Mets ton cerveau à l’épreuve',
    description: 'Résous des énigmes courtes et malines. Chaque devinette résolue rapporte des points et de l’XP.',
    icon: 'riddle',
    reward_points: 12,
    reward_xp: 24,
    config: {},
    sort_order: 2,
  },
  {
    slug: 'memory',
    name: 'Jeu de mémoire',
    tagline: 'Retrouve les paires',
    description: 'Mémorise les cartes et associe les six paires le plus vite possible, avec un minimum de coups.',
    icon: 'memory',
    reward_points: 30,
    reward_xp: 50,
    config: { pairs: 6 },
    sort_order: 3,
  },
  {
    slug: 'reflex',
    name: 'Test de réflexes',
    tagline: 'Plus rapide que l’éclair ?',
    description: 'Attends le signal vert, puis clique le plus vite possible. Trois manches, une moyenne.',
    icon: 'reflex',
    reward_points: 25,
    reward_xp: 40,
    config: { rounds: 3 },
    sort_order: 4,
  },
  {
    slug: 'tictactoe',
    name: 'Morpion',
    tagline: 'Bats l’IA en 3 coups',
    description: 'Alignement classique en 3×3. Tu joues les X, l’IA joue les O. Une victoire ou un nul rapporte des récompenses.',
    icon: 'tictactoe',
    reward_points: 30,
    reward_xp: 50,
    config: {},
    sort_order: 5,
  },
];

const RIDDLES = [
  {
    question: 'Plus j’en prends, plus j’en laisse derrière moi. Qui suis-je ?',
    answer: 'les pas|pas|des pas|mes pas|un pas|le pas',
    hint: 'Je marche devant toi, un pied après l’autre.',
  },
  {
    question: 'J’ai des villes, mais pas de maisons. Des forêts, mais pas d’arbres. Des rivières, mais pas d’eau. Qui suis-je ?',
    answer: 'une carte|la carte|carte|une carte géographique|la carte géographique',
    hint: 'On me déplie pour voyager.',
  },
  {
    question: 'Qu’est-ce qui devient plus grand à mesure qu’on lui enlève des choses ?',
    answer: 'un trou|le trou|trou|un puits|le puits',
    hint: 'Pense à ce que tu creuses.',
  },
  {
    question: 'Je vole sans ailes, je pleure sans yeux. Où que je passe, tout devient sombre. Qui suis-je ?',
    answer: 'un nuage|le nuage|nuage|les nuages|un nuage de pluie',
    hint: 'Il annonce souvent la pluie.',
  },
  {
    question: 'Combien de mois de l’année ont 28 jours ?',
    answer: '12|douze|tous|tous les mois|12 mois|douze mois|les 12|les douze',
    hint: 'Relis bien la question.',
  },
  {
    question: 'Un coq pond un œuf sur le sommet d’un toit incliné. De quel côté tombe l’œuf ?',
    answer: 'aucun|nulle part|il ne tombe pas|ne tombe pas|pas|le coq ne pond pas|il ne tombe pas du tout|aucun cote|aucun côté',
    hint: 'Un coq ne pond pas.',
  },
  {
    question: 'J’ai des dents mais je ne mords pas. Qui suis-je ?',
    answer: 'un peigne|le peigne|peigne|une fourchette|la fourchette|fourchette|une scie|la scie|scie',
    hint: 'Je sers à coiffer.',
  },
  {
    question: 'Quel mot de cinq lettres devient plus court quand on lui ajoute deux lettres ?',
    answer: 'court|le mot court|le court',
    hint: 'Réfléchis au sens du mot lui-même.',
  },
];

const CHALLENGES = [
  {
    title: 'Échauffement du jour',
    description: 'Termine un quiz, quel que soit ton score.',
    scope: 'daily',
    event: 'quiz_complete',
    target: 1,
    reward_points: 20,
    reward_xp: 40,
    icon: 'brain',
  },
  {
    title: 'Doigts agiles',
    description: 'Joue à 3 mini-jeux dans la journée.',
    scope: 'daily',
    event: 'mini_game_played',
    target: 3,
    reward_points: 25,
    reward_xp: 50,
    icon: 'gamepad',
  },
  {
    title: 'Oreille fine',
    description: 'Trouve 2 extraits au Blind Test.',
    scope: 'daily',
    event: 'blind_correct',
    target: 2,
    reward_points: 30,
    reward_xp: 60,
    icon: 'music',
  },
  {
    title: 'Machine à bonnes réponses',
    description: 'Donne 12 bonnes réponses dans les quiz de la semaine.',
    scope: 'weekly',
    event: 'quiz_correct',
    target: 12,
    reward_points: 80,
    reward_xp: 160,
    icon: 'target',
  },
  {
    title: 'Accro aux mini-jeux',
    description: 'Joue à 12 mini-jeux cette semaine.',
    scope: 'weekly',
    event: 'mini_game_played',
    target: 12,
    reward_points: 70,
    reward_xp: 140,
    icon: 'joystick',
  },
  {
    title: 'La roue tourne',
    description: 'Tente ta chance 3 fois à la roulette cette semaine.',
    scope: 'weekly',
    event: 'roulette_spin',
    target: 3,
    reward_points: 60,
    reward_xp: 120,
    icon: 'circle',
  },
  {
    title: 'Opération collective',
    description: 'La communauté doit disputer 30 parties en équipe.',
    scope: 'community',
    event: 'team_game',
    target: 30,
    reward_points: 120,
    reward_xp: 240,
    icon: 'users',
  },
  {
    title: 'Marathon FunZone',
    description: 'Cumulez 150 parties de mini-jeux en communauté.',
    scope: 'community',
    event: 'mini_game_played',
    target: 150,
    reward_points: 200,
    reward_xp: 400,
    icon: 'flame',
  },
];

const TRACKS = [
  {
    title: 'Néon Minuit',
    artist: 'FunZone Originals',
    audio_url: '/audio/blindtest/clip-01.wav',
    duration_seconds: 9,
    difficulty: 'medium',
  },
  {
    title: 'Pixel Sunrise',
    artist: 'FunZone Originals',
    audio_url: '/audio/blindtest/clip-02.wav',
    duration_seconds: 9,
    difficulty: 'easy',
  },
  {
    title: 'Abysses 2099',
    artist: 'FunZone Originals',
    audio_url: '/audio/blindtest/clip-03.wav',
    duration_seconds: 9,
    difficulty: 'hard',
  },
  {
    title: 'Hyperdrive',
    artist: 'FunZone Originals',
    audio_url: '/audio/blindtest/clip-04.wav',
    duration_seconds: 9,
    difficulty: 'medium',
  },
  {
    title: 'Café Cosmos',
    artist: 'FunZone Originals',
    audio_url: '/audio/blindtest/clip-05.wav',
    duration_seconds: 9,
    difficulty: 'easy',
  },
];

const SLICES = [
  { label: 'Bonus XP', description: 'Une petite dose d’XP pour continuer ta progression.', kind: 'xp', points: 0, xp: 30, weight: 20, color: '#7c3aed' },
  { label: 'Petit pactole', description: 'Des points et de l’XP, sans se fouler.', kind: 'bonus', points: 15, xp: 20, weight: 20, color: '#0891b2' },
  { label: 'Double dose', description: 'Le duo parfait : points et XP en quantité.', kind: 'bonus', points: 30, xp: 40, weight: 16, color: '#2563eb' },
  { label: 'Défi éclair', description: 'Un défi surprise qui rapporte gros en XP.', kind: 'challenge', points: 20, xp: 60, weight: 14, color: '#db2777' },
  { label: 'Coffre surprise', description: 'Un coffre bien garni tombe entre tes mains.', kind: 'bonus', points: 50, xp: 50, weight: 10, color: '#d97706' },
  { label: 'Méga bonus', description: 'Grosse récompense ! La roue t’a choisi.', kind: 'bonus', points: 60, xp: 80, weight: 8, color: '#9333ea' },
  { label: 'Jackpot', description: 'Le jackpot FunZone ! Profite-en bien.', kind: 'jackpot', points: 150, xp: 150, weight: 3, color: '#ca8a04' },
  { label: 'Consolation', description: 'Même la roue a un cœur : un petit bonus t’attend.', kind: 'bonus', points: 5, xp: 10, weight: 9, color: '#475569' },
];

// Catalogue de départ de la boutique (modifiable dans Administration → Boutique).
const DEFAULT_SHOP_ITEMS = [
  // Titres
  { category: 'title', name: 'Rookie', value: 'Rookie', description: 'Le premier titre pour marquer tes débuts dans l’arène.', price: 60, rarity: 'common', sort_order: 1 },
  { category: 'title', name: 'Chasseur de quiz', value: 'Chasseur de quiz', description: 'Pour ceux qui enchaînent les bonnes réponses.', price: 140, rarity: 'rare', sort_order: 2 },
  { category: 'title', name: 'Roi du Blind Test', value: 'Roi du Blind Test', description: 'Une oreille absolue et un titre à la hauteur.', price: 220, rarity: 'rare', sort_order: 3 },
  { category: 'title', name: 'Machine à défis', value: 'Machine à défis', description: 'Les défis quotidiens n’ont plus de secret pour toi.', price: 400, rarity: 'epic', sort_order: 4 },
  { category: 'title', name: 'Légende de FUNZONE', value: 'Légende de FUNZONE', description: 'Le titre ultime, réservé aux joueurs les plus déterminés.', price: 900, rarity: 'legendary', sort_order: 5 },
  // Couleurs de profil
  { category: 'color', name: 'Violet néon', value: '#a78bfa', description: 'Un violet lumineux, assorti à la signature FUNZONE.', price: 100, rarity: 'common', sort_order: 1 },
  { category: 'color', name: 'Cyan glacial', value: '#22d3ee', description: 'Frais, net et électrique.', price: 120, rarity: 'common', sort_order: 2 },
  { category: 'color', name: 'Rose fluo', value: '#f472b6', description: 'Impossible de rater ton profil avec ce rose.', price: 150, rarity: 'rare', sort_order: 3 },
  { category: 'color', name: 'Vert émeraude', value: '#34d399', description: 'Une touche précieuse pour ton profil.', price: 180, rarity: 'rare', sort_order: 4 },
  { category: 'color', name: 'Rouge braise', value: '#fb7185', description: 'Pour un profil qui ne passe pas inaperçu.', price: 220, rarity: 'epic', sort_order: 5 },
  { category: 'color', name: 'Or solaire', value: '#fbbf24', description: 'Brille en tête du classement.', price: 280, rarity: 'epic', sort_order: 6 },
  { category: 'color', name: 'Prisme légendaire', value: '#c084fc', description: 'La couleur des légendes de FUNZONE.', price: 600, rarity: 'legendary', sort_order: 7 },
  // Cadres d'avatar
  { category: 'frame', name: 'Cadre Ombre', value: 'shadow', description: 'Un cadre discret aux reflets sombres.', price: 80, rarity: 'common', sort_order: 1 },
  { category: 'frame', name: 'Cadre Néon', value: 'neon', description: 'Une bordure cyan qui brille dans le noir.', price: 150, rarity: 'rare', sort_order: 2 },
  { category: 'frame', name: 'Cadre Givré', value: 'frost', description: 'La glace recouvre ton avatar.', price: 200, rarity: 'rare', sort_order: 3 },
  { category: 'frame', name: 'Cadre Émeraude', value: 'emerald', description: 'Un éclat vert précieux autour de ton avatar.', price: 250, rarity: 'rare', sort_order: 4 },
  { category: 'frame', name: 'Cadre Pourpre', value: 'royal', description: 'Un cadre royal aux teintes pourpres.', price: 300, rarity: 'epic', sort_order: 5 },
  { category: 'frame', name: 'Cadre Flamme', value: 'flame', description: 'Les flammes dansent autour de ton avatar.', price: 350, rarity: 'epic', sort_order: 6 },
  { category: 'frame', name: 'Cadre Or', value: 'gold', description: 'Le cadre des champions.', price: 400, rarity: 'epic', sort_order: 7 },
  { category: 'frame', name: 'Cadre Galaxie', value: 'galaxy', description: 'Un cadre cosmique réservé aux collectionneurs.', price: 500, rarity: 'legendary', sort_order: 8 },
];

function insertDefaultShopItems() {
  const insert = db.prepare(
    `INSERT INTO shop_items (category, name, description, price, value, rarity, active, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
  );
  const byName = {};
  for (const item of DEFAULT_SHOP_ITEMS) {
    const result = insert.run(item.category, item.name, item.description, item.price, item.value, item.rarity, item.sort_order, nowIso());
    byName[item.name] = { ...item, id: Number(result.lastInsertRowid) };
  }
  return byName;
}

/**
 * Installe le catalogue de départ une seule fois (bases existantes créées avant la boutique).
 * Le drapeau évite de recréer les articles si l'administration vide volontairement la boutique.
 */
function ensureShopCatalog() {
  if (getSetting('shop_catalog_initialized') === '1') return false;
  if (db.prepare('SELECT COUNT(*) AS c FROM shop_items').get().c === 0) insertDefaultShopItems();
  setSetting('shop_catalog_initialized', '1');
  return true;
}

const USERS = [
  { username: 'admin', display_name: 'Rayan', email: 'admin@funzone.gg', role: 'admin', xp: 4520, points: 720, factor: 0.4, bio: 'Gardien de l’arène FunZone. Créateur de défis (parfois diaboliques).' },
  { username: 'nova', display_name: 'Nova', email: 'nova@funzone.gg', role: 'player', xp: 7340, points: 1240, factor: 1.0, bio: 'Chasseuse de bonnes réponses et reine des défis du jour. Toujours partante pour un Blind Test.' },
  { username: 'kaito', display_name: 'Kaito', email: 'kaito@funzone.gg', role: 'player', xp: 6820, points: 985, factor: 1.32, bio: 'Spécialiste des mini-jeux. Mon record de réflexes : 164 ms.' },
  { username: 'luma', display_name: 'Luma', email: 'luma@funzone.gg', role: 'player', xp: 5910, points: 860, factor: 0.92, bio: 'Fan de rétro gaming et de musiques synthwave.' },
  { username: 'zeyrox', display_name: 'Zeyrox', email: 'zeyrox@funzone.gg', role: 'player', xp: 4980, points: 720, factor: 0.8, bio: 'Capitaine d’équipe. Je ne lâche jamais une partie avant la dernière question.' },
  { username: 'pixelia', display_name: 'Pixelia', email: 'pixelia@funzone.gg', role: 'player', xp: 4120, points: 640, factor: 0.72, bio: 'Artiste pixel et collectionneuse de coffres surprises.' },
  { username: 'mochi', display_name: 'Mochi', email: 'mochi@funzone.gg', role: 'player', xp: 3370, points: 510, factor: 0.64, bio: 'Douce mais redoutable aux devinettes.' },
  { username: 'darko', display_name: 'Darko', email: 'darko@funzone.gg', role: 'player', xp: 2640, points: 390, factor: 0.55, bio: 'La nuit est mon terrain de jeu.' },
  { username: 'vortex', display_name: 'Vortex', email: 'vortex@funzone.gg', role: 'player', xp: 1850, points: 280, factor: 0.46, bio: 'Toujours à fond dans la roue des défis.' },
  { username: 'ally', display_name: 'Ally', email: 'ally@funzone.gg', role: 'player', xp: 1080, points: 190, factor: 0.38, bio: 'Nouvelle dans l’arène, prête à gravir le classement.' },
  { username: 'kira', display_name: 'Kira', email: 'kira@funzone.gg', role: 'player', xp: 520, points: 120, factor: 0.3, bio: 'Gamer du dimanche, championne du morpion.' },
  { username: 'nyx', display_name: 'Nyx', email: 'nyx@funzone.gg', role: 'player', xp: 240, points: 60, factor: 0.2, bio: 'En exploration.' },
];

// Contenu de base, identique en production et en démo : quiz, mini-jeux, devinettes,
// défis, extraits du Blind Test, cases de roulette et réglages par défaut.
function seedContent() {
  const now = new Date();
  const nowMs = now.getTime();

  // Quizzes & questions
  const quizzes = [];
  const insertQuiz = db.prepare(
    `INSERT INTO quizzes (title, description, difficulty, icon, time_per_question, points_per_correct, xp_per_correct, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );
  const insertQuestion = db.prepare(
    `INSERT INTO questions (quiz_id, prompt, options, correct_index, explanation, difficulty, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
  );
  for (const q of QUIZZES) {
    const res = insertQuiz.run(q.title, q.description, q.difficulty, q.icon, q.time_per_question, q.points_per_correct, q.xp_per_correct, nowIso());
    const quizId = Number(res.lastInsertRowid);
    quizzes.push({ ...q, id: quizId });
    for (const question of q.questions) {
      insertQuestion.run(quizId, question.prompt, JSON.stringify(question.options), question.correct_index, question.explanation, q.difficulty, nowIso());
    }
  }

  // Mini-jeux & devinettes
  const insertGame = db.prepare(
    `INSERT INTO mini_games (slug, name, tagline, description, icon, active, reward_points, reward_xp, config, sort_order)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
  );
  for (const g of MINIGAMES) {
    insertGame.run(g.slug, g.name, g.tagline, g.description, g.icon, g.reward_points, g.reward_xp, JSON.stringify(g.config), g.sort_order);
  }
  const insertRiddle = db.prepare('INSERT INTO riddles (question, answer, hint, active) VALUES (?, ?, ?, 1)');
  for (const r of RIDDLES) insertRiddle.run(r.question, r.answer, r.hint);

  // Défis
  const insertChallenge = db.prepare(
    `INSERT INTO challenges (title, description, scope, event, target, reward_points, reward_xp, icon, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );
  const challenges = [];
  for (const c of CHALLENGES) {
    const res = insertChallenge.run(c.title, c.description, c.scope, c.event, c.target, c.reward_points, c.reward_xp, c.icon, nowIso());
    challenges.push({ ...c, id: Number(res.lastInsertRowid) });
  }
  const challengeByTitle = Object.fromEntries(challenges.map((c) => [c.title, c]));

  // Blind test
  const insertTrack = db.prepare(
    'INSERT INTO blind_tracks (title, artist, audio_url, duration_seconds, difficulty, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
  );
  for (const t of TRACKS) insertTrack.run(t.title, t.artist, t.audio_url, t.duration_seconds, t.difficulty, nowIso());

  // Roulette
  const insertSlice = db.prepare(
    `INSERT INTO roulette_slices (label, description, kind, points, xp, weight, color, active, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );
  SLICES.forEach((s, i) => insertSlice.run(s.label, s.description, s.kind, s.points, s.xp, s.weight, s.color, i + 1));

  // Boutique : catalogue de départ (uniquement si la table est vide)
  let shopItemsByName = {};
  if (db.prepare('SELECT COUNT(*) AS c FROM shop_items').get().c === 0) {
    shopItemsByName = insertDefaultShopItems();
  } else {
    for (const item of db.prepare('SELECT * FROM shop_items').all()) shopItemsByName[item.name] = item;
  }
  setSetting('shop_catalog_initialized', '1');

  // Réglages par défaut (les variables Discord de .env restent lues à l'exécution, sans copie en base)
  if (!getSetting('roulette_daily_limit')) setSetting('roulette_daily_limit', '5');
  const savedSlices = db.prepare('SELECT * FROM roulette_slices ORDER BY sort_order').all();
  return { quizzes, challengeByTitle, savedSlices, nowMs, shopItemsByName };
}

// Comptes et historique de démonstration : uniquement en développement/test (SEED_DEMO=true).
function seedDemoData({ quizzes, challengeByTitle, savedSlices, nowMs, shopItemsByName = {} }) {
  const rand = mulberry32(20261225);
  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 10);

  const insertUser = db.prepare(
    `INSERT INTO users (username, email, password_hash, display_name, bio, role, xp, points, is_demo, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  );
  const userRows = [];
  USERS.forEach((u, i) => {
    const created = new Date(nowMs - (140 - i * 8) * 86400000).toISOString();
    const lastSeen = i === 0 ? nowIso() : new Date(nowMs - [0, 35 * 60000, 2.2 * 3600000, 4.5 * 3600000, 9 * 3600000, 22 * 3600000, 26 * 3600000, 30 * 3600000, 44 * 3600000, 52 * 3600000, 70 * 3600000, 96 * 3600000][i] || 5 * 86400000).toISOString();
    const res = insertUser.run(u.username, u.email, passwordHash, u.display_name, u.bio, u.role, u.xp, u.points, created, lastSeen);
    userRows.push({ ...u, id: Number(res.lastInsertRowid) });
  });
  const userByUsername = Object.fromEntries(userRows.map((u) => [u.username, u]));

  // Historique de jeu & transactions pour les classements
  const txTemplates = [
    { category: 'quiz', weight: 28, reason: () => `Quiz terminé — ${QUIZZES[Math.floor(rand() * QUIZZES.length)].title}`, minXp: 70, maxXp: 170, ratio: 0.5 },
    { category: 'minigame', weight: 24, reason: () => `Mini-jeu — ${MINIGAMES[Math.floor(rand() * MINIGAMES.length)].name}`, minXp: 20, maxXp: 55, ratio: 0.55 },
    { category: 'roulette', weight: 12, reason: () => 'Roulette des défis', minXp: 10, maxXp: 80, ratio: 0.7 },
    { category: 'blindtest', weight: 14, reason: () => 'Blind Test terminé', minXp: 40, maxXp: 95, ratio: 1.6 },
    { category: 'team', weight: 12, reason: () => 'Partie en équipe', minXp: 50, maxXp: 120, ratio: 0.45 },
    { category: 'challenge', weight: 10, reason: () => 'Défi réclamé', minXp: 40, maxXp: 160, ratio: 0.5 },
  ];

  const insertTx = db.prepare(
    `INSERT INTO point_transactions (user_id, points, xp, reason, category, ref_type, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertAttempt = db.prepare(
    `INSERT INTO quiz_attempts (user_id, quiz_id, score, correct_count, total_count, points_awarded, xp_awarded, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertPlay = db.prepare(
    `INSERT INTO mini_game_plays (user_id, game_slug, score, points_awarded, xp_awarded, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertBlindPlay = db.prepare(
    `INSERT INTO blind_plays (user_id, score, correct_count, total_count, points_awarded, xp_awarded, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertSpin = db.prepare(
    'INSERT INTO roulette_spins (user_id, slice_id, label, points, xp, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  userRows.forEach((u, idx) => {
    const factor = u.factor;
    const recentBoost = u.username === 'kaito' ? 1.22 : u.username === 'nova' ? 0.92 : 1;

    // Transactions sur 30 jours
    for (let day = 0; day < 30; day += 1) {
      const txCount = (factor > 0.55 && rand() < 0.75) || rand() < 0.35 ? 2 : 1;
      for (let k = 0; k < txCount; k += 1) {
        if (rand() > 0.35 + factor * 0.6) continue;
        const tpl = pickWeighted(txTemplates, rand);
        const boost = (day < 7 ? recentBoost : 1) * (0.72 + factor * 0.5);
        const xp = Math.max(5, Math.round((tpl.minXp + rand() * (tpl.maxXp - tpl.minXp)) * boost));
        const points = Math.max(2, Math.round(xp * tpl.ratio * (0.8 + rand() * 0.5)));
        insertTx.run(u.id, points, xp, tpl.reason(), tpl.category, tpl.category, null, isoDaysAgo(day, rand));
      }
    }

    // Quiz joués
    const attempts = Math.round(3 + factor * 13);
    for (let i = 0; i < attempts; i += 1) {
      const quiz = quizzes[Math.floor(rand() * quizzes.length)];
      const correct = Math.max(1, Math.min(6, Math.round(2 + rand() * 4)));
      const created = isoDaysAgo(Math.floor(rand() * 27), rand);
      insertAttempt.run(u.id, quiz.id, correct, correct, 6, correct * quiz.points_per_correct, correct * quiz.xp_per_correct, 45000 + Math.floor(rand() * 50000), created);
    }

    // Mini-jeux joués
    const plays = Math.round(5 + factor * 26);
    for (let i = 0; i < plays; i += 1) {
      const game = MINIGAMES[Math.floor(rand() * MINIGAMES.length)];
      const won = rand() < 0.45 + factor * 0.2;
      const points = Math.round(game.reward_points * (won ? 1 : 0.5));
      const xp = Math.round(game.reward_xp * (won ? 1 : 0.5));
      const score = game.slug === 'reflex' ? 160 + Math.floor(rand() * 220) : Math.floor(rand() * 90) + 10;
      insertPlay.run(u.id, game.slug, score, points, xp, JSON.stringify({ seeded: true, result: won ? 'win' : 'participation' }), isoDaysAgo(Math.floor(rand() * 26), rand));
    }

    // Blind test
    const blindCount = Math.max(0, Math.round(factor * 6 - 0.4 + rand()));
    for (let i = 0; i < blindCount; i += 1) {
      const correct = Math.max(1, Math.min(4, Math.round(1 + rand() * 3)));
      const score = correct * 100 + Math.floor(rand() * 180);
      insertBlindPlay.run(u.id, score, correct, 4, score, correct * 55, isoDaysAgo(Math.floor(rand() * 24), rand));
    }

    // Roulette
    const spinCount = Math.max(0, Math.round(factor * 4 - 0.3 + rand()));
    for (let i = 0; i < spinCount; i += 1) {
      const s = savedSlices[Math.floor(rand() * savedSlices.length)];
      insertSpin.run(u.id, s.id, s.label, s.points, s.xp, isoDaysAgo(Math.floor(rand() * 20), rand));
    }
  });

  // Progression de démos (Nova et Kaito) pour les défis
  const insertProgress = db.prepare(
    `INSERT INTO challenge_progress (user_id, challenge_id, period_key, progress, claimed, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, challenge_id, period_key) DO UPDATE SET progress = excluded.progress, claimed = excluded.claimed`
  );
  const nova = userByUsername.nova;
  const kaito = userByUsername.kaito;
  const seededProgress = [
    [nova, 'Échauffement du jour', 1, 0],
    [nova, 'Doigts agiles', 1, 0],
    [nova, 'Oreille fine', 1, 0],
    [nova, 'Machine à bonnes réponses', 7, 0],
    [nova, 'Accro aux mini-jeux', 4, 0],
    [nova, 'La roue tourne', 1, 0],
    [kaito, 'Échauffement du jour', 1, 0],
    [kaito, 'Doigts agiles', 3, 1],
    [kaito, 'Oreille fine', 2, 0],
    [kaito, 'Machine à bonnes réponses', 11, 0],
    [kaito, 'Accro aux mini-jeux', 9, 0],
    [kaito, 'La roue tourne', 2, 0],
    [userByUsername.luma, 'Échauffement du jour', 1, 1],
    [userByUsername.luma, 'Machine à bonnes réponses', 6, 0],
    [userByUsername.zeyrox, 'Doigts agiles', 2, 0],
  ];
  for (const [u, title, progress, claimed] of seededProgress) {
    const ch = challengeByTitle[title];
    if (!ch) continue;
    insertProgress.run(u.id, ch.id, periodKeyFor(ch.scope), progress, claimed, nowIso());
  }
  const communityProgress = [
    ['Opération collective', 14],
    ['Marathon FunZone', 62],
  ];
  for (const [title, progress] of communityProgress) {
    const ch = challengeByTitle[title];
    if (ch) db.prepare('INSERT INTO community_progress (challenge_id, progress, updated_at) VALUES (?, ?, ?)').run(ch.id, progress, nowIso());
  }

  // Salon terminé (historique) + salon en attente avec invitation
  const insertRoom = db.prepare(
    `INSERT INTO rooms (code, name, host_id, team_count, team_names, max_players, status, current_round, result, created_at, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertRoomPlayer = db.prepare('INSERT INTO room_players (room_id, user_id, team, score, joined_at) VALUES (?, ?, ?, ?, ?)');

  const oldDate = new Date(nowMs - 2 * 86400000).toISOString();
  const finishedResult = {
    rounds: 5,
    teamScores: [
      { team: 0, name: 'Néon Squad', score: 1200 },
      { team: 1, name: 'Cyber Wolves', score: 1110 },
    ],
    winnerTeams: [0],
    mvp: { userId: nova.id, displayName: nova.display_name, score: 640 },
    endedAt: new Date(nowMs - 2 * 86400000 + 3600000).toISOString(),
  };
  const roomRes = insertRoom.run('V9K2QX', 'Clash du vendredi soir', userByUsername.admin.id, 2, JSON.stringify(['Néon Squad', 'Cyber Wolves']), 8, 'finished', 5, JSON.stringify(finishedResult), oldDate, finishedResult.endedAt);
  const finishedRoomId = Number(roomRes.lastInsertRowid);
  insertRoomPlayer.run(finishedRoomId, nova.id, 0, 640, oldDate);
  insertRoomPlayer.run(finishedRoomId, kaito.id, 0, 560, oldDate);
  insertRoomPlayer.run(finishedRoomId, userByUsername.luma.id, 1, 590, oldDate);
  insertRoomPlayer.run(finishedRoomId, userByUsername.zeyrox.id, 1, 520, oldDate);
  db.prepare('INSERT INTO room_results (room_id, summary, created_at) VALUES (?, ?, ?)').run(finishedRoomId, JSON.stringify(finishedResult), finishedResult.endedAt);

  const lobbyDate = new Date(nowMs - 3 * 3600000).toISOString();
  const lobbyRes = insertRoom.run('K7M2QX', 'Tournoi express', kaito.id, 2, JSON.stringify(['Les Éclairs', 'Les Ombres']), 8, 'lobby', 0, null, lobbyDate, null);
  const lobbyId = Number(lobbyRes.lastInsertRowid);
  insertRoomPlayer.run(lobbyId, kaito.id, 0, 0, lobbyDate);
  insertRoomPlayer.run(lobbyId, userByUsername.luma.id, 1, 0, lobbyDate);
  insertRoomPlayer.run(lobbyId, userByUsername.mochi.id, 1, 0, lobbyDate);
  db.prepare('INSERT INTO room_invites (room_id, user_id, invited_by, status, created_at) VALUES (?, ?, ?, ?, ?)').run(lobbyId, nova.id, kaito.id, 'pending', lobbyDate);

  // Collection de démonstration : quelques articles achetés et équipés pour animer les profils.
  const demoLooks = [
    { username: 'nova', title: 'Légende de FUNZONE', color: 'Rose fluo', frame: 'Cadre Galaxie' },
    { username: 'kaito', title: 'Chasseur de quiz', frame: 'Cadre Néon' },
    { username: 'luma', color: 'Cyan glacial', frame: 'Cadre Givré' },
    { username: 'pixelia', title: 'Rookie', frame: 'Cadre Or' },
  ];
  const insertInventory = db.prepare('INSERT OR IGNORE INTO user_inventory (user_id, item_id, price_paid, purchased_at) VALUES (?, ?, ?, ?)');
  const slots = { title: 'equipped_title_id', color: 'equipped_color_id', frame: 'equipped_frame_id' };
  demoLooks.forEach((look, index) => {
    const owner = userByUsername[look.username];
    if (!owner) return;
    for (const slot of ['title', 'color', 'frame']) {
      const item = look[slot] ? shopItemsByName[look[slot]] : null;
      if (!item) continue;
      insertInventory.run(owner.id, item.id, item.price, new Date(nowMs - (12 - index) * 86400000).toISOString());
      db.prepare(`UPDATE users SET ${slots[slot]} = ? WHERE id = ?`).run(item.id, owner.id);
    }
  });
}

function seedAll() {
  seedDemoData(seedContent());
}

// En production (sans SEED_DEMO), une base vide reçoit le contenu de base et
// un compte administrateur créé depuis ADMIN_EMAIL / ADMIN_PASSWORD (.env).
const ADMIN_PASSWORD_MIN = 12;

// Validation commune à la création depuis .env (seed) et à la commande npm run admin.
function validateAdminFields({ email, password, username, displayName }) {
  const clean = {
    email: String(email || '').trim().toLowerCase(),
    password: typeof password === 'string' ? password : '',
    username: String(username || '').trim().toLowerCase(),
    displayName: String(displayName || '').trim().slice(0, 24),
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email) || clean.email.length > 120) {
    throw new Error('ADMIN_EMAIL (ou --email) manquant ou invalide.');
  }
  if (clean.password.length < ADMIN_PASSWORD_MIN || clean.password.length > 72) {
    throw new Error(`Le mot de passe administrateur doit contenir entre ${ADMIN_PASSWORD_MIN} et 72 caractères (ADMIN_PASSWORD ou --password).`);
  }
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(clean.username)) {
    throw new Error('ADMIN_USERNAME (ou --username) invalide : 3 à 20 caractères, lettres, chiffres, _.');
  }
  if (clean.displayName.length < 2) {
    throw new Error('ADMIN_DISPLAY_NAME (ou --display-name) doit contenir au moins 2 caractères.');
  }
  return clean;
}

function normalizeAdminEnv(env = process.env) {
  return validateAdminFields({
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_PASSWORD,
    username: env.ADMIN_USERNAME || 'admin',
    displayName: env.ADMIN_DISPLAY_NAME || 'Administrateur',
  });
}

function createAdminFromEnv() {
  const existingAdmin = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'").get().c;
  if (existingAdmin > 0) return null;
  const { email, password, username, displayName } = normalizeAdminEnv();
  if (db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email)) {
    throw new Error('ADMIN_USERNAME ou ADMIN_EMAIL est déjà utilisé par un autre compte.');
  }
  const now = nowIso();
  const hash = bcrypt.hashSync(password, 12);
  const res = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, display_name, role, xp, points, is_demo, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, 'admin', 0, 0, 0, ?, ?)`
    )
    .run(username, email, hash, displayName, now, now);
  return { id: Number(res.lastInsertRowid), username, email };
}

function demoSeedEnabled() {
  return process.env.SEED_DEMO === 'true';
}

// Les comptes de démo partagent un mot de passe public : jamais en production.
function assertDemoAllowed(demo) {
  if (demo && process.env.NODE_ENV === 'production') {
    throw new Error('SEED_DEMO=true est interdit avec NODE_ENV=production. Retire SEED_DEMO (ou passe NODE_ENV=development) pour les données de démo.');
  }
}

function ensureSeeded() {
  assertDemoAllowed(demoSeedEnabled());
  const row = db.prepare('SELECT COUNT(*) AS c FROM users').get();
  if (row.c > 0) return false;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (demoSeedEnabled()) {
      seedAll();
    } else {
      seedContent();
      createAdminFromEnv();
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

function resetAndSeed({ demo = demoSeedEnabled() } = {}) {
  assertDemoAllowed(demo);
  // Valide les variables ADMIN_* avant toute suppression quand on n'est pas en démo.
  if (!demo) normalizeAdminEnv();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    const tables = [
      'room_results', 'room_invites', 'room_players', 'rooms', 'roulette_spins', 'roulette_slices',
      'blind_plays', 'blind_sessions', 'blind_tracks', 'point_transactions', 'community_progress',
      'challenge_progress', 'challenges', 'mini_game_plays', 'riddle_solves', 'riddles', 'mini_games',
      'quiz_answers', 'quiz_attempts', 'questions', 'quizzes', 'oauth_states', 'discord_link_codes',
      'user_inventory', 'shop_items', 'sessions', 'settings', 'users',
    ];
    for (const t of tables) db.exec(`DELETE FROM ${t}`);
    try { db.exec('DELETE FROM sqlite_sequence'); } catch { /* ignore */ }
    if (demo) {
      seedAll();
    } else {
      seedContent();
      createAdminFromEnv();
    }
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    db.exec('PRAGMA foreign_keys = ON');
    throw err;
  }
}

module.exports = { ensureSeeded, ensureShopCatalog, resetAndSeed, createAdminFromEnv, normalizeAdminEnv, validateAdminFields, DEMO_PASSWORD };

if (require.main === module) {
  const demo = process.argv.includes('--demo') || demoSeedEnabled();
  if (process.argv.includes('--reset')) {
    resetAndSeed({ demo });
    console.log(demo ? 'Base réinitialisée avec les données de démonstration.' : 'Base réinitialisée : contenu de base et compte administrateur (.env).');
  } else {
    const seeded = ensureSeeded();
    console.log(
      seeded
        ? (demo ? 'Base initialisée avec les données de démonstration.' : 'Base initialisée : contenu de base et compte administrateur (.env).')
        : 'La base contient déjà des données.'
    );
  }
}
