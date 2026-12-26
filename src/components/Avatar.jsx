const PALETTES = [
  ['#ffd66b', '#ffbe4d'],
  ['#8fe3ff', '#5ecbf7'],
  ['#9af0cd', '#66e0b3'],
  ['#ffb1c8', '#ff8fb3'],
  ['#c3b2ff', '#a58bff'],
  ['#ffb38a', '#ff906c'],
  ['#ffe08a', '#ffd166'],
  ['#a9d4ff', '#7fb8ff'],
  ['#8fe9e0', '#61d8cd'],
  ['#f7b6e0', '#ef98d0'],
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
