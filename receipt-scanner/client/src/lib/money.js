// Money + draft helpers shared by the editor and the expenses views.
export const CATEGORIES = ['Groceries', 'Dining', 'Transport', 'Shopping', 'Utilities', 'Health', 'Travel', 'Other'];
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY', 'CHF', 'CNY', 'MXN', 'BRL', 'SEK'];
export const PAYMENT_HINTS = ['Visa', 'Mastercard', 'Amex', 'Debit', 'Cash', 'Apple Pay', 'Google Pay', 'PayPal'];
export const TOLERANCE = 0.02;

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
export const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function fmtMoney(amount, currency = 'USD', opts = {}) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, ...opts }).format(num(amount));
  } catch {
    return `${currency} ${num(amount).toFixed(2)}`;
  }
}

export function fmtDate(iso, opts = { year: 'numeric', month: 'short', day: 'numeric' }) {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y) return iso;
  return new Intl.DateTimeFormat(undefined, { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

let keyN = 0;
export const newKey = () => `k${Date.now().toString(36)}${(keyN++).toString(36)}`;

export const itemsSum = (items) => round2(items.reduce((s, i) => s + num(i.total), 0));

/** Mirrors the server's computeCheck: do items + tax + tip add up to the total? */
export function computeCheck(d) {
  const sum = itemsSum(d.items);
  const expectedTotal = round2(sum + num(d.tax) + num(d.tip));
  const difference = round2(num(d.total) - expectedTotal);
  return { itemsSum: sum, expectedTotal, difference, ok: d.items.length === 0 || Math.abs(difference) <= TOLERANCE };
}

export const blankItem = () => ({ _key: newKey(), description: '', quantity: 1, unit_price: 0, total: 0 });

/** Editable draft from a server extraction / saved expense. */
export function toDraft(x) {
  return {
    merchant: x.merchant || '',
    date: x.date || '',
    currency: x.currency || 'USD',
    payment_method: x.payment_method || '',
    category: x.category || 'Other',
    items: (x.items || []).map((i) => ({ _key: newKey(), description: i.description, quantity: i.quantity, unit_price: i.unit_price, total: i.total })),
    tax: num(x.tax),
    tip: num(x.tip),
    total: num(x.total),
    confidence: x.confidence ?? 1,
    notes: x.notes || '',
    autoTotal: false,
  };
}

export const manualDraft = () => ({ ...toDraft({ date: todayIso() }), items: [blankItem()], confidence: 1, autoTotal: true });

/** Request body for POST/PUT /api/expenses. */
export function toPayload(d, { source, imageId }) {
  return {
    merchant: d.merchant.trim(),
    date: d.date,
    currency: d.currency,
    payment_method: d.payment_method.trim(),
    category: d.category,
    items: d.items.filter((i) => i.description.trim() || num(i.total)).map(({ description, quantity, unit_price, total }) => ({ description: description.trim(), quantity, unit_price, total })),
    tax: round2(d.tax),
    tip: round2(d.tip),
    total: round2(d.total),
    confidence: d.confidence,
    notes: d.notes,
    source,
    imageId: imageId || null,
  };
}

/** Client-side field validation; returns { field: message }. */
export function validateDraft(d) {
  const e = {};
  if (!d.merchant.trim()) e.merchant = 'Add the merchant name.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) e.date = 'Pick the purchase date.';
  if (num(d.total) < 0) e.total = 'Total cannot be negative.';
  if (num(d.tax) < 0) e.tax = 'Tax cannot be negative.';
  if (num(d.tip) < 0) e.tip = 'Tip cannot be negative.';
  return e;
}

export const CATEGORY_VAR = (c) => `var(--cat-${String(c).toLowerCase()})`;
