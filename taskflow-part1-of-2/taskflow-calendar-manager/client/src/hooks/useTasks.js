import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { compareByStart } from '../lib/dates.js';
import { withViewWindow } from '../lib/calendar.js';

const STALE_AFTER_MS = 60_000;

const sorted = (list) => [...list].sort(compareByStart);
const replaceById = (list, task) => list.map((t) => (t.id === task.id ? task : t));
const withoutId = (list, id) => list.filter((t) => t.id !== id);
const isGone = (err) => err?.code === 'NOT_FOUND';

/**
 * Task list backed by GET /tasks, which returns the whole browse window (about a year) in a single request.
 * `limits` carries both the scheduling window (minDate/maxDate) and the browse window (viewMinDate/viewMaxDate).
 * Toggling done and deleting are optimistic with rollback;
 * create/edit wait for the server so validation errors can be shown in the dialog.
 * A NOT_FOUND answer means the event was removed elsewhere (another tab, Google Calendar, chat): the task is
 * dropped from the list instead of being rolled back into a ghost row.
 */
export function useTasks(initialLimits) {
  const [tasks, setTasks] = useState([]);
  const [rawLimits, setLimits] = useState(initialLimits);
  const limits = useMemo(() => withViewWindow(rawLimits), [rawLimits]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [lastSynced, setLastSynced] = useState(null);
  const requestId = useRef(0);
  // Per task: status toggles are sent one at a time, so the server settles on the last click.
  const toggles = useRef(new Map());

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setRefreshing(true);
    try {
      const data = await api.listTasks();
      if (id !== requestId.current) return;
      setTasks(sorted(data.tasks));
      setLimits(data.limits);
      setLastSynced(new Date());
      setLoaded(true);
      setError(null);
    } catch (err) {
      if (id === requestId.current) setError(err);
    } finally {
      if (id === requestId.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Pick up changes made in Google Calendar when the user returns to the tab.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && lastSynced && Date.now() - lastSynced > STALE_AFTER_MS) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [lastSynced, refresh]);

  const create = useCallback(async (input) => {
    const task = await api.createTask(input);
    setTasks((list) => sorted([...list, task]));
    return task;
  }, []);

  const update = useCallback(async (id, patch) => {
    try {
      const task = await api.updateTask(id, patch);
      setTasks((list) => sorted(replaceById(list, task)));
      return task;
    } catch (err) {
      if (isGone(err)) setTasks((list) => withoutId(list, id));
      throw err;
    }
  }, []);

  const setStatus = useCallback((task, status) => {
    const entry = toggles.current.get(task.id) ?? { seq: 0, confirmed: task.status, tail: Promise.resolve() };
    toggles.current.set(task.id, entry);
    const seq = ++entry.seq;
    const isLatest = () => seq === entry.seq;
    setTasks((list) => replaceById(list, { ...task, status }));

    const send = async () => {
      try {
        const saved = await api.updateTask(task.id, { status });
        entry.confirmed = saved.status;
        if (isLatest()) setTasks((list) => replaceById(list, saved));
      } catch (err) {
        if (isGone(err)) setTasks((list) => withoutId(list, task.id));
        else if (isLatest()) setTasks((list) => replaceById(list, { ...task, status: entry.confirmed }));
        throw err;
      } finally {
        if (isLatest()) toggles.current.delete(task.id);
      }
    };
    const result = entry.tail.then(send);
    entry.tail = result.catch(() => {});
    return result;
  }, []);

  const remove = useCallback(async (task) => {
    setTasks((list) => withoutId(list, task.id));
    try {
      await api.deleteTask(task.id);
    } catch (err) {
      if (isGone(err)) return; // already deleted elsewhere: the goal state is reached
      setTasks((list) => sorted([...list, task]));
      throw err;
    }
  }, []);

  return { tasks, limits, loaded, refreshing, error, lastSynced, refresh, create, update, setStatus, remove };
}
