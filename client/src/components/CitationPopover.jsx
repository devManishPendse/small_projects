import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { markWords } from '../highlight.js';
import { IconCopy, IconX, IconArrowRight, IconQuote } from './Icons.jsx';

/** Floating card showing the exact supporting passage for a citation, with the question's keywords highlighted. */
export default function CitationPopover({ citation, anchor, docName, onClose, onGo, onCopy }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    const place = () => {
      if (!anchor?.isConnected) return onClose();
      const r = anchor.getBoundingClientRect();
      const w = Math.min(380, window.innerWidth - 24);
      const left = Math.max(12, Math.min(r.left - 16, window.innerWidth - w - 12));
      const h = ref.current?.offsetHeight ?? 260;
      const below = r.bottom + 10 + h <= window.innerHeight - 8;
      setPos({ left, width: w, ...(below ? { top: r.bottom + 10 } : { bottom: window.innerHeight - r.top + 10 }) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, citation, onClose]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(true); } };
    const onDown = (e) => { if (!ref.current?.contains(e.target) && !anchor?.contains(e.target)) onClose(); };
    // Only scrolling the conversation moves the chip away from the popover; viewer scrolls must not close it.
    const onScroll = (e) => { if (e.target?.classList?.contains('messages')) onClose(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onScroll, true);
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [anchor, onClose]);

  return (
    <div
      ref={ref}
      className="popover"
      role="dialog"
      aria-label={`Source ${citation.n}, page ${citation.page}`}
      tabIndex={-1}
      style={pos ?? { visibility: 'hidden' }}
    >
      <div className="pop-head">
        <span className="pop-badge">{citation.n}</span>
        <div className="pop-title">
          <strong>Page {citation.page}</strong>
          <span title={docName}>{docName}</span>
        </div>
        <button type="button" className="icon-btn small" aria-label="Close" onClick={() => onClose(true)}><IconX size={14} /></button>
      </div>
      <blockquote className="pop-quote">
        <IconQuote size={16} />
        <p>
          {markWords(citation.quote, citation.terms).map((s, i) => (s.hit ? <mark key={i}>{s.text}</mark> : <React.Fragment key={i}>{s.text}</React.Fragment>))}
        </p>
      </blockquote>
      <div className="pop-actions">
        <button type="button" className="btn primary small" onClick={() => onGo(citation)}>
          Go to page {citation.page} <IconArrowRight size={14} />
        </button>
        <button type="button" className="btn ghost small" onClick={() => onCopy(citation.quote)}>
          <IconCopy size={14} /> Copy quote
        </button>
      </div>
    </div>
  );
}
