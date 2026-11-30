import { memo } from 'react';
import { CalendarDays, Repeat } from 'lucide-react';
import { shortTime } from '../lib/dates.js';
import { PRIORITY_ICON } from './TaskBadges.jsx';
import { PRIORITY_LABEL } from '../lib/taskMeta.js';

/** Grid chips spend their narrow width on the title; the time is shown in the day popover and the label. */
function CalendarChip({ task, onOpen, block = false }) {
  const done = task.status === 'done';
  const tone = task.managed ? task.priority : 'event';
  const Icon = task.managed ? PRIORITY_ICON[task.priority] : task.recurring ? Repeat : CalendarDays;
  const time = shortTime(task);
  const description = [
    task.title,
    task.managed ? `${PRIORITY_LABEL[task.priority]} priority` : task.recurring ? 'Repeating event' : 'Calendar event',
    done ? 'done' : null,
    time || 'all day',
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <button
      type="button"
      className={`cal-chip cal-chip--${tone}${done ? ' is-done' : ''}${block ? ' cal-chip--block' : ''}`}
      onClick={() => onOpen(task)}
      aria-label={description}
      title={description}
    >
      <Icon size={11} strokeWidth={2.5} aria-hidden="true" className="cal-chip__icon" />
      {block && time && <span className="cal-chip__time">{time}</span>}
      <span className="cal-chip__title">{task.title}</span>
    </button>
  );
}

export default memo(CalendarChip);
