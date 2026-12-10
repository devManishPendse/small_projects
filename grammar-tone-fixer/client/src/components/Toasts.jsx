import React from 'react';
import { CheckIcon, AlertIcon } from './Icons.jsx';

export default function Toasts({ toasts }) {
  return (
    <div className="toasts" role="status" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {t.kind === 'error' ? <AlertIcon width={16} height={16} /> : <CheckIcon width={16} height={16} />}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
