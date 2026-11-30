import { memo, useCallback, useRef } from 'react';
import { Plus } from 'lucide-react';
import { formatLongDate } from '../lib/dates.js';
import { useDismiss } from '../hooks/useDismiss.js';
import CalendarChip from './CalendarChip.jsx';

/**
 * `access` is how much the user can do on this day:
 *   'open'        inside the scheduling window - click to create
 *   'viewonly'    inside the browse window but past or beyond the scheduling window - items open, create disabled
 *   'unavailable' outside the browse window - nothing loaded
 * `createHint` explains why creating is disabled (tooltip, screen-reader text and popover note).
 */
function DayCell({ day, column, tasks, inMonth, today, access, createHint, maxChips, moreOpen, onToggleMore, onCreate, onOpenTask }) {
  const key = day.toFormat('yyyy-MM-dd');
  const ref = useRef(null);
  const moreRef = useRef(null);
  const popoverRef = useRef(null);
  // The popover's chips unmount on close, so keep a keyboard user's place by returning focus to its trigger.
  const closeMore = useCallback(() => {
    const focusWasInside = popoverRef.current?.contains(document.activeElement);
    onToggleMore(null);
    if (focusWasInside) moreRef.current?.focus();
  }, [onToggleMore]);
  useDismiss(ref, moreOpen, closeMore);

  const shown = tasks.slice(0, maxChips);
  const hidden = tasks.length - shown.length;
  const label = `${day.toFormat('cccc d LLLL')}`;
  const creatable = access === 'open';
  const classes = [
    'cal-cell',
    inMonth ? '' : 'is-outside',
    access === 'viewonly' ? 'is-viewonly' : '',
    access === 'unavailable' ? 'is-disabled' : '',
    today ? 'is-today' : '',
  ].filter(Boolean).join(' ');

  return (
    <div ref={ref} className={classes}>
      {creatable && (
        <button type="button" className="cal-cell__hit" onClick={() => onCreate(key)} aria-label={`Add a task on ${label}`} />
      )}
      {access === 'viewonly' && <div className="cal-cell__hit cal-cell__hit--blocked" title={createHint} aria-hidden="true" />}
      {access === 'unavailable' && <div className="cal-cell__hit cal-cell__hit--blocked" aria-hidden="true" />}
      <span className="cal-cell__num" aria-hidden="true">{day.day}</span>
      {today && <span className="sr-only">Today, </span>}
      {!creatable && (
        <span className="sr-only">
          {label}. {access === 'viewonly' ? createHint : 'Outside the calendar range.'}
        </span>
      )}

      <div className="cal-cell__chips">
        {shown.map((task) => (
          <CalendarChip key={task.id} task={task} onOpen={onOpenTask} />
        ))}
        {hidden > 0 && (
          <button
            ref={moreRef}
            type="button"
            className="cal-more"
            aria-expanded={moreOpen}
            aria-label={`Show all ${tasks.length} items on ${label}`}
            onClick={() => onToggleMore(moreOpen ? null : key)}
          >
            {maxChips === 0 ? hidden : `+${hidden} more`}
          </button>
        )}
      </div>

      {moreOpen && (
        <div ref={popoverRef} className={`popover cal-popover${column >= 4 ? ' popover--right' : ''}`} role="group" aria-label={`Items on ${label}`}>
          <p className="cal-popover__head">{formatLongDate(key)}</p>
          <div className="cal-popover__list">
            {tasks.map((task) => (
              <CalendarChip key={task.id} task={task} onOpen={onOpenTask} block />
            ))}
          </div>
          {creatable ? (
            <button type="button" className="btn btn--sm btn--secondary cal-popover__add" onClick={() => onCreate(key)}>
              <Plus size={14} aria-hidden="true" /> Add task
            </button>
          ) : (
            <p className="cal-popover__note">{createHint}</p>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(DayCell);
