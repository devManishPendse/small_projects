import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import SummaryCards from './SummaryCards.jsx';
import CategoryChart from './CategoryChart.jsx';
import Dialog from './Dialog.jsx';
import ImageViewer from './ImageViewer.jsx';
import ReceiptEditor from './ReceiptEditor.jsx';
import { useToast } from './Toasts.jsx';
import { IconAlert, IconCheck, IconDownload, IconEdit, IconImage, IconRefresh, IconSearch, IconSortDown, IconSortUp, IconSort, IconTrash, IconX, IconWand } from './icons.jsx';
import { CATEGORIES, CATEGORY_VAR, fmtDate, fmtMoney, round2, toDraft, toPayload, todayIso, validateDraft } from '../lib/money.js';

const EMPTY_FILTERS = { from: '', to: '', category: 'all', q: '' };

const monthStart = (offset = 0) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};
const lastDayOfMonth = (offset) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset + 1);
  d.setDate(0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const PRESETS = [
  { id: 'all', label: 'All time', range: () => ({ from: '', to: '' }) },
  { id: 'month', label: 'This month', range: () => ({ from: monthStart(0), to: lastDayOfMonth(0) }) },
  { id: 'last', label: 'Last month', range: () => ({ from: monthStart(-1), to: lastDayOfMonth(-1) }) },
  { id: '30', label: 'Last 30 days', range: () => ({ from: daysAgo(30), to: todayIso() }) },
];

const SORT_OPTIONS = [
  ['date:desc', 'Newest first'], ['date:asc', 'Oldest first'], ['total:desc', 'Highest total'], ['total:asc', 'Lowest total'],
  ['merchant:asc', 'Merchant A-Z'], ['merchant:desc', 'Merchant Z-A'], ['category:asc', 'Category A-Z'], ['category:desc', 'Category Z-A'],
];

function SortHeader({ field, sort, onSort, children, align }) {
  const active = sort.field === field;
  const dir = active ? (sort.order === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th scope="col" aria-sort={dir} className={align === 'right' ? 'r' : ''}>
      <button type="button" className={`th-btn ${active ? 'is-active' : ''}`} onClick={() => onSort(field)}>
        {children}
        {active ? (sort.order === 'asc' ? <IconSortUp size={14} /> : <IconSortDown size={14} />) : <IconSort size={14} />}
      </button>
    </th>
  );
}

function Row({ e, editing, onEdit, onCancel, onDetails, onDelete, onPatch }) {
  const [form, setForm] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setForm(editing ? { date: e.date, merchant: e.merchant, category: e.category, total: String(e.total) } : null); }, [editing, e]);

  const save = async () => {
    const total = Number(form.total);
    if (!form.merchant.trim() || !form.date || !Number.isFinite(total) || total < 0) return;
    setBusy(true);
    const ok = await onPatch(e, { date: form.date, merchant: form.merchant.trim(), category: form.category, total: round2(total) });
    setBusy(false);
    if (ok) onCancel();
  };
  const onKey = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } if (ev.key === 'Escape') onCancel(); };

  const thumb = e.imageId ? (
    <button type="button" className="thumb" onClick={() => onDetails(e)} aria-label={`View receipt from ${e.merchant}`}>
      <img src={`/api/receipts/${e.imageId}`} alt="" loading="lazy" />
    </button>
  ) : <span className="thumb thumb-empty" aria-hidden="true"><IconImage size={16} /></span>;

  if (editing && form) {
    return (
      <tr className="row-editing">
        <td data-label="Receipt">{thumb}</td>
        <td data-label="Date"><input type="date" aria-label="Date" value={form.date} onChange={(ev) => setForm({ ...form, date: ev.target.value })} onKeyDown={onKey} /></td>
        <td data-label="Merchant"><input aria-label="Merchant" value={form.merchant} maxLength={120} onChange={(ev) => setForm({ ...form, merchant: ev.target.value })} onKeyDown={onKey} autoFocus /></td>
        <td data-label="Category">
          <select aria-label="Category" value={form.category} onChange={(ev) => setForm({ ...form, category: ev.target.value })} onKeyDown={onKey}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        </td>
        <td className="col-pay" data-label="Payment">{e.payment_method || '-'}</td>
        <td className="col-items r" data-label="Items">{e.items.length}</td>
        <td className="r" data-label="Total"><input className="num" inputMode="decimal" aria-label={`Total in ${e.currency}`} value={form.total} onChange={(ev) => setForm({ ...form, total: ev.target.value.replace(/[^\d.]/g, '') })} onKeyDown={onKey} /></td>
        <td className="actions">
          <button type="button" className="icon-btn icon-btn-ok" onClick={save} disabled={busy} aria-label="Save changes"><IconCheck size={18} /></button>
          <button type="button" className="icon-btn" onClick={onCancel} aria-label="Cancel editing"><IconX size={18} /></button>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td data-label="Receipt">{thumb}</td>
      <td data-label="Date" className="nowrap">{fmtDate(e.date)}</td>
      <td data-label="Merchant" className="merchant">
        <button type="button" className="link-btn" onClick={() => onDetails(e)}>{e.merchant}</button>
        {!e.check.ok && <span className="mismatch" title={`Items + tax + tip = ${fmtMoney(e.check.expectedTotal, e.currency)}`}><IconAlert size={14} /> Totals differ</span>}
      </td>
      <td data-label="Category"><span className="chip"><span className="dot" style={{ background: CATEGORY_VAR(e.category) }} aria-hidden="true" />{e.category}</span></td>
      <td className="col-pay" data-label="Payment">{e.payment_method || '-'}</td>
      <td className="col-items r" data-label="Items">{e.items.length}</td>
      <td className="r tabular strong" data-label="Total">{fmtMoney(e.total, e.currency)}</td>
      <td className="actions">
        {confirming ? (
          <span className="confirm" role="group" aria-label={`Delete ${e.merchant}?`}>
            <span className="confirm-text">Delete?</span>
            <button type="button" className="btn btn-xs btn-danger" onClick={() => onDelete(e)} autoFocus>Yes</button>
            <button type="button" className="btn btn-xs" onClick={() => setConfirming(false)}>No</button>
          </span>
        ) : (
          <>
            <button type="button" className="icon-btn" onClick={onEdit} aria-label={`Quick edit ${e.merchant}`} title="Quick edit"><IconEdit size={18} /></button>
            <button type="button" className="icon-btn icon-btn-danger" onClick={() => setConfirming(true)} aria-label={`Delete ${e.merchant}`} title="Delete"><IconTrash size={18} /></button>
          </>
        )}
      </td>
    </tr>
  );
}

/** Dialog with the receipt photo and the full editor for a saved expense. */
function EditDialog({ expense, onClose, onSaved, onDeleted }) {
  const toast = useToast();
  const [draft, setDraft] = useState(() => toDraft(expense));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [confirming, setConfirming] = useState(false);

  const save = async () => {
    const fieldErrors = validateDraft(draft);
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length) { setSaveError('Fix the highlighted fields before saving.'); return; }
    setSaving(true); setSaveError('');
    try {
      const updated = await api.updateExpense(expense.id, toPayload(draft, { source: expense.source, imageId: expense.imageId }));
      toast(`Updated ${updated.merchant}`);
      onSaved();
    } catch (err) {
      setSaveError(err.errors?.length ? err.errors.join(' ') : err.message);
      setSaving(false);
    }
  };

  return (
    <Dialog title={`Edit expense · ${expense.merchant}`} onClose={onClose} wide>
      <div className={`workspace workspace-dialog ${expense.imageId ? '' : 'no-image'}`}>
        {expense.imageId && (
          <section className="panel panel-viewer" aria-label="Receipt image">
            <ImageViewer src={`/api/receipts/${expense.imageId}`} alt={`Receipt from ${expense.merchant}`} />
          </section>
        )}
        <section className="panel panel-editor">
          <ReceiptEditor
            draft={draft}
            onChange={(d) => { setDraft(d); setSaveError(''); setErrors({}); }}
            errors={errors}
            source={expense.source}
            label={expense.source === 'demo' ? 'Demo extraction (sample data)' : undefined}
            readOnlyMeta
            confidence={expense.confidence}
            notes=""
            saving={saving}
            saveError={saveError}
            saved
            saveLabel="Save changes"
            onSave={save}
            onReset={() => { setDraft(toDraft(expense)); setErrors({}); setSaveError(''); }}
            onDiscard={confirming ? async () => { try { await api.deleteExpense(expense.id); toast(`Deleted ${expense.merchant}`); onDeleted(); } catch (err) { setSaveError(err.message); } } : () => setConfirming(true)}
            discardLabel={confirming ? 'Click again to delete' : 'Delete expense'}
          />
        </section>
      </div>
    </Dialog>
  );
}

export default function ExpensesView({ samples, version, onChanged, goScan, seedSamples }) {
  const toast = useToast();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ field: 'date', order: 'desc' });
  const [data, setData] = useState({ expenses: [], count: 0 });
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [details, setDetails] = useState(null);
  const [seeding, setSeeding] = useState(null);
  const [reload, setReload] = useState(0);

  // Debounce the merchant search so we don't fire a request per keystroke.
  useEffect(() => { const t = setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search })), 250); return () => clearTimeout(t); }, [search]);

  const params = useMemo(() => ({ ...filters, sort: sort.field, order: sort.order }), [filters, sort]);
  const filtersActive = Boolean(filters.from || filters.to || filters.q || filters.category !== 'all');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([api.listExpenses(params), api.summary(params)])
      .then(([list, sum]) => { if (!cancelled) { setData(list); setSummary(sum); setError(''); } })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [params, version, reload]);

  const toggleSort = (field) => setSort((s) => (s.field === field ? { field, order: s.order === 'asc' ? 'desc' : 'asc' } : { field, order: field === 'total' || field === 'date' ? 'desc' : 'asc' }));
  const refresh = useCallback(() => { setReload((n) => n + 1); onChanged(); }, [onChanged]);

  const patch = async (e, body) => {
    try {
      await api.patchExpense(e.id, body);
      toast(`Updated ${body.merchant || e.merchant}`);
      refresh();
      return true;
    } catch (err) { toast(err.message, 'error'); return false; }
  };
  const del = async (e) => {
    try { await api.deleteExpense(e.id); toast(`Deleted ${e.merchant}`); refresh(); } catch (err) { toast(err.message, 'error'); }
  };

  const totalsByCurrency = useMemo(() => {
    const m = new Map();
    for (const e of data.expenses) m.set(e.currency, round2((m.get(e.currency) || 0) + e.total));
    return [...m.entries()];
  }, [data.expenses]);

  const activePreset = PRESETS.find((p) => { const r = p.range(); return r.from === filters.from && r.to === filters.to; })?.id;
  const exportParams = { from: filters.from, to: filters.to, category: filters.category, q: filters.q, sort: sort.field, order: sort.order };
  const noData = !loading && !error && data.count === 0 && !filtersActive;

  const runSeed = async () => {
    setSeeding(0);
    try { await seedSamples((n) => setSeeding(n)); toast('Loaded 6 sample expenses'); refresh(); } catch (err) { toast(err.message, 'error'); } finally { setSeeding(null); }
  };

  if (error && !data.count && !summary) {
    return (
      <div className="state-error page-state" role="alert">
        <IconAlert size={28} /><h2>Couldn&apos;t load your expenses</h2><p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => setReload((n) => n + 1)}><IconRefresh size={16} /> Retry</button>
      </div>
    );
  }

  if (noData) {
    return (
      <div className="empty-page">
        <div className="empty-art" aria-hidden="true"><IconWand size={32} /></div>
        <h1>No expenses yet</h1>
        <p className="lead">Scan your first receipt and it will show up here with totals, category charts and CSV / JSON export.</p>
        <div className="state-actions">
          <button type="button" className="btn btn-primary" onClick={goScan}>Scan a receipt</button>
          {samples.length > 0 && (
            <button type="button" className="btn" onClick={runSeed} disabled={seeding !== null}>
              {seeding !== null ? <><span className="spinner" aria-hidden="true" /> Loading sample {Math.min(seeding + 1, samples.length)} of {samples.length}…</> : `Load ${samples.length} sample expenses`}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="expenses-view">
      <div className="page-head">
        <h1>Expenses</h1>
        <div className="export">
          <a className="btn" href={api.exportUrl('csv', exportParams)} download><IconDownload size={16} /> Export CSV</a>
          <a className="btn" href={api.exportUrl('json', exportParams)} download><IconDownload size={16} /> Export JSON</a>
        </div>
      </div>

      <SummaryCards summary={summary} loading={loading} />
      <CategoryChart summary={summary} loading={loading} activeCategory={filters.category} onSelect={(c) => setFilters((f) => ({ ...f, category: c }))} />

      <section className="panel table-panel" aria-label="Expense table">
        <form className="filters" role="search" onSubmit={(e) => e.preventDefault()}>
          <div className="field search">
            <label htmlFor="f-q" className="sr-only">Search merchant or items</label>
            <IconSearch size={16} />
            <input id="f-q" type="search" placeholder="Search merchant or item" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="field"><label htmlFor="f-from">From</label><input id="f-from" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></div>
          <div className="field"><label htmlFor="f-to">To</label><input id="f-to" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></div>
          <div className="field">
            <label htmlFor="f-cat">Category</label>
            <select id="f-cat" value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
              <option value="all">All categories</option>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div className="field sort-field">
            <label htmlFor="f-sort">Sort by</label>
            <select id="f-sort" value={`${sort.field}:${sort.order}`} onChange={(e) => { const [field, order] = e.target.value.split(':'); setSort({ field, order }); }}>
              {SORT_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              {!SORT_OPTIONS.some(([v]) => v === `${sort.field}:${sort.order}`) && <option value={`${sort.field}:${sort.order}`}>Custom</option>}
            </select>
          </div>
          <div className="presets" role="group" aria-label="Date range presets">
            {PRESETS.map((p) => <button type="button" key={p.id} className="chip-btn" aria-pressed={activePreset === p.id} onClick={() => setFilters({ ...filters, ...p.range() })}>{p.label}</button>)}
          </div>
          {filtersActive && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setFilters(EMPTY_FILTERS); setSearch(''); }}><IconX size={14} /> Clear filters</button>}
        </form>

        <div className="table-scroll" aria-busy={loading} aria-live="polite">
          {error && <div className="alert alert-error" role="alert"><IconAlert size={18} /><span>{error}</span><button type="button" className="btn btn-sm" onClick={() => setReload((n) => n + 1)}>Retry</button></div>}
          <table className={`table ${loading ? 'is-loading' : ''}`}>
            <caption className="sr-only">Expenses, {data.count} shown. Use the column buttons to sort.</caption>
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">Receipt</span></th>
                <SortHeader field="date" sort={sort} onSort={toggleSort}>Date</SortHeader>
                <SortHeader field="merchant" sort={sort} onSort={toggleSort}>Merchant</SortHeader>
                <SortHeader field="category" sort={sort} onSort={toggleSort}>Category</SortHeader>
                <th scope="col" className="col-pay">Payment</th>
                <th scope="col" className="col-items r">Items</th>
                <SortHeader field="total" sort={sort} onSort={toggleSort} align="right">Total</SortHeader>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.expenses.map((e) => (
                <Row key={e.id} e={e} editing={editingId === e.id} onEdit={() => setEditingId(e.id)} onCancel={() => setEditingId(null)} onDetails={setDetails} onDelete={del} onPatch={patch} />
              ))}
              {!loading && data.count === 0 && (
                <tr><td colSpan={8} className="table-empty">No expenses match these filters. <button type="button" className="link-btn" onClick={() => { setFilters(EMPTY_FILTERS); setSearch(''); }}>Clear filters</button></td></tr>
              )}
              {loading && data.count === 0 && Array.from({ length: 4 }, (_, i) => <tr key={i} className="sk-tr"><td colSpan={8}><div className="skeleton sk-row" /></td></tr>)}
            </tbody>
            {data.count > 0 && (
              <tfoot>
                <tr>
                  <th scope="row" colSpan={6}>Total · {data.count} {data.count === 1 ? 'receipt' : 'receipts'}</th>
                  <td className="r tabular strong">{totalsByCurrency.map(([c, t]) => <div key={c}>{fmtMoney(t, c)}</div>)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {details && <EditDialog key={details.id} expense={details} onClose={() => setDetails(null)} onSaved={() => { setDetails(null); refresh(); }} onDeleted={() => { setDetails(null); refresh(); }} />}
    </div>
  );
}
