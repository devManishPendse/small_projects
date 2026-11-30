import { ArrowDown, ArrowUp, Bell, CalendarDays, Equal, Repeat } from 'lucide-react';
import { KIND_META, PRIORITY_LABEL, shortReminder } from '../lib/taskMeta.js';

export const PRIORITY_ICON = { high: ArrowUp, medium: Equal, low: ArrowDown };

export function PriorityPill({ priority }) {
  const Icon = PRIORITY_ICON[priority] ?? Equal;
  return (
    <span className={`pill pill--${priority}`}>
      <Icon size={12} strokeWidth={2.5} aria-hidden="true" />
      {PRIORITY_LABEL[priority] ?? priority}
      <span className="sr-only"> priority</span>
    </span>
  );
}

export function KindIcon({ kind, size = 16 }) {
  const { icon: Icon, label } = KIND_META[kind] ?? KIND_META.task;
  return <Icon size={size} className={`kind-icon kind-icon--${kind}`} aria-label={label} role="img" />;
}

export function ReminderChip({ minutes }) {
  if (minutes == null) return null;
  return (
    <span className="chip" title="Reminder">
      <Bell size={12} aria-hidden="true" />
      <span className="sr-only">Reminder: </span>
      {shortReminder(minutes)}
    </span>
  );
}

/** Read-only calendar item (not created by TaskFlow); repeating series instances say so. */
export function EventBadge({ recurring = false }) {
  const Icon = recurring ? Repeat : CalendarDays;
  return (
    <span className="pill pill--google" title="Not created in TaskFlow - read only here">
      <Icon size={12} aria-hidden="true" /> {recurring ? 'Repeats' : 'Calendar event'}
    </span>
  );
}
