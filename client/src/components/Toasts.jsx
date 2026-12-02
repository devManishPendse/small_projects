import React from 'react';
import Icon from './Icon.jsx';

export default function Toasts({ toasts }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <Icon name={t.kind === 'error' ? 'alert' : 'check'} size={16} /> {t.msg}
        </div>
      ))}
    </div>
  );
}
