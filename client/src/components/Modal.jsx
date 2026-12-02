import React, { useEffect, useRef } from 'react';

/** Accessible confirmation dialog built on the native <dialog> (focus trap + Esc handled by the browser). */
export default function Modal({ open, title, children, onClose, actions }) {
  const ref = useRef(null);
  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="modal-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      {open && (
        <div className="modal-body">
          <h2 id="modal-title">{title}</h2>
          <div className="modal-text">{children}</div>
          <div className="modal-actions">{actions}</div>
        </div>
      )}
    </dialog>
  );
}
