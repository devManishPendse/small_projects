import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ExternalLink, Loader2 } from 'lucide-react';
import Modal from './ui/Modal.jsx';
import Segmented from './ui/Segmented.jsx';
import Switch from './ui/Switch.jsx';
import { PRIORITY_ICON } from './TaskBadges.jsx';
import { useToast } from './Toasts.jsx';
import { KINDS, PRIORITIES, REMINDER_PRESETS, describeReminder } from '../lib/taskMeta.js';
import {
  DESCRIPTION_MAX, TITLE_MAX, changeKind, createFormState, editFormState,
  moveStart, toCreatePayload, toPatchPayload, validate,
} from '../lib/taskForm.js';
import { formatLongDate } from '../lib/dates.js';

const FIELD_ORDER = ['title', 'description', 'startDate', 'startTime', 'endDate', 'endTime'];
const KIND_OPTIONS = KINDS.filter((k) => k.value !== 'event');
const PRIORITY_OPTIONS = PRIORITIES.map((p) => ({ ...p, icon: PRIORITY_ICON[p.value] }));

function Field({ id, label, error, hint, children }) {
  return (
    <div className={`field${error ? ' has-error' : ''}`}>
      <label className="field__label" htmlFor={id}>{label}</label>
      {children}
      {hint && !error && <p className="field__hint">{hint}</p>}
      {error && <p className="field__error" id={`${id}-error`}>{error}</p>}
    </div>
  );
}

function friendlyServerError(err, limits) {
  if (err.code === 'OUT_OF_RANGE') {
    return `That date is outside your planning window. You can schedule between ${formatLongDate(limits.minDate)} and ${formatLongDate(limits.maxDate)}. ${err.message}`;
  }
  if (err.code === 'FORBIDDEN') return 'This item was not created in TaskFlow, so it can only be edited in the calendar it came from.';
  return err.message;
}

export default function TaskDialog({ task, defaultDate, limits, mode, onCreate, onUpdate, onClose }) {
  const editing = Boolean(task);
  const readOnly = editing && !task.managed;
  const formId = useId();
  const toast = useToast();
  const [form, setForm] = useState(() => (editing ? editFormState(task) : createFormState(defaultDate, limits)));
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState(null);
  const alertRef = useRef(null);

  const errors = useMemo(() => validate(form, limits, task), [form, limits, task]);
  const shown = submitted ? errors : {};
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const timed = !form.allDay;
  const showEnd = form.allDay || form.kind !== 'reminder';
  const idFor = (name) => `${formId}-${name}`;
  const invalid = (name) => (shown[name] ? { 'aria-invalid': true, 'aria-describedby': `${idFor(name)}-error` } : {});

  const reminderOptions = useMemo(() => {
    const options = [{ value: 'none', label: 'No reminder' }, ...REMINDER_PRESETS.map((p) => ({ value: String(p.value), label: p.label }))];
    if (form.reminder !== 'none' && !options.some((o) => o.value === form.reminder)) {
      options.push({ value: form.reminder, label: describeReminder(Number(form.reminder)) });
    }
    return options;
  }, [form.reminder]);

  useEffect(() => {
    if (serverError) alertRef.current?.scrollIntoView({ block: 'nearest' });
  }, [serverError]);

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    // Commit first so the field already carries aria-invalid/aria-describedby when focus lands on it.
    flushSync(() => {
      setSubmitted(true);
      setServerError(null);
    });
    const firstInvalid = FIELD_ORDER.find((name) => errors[name]);
    if (firstInvalid) {
      document.getElementById(idFor(firstInvalid))?.focus();
      return;
    }

    const patch = editing ? toPatchPayload(form, limits, task) : null;
    if (editing && Object.keys(patch).length === 0) {
      onClose();
      return;
    }

    setSaving(true);
    try {
      const saved = editing ? await onUpdate(task.id, patch) : await onCreate(toCreatePayload(form, limits));
      toast.success(mode === 'demo' ? 'Saved to local calendar' : 'Saved to Google Calendar', { href: saved.htmlLink ?? undefined });
      onClose();
    } catch (err) {
      setServerError(friendlyServerError(err, limits));
      setSaving(false);
    }
  };

  const title = readOnly ? (task.recurring ? 'Repeating event' : 'Calendar event') : editing ? 'Edit task' : 'New task';

  const footer = (
    <>
      {readOnly && task.htmlLink && (
        <a className="btn btn--secondary" href={task.htmlLink} target="_blank" rel="noopener noreferrer">
          Open in Google Calendar <ExternalLink size={14} aria-hidden="true" />
        </a>
      )}
      <span className="modal__spacer" />
      <button type="button" className="btn btn--secondary" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</button>
      {!readOnly && (
        <button type="submit" form={formId} className="btn btn--primary" disabled={saving}>
          {saving && <Loader2 size={16} className="spin" aria-hidden="true" />}
          {saving ? 'Saving...' : editing ? 'Save changes' : 'Create task'}
        </button>
      )}
    </>
  );

  return (
    <Modal title={title} onClose={onClose} footer={footer}>
      {readOnly && (
        <p className="banner banner--info">
          {task.recurring
            ? 'This event repeats in your calendar, so it is read-only here.'
            : 'This event was not created in TaskFlow, so it is read-only here.'}
        </p>
      )}
      <form id={formId} className="form" onSubmit={submit} noValidate>
        <fieldset className="form__fieldset" disabled={readOnly}>
          {serverError && (
            <div ref={alertRef} className="banner banner--danger" role="alert">
              <p className="banner__text">{serverError}</p>
            </div>
          )}

          <Field id={idFor('title')} label="Title" error={shown.title}>
            <input
              id={idFor('title')}
              className="input"
              type="text"
              value={form.title}
              maxLength={TITLE_MAX + 50}
              placeholder="What needs to get done?"
              onChange={(e) => set({ title: e.target.value })}
              data-autofocus
              {...invalid('title')}
            />
          </Field>

          <Field
            id={idFor('description')}
            label="Description (optional)"
            error={shown.description}
            hint={form.description.length > DESCRIPTION_MAX * 0.8 ? `${form.description.length}/${DESCRIPTION_MAX}` : undefined}
          >
            <textarea
              id={idFor('description')}
              className="input input--textarea"
              rows={3}
              value={form.description}
              placeholder="Add notes, links or context"
              onChange={(e) => set({ description: e.target.value })}
              {...invalid('description')}
            />
          </Field>

          <div className="form__row">
            <div className="field">
              <span className="field__label">Type</span>
              <Segmented label="Type" options={KIND_OPTIONS} value={form.kind} onChange={(kind) => setForm((f) => changeKind(f, kind))} />
            </div>
            {form.kind !== 'reminder' && (
              <div className="field field--switch">
                <Switch checked={form.allDay} onChange={(allDay) => set({ allDay })} label="All-day" />
              </div>
            )}
          </div>

          <div className="form__grid">
            <Field id={idFor('startDate')} label={form.allDay ? 'Start date' : 'Starts'} error={shown.startDate}>
              <input
                id={idFor('startDate')} className="input" type="date" required
                min={limits.minDate} max={limits.maxDate} value={form.startDate}
                onChange={(e) => setForm((f) => moveStart(f, 'startDate', e.target.value))}
                {...invalid('startDate')}
              />
            </Field>
            {timed && (
              <Field id={idFor('startTime')} label="Start time" error={shown.startTime}>
                <input
                  id={idFor('startTime')} className="input" type="time" value={form.startTime}
                  onChange={(e) => setForm((f) => moveStart(f, 'startTime', e.target.value))}
                  {...invalid('startTime')}
                />
              </Field>
            )}
            {showEnd && (
              <Field id={idFor('endDate')} label={form.allDay ? 'End date' : 'Ends'} error={shown.endDate}>
                <input
                  id={idFor('endDate')} className="input" type="date" required
                  min={limits.minDate} max={limits.maxDate} value={form.endDate}
                  onChange={(e) => set({ endDate: e.target.value })}
                  {...invalid('endDate')}
                />
              </Field>
            )}
            {timed && showEnd && (
              <Field id={idFor('endTime')} label="End time" error={shown.endTime}>
                <input
                  id={idFor('endTime')} className="input" type="time" value={form.endTime}
                  onChange={(e) => set({ endTime: e.target.value })}
                  {...invalid('endTime')}
                />
              </Field>
            )}
          </div>
          {!readOnly && (
            <p className="form__window-hint">
              Scheduling is limited to {formatLongDate(limits.minDate)} - {formatLongDate(limits.maxDate)} (1 month ahead).
            </p>
          )}

          <div className="form__row form__row--wrap">
            <div className="field">
              <span className="field__label">Priority</span>
              <Segmented label="Priority" options={PRIORITY_OPTIONS} value={form.priority} onChange={(priority) => set({ priority })} />
            </div>
            <Field id={idFor('reminder')} label="Reminder">
              <span className="select select--block">
                <select id={idFor('reminder')} value={form.reminder} onChange={(e) => set({ reminder: e.target.value })}>
                  {reminderOptions.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </span>
            </Field>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
