import { Link } from 'react-router-dom';

export function LogoMark({ size = 38 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo-mark">
      <rect x="7" y="9" width="50" height="50" rx="16" fill="#1f2a4a" />
      <rect x="5" y="5" width="50" height="50" rx="16" fill="#ffcb45" stroke="#1f2a4a" strokeWidth="4" />
      <path d="M15 15.5c2-2 5-3.2 8-3.6" stroke="#fffdf8" strokeWidth="3.2" strokeLinecap="round" fill="none" opacity="0.9" />
      <path
        d="M36 11 19 34h9.5l-2 15 19-23H35l1-15Z"
        fill="#fffdf8"
        stroke="#1f2a4a"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <circle cx="28.7" cy="24.3" r="1.9" fill="#1f2a4a" />
      <circle cx="32.9" cy="24.1" r="1.9" fill="#1f2a4a" />
      <path d="M28.2 27.7q2.7 2.4 5.4 0.2" stroke="#1f2a4a" strokeWidth="2" strokeLinecap="round" fill="none" />
      <circle cx="25.6" cy="27.6" r="1.2" fill="#ff6b5a" opacity="0.85" />
      <circle cx="35.2" cy="27.2" r="1.2" fill="#ff6b5a" opacity="0.85" />
    </svg>
  );
}

export default function Logo({ to = '/', compact = false }) {
  const content = (
    <>
      <LogoMark size={compact ? 32 : 40} />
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
