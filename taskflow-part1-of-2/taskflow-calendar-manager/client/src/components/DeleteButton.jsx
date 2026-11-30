import { useCallback, useRef, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { useDismiss } from '../hooks/useDismiss.js';

/** Trash button with an inline confirm popover (no window.confirm). */
export default function DeleteButton({ title, onConfirm }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const triggerRef = useRef(null);
  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);
  useDismiss(ref, open, close);

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <div className="popover-anchor" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        className="icon-btn icon-btn--danger"
        aria-label={`Delete ${title}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Trash2 size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="popover popover--right confirm" role="alertdialog" aria-label={`Confirm delete ${title}`}>
          <p className="confirm__text">Delete this item from your calendar?</p>
          <div className="confirm__actions">
            <button type="button" className="btn btn--sm btn--secondary" onClick={close} autoFocus>
              Cancel
            </button>
            <button type="button" className="btn btn--sm btn--danger" onClick={confirm} disabled={busy}>
              {busy && <Loader2 size={14} className="spin" aria-hidden="true" />} Delete
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
