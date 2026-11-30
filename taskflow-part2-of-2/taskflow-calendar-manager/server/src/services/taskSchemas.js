import { z } from 'zod';
import { MANAGED_KINDS, MAX_REMINDER_MINUTES, PRIORITIES, STATUSES } from './taskMapper.js';

// yyyy-MM-dd, or a date-time (offset optional; no offset = the user's timezone). Real validity is checked with luxon.
const dateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}(T.+)?$/, 'must be an ISO date (yyyy-MM-dd) or date-time');

const createFields = {
  title: z.string().trim().min(1, 'is required').max(200),
  description: z.string().max(2000),
  start: dateInput,
  end: dateInput,
  allDay: z.boolean(),
  priority: z.enum(PRIORITIES),
  kind: z.enum(MANAGED_KINDS),
  reminderMinutes: z.number().int().min(0).max(MAX_REMINDER_MINUTES),
};

export const createTaskSchema = z.object({
  title: createFields.title,
  start: createFields.start,
  description: createFields.description.optional(),
  end: createFields.end.optional(),
  allDay: createFields.allDay.optional(),
  priority: createFields.priority.optional(),
  kind: createFields.kind.optional(),
  // null = no reminder (omitted = the default for the kind)
  reminderMinutes: createFields.reminderMinutes.nullable().optional(),
});

export const patchTaskSchema = createTaskSchema.partial().extend({ status: z.enum(STATUSES).optional() });

/** Callers (forms, LLM tool calls) often send `null` for "not set"; treat it as omitted. Except `reminderMinutes`, where null means "no reminder". */
export function withoutNulls(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  return Object.fromEntries(Object.entries(input).filter(([key, value]) => value !== null || key === 'reminderMinutes'));
}
