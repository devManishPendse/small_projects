import { useId, useMemo, useRef } from 'react';
import NumInput from './NumInput.jsx';
import { IconPlus, IconTrash, IconCheck, IconAlert, IconWand, IconRefresh, IconInfo } from './icons.jsx';
import { CATEGORIES, CURRENCIES, PAYMENT_HINTS, blankItem, computeCheck, fmtDate, fmtMoney, itemsSum, round2, round3 } from '../lib/money.js';

const confidenceLabel = (c) => (c >= 0.9 ? 'High' : c >= 0.8 ? 'Good' : 'Low');

/**
 * Editable form for one receipt: header fields, line items table, totals with a validation badge.
 * Fully controlled: `draft` in, `onChange(nextDraft)` out. Line totals, the subtotal and the check recalculate live.
 */
export default function ReceiptEditor({
  draft, onChange, errors = {}, source, label, confidence, notes, readOnlyMeta = false,
  saved = false, saving = false, saveError = '', onSave, onReset, onDiscard, saveLabel, discardLabel = 'Discard', extraActions,
}) {
  const uid = useId();
  const id = (n) => `${uid}-${n}`;
  const refs = useRef({});
  const check = useMemo(() => computeCheck(draft), [draft]);
  const subtotal = itemsSum(draft.items);
  const cur = draft.currency;

  const set = (patch) => onChange({ ...draft, ...patch });
  // While a manual draft is untouched, the total follows items + tax + tip.
  const withTotal = (next) => (next.autoTotal ? { ...next, total: round2(itemsSum(next.items) + next.tax + next.tip) } : next);
  const setCalc = (patch) => onChange(withTotal({ ...draft, ...patch }));

  const setItem = (key, patch) =>
    setCalc({ items: draft.items.map((i) => (i._key === key ? { ...i, ...patch } : i)) });
  const setQtyUnit = (key, field, value) => {
    const item = draft.items.find((i) => i._key === key);
    const next = { ...item, [field]: value };
    setItem(key, { [field]: value, total: round2(next.quantity * next.unit_price) });
  };
  const addItem = () => {
    setCalc({ items: [...draft.items, blankItem()] });
    setTimeout(() => refs.current.lastDesc?.focus(), 0);
  };
  const removeItem = (key) => setCalc({ items: draft.items.filter((i) => i._key !== key) });

  const hasCurrentCurrency = CURRENCIES.includes(cur);
  const diffText = `${check.difference > 0 ? '+' : '-'}${fmtMoney(Math.abs(check.difference), cur)}`;

  return (
    <form
      className="editor"
      noValidate
      onSubmit={(e) => { e.preventDefault(); onSave?.(); }}
      aria-label="Extracted receipt details"
    >
      {label && (
        <div className={`banner ${source === 'demo' ? 'banner-demo' : 'banner-live'}`} role="note">
          <IconInfo size={18} />
          <div>
            <strong>{label}</strong>
            {source === 'demo' && !readOnlyMeta && <span> - matched to a built-in sample receipt, not read from the pixels. Add an API key for real extraction.</span>}
          </div>
        </div>
      )}

      {confidence !== undefined && confidence !== null && source !== 'manual' && (
        <div className="confidence" aria-label={`Extraction confidence ${Math.round(confidence * 100)} percent`}>
          <span className="confidence-label">Confidence</span>
          <span className="meter" aria-hidden="true"><span className={`meter-fill meter-${confidenceLabel(confidence).toLowerCase()}`} style={{ width: `${Math.round(confidence * 100)}%` }} /></span>
          <span className="confidence-value">{Math.round(confidence * 100)}% · {confidenceLabel(confidence)}</span>
        </div>
      )}
      {notes && <p className="note-text"><IconAlert size={16} /> {notes}</p>}

      <div className="grid-fields">
        <div className="field f3">
          <label htmlFor={id('merchant')}>Merchant</label>
          <input id={id('merchant')} value={draft.merchant} onChange={(e) => set({ merchant: e.target.value })} aria-invalid={Boolean(errors.merchant)} aria-describedby={errors.merchant ? id('merchant-err') : undefined} maxLength={120} autoComplete="off" placeholder="e.g. Green Basket Market" />
          {errors.merchant && <p className="field-error" id={id('merchant-err')}>{errors.merchant}</p>}
        </div>
        <div className="field f2">
          <label htmlFor={id('date')}>Date</label>
          <input id={id('date')} type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} aria-invalid={Boolean(errors.date)} aria-describedby={errors.date ? id('date-err') : undefined} />
          {errors.date
            ? <p className="field-error" id={id('date-err')}>{errors.date}</p>
            : draft.date && <p className="field-hint" data-testid="date-long">{fmtDate(draft.date, { weekday: 'short', year: 'numeric', month: 'long', day: 'numeric' })}</p>}
        </div>
        <div className="field f1">
          <label htmlFor={id('cur')}>Currency</label>
          <select id={id('cur')} value={cur} onChange={(e) => set({ currency: e.target.value })}>
            {!hasCurrentCurrency && <option>{cur}</option>}
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="field f2">
          <label htmlFor={id('category')}>Category</label>
          <select id={id('category')} value={draft.category} onChange={(e) => set({ category: e.target.value })}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="field f4">
          <label htmlFor={id('pay')}>Payment method</label>
          <input id={id('pay')} list={id('pay-list')} value={draft.payment_method} onChange={(e) => set({ payment_method: e.target.value })} maxLength={60} autoComplete="off" placeholder="e.g. Visa ••4821" />
          <datalist id={id('pay-list')}>{PAYMENT_HINTS.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
      </div>

      <fieldset className="items">
        <legend>Line items <span className="muted">({draft.items.length})</span></legend>
        {draft.items.length === 0 ? (
          <p className="empty-inline">No line items. Add one, or just enter the total below.</p>
        ) : (
          <div className="items-table" role="table" aria-label="Line items">
            <div className="items-head" role="row">
              <span role="columnheader">Description</span><span role="columnheader" className="r">Qty</span><span role="columnheader" className="r">Unit price</span><span role="columnheader" className="r">Total</span><span role="columnheader" className="sr-only">Remove</span>
            </div>
            {draft.items.map((it, idx) => (
              <div className="item-row" role="row" key={it._key}>
                <input
                  ref={idx === draft.items.length - 1 ? (el) => { refs.current.lastDesc = el; } : undefined}
                  aria-label={`Item ${idx + 1} description`} className="i-desc" value={it.description} maxLength={140}
                  onChange={(e) => setItem(it._key, { description: e.target.value })} placeholder="Description" autoComplete="off"
                />
                <span className="cell i-qty" data-label="Qty"><NumInput aria-label={`Item ${idx + 1} quantity`} decimals={3} value={it.quantity} onChange={(v) => setQtyUnit(it._key, 'quantity', round3(v))} /></span>
                <span className="cell i-unit" data-label="Unit price"><NumInput aria-label={`Item ${idx + 1} unit price`} decimals={3} value={it.unit_price} onChange={(v) => setQtyUnit(it._key, 'unit_price', round3(v))} /></span>
                <span className="cell i-total" data-label="Total"><NumInput aria-label={`Item ${idx + 1} total`} value={it.total} onChange={(v) => setItem(it._key, { total: round2(v) })} /></span>
                <button type="button" className="icon-btn icon-btn-danger i-remove" onClick={() => removeItem(it._key)} aria-label={`Remove item ${idx + 1}${it.description ? `: ${it.description}` : ''}`}><IconTrash size={18} /></button>
              </div>
            ))}
          </div>
        )}
        <button type="button" className="btn btn-ghost btn-sm add-item" onClick={addItem}><IconPlus size={16} /> Add line item</button>
      </fieldset>

      <div className="totals">
        <div className="totals-row"><span>Subtotal <span className="muted">(sum of items)</span></span><output className="tabular">{fmtMoney(subtotal, cur)}</output></div>
        <div className="totals-row">
          <label htmlFor={id('tax')}>Tax</label>
          <NumInput id={id('tax')} min={0} value={draft.tax} onChange={(v) => setCalc({ tax: round2(v) })} aria-invalid={Boolean(errors.tax)} />
        </div>
        <div className="totals-row">
          <label htmlFor={id('tip')}>Tip</label>
          <NumInput id={id('tip')} min={0} value={draft.tip} onChange={(v) => setCalc({ tip: round2(v) })} aria-invalid={Boolean(errors.tip)} />
        </div>
        <div className="totals-row totals-grand">
          <label htmlFor={id('total')}>Total <span className="muted">(as printed)</span></label>
          <NumInput id={id('total')} value={draft.total} onChange={(v) => set({ total: round2(v), autoTotal: false })} aria-invalid={Boolean(errors.total)} aria-describedby={id('check')} />
        </div>
        {errors.total && <p className="field-error">{errors.total}</p>}

        <div id={id('check')} className={`check ${check.ok ? 'check-ok' : 'check-warn'}`} role="status" aria-live="polite">
          {check.ok ? (
            <><IconCheck size={18} /><span className="check-text"><strong>Totals match.</strong> Items + tax + tip = {fmtMoney(check.expectedTotal, cur)}</span></>
          ) : (
            <>
              <IconAlert size={18} />
              <span className="check-text">
                <strong>Doesn&apos;t add up.</strong> Items + tax + tip = {fmtMoney(check.expectedTotal, cur)}, but the total is {fmtMoney(draft.total, cur)} ({diffText}).
                <span className="muted"> Check the photo, fix a line item, or:</span>
              </span>
              <button type="button" className="btn btn-sm btn-warn" onClick={() => set({ total: check.expectedTotal, autoTotal: false })}>
                <IconWand size={16} /> Fix: set total to {fmtMoney(check.expectedTotal, cur)}
              </button>
            </>
          )}
        </div>
      </div>

      {saveError && <div className="alert alert-error" role="alert"><IconAlert size={18} /><span>{saveError}</span></div>}

      <div className="editor-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? <><span className="spinner" aria-hidden="true" /> Saving…</> : <><IconCheck size={18} /> {saveLabel || (saved ? 'Update expense' : 'Save to expenses')}</>}
        </button>
        {onReset && <button type="button" className="btn btn-ghost" onClick={onReset}><IconRefresh size={16} /> Reset to extracted</button>}
        {onDiscard && <button type="button" className="btn btn-ghost btn-danger-text" onClick={onDiscard}>{discardLabel}</button>}
        {extraActions}
      </div>
    </form>
  );
}
