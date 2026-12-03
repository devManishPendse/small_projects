// Filtering, sorting, summarising and CSV export for the expenses list. Pure functions - no I/O.
import { CATEGORIES, round2, normalizeDate } from './receipt.js';

export const SORT_FIELDS = ['date', 'merchant', 'category', 'total', 'createdAt'];

/** Parse + validate list filters from a query string object. Returns { filters } or { error }. */
export function parseFilters(q = {}) {
  const filters = {};
  for (const key of ['from', 'to']) {
    if (q[key] === undefined || q[key] === '') continue;
    const d = normalizeDate(String(q[key]));
    if (!d || d.length !== String(q[key]).length) return { error: `${key} must be a date in YYYY-MM-DD format` };
    filters[key] = d;
  }
  if (filters.from && filters.to && filters.from > filters.to) return { error: 'from must not be after to' };
  if (q.category !== undefined && q.category !== '' && q.category !== 'all') {
    if (!CATEGORIES.includes(q.category)) return { error: `category must be one of: ${CATEGORIES.join(', ')}` };
    filters.category = q.category;
  }
  if (typeof q.q === 'string' && q.q.trim()) filters.q = q.q.trim().slice(0, 100).toLowerCase();
  if (q.sort !== undefined && q.sort !== '') {
    if (!SORT_FIELDS.includes(q.sort)) return { error: `sort must be one of: ${SORT_FIELDS.join(', ')}` };
    filters.sort = q.sort;
  }
  if (q.order !== undefined && q.order !== '') {
    if (!['asc', 'desc'].includes(q.order)) return { error: 'order must be asc or desc' };
    filters.order = q.order;
  }
  return { filters };
}

export function filterExpenses(list, { from, to, category, q } = {}) {
  return list.filter((e) => {
    if (from && e.date < from) return false;
    if (to && e.date > to) return false;
    if (category && e.category !== category) return false;
    if (q && !`${e.merchant} ${e.notes || ''} ${(e.items || []).map((i) => i.description).join(' ')}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function sortExpenses(list, sort = 'date', order = 'desc') {
  const dir = order === 'asc' ? 1 : -1;
  const key = (e) => (sort === 'merchant' || sort === 'category' ? String(e[sort]).toLowerCase() : e[sort]);
  return [...list].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka < kb) return -1 * dir;
    if (ka > kb) return 1 * dir;
    // stable tie-breakers: newest first
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
  });
}

const monthOf = (d) => d.slice(0, 7);
const prevMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

/**
 * Summary for the dashboard cards and charts.
 * - thisMonth / lastMonth are always computed on ALL expenses (in the dominant currency).
 * - count / total / average / topCategory / byCategory / byMonth follow the supplied (filtered) list.
 * Amounts in a different currency than the dominant one are counted in `otherCurrencyCount` but not summed.
 */
export function summarize(filtered, all, today = new Date().toISOString().slice(0, 10)) {
  const tally = new Map();
  for (const e of all) tally.set(e.currency, (tally.get(e.currency) || 0) + 1);
  const currency = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'USD';

  const mine = filtered.filter((e) => e.currency === currency);
  const total = round2(mine.reduce((s, e) => s + e.total, 0));

  const cat = new Map();
  for (const e of mine) {
    const c = cat.get(e.category) || { category: e.category, total: 0, count: 0 };
    c.total += e.total;
    c.count += 1;
    cat.set(e.category, c);
  }
  const byCategory = [...cat.values()].map((c) => ({ ...c, total: round2(c.total) })).sort((a, b) => b.total - a.total);

  const mon = new Map();
  for (const e of mine) {
    const m = mon.get(monthOf(e.date)) || { month: monthOf(e.date), total: 0, count: 0 };
    m.total += e.total;
    m.count += 1;
    mon.set(m.month, m);
  }
  const byMonth = [...mon.values()].map((m) => ({ ...m, total: round2(m.total) })).sort((a, b) => (a.month < b.month ? -1 : 1));

  const inDominant = all.filter((e) => e.currency === currency);
  const monthStats = (ym) => {
    const rows = inDominant.filter((e) => monthOf(e.date) === ym);
    return { month: ym, total: round2(rows.reduce((s, e) => s + e.total, 0)), count: rows.length };
  };
  const thisYm = monthOf(today);

  return {
    currency,
    count: mine.length,
    total,
    average: mine.length ? round2(total / mine.length) : 0,
    topCategory: byCategory[0] ? { ...byCategory[0], share: total ? round2(byCategory[0].total / total) : 0 } : null,
    byCategory,
    byMonth,
    thisMonth: monthStats(thisYm),
    lastMonth: monthStats(prevMonth(thisYm)),
    otherCurrencyCount: filtered.length - mine.length,
  };
}

export const CSV_COLUMNS = ['Date', 'Merchant', 'Category', 'Payment method', 'Currency', 'Subtotal', 'Tax', 'Tip', 'Total', 'Line items', 'Items detail', 'Confidence', 'Source', 'Notes', 'ID'];

/** Spreadsheet apps execute cells starting with = + - @ as formulas; neutralise text cells that do. */
const safeText = (v) => {
  const s = String(v ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};
const cell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const money = (n) => Number(n).toFixed(2);

export function toCsv(list) {
  const rows = list.map((e) => [
    e.date,
    safeText(e.merchant),
    e.category,
    safeText(e.payment_method),
    e.currency,
    money(e.subtotal),
    money(e.tax),
    money(e.tip),
    money(e.total),
    e.items.length,
    safeText(e.items.map((i) => `${i.description} x${i.quantity} @ ${money(i.unit_price)} = ${money(i.total)}`).join(' | ')),
    Math.round(e.confidence * 100) + '%',
    e.source,
    safeText(e.notes),
    e.id,
  ]);
  // BOM so Excel opens UTF-8 (e.g. "Café") correctly
  return '﻿' + [CSV_COLUMNS, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
