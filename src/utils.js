export function formatNumber(n) {
  return new Intl.NumberFormat('fr-FR').format(Number(n) || 0);
}

export function formatDate(value, options = {}) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', ...options });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(value) {
  if (!value) return '';
  const date = new Date(value);
  const seconds = Math.max(1, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'à l’instant';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'hier';
  if (days < 30) return `il y a ${days} j`;
  return formatDate(value);
}

export const DIFFICULTY = {
  easy: { label: 'Facile', className: 'easy' },
  medium: { label: 'Intermédiaire', className: 'medium' },
  hard: { label: 'Difficile', className: 'hard' },
};

export function difficultyInfo(value) {
  return DIFFICULTY[value] || DIFFICULTY.easy;
}

export const EVENT_LABELS = {
  quiz_complete: 'Terminer un quiz',
  quiz_correct: 'Bonnes réponses de quiz',
  mini_game_played: 'Parties de mini-jeux',
  rps_win: 'Victoires au Pierre-Feuille-Ciseaux',
  riddle_solved: 'Devinettes résolues',
  memory_complete: 'Parties de mémoire terminées',
  reflex_play: 'Tests de réflexes terminés',
  ttt_win: 'Victoires au Morpion',
  blind_correct: 'Bonnes réponses au Blind Test',
  blind_complete: 'Parties de Blind Test terminées',
  roulette_spin: 'Tours de roulette',
  roulette_reward: 'Cases récompense de la roulette',
  team_game: 'Parties en équipe terminées',
};

export const SCOPE_LABELS = {
  daily: 'Quotidien',
  weekly: 'Hebdomadaire',
  community: 'Communauté',
};

export const CATEGORY_META = {
  quiz: { label: 'Quiz', icon: 'brain' },
  minigame: { label: 'Mini-jeu', icon: 'gamepad' },
  blindtest: { label: 'Blind Test', icon: 'music' },
  roulette: { label: 'Roulette', icon: 'circle' },
  team: { label: 'Équipe', icon: 'users' },
  challenge: { label: 'Défi', icon: 'trophy' },
  admin: { label: 'Administration', icon: 'shield' },
  bot: { label: 'Bot Discord', icon: 'bot' },
  shop: { label: 'Boutique', icon: 'award' },
};

export function signed(n) {
  const value = Number(n) || 0;
  return `${value > 0 ? '+' : ''}${formatNumber(value)}`;
}

export function loadLabel(difficulty = 'easy') {
  return difficultyInfo(difficulty).label;
}

export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback ci-dessous */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
