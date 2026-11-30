import { Search } from 'lucide-react';
import Segmented from './ui/Segmented.jsx';
import { KINDS, PRIORITIES } from '../lib/taskMeta.js';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'done', label: 'Done' },
];

/** "planned" = tasks and reminders. It is the default so repeating calendar events do not flood the list. */
export const DEFAULT_FILTERS = { status: 'all', priority: 'all', kind: 'planned' };

export function applyFilters(tasks, { status, priority, kind }) {
  return tasks.filter(
    (t) =>
      (status === 'all' || t.status === status) &&
      (priority === 'all' || t.priority === priority) &&
      (kind === 'all' || (kind === 'planned' ? t.kind !== 'event' : t.kind === kind)),
  );
}

export default function FilterBar({ filters, onChange, query, onQuery }) {
  const set = (patch) => onChange({ ...filters, ...patch });
  return (
    <div className="filters" role="group" aria-label="Filter tasks">
      <Segmented label="Status" size="sm" options={STATUS_OPTIONS} value={filters.status} onChange={(status) => set({ status })} />

      <label className="select">
        <span className="sr-only">Priority</span>
        <select value={filters.priority} onChange={(e) => set({ priority: e.target.value })}>
          <option value="all">All priorities</option>
          {PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>{p.label} priority</option>
          ))}
        </select>
      </label>

      <label className="select">
        <span className="sr-only">Type</span>
        <select value={filters.kind} onChange={(e) => set({ kind: e.target.value })}>
          <option value="planned">Tasks &amp; reminders</option>
          <option value="all">All types</option>
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>{k.label}s</option>
          ))}
        </select>
      </label>

      <label className="search filters__search">
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">Search tasks</span>
        <input type="search" placeholder="Search tasks" value={query} onChange={(e) => onQuery(e.target.value)} />
      </label>
    </div>
  );
}
