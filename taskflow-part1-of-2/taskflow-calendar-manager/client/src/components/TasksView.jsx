import { useMemo, useState } from 'react';
import { DateTime } from 'luxon';
import { CalendarPlus, SearchX } from 'lucide-react';
import { DAY_KEY, dayFromKey, endDayKey, isOverdue, startDayKey, todayKey } from '../lib/dates.js';
import { matchesQuery } from '../lib/taskMeta.js';
import Segmented from './ui/Segmented.jsx';
import ErrorBanner from './ui/ErrorBanner.jsx';
import EmptyState from './ui/EmptyState.jsx';
import StatCards from './StatCards.jsx';
import FilterBar, { DEFAULT_FILTERS, applyFilters } from './FilterBar.jsx';
import TaskList from './TaskList.jsx';

function ListSkeleton() {
  return (
    <div className="task-groups" aria-hidden="true">
      {[3, 2].map((rows, group) => (
        <div key={group} className="task-group">
          <div className="skeleton skeleton--heading" />
          <ul className="task-group__list">
            {Array.from({ length: rows }, (_, i) => (
              <li key={i} className="task task--skeleton">
                <span className="skeleton skeleton--check" />
                <div className="task__main">
                  <span className="skeleton skeleton--line" style={{ width: `${55 + ((i * 17) % 30)}%` }} />
                  <span className="skeleton skeleton--line skeleton--short" />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const RANGES = [
  { value: 'next', label: 'Next 30 days' },
  { value: 'year', label: 'Whole year' },
];

/** Next 30 days: open items that became overdue in the last 30 days, plus today through the end of the scheduling window. */
function inNextRange(task, limits, today, since, now) {
  if (endDayKey(task) >= today) return startDayKey(task) <= limits.maxDate;
  return endDayKey(task) >= since && isOverdue(task, now);
}

const scrollToDay = (target) => {
  const days = [...document.querySelectorAll('[data-day]')];
  const el = days.find((node) => node.dataset.day >= target) ?? days[days.length - 1];
  el?.scrollIntoView({ block: 'start' });
};

export default function TasksView({ tasks, limits, loaded, error, onRetry, query, onQuery, onCreate, onEdit, onToggle, onDelete }) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [range, setRange] = useState('next');
  const ranged = useMemo(() => {
    if (range === 'year') return tasks;
    const now = DateTime.now();
    const today = todayKey();
    const since = dayFromKey(today).minus({ days: 30 }).toFormat(DAY_KEY);
    return tasks.filter((t) => inNextRange(t, limits, today, since, now));
  }, [tasks, range, limits]);
  const visible = useMemo(
    () => applyFilters(ranged, filters).filter((t) => matchesQuery(t, query)),
    [ranged, filters, query],
  );
  // Only used for the "nothing here, but there is more in the year" hint.
  const matchesInYear = useMemo(
    () => (range === 'next' && visible.length === 0 ? applyFilters(tasks, filters).filter((t) => matchesQuery(t, query)).length : 0),
    [tasks, range, visible.length, filters, query],
  );
  const months = useMemo(
    () => (range === 'year' ? [...new Set(visible.map((t) => startDayKey(t).slice(0, 7)))].sort() : []),
    [range, visible],
  );
  const filtering = query.trim() !== '' || Object.entries(filters).some(([key, v]) => v !== DEFAULT_FILTERS[key]);
  const clearFilters = () => {
    setFilters(DEFAULT_FILTERS);
    onQuery('');
  };
  const jumpToMonth = (key) => document.getElementById(`tmonth-${key}`)?.scrollIntoView({ block: 'start' });

  let body;
  if (!loaded && !error) body = <ListSkeleton />;
  else if (!loaded) body = null;
  else if (tasks.length === 0) {
    body = (
      <EmptyState
        icon={CalendarPlus}
        title="Nothing planned yet"
        action={<button type="button" className="btn btn--primary" onClick={() => onCreate()}>Create your first task</button>}
      >
        Add a task here or ask the assistant to set a reminder - it will show up in your calendar right away.
      </EmptyState>
    );
  } else if (visible.length === 0) {
    body = (
      <EmptyState
        icon={SearchX}
        title={range === 'next' && !filtering ? 'Nothing in the next 30 days' : 'No tasks match'}
        action={
          <div className="empty__actions">
            {filtering && <button type="button" className="btn btn--secondary" onClick={clearFilters}>Clear filters</button>}
            {matchesInYear > 0 && <button type="button" className="btn btn--secondary" onClick={() => setRange('year')}>Show whole year</button>}
          </div>
        }
      >
        {matchesInYear > 0
          ? `${matchesInYear} matching ${matchesInYear === 1 ? 'item is' : 'items are'} outside the next 30 days.`
          : 'Try a different search or loosen the filters.'}
      </EmptyState>
    );
  } else {
    body = <TaskList tasks={visible} chronological={range === 'year'} onToggle={onToggle} onEdit={onEdit} onDelete={onDelete} />;
  }

  return (
    <div className="view">
      {error && <ErrorBanner message={error.message} onRetry={onRetry} />}
      <StatCards tasks={tasks} limits={limits} loading={!loaded && !error} />
      <div className="range-bar">
        <Segmented label="Date range" options={RANGES} value={range} onChange={setRange} />
        {range === 'year' && months.length > 0 && (
          <div className="range-bar__jump">
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => scrollToDay(todayKey())}>Jump to today</button>
            <label className="select">
              <span className="sr-only">Jump to month</span>
              <select value="" onChange={(e) => jumpToMonth(e.target.value)}>
                <option value="" disabled>Jump to month</option>
                {months.map((key) => (
                  <option key={key} value={key}>{DateTime.fromFormat(key, 'yyyy-MM').toFormat('LLLL yyyy')}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        {loaded && <p className="range-bar__count" role="status">{visible.length} {visible.length === 1 ? 'item' : 'items'}</p>}
      </div>
      <FilterBar filters={filters} onChange={setFilters} query={query} onQuery={onQuery} />
      {body}
    </div>
  );
}
