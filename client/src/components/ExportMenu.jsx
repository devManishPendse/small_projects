import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { toJSON, toMarkdown, fileName, download, copyText, printSheet } from '../lib/exporters.js';

/** Dropdown with every way to take a quiz out of the app: JSON, Markdown, clipboard and print. */
export default function ExportMenu({ quiz, onToast, align = 'left', variant = 'secondary' }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); wrap.current?.querySelector('button')?.focus(); } };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const run = (fn) => () => { setOpen(false); fn(); };
  const items = [
    { icon: 'download', label: 'Download JSON', hint: '.json', fn: () => { download(fileName(quiz, 'json'), toJSON(quiz), 'application/json'); onToast('JSON downloaded'); } },
    { icon: 'file', label: 'Download Markdown', hint: '.md', fn: () => { download(fileName(quiz, 'md'), toMarkdown(quiz), 'text/markdown'); onToast('Markdown downloaded'); } },
    { icon: 'copy', label: 'Copy as Markdown', hint: '', fn: async () => {
      const ok = await copyText(toMarkdown(quiz));
      onToast(ok ? 'Copied to clipboard' : 'Copy failed - your browser blocked clipboard access', ok ? 'success' : 'error');
    } },
    { icon: 'printer', label: 'Print student copy', hint: 'no answers', fn: () => printSheet('student') },
    { icon: 'key', label: 'Print answer key', hint: 'teacher', fn: () => printSheet('key') },
  ];

  return (
    <div className="menu-wrap" ref={wrap}>
      <button type="button" className={`btn btn-${variant}`} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="download" /> Export <Icon name="down" size={16} />
      </button>
      {open && (
        <div className={`menu menu-${align}`} role="group" aria-label="Export options">
          {items.map((it) => (
            <button key={it.label} type="button" className="menu-item" onClick={run(it.fn)}>
              <Icon name={it.icon} /> <span>{it.label}</span> {it.hint && <small>{it.hint}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
