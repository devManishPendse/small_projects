import React, { useEffect, useRef } from 'react';
import { CloseIcon, TrashIcon } from './Icons.jsx';
import { MODES } from '../lib/modes.js';
import { countWords } from '../lib/stats.js';

const modeLabel = (id) => MODES.find((m) => m.id === id)?.label ?? id;

function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function HistoryDrawer({ open, entries, onClose, onRestore, onDelete, onClear }) {
  const panelRef = useRef(null);
  const closeRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const f = panelRef.current.querySelectorAll('button:not([disabled])');
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="drawer-root">
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="history-title" ref={panelRef}>
        <div className="drawer-head">
          <h2 id="history-title">Recent rewrites</h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={onClose} aria-label="Close history" ref={closeRef}><CloseIcon /></button>
        </div>
        <p className="muted drawer-note">Saved in this browser only (localStorage). The last 25 rewrites are kept.</p>
        {entries.length === 0 ? (
          <div className="drawer-empty">
            <p><strong>Nothing here yet.</strong></p>
            <p className="muted">Polish some text and it will show up here so you can come back to it.</p>
          </div>
        ) : (
          <ul className="history-list">
            {entries.map((e) => {
              const before = countWords(e.input);
              const after = countWords(e.result.rewritten);
              return (
                <li key={e.id} className="history-item">
                  <button type="button" className="history-main" onClick={() => onRestore(e)}>
                    <span className="history-meta">
                      <span className="chip chip-mode">{modeLabel(e.mode)}</span>
                      <span className="muted">{ago(e.ts)}</span>
                      <span className="muted">{before} &rarr; {after} words</span>
                    </span>
                    <span className="history-snippet">{e.input.replace(/\s+/g, ' ').slice(0, 110)}{e.input.length > 110 ? '…' : ''}</span>
                  </button>
                  <button type="button" className="btn btn-icon btn-ghost" onClick={() => onDelete(e.id)} aria-label="Delete this entry"><TrashIcon /></button>
                </li>
              );
            })}
          </ul>
        )}
        {entries.length > 0 && (
          <div className="drawer-foot">
            <button type="button" className="btn btn-quiet" onClick={onClear}><TrashIcon /> Clear all</button>
          </div>
        )}
      </aside>
    </div>
  );
}
