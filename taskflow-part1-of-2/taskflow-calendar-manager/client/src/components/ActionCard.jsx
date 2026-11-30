import { CheckCircle2, ExternalLink, ListChecks, PencilLine, PlusCircle, Trash2 } from 'lucide-react';
import { formatWhen } from '../lib/dates.js';
import { PRIORITY_LABEL } from '../lib/taskMeta.js';

const VERBS = {
  created: { label: 'Created', icon: PlusCircle },
  updated: { label: 'Updated', icon: PencilLine },
  completed: { label: 'Marked done', icon: CheckCircle2 },
  deleted: { label: 'Deleted', icon: Trash2 },
};

const LIST_PREVIEW = 10;

function CalendarLink({ href }) {
  if (!href) return null;
  return (
    <a className="action-card__link" href={href} target="_blank" rel="noopener noreferrer">
      Open in Google Calendar <ExternalLink size={12} aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function TaskAction({ action }) {
  const { label, icon: Icon } = VERBS[action.type];
  const { task } = action;
  return (
    <div className={`action-card action-card--${action.type}`}>
      <p className="action-card__verb"><Icon size={14} aria-hidden="true" /> {label}</p>
      <p className="action-card__title">{task.title}</p>
      <p className="action-card__when">
        {formatWhen(task)}
        {task.managed && task.priority !== 'medium' && ` - ${PRIORITY_LABEL[task.priority]} priority`}
      </p>
      {action.type !== 'deleted' && <CalendarLink href={task.htmlLink} />}
    </div>
  );
}

function ListedAction({ action }) {
  const { tasks } = action;
  return (
    <div className="action-card action-card--listed">
      <p className="action-card__verb"><ListChecks size={14} aria-hidden="true" /> {tasks.length ? `${tasks.length} on your calendar` : 'Nothing scheduled'}</p>
      <ul className="action-card__list">
        {tasks.slice(0, LIST_PREVIEW).map((task) => (
          <li key={task.id}>
            <span className="action-card__list-title">{task.title}</span>
            <span className="action-card__when">{formatWhen(task)}</span>
          </li>
        ))}
      </ul>
      {tasks.length > LIST_PREVIEW && <p className="action-card__when">+{tasks.length - LIST_PREVIEW} more</p>}
    </div>
  );
}

export default function ActionCard({ action }) {
  return action.type === 'listed' ? <ListedAction action={action} /> : <TaskAction action={action} />;
}
