import React, { useMemo, useState } from 'react';
import { TYPE_HUES, TYPE_LABELS } from '../lib/modes.js';

const INITIAL = 8;

export function TypeChip({ type }) {
  return <span className="chip" style={{ '--h': TYPE_HUES[type] ?? 230 }}>{TYPE_LABELS[type] ?? type}</span>;
}

export default function ChangeList({ changes, total }) {
  const [filter, setFilter] = useState('all');
  const [showAll, setShowAll] = useState(false);

  const counts = useMemo(() => {
    const m = new Map();
    for (const c of changes) m.set(c.type, (m.get(c.type) || 0) + (c.count || 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [changes]);

  const visible = filter === 'all' ? changes : changes.filter((c) => c.type === filter);
  const shown = showAll ? visible : visible.slice(0, INITIAL);

  if (!changes.length) {
    return (
      <section className="card changes" aria-labelledby="changes-title">
        <h2 id="changes-title" className="section-title">What changed</h2>
        <p className="muted">No edits were needed. Your text already reads well in this mode.</p>
      </section>
    );
  }

  return (
    <section className="card changes" aria-labelledby="changes-title">
      <div className="changes-head">
        <h2 id="changes-title" className="section-title">What changed <span className="muted-count">{total ?? changes.length}</span></h2>
        <div className="filters" role="group" aria-label="Filter changes by type">
          <button type="button" className="filter" aria-pressed={filter === 'all'} onClick={() => { setFilter('all'); setShowAll(false); }}>
            All
          </button>
          {counts.map(([type, n]) => (
            <button key={type} type="button" className="filter" aria-pressed={filter === type} onClick={() => { setFilter(type); setShowAll(false); }}>
              {TYPE_LABELS[type] ?? type} <span className="filter-n">{n}</span>
            </button>
          ))}
        </div>
      </div>
      <ul className="change-list">
        {shown.map((c, i) => (
          <li key={`${c.type}-${c.before}-${c.after}-${i}`} className="change">
            <div className="change-top">
              <TypeChip type={c.type} />
              {c.count > 1 && <span className="times" title={`${c.count} occurrences`}>&times;{c.count}</span>}
            </div>
            <p className="change-diff">
              {c.before ? <del>{c.before}</del> : <span className="muted">(added)</span>}
              <span className="change-arrow" aria-label="becomes">&rarr;</span>
              {c.after ? <ins>{c.after}</ins> : <span className="muted">(removed)</span>}
            </p>
            <p className="change-reason">{c.reason}</p>
          </li>
        ))}
      </ul>
      {visible.length > INITIAL && (
        <button type="button" className="btn btn-quiet show-more" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
          {showAll ? 'Show fewer' : `Show all ${visible.length} changes`}
        </button>
      )}
    </section>
  );
}
