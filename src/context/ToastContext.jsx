import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  // action facultative : { label, to } affiche un lien (ex. « Voir ») dans le toast.
  const toast = useCallback((message, type = 'success', duration = 3800, action = null) => {
    counter.current += 1;
    const id = counter.current;
    setToasts((list) => [...list.slice(-3), { id, message, type, action }]);
    window.setTimeout(() => dismiss(id), duration);
    return id;
  }, [dismiss]);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => {
          const Icon = t.type === 'error' ? AlertCircle : t.type === 'info' ? Info : CheckCircle2;
          return (
            <div key={t.id} className={`toast toast-${t.type}`} role="status">
              <Icon size={18} />
              <span>{t.message}</span>
              {t.action?.to && (
                <Link className="toast-action" to={t.action.to} onClick={() => dismiss(t.id)}>
                  {t.action.label}
                </Link>
              )}
              <button type="button" onClick={() => dismiss(t.id)} aria-label="Fermer la notification">
                <X size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast doit être utilisé dans ToastProvider');
  return ctx;
}
