import React, { useEffect, useRef, useState } from 'react';
import { IconLock } from './Icons.jsx';

export default function AccessDialog({ open, onSave, onClose }) {
  const [value, setValue] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    if (open) setTimeout(() => ref.current?.focus(), 30);
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <form className="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="access-title" onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSave(value.trim()); }}>
        <header className="modal-head">
          <div>
            <h2 id="access-title"><IconLock size={16} /> Access token required</h2>
            <p className="muted">This PRPilot server is protected with <code>ACCESS_TOKEN</code>. Enter it to continue. It is kept in this browser only.</p>
          </div>
        </header>
        <div className="modal-body">
          <label htmlFor="access-token" className="label">Access token</label>
          <input id="access-token" ref={ref} className="input" type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <footer className="modal-foot">
          <div className="foot-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!value.trim()}>Save token</button>
          </div>
        </footer>
      </form>
    </div>
  );
}
