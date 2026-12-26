const PALETTES = [
  ['#8b5cf6', '#22d3ee'],
  ['#f472b6', '#8b5cf6'],
  ['#3b82f6', '#22d3ee'],
  ['#f59e0b', '#ec4899'],
  ['#10b981', '#3b82f6'],
  ['#a855f7', '#ec4899'],
  ['#06b6d4', '#6366f1'],
  ['#ef4444', '#f59e0b'],
  ['#14b8a6', '#a3e635'],
  ['#6366f1', '#e879f9'],
];

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export default function Avatar({ user, size = 44, className = '' }) {
  const name = user?.displayName || user?.username || 'Joueur';
  // Cadre d'avatar acheté en boutique (clé validée côté serveur, rendu par .frame-<clé>).
  const frame = user?.equipped?.frame?.value;
  const frameClass = typeof frame === 'string' && /^[a-z0-9-]+$/.test(frame) ? ` with-frame frame-${frame}` : '';
  const seed = String(user?.id ?? name);
  const [from, to] = PALETTES[hashString(seed) % PALETTES.length];
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || '?';

  const style = {
    width: size,
    height: size,
    minWidth: size,
    fontSize: Math.max(11, Math.round(size * 0.36)),
    background: `linear-gradient(135deg, ${from}, ${to})`,
  };

  if (user?.avatarUrl) {
    return (
      <span className={`avatar avatar-img ${className}${frameClass}`.trim()} style={{ width: size, height: size, minWidth: size }}>
        <img src={user.avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
      </span>
    );
  }
  return (
    <span className={`avatar ${className}${frameClass}`.trim()} style={style} aria-hidden="true">
      {initials}
    </span>
  );
}
