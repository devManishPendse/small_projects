import { useEffect, useMemo, useRef } from 'react';
import { highlightLines } from '../highlight.js';

const RANK = { bug: 3, warning: 2, info: 1 };

/** Read-only highlighted code with per-line highlighting for the active walkthrough step. */
export default function CodeView({ code, language, activeRange, markers, onLineClick }) {
  const html = useMemo(() => highlightLines(code, language), [code, language]);
  const scroller = useRef(null);

  const markerByLine = useMemo(() => {
    const map = new Map();
    for (const m of markers ?? []) {
      if (!m.lines) continue;
      for (let l = m.lines[0]; l <= m.lines[1]; l++) if ((RANK[m.severity] ?? 0) > (RANK[map.get(l)?.severity] ?? 0)) map.set(l, m);
    }
    return map;
  }, [markers]);

  useEffect(() => {
    if (!activeRange || !scroller.current) return;
    const first = scroller.current.querySelector(`[data-line="${activeRange[0]}"]`);
    if (!first) return;
    const box = scroller.current;
    const top = first.offsetTop;
    const bottom = top + first.offsetHeight;
    if (top < box.scrollTop + 8 || bottom > box.scrollTop + box.clientHeight - 8) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [activeRange]);

  return (
    <div className="code-view" ref={scroller} role="region" aria-label="Highlighted code" tabIndex={0}>
      <div className="code-lines">
        {html.map((line, i) => {
          const n = i + 1;
          const active = activeRange && n >= activeRange[0] && n <= activeRange[1];
          const mark = markerByLine.get(n);
          return (
            <div key={n} data-line={n} className={`code-line${active ? ' is-active' : ''}`} onClick={() => onLineClick?.(n)}>
              <span className="ln" aria-hidden="true">
                {mark ? <span className={`ln-dot ln-${mark.severity}`} title={mark.text} /> : null}
                {n}
              </span>
              <code className="lc" dangerouslySetInnerHTML={{ __html: line || ' ' }} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
