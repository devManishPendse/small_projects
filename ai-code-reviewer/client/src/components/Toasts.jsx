import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { IconAlert, IconCheck, IconInfo } from './Icons.jsx';

const ToastContext = createContext({ toast: () => {} });
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const nextId = useRef(1);

  const toast = useCallback((message, type = 'success') => {
    const id = nextId.current++;
    setItems((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), type === 'error' ? 6500 : 3200);
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);
  const Icon = { success: IconCheck, error: IconAlert, info: IconInfo };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite" aria-atomic="false">
        {items.map((t) => {
          const I = Icon[t.type] ?? IconInfo;
          return (
            <div key={t.id} className={`toast toast-${t.type}`}>
              <I size={16} />
              <span>{t.message}</span>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
