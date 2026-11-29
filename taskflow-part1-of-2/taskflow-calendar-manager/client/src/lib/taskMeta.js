import { BellRing, CalendarDays, CheckSquare } from 'lucide-react';

export const PRIORITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

export const PRIORITY_LABEL = Object.fromEntries(PRIORITIES.map((p) => [p.value, p.label]));

export const KINDS = [
  { value: 'task', label: 'Task', icon: CheckSquare },
  { value: 'reminder', label: 'Reminder', icon: BellRing },
  { value: 'event', label: 'Event', icon: CalendarDays },
];

export const KIND_META = Object.fromEntries(KINDS.map((k) => [k.value, k]));

export const REMINDER_PRESETS = [
  { value: 0, label: 'At time of task' },
  { value: 5, label: '5 minutes before' },
  { value: 10, label: '10 minutes before' },
  { value: 15, label: '15 minutes before' },
  { value: 30, label: '30 minutes before' },
  { value: 60, label: '1 hour before' },
  { value: 1440, label: '1 day before' },
  { value: 2880, label: '2 days before' },
];

export const DEFAULT_REMINDER = { task: 30, reminder: 10 };

export function describeReminder(minutes) {
  if (minutes == null) return 'No reminder';
  const preset = REMINDER_PRESETS.find((p) => p.value === minutes);
  if (preset) return preset.label;
  if (minutes % 1440 === 0) return `${minutes / 1440} days before`;
  if (minutes % 60 === 0) return `${minutes / 60} hours before`;
  return `${minutes} minutes before`;
}

/** Compact label for list rows, e.g. "30 min", "1 day", "At time". */
export function shortReminder(minutes) {
  if (minutes === 0) return 'At time';
  if (minutes % 1440 === 0) return `${minutes / 1440} ${minutes === 1440 ? 'day' : 'days'}`;
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  return `${minutes} min`;
}

const SEARCH_FIELDS = ['title', 'description'];

export function matchesQuery(task, query) {
  const q = query.trim().toLowerCase();
  return !q || SEARCH_FIELDS.some((field) => task[field]?.toLowerCase().includes(q));
}
