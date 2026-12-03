import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { prepareImage } from '../lib/image.js';
import { manualDraft, newKey, toDraft, toPayload, validateDraft } from '../lib/money.js';

const CONCURRENCY = 2;

/**
 * Owns the list of receipts being scanned/edited: prepares images (client-side downscale), scans them two at a
 * time, tracks per-receipt drafts, and saves them to the expenses API. Lives in App so it survives tab switches.
 */
export function useScanQueue({ toast, onSaved }) {
  const [queue, setQueue] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const controllers = useRef(new Map());
  const urls = useRef(new Map());
  const queueRef = useRef(queue);
  queueRef.current = queue;

  const update = useCallback((id, patch) => {
    setQueue((q) => q.map((i) => (i.id === id ? { ...i, ...(typeof patch === 'function' ? patch(i) : patch) } : i)));
  }, []);

  const startScan = useCallback((item) => {
    if (controllers.current.has(item.id)) return;
    const ctrl = new AbortController();
    controllers.current.set(item.id, ctrl);
    update(item.id, { status: 'scanning', error: '' });
    api.scan(item.blob, item.name, ctrl.signal)
      .then((res) => update(item.id, { status: 'ready', scan: res, original: toDraft(res.extraction), draft: toDraft(res.extraction) }))
      .catch((err) => { if (err?.name !== 'AbortError') update(item.id, { status: 'error', error: err.message, errorCode: err.code }); })
      .finally(() => controllers.current.delete(item.id));
  }, [update]);

  // Scheduler: keep up to CONCURRENCY scans in flight.
  useEffect(() => {
    const running = queue.filter((i) => i.status === 'scanning').length;
    queue.filter((i) => i.status === 'queued').slice(0, Math.max(0, CONCURRENCY - running)).forEach(startScan);
  }, [queue, startScan]);

  const addFiles = useCallback(async (fileList) => {
    const files = [...fileList];
    if (!files.length) return;
    let firstId = null;
    for (const file of files) {
      try {
        const prepared = await prepareImage(file);
        const id = newKey();
        const previewUrl = URL.createObjectURL(prepared.blob);
        urls.current.set(id, previewUrl);
        firstId ??= id;
        setQueue((q) => [...q, { id, name: prepared.name, blob: prepared.blob, previewUrl, status: 'queued', error: '', prepared, scan: null, draft: null, original: null, savedId: null, saving: false, saveError: '' }]);
      } catch (err) {
        toast(err.message, 'error');
      }
    }
    if (firstId) setActiveId(firstId); // jump to what was just added
  }, [toast]);

  const addSample = useCallback(async (sample) => {
    try {
      const res = await fetch(sample.url);
      if (!res.ok) throw new Error('Could not load the sample image.');
      const blob = await res.blob();
      await addFiles([new File([blob], sample.file, { type: blob.type || 'image/png' })]);
    } catch (err) {
      toast(err.message, 'error');
    }
  }, [addFiles, toast]);

  const addManual = useCallback(() => {
    const id = newKey();
    setQueue((q) => [...q, { id, name: 'Manual entry', blob: null, previewUrl: null, status: 'ready', error: '', prepared: null, scan: { mode: 'manual', demo: false, label: '' }, draft: manualDraft(), original: null, savedId: null, saving: false, saveError: '' }]);
    setActiveId(id);
  }, []);

  const retry = useCallback((id) => update(id, { status: 'queued', error: '' }), [update]);

  const remove = useCallback((id) => {
    controllers.current.get(id)?.abort();
    controllers.current.delete(id);
    const url = urls.current.get(id);
    if (url) { URL.revokeObjectURL(url); urls.current.delete(id); }
    const current = queueRef.current;
    const idx = current.findIndex((i) => i.id === id);
    const next = current.filter((i) => i.id !== id);
    setQueue(next);
    setActiveId((cur) => (cur === id ? (next[Math.min(idx, next.length - 1)]?.id ?? null) : cur));
  }, []);

  const setDraft = useCallback((id, draft) => update(id, { draft, saveError: '', fieldErrors: {} }), [update]);
  const reset = useCallback((id) => update(id, (i) => ({ draft: i.original ? structuredClone(i.original) : i.draft, saveError: '', fieldErrors: {} })), [update]);

  const save = useCallback(async (id) => {
    const item = queueRef.current.find((i) => i.id === id);
    if (!item?.draft) return;
    const fieldErrors = validateDraft(item.draft);
    if (Object.keys(fieldErrors).length) {
      update(id, { fieldErrors, saveError: 'Fix the highlighted fields before saving.' });
      return;
    }
    update(id, { saving: true, saveError: '', fieldErrors: {} });
    try {
      const payload = toPayload(item.draft, { source: item.scan?.mode || 'manual', imageId: item.scan?.imageId });
      const saved = item.savedId ? await api.updateExpense(item.savedId, payload) : await api.createExpense(payload);
      update(id, { saving: false, status: 'saved', savedId: saved.id });
      toast(item.savedId ? `Updated ${saved.merchant}` : `Saved ${saved.merchant} to expenses`);
      onSaved?.(saved);
      // Move on to the next receipt that still needs review.
      const nextItem = queueRef.current.find((i) => i.id !== id && (i.status === 'ready' || i.status === 'scanning' || i.status === 'queued'));
      if (nextItem && !item.savedId) setActiveId(nextItem.id);
    } catch (err) {
      update(id, { saving: false, saveError: err.errors?.length ? err.errors.join(' ') : err.message });
    }
  }, [onSaved, toast, update]);

  // Free object URLs and abort in-flight scans on unmount.
  useEffect(() => () => {
    controllers.current.forEach((c) => c.abort());
    urls.current.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  return { queue, activeId, setActiveId, addFiles, addSample, addManual, retry, remove, setDraft, reset, save };
}
