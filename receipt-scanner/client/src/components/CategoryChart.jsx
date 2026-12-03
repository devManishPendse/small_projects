import { useState } from 'react';
import { fmtMoney, CATEGORY_VAR } from '../lib/money.js';

const R = 54;
const C = 2 * Math.PI * R;

function Donut({ data, total, currency }) {
  let offset = 0;
  const label = data.map((d) => `${d.category} ${fmtMoney(d.total, currency)}`).join(', ');
  return (
    <svg className="donut" viewBox="0 0 140 140" role="img" aria-label={`Spending by category: ${label}`}>
      <circle cx="70" cy="70" r={R} fill="none" stroke="var(--surface-sunken)" strokeWidth="18" />
      {data.map((d) => {
        const len = (d.total / total) * C;
        const seg = (
          <circle key={d.category} cx="70" cy="70" r={R} fill="none" stroke={CATEGORY_VAR(d.category)} strokeWidth="18"
            strokeDasharray={`${Math.max(0, len - (data.length > 1 ? 1.5 : 0))} ${C}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)">
            <title>{`${d.category}: ${fmtMoney(d.total, currency)}`}</title>
          </circle>
        );
        offset += len;
        return seg;
      })}
      <text x="70" y="66" textAnchor="middle" className="donut-total">{fmtMoney(total, currency, { maximumFractionDigits: 0 })}</text>
      <text x="70" y="83" textAnchor="middle" className="donut-caption">total</text>
    </svg>
  );
}

/** Category breakdown: donut or bars (toggle) with a legend that doubles as a category filter. */
export default function CategoryChart({ summary, activeCategory, onSelect, loading }) {
  const [mode, setMode] = useState('donut');
  const data = summary?.byCategory || [];
  const total = summary?.total || 0;
  const cur = summary?.currency || 'USD';
  const max = Math.max(...data.map((d) => d.total), 1);
  const months = summary?.byMonth || [];
  const maxMonth = Math.max(...months.map((m) => m.total), 1);

  return (
    <div className="charts">
      <section className="panel chart-panel" aria-labelledby="cat-chart-title">
        <header className="panel-head">
          <h2 id="cat-chart-title">Spending by category</h2>
          <div className="segmented" role="group" aria-label="Chart type">
            <button type="button" aria-pressed={mode === 'donut'} onClick={() => setMode('donut')}>Donut</button>
            <button type="button" aria-pressed={mode === 'bars'} onClick={() => setMode('bars')}>Bars</button>
          </div>
        </header>
        {loading && !summary ? <div className="skeleton sk-block" /> : data.length === 0 ? (
          <p className="empty-inline">No spending to chart for this selection.</p>
        ) : (
          <div className={`chart-body chart-${mode}`}>
            {mode === 'donut' && <Donut data={data} total={total} currency={cur} />}
            <ul className="legend">
              {data.map((d) => (
                <li key={d.category}>
                  <button type="button" className="legend-row" aria-pressed={activeCategory === d.category} onClick={() => onSelect(activeCategory === d.category ? 'all' : d.category)} title={`Filter by ${d.category}`}>
                    <span className="dot" style={{ background: CATEGORY_VAR(d.category) }} aria-hidden="true" />
                    <span className="legend-name">{d.category}</span>
                    {mode === 'bars' && <span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{ width: `${(d.total / max) * 100}%`, background: CATEGORY_VAR(d.category) }} /></span>}
                    <span className="legend-val tabular">{fmtMoney(d.total, cur)}</span>
                    <span className="legend-pct tabular">{total ? Math.round((d.total / total) * 100) : 0}%</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="panel chart-panel" aria-labelledby="month-chart-title">
        <header className="panel-head"><h2 id="month-chart-title">Spending by month</h2></header>
        {loading && !summary ? <div className="skeleton sk-block" /> : months.length === 0 ? (
          <p className="empty-inline">No monthly data yet.</p>
        ) : (
          <ul className="months" aria-label="Monthly spending">
            {months.slice(-8).map((m) => (
              <li key={m.month}>
                <span className="month-val tabular">{fmtMoney(m.total, cur, { maximumFractionDigits: 0 })}</span>
                <span className="month-bar" style={{ height: `${Math.max(6, (m.total / maxMonth) * 100)}%` }} title={`${m.month}: ${fmtMoney(m.total, cur)} across ${m.count} receipts`} />
                <span className="month-name">{new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit' }).format(new Date(`${m.month}-15T12:00:00`))}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
