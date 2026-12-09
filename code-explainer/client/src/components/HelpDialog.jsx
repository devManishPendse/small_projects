import { useEffect, useRef } from 'react';
import { CloseIcon } from './Icons.jsx';

export default function HelpDialog({ open, onClose, health }) {
  const ref = useRef(null);
  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal?.();
    if (!open && dlg.open) dlg.close?.();
  }, [open]);

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} aria-labelledby="help-title">
      <div className="dialog-body">
        <div className="dialog-head">
          <h2 id="help-title">How CodeLens works</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        </div>
        <p>Paste any snippet, choose how much detail you want, and CodeLens returns a plain-English explanation with a walkthrough that is linked to the exact lines of your code.</p>
        <h3>Modes</h3>
        <ul>
          <li><strong>Live · Claude</strong>: when <code>ANTHROPIC_API_KEY</code> is set on the server, Claude writes the explanation as structured JSON that is validated before it reaches this page.</li>
          <li><strong>Demo mode</strong>: with no key, a deterministic rule-based engine analyses your code offline (functions, loops, conditions, SQL clauses, regex pieces and common bug patterns). It is a heuristic, not an AI, so it can miss nuance.</li>
        </ul>
        <p className="muted">Current mode: <strong>{health?.mode === 'claude' ? `Claude (${health.model})` : 'Demo'}</strong></p>
        <h3>Keyboard shortcuts</h3>
        <dl className="shortcuts">
          <div><dt><kbd>Ctrl</kbd> / <kbd>Cmd</kbd> + <kbd>Enter</kbd></dt><dd>Explain the code</dd></div>
          <div><dt><kbd>Esc</kbd></dt><dd>Close this dialog</dd></div>
          <div><dt><kbd>Tab</kbd> then <kbd>Enter</kbd></dt><dd>Select a walkthrough step to highlight its lines</dd></div>
        </dl>
        <p className="muted">Your code is sent only to the CodeLens server you are running. In Live mode it is also sent to the Anthropic API.</p>
      </div>
    </dialog>
  );
}
