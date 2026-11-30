import { useMemo } from 'react';
import { AlertCircle, CalendarClock, CheckCircle2, Sun } from 'lucide-react';
import { DAY_KEY, dayFromKey, endDayKey, isOverdue, occursOn, startDayKey, todayKey } from '../lib/dates.js';

/**
 * Dashboard numbers, always computed from everything loaded (not the list filters or range):
 *  - Due today / Upcoming: open items, one-off events included; repeating-series instances are left out so a
 *    weekly standup does not drown the numbers.
 *  - Upcoming runs from tomorrow to the end of the scheduling window.
 *  - High priority open: managed items that are overdue or fall inside the scheduling window.
 *  - Done (30 days): managed items marked done whose day falls in the last 30 days (through today).
 */
export function computeStats(tasks, limits) {
  const today = todayKey();
  const since = dayFromKey(today).minus({ days: 30 }).toFormat(DAY_KEY);
  const stats = { dueToday: 0, upcoming: 0, highOpen: 0, completed: 0 };
  for (const task of tasks) {
    const open = task.status === 'open';
    if (open && !task.recurring) {
      if (occursOn(task, today)) stats.dueToday += 1;
      const start = startDayKey(task);
      if (start > today && start <= limits.maxDate) stats.upcoming += 1;
    }
    if (!task.managed) continue;
    if (open && task.priority === 'high') {
      const inWindow = endDayKey(task) >= limits.minDate && startDayKey(task) <= limits.maxDate;
      if (inWindow || isOverdue(task)) stats.highOpen += 1;
    } else if (task.status === 'done') {
      const day = endDayKey(task);
      if (day >= since && day <= today) stats.completed += 1;
    }
  }
  return stats;
}

const CARDS = [
  { key: 'dueToday', label: 'Due today', hint: 'Open today', icon: Sun, tone: 'accent' },
  { key: 'upcoming', label: 'Upcoming', hint: (limits) => `Through ${dayFromKey(limits.maxDate).toFormat('d LLL')}`, icon: CalendarClock, tone: 'info' },
  { key: 'highOpen', label: 'High priority open', hint: 'Needs attention', icon: AlertCircle, tone: 'high' },
  { key: 'completed', label: 'Done (30 days)', hint: 'Marked done', icon: CheckCircle2, tone: 'low' },
];

export default function StatCards({ tasks, limits, loading }) {
  const stats = useMemo(() => computeStats(tasks, limits), [tasks, limits]);
  return (
    <section className="stats" aria-label="Task summary">
      {CARDS.map(({ key, label, hint, icon: Icon, tone }) => (
        <div key={key} className="stat">
          <span className={`stat__icon stat__icon--${tone}`} aria-hidden="true">
            <Icon size={18} />
          </span>
          <div className="stat__body">
            <p className="stat__label">{label}</p>
            {loading ? <span className="skeleton skeleton--stat" /> : <p className="stat__value">{stats[key]}</p>}
            <p className="stat__hint">{typeof hint === 'function' ? hint(limits) : hint}</p>
          </div>
        </div>
      ))}
    </section>
  );
}
