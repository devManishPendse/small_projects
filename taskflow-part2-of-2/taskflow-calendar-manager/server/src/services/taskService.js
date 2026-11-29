// Task use-cases on top of a CalendarGateway. Every create/update from REST *and* the chat bot
// goes through here, so validation and the 1-month window are enforced in exactly one place.
import { DateTime } from 'luxon';
import { AppError, ErrorCodes } from '../errors.js';
import { clampRange, resolveTimezone } from '../limits.js';
import { parseWith } from '../validation.js';
import { resolveSchedule, resolveScheduleUpdate } from './schedule.js';
import { createTaskSchema, patchTaskSchema, withoutNulls } from './taskSchemas.js';
import {
  buildEventResource, colorFor, eventTime, eventToTask, managedProperties, popupReminder,
} from './taskMapper.js';

const DEFAULT_REMINDER_MINUTES = { task: 30, reminder: 10 };

export function createTaskService({ gateway, timezone, now = () => new Date() }) {
  const zone = resolveTimezone(timezone);
  const toTask = (event) => eventToTask(event, zone);
  const startMillis = (task) => DateTime.fromISO(task.start, { zone }).toMillis();

  async function getManaged(id, action) {
    const task = toTask(await gateway.getEvent(id));
    if (!task.managed) {
      throw new AppError(
        ErrorCodes.FORBIDDEN,
        `This event was not created in TaskFlow, so it cannot be ${action} here. Open it in Google Calendar instead.`,
      );
    }
    return task;
  }

  return {
    async list({ from, to } = {}) {
      const range = clampRange(from, to, zone, now());
      if (!range) return [];
      const events = await gateway.listEvents({ timeMin: range.from, timeMax: range.to });
      return events.map(toTask).sort((a, b) => startMillis(a) - startMillis(b));
    },

    async get(id) {
      return toTask(await gateway.getEvent(id));
    },

    async create(input) {
      const data = parseWith(createTaskSchema, withoutNulls(input));
      const kind = data.kind ?? 'task';
      const schedule = resolveSchedule(data, { timezone: zone, kind, now: now() });
      const event = buildEventResource({
        title: data.title,
        description: data.description,
        kind,
        priority: data.priority ?? 'medium',
        status: 'open',
        reminderMinutes: data.reminderMinutes === undefined ? DEFAULT_REMINDER_MINUTES[kind] : data.reminderMinutes,
        schedule,
        timezone: zone,
      });
      return toTask(await gateway.insertEvent(event));
    },

    async update(id, input) {
      const patch = parseWith(patchTaskSchema, withoutNulls(input));
      if (Object.keys(patch).length === 0) throw new AppError(ErrorCodes.VALIDATION, 'Nothing to update.');

      const existing = await getManaged(id, 'edited');
      const kind = patch.kind ?? existing.kind;
      const status = patch.status ?? existing.status;
      const priority = patch.priority ?? existing.priority;
      const body = {};

      if (patch.title !== undefined) body.summary = patch.title;
      if (patch.description !== undefined) body.description = patch.description || null;
      if (patch.reminderMinutes !== undefined) body.reminders = popupReminder(patch.reminderMinutes);

      if (patch.start !== undefined || patch.end !== undefined || patch.allDay !== undefined) {
        const { flipped, ...schedule } = resolveScheduleUpdate(existing, patch, { timezone: zone, kind, now: now() });
        body.start = eventTime(schedule.start, schedule.allDay, zone, { clearOther: flipped });
        body.end = eventTime(schedule.end, schedule.allDay, zone, { clearOther: flipped });
      }

      if (patch.kind !== undefined || patch.status !== undefined || patch.priority !== undefined) {
        // Send the full private map: correct under both merge and replace semantics.
        body.extendedProperties = { private: managedProperties({ kind, status, priority }) };
      }
      if (patch.status !== undefined || patch.priority !== undefined) body.colorId = colorFor(status, priority);

      return toTask(await gateway.patchEvent(id, body));
    },

    async remove(id) {
      await getManaged(id, 'deleted');
      await gateway.deleteEvent(id);
    },
  };
}
