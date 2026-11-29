import { RotateCw } from 'lucide-react';
import ActionCard from './ActionCard.jsx';

export default function ChatMessage({ message, onRetry, disabled }) {
  const mine = message.role === 'user';
  return (
    <div className={`msg msg--${mine ? 'user' : 'bot'}${message.error ? ' msg--error' : ''}`}>
      <div className="msg__bubble">
        <p className="msg__text">{message.content}</p>
        {message.error && (
          <button type="button" className="btn btn--sm btn--secondary msg__retry" onClick={() => onRetry(message.id)} disabled={disabled}>
            <RotateCw size={14} aria-hidden="true" /> Retry
          </button>
        )}
      </div>
      {message.actions?.length > 0 && (
        <div className="msg__actions">
          {message.actions.map((action, i) => (
            <ActionCard key={`${action.type}-${action.task?.id ?? i}`} action={action} />
          ))}
        </div>
      )}
    </div>
  );
}
