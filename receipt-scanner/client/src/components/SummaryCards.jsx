import { fmtMoney, CATEGORY_VAR } from '../lib/money.js';

function delta(thisMonth, lastMonth, currency) {
  if (!lastMonth.total) return thisMonth.total ? 'No spending last month' : 'Nothing recorded yet';
  const diff = thisMonth.total - lastMonth.total;
  const pct = Math.round((Math.abs(diff) / lastMonth.total) * 100);
  if (pct === 0) return 'Same as last month';
  return `${diff > 0 ? '▲' : '▼'} ${pct}% ${diff > 0 ? 'more' : 'less'} than last month (${fmtMoney(lastMonth.total, currency, { maximumFractionDigits: 0 })})`;
}

export default function SummaryCards({ summary, loading }) {
  if (loading && !summary) {
    return <div className="cards" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <div className="card skeleton-card" key={i}><div className="skeleton sk-row" /><div className="skeleton sk-block" /></div>)}</div>;
  }
  const s = summary;
  const c = s.currency;
  const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' }).format(new Date(`${s.thisMonth.month}-15T12:00:00`));
  return (
    <div className="cards">
      <article className="card">
        <h3>{monthName} spending</h3>
        <p className="card-value">{fmtMoney(s.thisMonth.total, c)}</p>
        <p className="card-sub">{s.thisMonth.count} {s.thisMonth.count === 1 ? 'receipt' : 'receipts'} · {delta(s.thisMonth, s.lastMonth, c)}</p>
      </article>
      <article className="card">
        <h3>Top category</h3>
        {s.topCategory ? (
          <>
            <p className="card-value"><span className="dot" style={{ background: CATEGORY_VAR(s.topCategory.category) }} aria-hidden="true" />{s.topCategory.category}</p>
            <p className="card-sub">{fmtMoney(s.topCategory.total, c)} · {Math.round(s.topCategory.share * 100)}% of spending in view</p>
          </>
        ) : (<><p className="card-value muted">None yet</p><p className="card-sub">Save a receipt to see this</p></>)}
      </article>
      <article className="card">
        <h3>Average receipt</h3>
        <p className="card-value">{fmtMoney(s.average, c)}</p>
        <p className="card-sub">across {s.count} {s.count === 1 ? 'receipt' : 'receipts'} in view</p>
      </article>
      <article className="card">
        <h3>Total in view</h3>
        <p className="card-value">{fmtMoney(s.total, c)}</p>
        <p className="card-sub">{s.otherCurrencyCount ? `${s.otherCurrencyCount} in other currencies not included` : 'all matching expenses'}</p>
      </article>
    </div>
  );
}
