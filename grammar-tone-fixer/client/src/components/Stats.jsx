import React from 'react';
import { formatReading, pctChange } from '../lib/stats.js';
import { ArrowIcon } from './Icons.jsx';

function Tile({ label, before, after, beforeText, afterText }) {
  const pct = pctChange(before, after);
  const tone = pct < 0 ? 'down' : pct > 0 ? 'up' : 'flat';
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>
        <span className="stat-before">{beforeText}</span>
        <ArrowIcon width={14} height={14} className="stat-arrow" />
        <span className="stat-after">{afterText}</span>
        <span className={`delta delta-${tone}`}>{pct === 0 ? 'no change' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`}</span>
      </dd>
    </div>
  );
}

export default function Stats({ before, after, changeCount }) {
  return (
    <section className="card stats" aria-label="Before and after statistics">
      <dl className="stat-grid">
        <Tile label="Words" before={before.words} after={after.words} beforeText={before.words} afterText={after.words} />
        <Tile label="Characters" before={before.chars} after={after.chars} beforeText={before.chars} afterText={after.chars} />
        <Tile label="Reading time" before={before.seconds} after={after.seconds} beforeText={formatReading(before.seconds)} afterText={formatReading(after.seconds)} />
        <div className="stat">
          <dt>Edits</dt>
          <dd><span className="stat-after">{changeCount}</span><span className="delta delta-flat">explained below</span></dd>
        </div>
      </dl>
    </section>
  );
}
