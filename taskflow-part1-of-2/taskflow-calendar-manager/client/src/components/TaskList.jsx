import { useCallback, useMemo, useRef } from 'react';
import { DateTime } from 'luxon';
import { compareByStart, dayHeading, isOverdue, startDayKey, todayKey } from '../lib/dates.js';
import TaskRow from './TaskRow.jsx';

/** Overdue first, then one group per day; ongoing multi-day items sit under today. */
function groupTasks(tasks, now = DateTime.now()) {
  const today = todayKey();
  const groups = new Map();
  const overdue = [];
  for (const task of [...tasks].sort(compareByStart)) {
    if (isOverdue(task, now)) {
      overdue.push(task);
      continue;
    }
    const key = startDayKey(task) < today ? today : startDayKey(task);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(task);
  }
  const days = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  return [
    ...(overdue.length ? [{ key: 'overdue', label: 'Overdue', sub: '', tone: 'danger', tasks: overdue }] : []),
    ...days.map(([key, items]) => ({ key, ...dayHeading(key, today), tone: key === today ? 'accent' : 'plain', tasks: items })),
  ];
}

/** Whole-year list: one block per month (sticky header), each holding its days in date order, past days included. */
function groupByMonth(tasks, now = DateTime.now()) {
  const today = todayKey();
  const months = new Map();
  for (const task of tasks) {
    const key = startDayKey(task);
    const monthKey = key.slice(0, 7);
    if (!months.has(monthKey)) months.set(monthKey, new Map());
    const days = months.get(monthKey);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(task);
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, days]) => ({
      key: monthKey,
      label: DateTime.fromFormat(monthKey, 'yyyy-MM').toFormat('LLLL yyyy'),
      count: [...days.values()].reduce((sum, list) => sum + list.length, 0),
      days: [...days.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, items]) => ({
          key,
          ...dayHeading(key, today),
          tone: key === today ? 'accent' : 'plain',
          tasks: items,
          overdue: new Set(items.filter((t) => isOverdue(t, now)).map((t) => t.id)),
        })),
    }));
}

const FOCUSABLE = 'input, button, a[href]';
const rowFor = (root, id) => [...root.querySelectorAll('[data-task-id]')].find((row) => row.dataset.taskId === id);

/**
 * `chronological` lists every day at its own date under month headers (whole-year range); otherwise overdue
 * items come first and anything already started sits under today.
 */
export default function TaskList({ tasks, chronological = false, onToggle, onEdit, onDelete }) {
  const groups = useMemo(() => (chronological ? [] : groupTasks(tasks)), [tasks, chronological]);
  const monthGroups = useMemo(() => (chronological ? groupByMonth(tasks) : []), [tasks, chronological]);
  const rootRef = useRef(null);

  // The deleted row (and the button that had focus) unmounts, so move focus to a neighbouring row instead of <body>.
  const deleteAndRefocus = useCallback(async (task) => {
    const root = rootRef.current;
    const rows = [...root.querySelectorAll('[data-task-id]')];
    const at = rows.findIndex((row) => row.dataset.taskId === task.id);
    const neighbourId = (rows[at + 1] ?? rows[at - 1])?.dataset.taskId;
    await onDelete(task);
    // The delete handler reports failures itself and restores the row, so look at what is on screen now.
    const target = rowFor(root, task.id)?.querySelector('.icon-btn--danger')
      ?? (neighbourId && rowFor(root, neighbourId)?.querySelector(FOCUSABLE));
    (target ?? document.getElementById('main'))?.focus();
  }, [onDelete]);

  if (chronological) {
    return (
      <div className="task-groups task-groups--year" ref={rootRef}>
        {monthGroups.map((month) => (
          <section key={month.key} className="task-month" aria-labelledby={`tmonth-label-${month.key}`} id={`tmonth-${month.key}`}>
            <h2 id={`tmonth-label-${month.key}`} className="task-month__head">
              <span>{month.label}</span>
              <span className="task-group__count">{month.count}</span>
            </h2>
            {month.days.map((group) => (
              <section key={group.key} className="task-group" data-day={group.key} aria-labelledby={`group-${group.key}`}>
                <h3 id={`group-${group.key}`} className={`task-group__head task-group__head--static task-group__head--${group.tone}`}>
                  <span>{group.label}</span>
                  {group.sub && <span className="task-group__sub">{group.sub}</span>}
                  <span className="task-group__count">{group.tasks.length}</span>
                </h3>
                <ul className="task-group__list">
                  {group.tasks.map((task) => (
                    <TaskRow key={task.id} task={task} overdue={group.overdue.has(task.id)} onToggle={onToggle} onEdit={onEdit} onDelete={deleteAndRefocus} />
                  ))}
                </ul>
              </section>
            ))}
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="task-groups" ref={rootRef}>
      {groups.map((group) => (
        <section key={group.key} className="task-group" data-day={group.key} aria-labelledby={`group-${group.key}`}>
          <h2 id={`group-${group.key}`} className={`task-group__head task-group__head--${group.tone}`}>
            <span>{group.label}</span>
            {group.sub && <span className="task-group__sub">{group.sub}</span>}
            <span className="task-group__count">{group.tasks.length}</span>
          </h2>
          <ul className="task-group__list">
            {group.tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                overdue={group.key === 'overdue'}
                onToggle={onToggle}
                onEdit={onEdit}
                onDelete={deleteAndRefocus}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
