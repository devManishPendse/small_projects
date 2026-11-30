import { memo } from 'react';
import { CalendarDays, ExternalLink, Pencil, Repeat } from 'lucide-react';
import { formatTimeRange } from '../lib/dates.js';
import { EventBadge, KindIcon, PriorityPill, ReminderChip } from './TaskBadges.jsx';
import DeleteButton from './DeleteButton.jsx';

function TaskRow({ task, overdue, onToggle, onEdit, onDelete }) {
  const done = task.status === 'done';
  const readOnly = !task.managed;

  return (
    <li data-task-id={task.id} className={`task${done ? ' is-done' : ''}${readOnly ? ' is-readonly' : ''}`}>
      <div className="task__lead">
        {readOnly ? (
          <span className="task__event-icon" aria-hidden="true">
            {task.recurring ? <Repeat size={16} /> : <CalendarDays size={16} />}
          </span>
        ) : (
          <label className="check">
            <input type="checkbox" checked={done} onChange={() => onToggle(task)} />
            <span className="check__box" aria-hidden="true" />
            <span className="sr-only">Mark &ldquo;{task.title}&rdquo; as {done ? 'not done' : 'done'}</span>
          </label>
        )}
      </div>

      <div className="task__main">
        <div className="task__title-row">
          {!readOnly && <KindIcon kind={task.kind} size={15} />}
          <h3 className="task__title">{task.title}</h3>
        </div>
        {task.description && <p className="task__desc">{task.description}</p>}
        <div className="task__meta">
          <span className={`chip chip--time${overdue ? ' chip--overdue' : ''}`}>
            {formatTimeRange(task)}
            {overdue && <strong> - Overdue</strong>}
          </span>
          {readOnly ? <EventBadge recurring={task.recurring} /> : <PriorityPill priority={task.priority} />}
          {!readOnly && <ReminderChip minutes={task.reminderMinutes} />}
          {task.htmlLink && (
            <a className="task__link" href={task.htmlLink} target="_blank" rel="noopener noreferrer">
              Open in Google Calendar <ExternalLink size={12} aria-hidden="true" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </div>
      </div>

      {!readOnly && (
        <div className="task__actions">
          <button type="button" className="icon-btn" onClick={() => onEdit(task)} aria-label={`Edit ${task.title}`}>
            <Pencil size={16} aria-hidden="true" />
          </button>
          <DeleteButton title={task.title} onConfirm={() => onDelete(task)} />
        </div>
      )}
    </li>
  );
}

export default memo(TaskRow);
