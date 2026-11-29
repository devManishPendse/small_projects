import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, X } from 'lucide-react';

const ToastContext = createContext(null);
const AUTO_DISMISS_MS = 6000;
const LINK_DISMISS_MS = 12000; // long enough to reach the "Open" link by keyboard
const STICKY = Infinity; // errors stay until dismissed

const dismissAfter = (toast) => toast.duration ?? (toast.tone === 'error' ? STICKY : toast.href ? LINK_DISMISS_MS : AUTO_DISMISS_MS);

let counter = 0;

function Toast({ toast, onDismiss }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  // The countdown restarts from zero each time the pointer or keyboard leaves, so it can never expire mid-read.
  useEffect(() => {
    if (paused || !Number.isFinite(toast.duration)) return undefined;
    const timer = setTimeout(() => onDismiss(toast.id), toast.duration);
    return () => clearTimeout(timer);
  }, [paused, toast.id, toast.duration, onDismiss]);

  return (
    <div
      className={`toast toast--${toast.tone}`}
      role={toast.tone === 'error' ? 'alert' : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {toast.tone === 'error' ? <AlertCircle size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
      <span className="toast__message">{toast.message}</span>
      {toast.href && (
        <a className="toast__link" href={toast.href} target="_blank" rel="noopener noreferrer">
          Open <ExternalLink size={13} aria-hidden="true" />
          <span className="sr-only"> in Google Calendar (opens in a new tab)</span>
        </a>
      )}
      <button type="button" className="icon-btn icon-btn--sm toast__close" onClick={() => onDismiss(toast.id)} aria-label="Dismiss notification">
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const push = useCallback(
    (toast) => {
      const id = ++counter;
      setToasts((list) => [...list.slice(-3), { id, ...toast, duration: dismissAfter(toast) }]);
    },
    [],
  );

  const api = useMemo(
    () => ({
      success: (message, options) => push({ message, tone: 'success', ...options }),
      error: (message, options) => push({ message, tone: 'error', ...options }),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-region" role="status" aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
