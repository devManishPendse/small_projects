import { fmtMoney } from '../lib/money.js';
import { IconImage } from './icons.jsx';

/** "Try a sample receipt": six bundled receipts so a first-time visitor sees value in one click. */
export default function SampleGallery({ samples, onPick, loading, compact = false }) {
  return (
    <section className={`samples ${compact ? 'samples-compact' : ''}`} aria-labelledby="samples-title">
      <div className="samples-head">
        <h2 id="samples-title">Try a sample receipt</h2>
        <p className="muted">One click to see the extraction, no photo needed.</p>
      </div>
      {loading ? (
        <div className="sample-grid" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <div className="sample-card skeleton-card" key={i}><div className="skeleton" /></div>)}</div>
      ) : samples.length === 0 ? (
        <p className="empty-inline"><IconImage size={18} /> Sample receipts are unavailable (docs/samples is missing). You can still upload your own.</p>
      ) : (
        <ul className="sample-grid">
          {samples.map((s) => (
            <li key={s.id}>
              <button type="button" className="sample-card" onClick={() => onPick(s)} aria-label={`Scan sample receipt from ${s.merchant}`}>
                <span className="sample-thumb"><img src={s.url} alt="" loading="lazy" /></span>
                <span className="sample-meta">
                  <strong>{s.merchant}</strong>
                  <span className="muted">{s.category} · {fmtMoney(s.total)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
