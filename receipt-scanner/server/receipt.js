// Pure receipt logic shared by the scan pipeline and the expenses API:
// image type sniffing, numeric normalisation, totals validation and expense validation.
// Nothing in here touches the network or the disk, which keeps it easy to unit test.

export const CATEGORIES = ['Groceries', 'Dining', 'Transport', 'Shopping', 'Utilities', 'Health', 'Travel', 'Other'];
export const MAX_ITEMS = 200;
export const TOLERANCE = 0.02; // totals may differ by up to 2 cents (rounding) before we flag them

/** Round to 2 decimals without the classic 1.005 -> 1.00 floating point surprise. */
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Round a quantity / unit price to at most 3 decimals (fuel is priced per 1/1000 gallon). */
export const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

/**
 * Parse anything that looks like a money amount: 12, "12.50", "$1,234.50", "1.234,50 EUR".
 * Returns `fallback` when it cannot be read as a finite number.
 */
export function toNumber(value, fallback = 0) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value !== 'string') return fallback;
  let s = value.trim().replace(/[^\d.,\-()]/g, '');
  if (!s) return fallback;
  const negative = /^\(.*\)$/.test(s) || s.startsWith('-');
  s = s.replace(/[()\-]/g, '');
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // whichever separator comes last is the decimal mark
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    // "12,50" is a decimal comma, "1,234" / "1,234,567" are thousands separators
    s = /,\d{1,2}$/.test(s) && s.indexOf(',') === lastComma ? s.replace(',', '.') : s.replace(/,/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : fallback;
}

/** Detect the real image type from the first bytes - never trust the client's Content-Type. */
export function detectImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

const cleanText = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function normalizeDate(v) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return '';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const valid = dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  return valid ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

export function normalizeCurrency(v) {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(s) ? s : 'USD';
}

export function normalizeCategory(v) {
  if (typeof v !== 'string') return 'Other';
  const hit = CATEGORIES.find((c) => c.toLowerCase() === v.trim().toLowerCase());
  return hit || 'Other';
}

/** Normalise one line item. Missing quantity => 1; missing line total => qty x unit price. */
export function normalizeItem(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const description = cleanText(r.description ?? r.name, 140);
  let quantity = round3(toNumber(r.quantity ?? r.qty, 1));
  if (!(quantity !== 0)) quantity = 1;
  let unit = toNumber(r.unit_price ?? r.unitPrice, NaN);
  let total = toNumber(r.total ?? r.line_total, NaN);
  if (!Number.isFinite(total) && Number.isFinite(unit)) total = quantity * unit;
  if (!Number.isFinite(unit) && Number.isFinite(total)) unit = total / quantity;
  return {
    description,
    quantity,
    unit_price: round3(Number.isFinite(unit) ? unit : 0),
    total: round2(Number.isFinite(total) ? total : 0),
  };
}

export const sumItems = (items) => round2(items.reduce((s, i) => s + (Number(i.total) || 0), 0));

/**
 * The validation badge in the UI: do the line items + tax + tip add up to the printed total?
 * Returns the computed figures so the client can offer a one-click "fix".
 */
export function computeCheck({ items = [], tax = 0, tip = 0, total = 0 }) {
  const itemsSum = sumItems(items);
  const expectedTotal = round2(itemsSum + (Number(tax) || 0) + (Number(tip) || 0));
  const difference = round2((Number(total) || 0) - expectedTotal);
  return {
    itemsSum,
    expectedTotal,
    difference,
    ok: items.length === 0 ? true : Math.abs(difference) <= TOLERANCE,
  };
}

/**
 * Turn whatever the model (or the demo engine) produced into a clean, bounded extraction.
 * Never trusts types: every number is parsed, rounded and bounded; the category is forced into the enum.
 */
export function normalizeExtraction(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const items = (Array.isArray(r.items) ? r.items : []).slice(0, MAX_ITEMS).map(normalizeItem).filter((i) => i.description || i.total);
  const itemsSum = sumItems(items);
  const tax = round2(Math.max(0, toNumber(r.tax, 0)));
  const tip = round2(Math.max(0, toNumber(r.tip, 0)));
  const subtotalRaw = toNumber(r.subtotal, NaN);
  const subtotal = items.length ? itemsSum : round2(Number.isFinite(subtotalRaw) ? subtotalRaw : 0);
  let total = toNumber(r.total, NaN);
  // If the total is missing entirely, derive it - but if it IS printed we keep it so a mismatch can be flagged.
  if (!Number.isFinite(total) || total === 0) total = subtotal + tax + tip;
  const conf = toNumber(r.confidence, 0.5);
  return {
    merchant: cleanText(r.merchant, 120),
    date: normalizeDate(r.date),
    currency: normalizeCurrency(r.currency),
    payment_method: cleanText(r.payment_method ?? r.paymentMethod, 60),
    category: normalizeCategory(r.category),
    items,
    subtotal,
    tax,
    tip,
    total: round2(total),
    confidence: Math.min(1, Math.max(0, round2(conf > 1 && conf <= 100 ? conf / 100 : conf))),
    notes: cleanText(r.notes, 300),
  };
}

/**
 * Validate a request body for creating / replacing an expense.
 * Returns { value } on success or { errors: string[] } listing every problem found.
 */
export function validateExpense(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { errors: ['Request body must be a JSON object'] };

  const merchant = cleanText(body.merchant, 120);
  if (!merchant) errors.push('merchant is required');

  const dateIn = typeof body.date === 'string' ? body.date.trim() : '';
  const date = normalizeDate(dateIn);
  if (!dateIn) errors.push('date is required (YYYY-MM-DD)');
  else if (!date || date.length !== dateIn.length) errors.push('date must be a real calendar date in YYYY-MM-DD format');

  if (body.category !== undefined && !CATEGORIES.some((c) => c === body.category)) {
    errors.push(`category must be one of: ${CATEGORIES.join(', ')}`);
  }
  if (body.currency !== undefined && !/^[A-Za-z]{3}$/.test(String(body.currency))) errors.push('currency must be a 3-letter ISO code such as USD');

  const rawItems = body.items === undefined ? [] : body.items;
  if (!Array.isArray(rawItems)) errors.push('items must be an array');
  else if (rawItems.length > MAX_ITEMS) errors.push(`items may contain at most ${MAX_ITEMS} entries`);

  for (const key of ['tax', 'tip', 'total', 'subtotal']) {
    if (body[key] === undefined || body[key] === null || body[key] === '') continue;
    const n = toNumber(body[key], NaN);
    if (!Number.isFinite(n)) errors.push(`${key} must be a number`);
    else if (Math.abs(n) > 1e9) errors.push(`${key} is out of range`);
    else if ((key === 'tax' || key === 'tip') && n < 0) errors.push(`${key} cannot be negative`);
  }
  if (body.total === undefined || body.total === null || body.total === '') errors.push('total is required');
  else if (toNumber(body.total, NaN) < 0) errors.push('total cannot be negative');

  if (errors.length) return { errors };

  const items = rawItems.map(normalizeItem);
  const tax = round2(toNumber(body.tax, 0));
  const tip = round2(toNumber(body.tip, 0));
  const subtotal = items.length ? sumItems(items) : round2(toNumber(body.subtotal, 0));
  const confidence = body.confidence === undefined ? 1 : Math.min(1, Math.max(0, round2(toNumber(body.confidence, 1))));
  const source = ['claude', 'demo', 'manual'].includes(body.source) ? body.source : 'manual';

  return {
    value: {
      merchant,
      date,
      currency: normalizeCurrency(body.currency),
      payment_method: cleanText(body.payment_method ?? body.paymentMethod, 60),
      category: body.category === undefined ? 'Other' : body.category,
      items,
      subtotal,
      tax,
      tip,
      total: round2(toNumber(body.total, 0)),
      confidence,
      source,
      notes: cleanText(body.notes, 300),
      imageId: typeof body.imageId === 'string' && /^rc_[a-f0-9]{16}$/.test(body.imageId) ? body.imageId : null,
    },
  };
}
