import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { IconCheck, IconAlert, IconInfo, IconX } from './icons.jsx';

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

/** Provides toast(message, kind) to the tree and renders the live region. */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((message, kind = 'success') => {
    const id = nextId.current++;
    setToasts((t) => [...t.slice(-3), { id, message, kind }]);
    setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 3500);
  }, [dismiss]);
  const value = useMemo(() => toast, [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
            {t.kind === 'success' ? <IconCheck size={18} /> : t.kind === 'error' ? <IconAlert size={18} /> : <IconInfo size={18} />}
            <span>{t.message}</span>
            <button type="button" className="icon-btn toast-close" onClick={() => dismiss(t.id)} aria-label="Dismiss notification"><IconX size={16} /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
