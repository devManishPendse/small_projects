import { useMemo, useRef } from 'react';

/** A plain textarea with a synchronised line-number gutter (no heavy editor dependency). */
export default function CodeEditor({ value, onChange, onSubmit, disabled }) {
  const gutterRef = useRef(null);
  const count = useMemo(() => Math.max(1, value.split('\n').length), [value]);
  const numbers = useMemo(() => Array.from({ length: count }, (_, i) => i + 1).join('\n'), [count]);

  return (
    <div className="editor">
      <div className="gutter" aria-hidden="true">
        <pre ref={gutterRef} className="gutter-inner">{numbers}</pre>
      </div>
      <textarea
        id="code-input"
        className="editor-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => { if (gutterRef.current) gutterRef.current.style.transform = `translateY(${-e.target.scrollTop}px)`; }}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); onSubmit(); } }}
        placeholder={'Paste code here\n\nCtrl/Cmd + Enter explains.'}
        aria-label="Code to explain"
        aria-describedby="code-hint"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
        disabled={disabled}
      />
    </div>
  );
}
