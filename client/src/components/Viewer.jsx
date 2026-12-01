import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fileUrl } from '../api.js';
import { findQuote, markWords, reflow } from '../highlight.js';
import { IconChevronLeft, IconChevronRight, IconExternal, IconFile } from './Icons.jsx';
import { formatBytes, plural } from '../util.js';

/** Left panel: the original PDF (browser viewer, jumps with #page=N) or the extracted text with the cited passage highlighted. */
export default function Viewer({ doc, detail, loading, view, onChange }) {
  const { page, mode, quote, terms, nonce } = view;
  const markRef = useRef(null);
  const [pageInput, setPageInput] = useState(String(page));
  useEffect(() => setPageInput(String(page)), [page, doc?.id]);

  const rawText = detail?.pages?.[page - 1]?.text ?? '';
  const pageText = useMemo(() => reflow(rawText), [rawText]);
  const segments = useMemo(() => {
    if (mode !== 'text' || !pageText) return null;
    const range = quote ? findQuote(pageText, quote) : null;
    if (!range) return [{ text: pageText, kind: 'plain' }];
    return [
      { text: pageText.slice(0, range[0]), kind: 'plain' },
      { text: pageText.slice(range[0], range[1]), kind: 'quote' },
      { text: pageText.slice(range[1]), kind: 'plain' },
    ].filter((s) => s.text);
  }, [mode, pageText, quote]);

  useEffect(() => {
    if (mode === 'text' && markRef.current) markRef.current.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [mode, page, quote, nonce, segments]);

  const go = (p) => onChange({ page: Math.min(doc.pageCount, Math.max(1, p)), quote: null, terms: [] });
  const submitPage = (e) => {
    e.preventDefault();
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n)) go(n); else setPageInput(String(page));
  };

  return (
    <section className="viewer" aria-label="Document viewer">
      <div className="viewer-bar">
        <div className="viewer-title">
          <IconFile size={18} />
          <div>
            <h2 title={doc.name}>{doc.name}</h2>
            <p>{plural(doc.pageCount, 'page')} · {formatBytes(doc.size)} · {doc.chunkCount} passages indexed</p>
          </div>
        </div>
        <div className="viewer-tools">
          <div className="segmented" role="group" aria-label="View mode">
            <button type="button" aria-pressed={mode === 'pdf'} onClick={() => onChange({ mode: 'pdf' })}>PDF</button>
            <button type="button" aria-pressed={mode === 'text'} onClick={() => onChange({ mode: 'text' })}>Text</button>
          </div>
          <form className="pager" onSubmit={submitPage}>
            <button type="button" className="icon-btn small" aria-label="Previous page" disabled={page <= 1} onClick={() => go(page - 1)}><IconChevronLeft size={16} /></button>
            <label className="page-field">
              <span className="sr-only">Page number</span>
              <input
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                onBlur={submitPage}
                aria-label={`Page, of ${doc.pageCount}`}
              />
              <span aria-hidden="true">/ {doc.pageCount}</span>
            </label>
            <button type="button" className="icon-btn small" aria-label="Next page" disabled={page >= doc.pageCount} onClick={() => go(page + 1)}><IconChevronRight size={16} /></button>
          </form>
          <a className="icon-btn small" href={`${fileUrl(doc.id)}#page=${page}`} target="_blank" rel="noopener noreferrer" aria-label="Open the PDF in a new tab" title="Open in a new tab">
            <IconExternal size={16} />
          </a>
        </div>
      </div>

      <div className="viewer-body">
        {mode === 'pdf' ? (
          <iframe
            key={`${doc.id}-${page}-${nonce}`}
            className="pdf-frame"
            title={`PDF: ${doc.name}, page ${page}`}
            src={`${fileUrl(doc.id)}#page=${page}&view=FitH&navpanes=0`}
          />
        ) : loading || !detail ? (
          <div className="text-page" aria-busy="true">
            {[90, 100, 84, 96, 60].map((w, i) => <span key={i} className="skeleton line" style={{ width: `${w}%` }} />)}
          </div>
        ) : (
          <article className="text-page" aria-label={`Extracted text of page ${page}`}>
            <p className="text-label">Extracted text · page {page}{quote ? ' · cited passage highlighted' : ''}</p>
            <div className="text-content">
              {segments?.map((s, i) =>
                s.kind === 'quote' ? (
                  <mark key={i} className="quote" ref={markRef}>
                    {markWords(s.text, terms).map((seg, j) => (seg.hit ? <b key={j} className="kw">{seg.text}</b> : <React.Fragment key={j}>{seg.text}</React.Fragment>))}
                  </mark>
                ) : (
                  <React.Fragment key={i}>{s.text}</React.Fragment>
                ),
              )}
              {!pageText.trim() && <em>No text on this page.</em>}
            </div>
          </article>
        )}
      </div>
    </section>
  );
}
