import { AlertTriangle, RotateCw, X } from 'lucide-react';

export default function ErrorBanner({ message, onRetry, onDismiss, tone = 'danger' }) {
  return (
    <div className={`banner banner--${tone}`} role="alert">
      <AlertTriangle size={18} aria-hidden="true" className="banner__icon" />
      <p className="banner__text">{message}</p>
      {onRetry && (
        <button type="button" className="btn btn--sm btn--secondary" onClick={onRetry}>
          <RotateCw size={14} aria-hidden="true" /> Retry
        </button>
      )}
      {onDismiss && (
        <button type="button" className="icon-btn icon-btn--sm" onClick={onDismiss} aria-label="Dismiss message">
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
