import React, { useEffect, useRef } from 'react';
import { IconCheck, IconAlert, IconTrash } from './Icons.jsx';

export function Toasts({ toasts }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.kind === 'error' ? <IconAlert size={16} /> : <IconCheck size={16} />}
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Small modal: Esc cancels, focus starts on the safe button and is trapped inside. */
export function ConfirmDialog({ doc, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  const boxRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    cancelRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
      if (e.key === 'Tab') {
        const f = [...boxRef.current.querySelectorAll('button')];
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, [onCancel]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="del-title" aria-describedby="del-desc" ref={boxRef}>
        <div className="modal-ico"><IconTrash size={20} /></div>
        <h3 id="del-title">Delete this document?</h3>
        <p id="del-desc"><strong>{doc.name}</strong> and its extracted text will be removed from the server, and this chat will be cleared. This can't be undone.</p>
        <div className="modal-actions">
          <button type="button" className="btn ghost" ref={cancelRef} onClick={onCancel}>Cancel</button>
          <button type="button" className="btn danger-solid" onClick={onConfirm}>Delete</button>
        </div>
      </div>
    </div>
  );
}
