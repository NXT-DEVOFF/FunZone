import { useEffect } from 'react';
import { LoaderCircle, Sparkles, Star, X, Zap } from 'lucide-react';
import { difficultyInfo, formatNumber } from '../utils.js';

export function Spinner({ label = 'Chargement…', full = false }) {
  return (
    <div className={`spinner-wrap ${full ? 'full' : ''}`} role="status">
      <LoaderCircle className="spin" size={28} />
      <span>{label}</span>
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, actions, icon }) {
  return (
    <header className="page-header">
      <div className="page-header-copy">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-desc">{description}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  );
}

export function XPBar({ user, showLabels = true }) {
  if (!user) return null;
  const percent = Math.max(0, Math.min(100, user.xpProgress || 0));
  return (
    <div className="xp-wrap">
      <div className="xp-top">
        <span className="xp-level"><Zap size={13} /> Niveau {user.level}</span>
        {showLabels && (
          <span className="xp-numbers">
            {formatNumber(user.xpIntoLevel)} / {formatNumber(user.xpForNext)} XP
          </span>
        )}
      </div>
      <div className="xp-track" role="progressbar" aria-valuenow={percent} aria-valuemin="0" aria-valuemax="100" aria-label="Progression d’expérience">
        <div className="xp-fill" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function RewardPills({ points = 0, xp = 0, size = 'md' }) {
  return (
    <span className={`reward-pills ${size}`}>
      {points > 0 && (
        <span className="pill pill-points"><Sparkles size={13} /> +{formatNumber(points)} pts</span>
      )}
      {xp > 0 && (
        <span className="pill pill-xp"><Zap size={13} /> +{formatNumber(xp)} XP</span>
      )}
    </span>
  );
}

export function DifficultyBadge({ difficulty }) {
  const info = difficultyInfo(difficulty);
  return <span className={`badge diff-${info.className}`}><Star size={12} /> {info.label}</span>;
}

export function EmptyState({ icon, title, children, action }) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function InlineLoader({ label = 'Chargement…' }) {
  return (
    <div className="inline-loader">
      <LoaderCircle className="spin" size={18} /> {label}
    </div>
  );
}
