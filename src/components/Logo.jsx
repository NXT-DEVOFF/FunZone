import { useId } from 'react';
import { Link } from 'react-router-dom';

export function LogoMark({ size = 38 }) {
  const uid = useId().replace(/:/g, '');
  const ringId = `fz-ring-${uid}`;
  const plateId = `fz-plate-${uid}`;
  const boltId = `fz-bolt-${uid}`;

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id={ringId} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#c084fc" />
          <stop offset="0.5" stopColor="#6366f1" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
        <linearGradient id={plateId} x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#121a3a" />
          <stop offset="1" stopColor="#060812" />
        </linearGradient>
        <linearGradient id={boltId} x1="20" y1="12" x2="44" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f5f0ff" />
          <stop offset="0.45" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <path
        d="M32 3 55.5 14.2v24.3L32 61 8.5 38.5V14.2L32 3Z"
        fill={`url(#${plateId})`}
        stroke={`url(#${ringId})`}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M32 8.3 50.8 17.2v20.2L32 54.2 13.2 37.4V17.2L32 8.3Z"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.1"
        strokeWidth="1"
      />
      <path d="M38 10.5 15.5 36.2h12.6L25 54l24-27.5H35.8L38 10.5Z" fill={`url(#${boltId})`} />
    </svg>
  );
}

export default function Logo({ to = '/', compact = false }) {
  const content = (
    <>
      <LogoMark size={compact ? 32 : 38} />
      {!compact && (
        <span className="logo-text">
          FUN<span>ZONE</span>
        </span>
      )}
    </>
  );
  if (to) {
    return (
      <Link to={to} className="logo" aria-label="FunZone — Accueil">
        {content}
      </Link>
    );
  }
  return <div className="logo">{content}</div>;
}
