// Unit tests for the pure logic: parsing, normalisation, totals check, validation, filtering, summary, CSV, fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  toNumber, detectImageType, normalizeExtraction, normalizeItem, computeCheck, validateExpense, normalizeDate, round2,
} from '../receipt.js';
import { FIXTURES, pickFixture, sha256 } from '../demo.js';
import { SAMPLES, SAMPLES_DIR, sampleDigests } from '../samples.js';
import { filterExpenses, sortExpenses, summarize, toCsv, parseFilters } from '../query.js';

test('toNumber understands real-world money strings', () => {
  assert.equal(toNumber('$1,234.50'), 1234.5);
  assert.equal(toNumber('12,50'), 12.5);
  assert.equal(toNumber('1.234,50 EUR'), 1234.5);
  assert.equal(toNumber('(4.00)'), -4);
  assert.equal(toNumber('-3.2'), -3.2);
  assert.equal(toNumber('abc', 7), 7);
  assert.equal(toNumber(NaN, 1), 1);
  assert.equal(toNumber('1,234'), 1234);
});

test('detectImageType sniffs magic bytes and rejects everything else', () => {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]);
  assert.equal(detectImageType(jpg).mime, 'image/jpeg');
  assert.equal(detectImageType(png).ext, 'png');
  assert.equal(detectImageType(webp).mime, 'image/webp');
  assert.equal(detectImageType(Buffer.from('<?xml version="1.0"?><svg></svg>')), null);
  assert.equal(detectImageType(Buffer.from('%PDF-1.7 not an image at all')), null);
  assert.equal(detectImageType(Buffer.alloc(3)), null);
});

test('normalizeDate rejects impossible dates', () => {
  assert.equal(normalizeDate('2026-11-22'), '2026-11-22');
  assert.equal(normalizeDate('2026-02-30'), '');
  assert.equal(normalizeDate('11/22/2026'), '');
  assert.equal(normalizeDate(null), '');
});

test('normalizeItem fills in missing quantity / unit price / total', () => {
  assert.deepEqual(normalizeItem({ description: 'Milk', unit_price: '4.29' }), { description: 'Milk', quantity: 1, unit_price: 4.29, total: 4.29 });
  assert.equal(normalizeItem({ description: 'Eggs', quantity: 2, unit_price: 4.79 }).total, 9.58);
  assert.equal(normalizeItem({ description: 'Bread', quantity: 2, total: 9 }).unit_price, 4.5);
});

test('computeCheck flags totals that do not add up and reports the fix', () => {
  const items = [{ total: 10 }, { total: 5.5 }];
  assert.deepEqual(computeCheck({ items, tax: 1.2, tip: 2, total: 18.7 }), { itemsSum: 15.5, expectedTotal: 18.7, difference: 0, ok: true });
  const off = computeCheck({ items, tax: 1.2, tip: 2, total: 20.7 });
  assert.equal(off.ok, false);
  assert.equal(off.difference, 2);
  assert.equal(off.expectedTotal, 18.7);
  assert.equal(computeCheck({ items, tax: 0, tip: 0, total: 15.51 }).ok, true, 'a 1 cent rounding gap is tolerated');
});

test('normalizeExtraction sanitises untrusted model output', () => {
  const x = normalizeExtraction({
    merchant: '  Acme\u0000   Store ', date: '2026-13-45', currency: 'usd$', category: 'groceries', payment_method: 'Visa',
    items: [{ description: 'A', quantity: '2', unit_price: '$3.00', total: '6.00' }, { description: '', total: 0 }],
    tax: '-1', tip: 'x', total: '', confidence: 87,
  });
  assert.equal(x.merchant, 'Acme Store');
  assert.equal(x.date, '');
  assert.equal(x.currency, 'USD');
  assert.equal(x.category, 'Groceries');
  assert.equal(x.items.length, 1);
  assert.equal(x.subtotal, 6);
  assert.equal(x.tax, 0);
  assert.equal(x.tip, 0);
  assert.equal(x.total, 6, 'missing total is derived from the items');
  assert.equal(x.confidence, 0.87, 'percent-style confidence is scaled to 0-1');
  assert.equal(normalizeExtraction({ category: 'Pets' }).category, 'Other');
});

test('validateExpense accepts good input and lists every problem otherwise', () => {
  const ok = validateExpense({ merchant: 'Cafe', date: '2026-11-02', category: 'Dining', total: '12.5', items: [{ description: 'Latte', quantity: 1, unit_price: 12.5 }] });
  assert.ok(ok.value);
  assert.equal(ok.value.total, 12.5);
  assert.equal(ok.value.subtotal, 12.5);

  const bad = validateExpense({ merchant: '', date: '2026-02-31', category: 'Pets', total: 'lots', tax: -1, items: 'nope' });
  assert.ok(bad.errors.length >= 5, bad.errors.join(' | '));
  assert.ok(validateExpense(null).errors);
  assert.ok(validateExpense({ merchant: 'x', date: '2026-01-01' }).errors.some((e) => /total is required/.test(e)));
});

test('every fixture is internally consistent, except the deliberate misread', () => {
  assert.equal(FIXTURES.length, 6);
  for (const f of FIXTURES) {
    const items = f.items.map(normalizeItem);
    for (const i of f.items) assert.equal(round2(i.quantity * i.unit_price), i.total, `${f.id}: ${i.description}`);
    const check = computeCheck({ items, tax: f.tax, tip: f.tip, total: f.printedTotal ?? f.total });
    assert.ok(check.ok, `${f.id} printed total should add up (diff ${check.difference})`);
  }
  const hw = FIXTURES.find((f) => f.id === 'hardware');
  assert.equal(computeCheck({ items: hw.items, tax: hw.tax, tip: hw.tip, total: hw.total }).difference, 2);
});

test('demo fixture selection: sample image digest > filename > byte hash, and is deterministic', () => {
  const digests = sampleDigests();
  assert.equal(digests.size, 6, 'all six docs/samples images are present');
  for (const s of SAMPLES) {
    const bytes = fs.readFileSync(path.join(SAMPLES_DIR, s.file));
    const pick = pickFixture({ filename: 'renamed-by-user.png', bytes, sampleDigests: digests });
    assert.equal(pick.fixture.id, s.id, `${s.file} must map to its own fixture`);
    assert.equal(pick.reason, 'sample-image');
  }
  assert.equal(pickFixture({ filename: 'IMG_gas.jpg', bytes: Buffer.from('x'), sampleDigests: digests }).fixture.id, 'gas');
  assert.equal(pickFixture({ filename: 'vegas-trip.jpg', bytes: Buffer.from('zzz'), sampleDigests: digests }).reason, 'hash', '"vegas" is not "gas"');
  const a = pickFixture({ filename: 'photo.jpg', bytes: Buffer.from('same bytes'), sampleDigests: digests });
  const b = pickFixture({ filename: 'other.jpg', bytes: Buffer.from('same bytes'), sampleDigests: digests });
  assert.equal(a.fixture.id, b.fixture.id);
  assert.equal(sha256(Buffer.from('a')).length, 32);
});

const mk = (over) => ({
  id: 'ex_' + Math.random().toString(16).slice(2), merchant: 'Shop', date: '2026-11-10', currency: 'USD', payment_method: '', category: 'Other',
  items: [], subtotal: 0, tax: 0, tip: 0, total: 10, confidence: 1, source: 'manual', notes: '', imageId: null, createdAt: '2026-11-10T00:00:00Z', updatedAt: '', ...over,
});

test('filter + sort + parseFilters', () => {
  const list = [
    mk({ merchant: 'Alpha Cafe', date: '2026-11-02', category: 'Dining', total: 10 }),
    mk({ merchant: 'Beta Gas', date: '2026-11-20', category: 'Transport', total: 40 }),
    mk({ merchant: 'Gamma Market', date: '2026-10-05', category: 'Groceries', total: 25, items: [{ description: 'Oat milk', quantity: 1, unit_price: 25, total: 25 }] }),
  ];
  assert.equal(filterExpenses(list, { from: '2026-11-01' }).length, 2);
  assert.equal(filterExpenses(list, { from: '2026-11-01', to: '2026-11-10' }).length, 1);
  assert.equal(filterExpenses(list, { category: 'Transport' })[0].merchant, 'Beta Gas');
  assert.equal(filterExpenses(list, { q: 'oat' })[0].merchant, 'Gamma Market', 'search also matches line items');
  assert.deepEqual(sortExpenses(list, 'total', 'desc').map((e) => e.total), [40, 25, 10]);
  assert.deepEqual(sortExpenses(list, 'merchant', 'asc').map((e) => e.merchant[0]), ['A', 'B', 'G']);
  assert.ok(parseFilters({ from: '2026-13-01' }).error);
  assert.ok(parseFilters({ from: '2026-12-01', to: '2026-11-01' }).error);
  assert.ok(parseFilters({ sort: 'banana' }).error);
  assert.equal(parseFilters({ category: 'all' }).filters.category, undefined);
});

test('summarize computes month totals, top category and averages in the dominant currency', () => {
  const list = [
    mk({ date: '2026-11-02', category: 'Dining', total: 10 }),
    mk({ date: '2026-11-20', category: 'Dining', total: 30 }),
    mk({ date: '2026-10-05', category: 'Groceries', total: 60 }),
    mk({ date: '2026-11-21', category: 'Travel', total: 99, currency: 'EUR' }),
  ];
  const s = summarize(list, list, '2026-11-28');
  assert.equal(s.currency, 'USD');
  assert.equal(s.thisMonth.total, 40);
  assert.equal(s.lastMonth.total, 60);
  assert.equal(s.count, 3);
  assert.equal(s.average, 33.33);
  assert.equal(s.topCategory.category, 'Groceries');
  assert.equal(s.topCategory.share, 0.6);
  assert.equal(s.otherCurrencyCount, 1);
  assert.deepEqual(s.byMonth.map((m) => m.month), ['2026-10', '2026-11']);
  assert.equal(summarize([], [], '2026-01-15').lastMonth.month, '2025-12');
});

test('toCsv escapes quotes/commas and neutralises spreadsheet formulas', () => {
  const csv = toCsv([mk({ merchant: '=HYPERLINK("http://evil")', notes: 'a, "quoted"\nline', items: [{ description: 'Café', quantity: 2, unit_price: 1.5, total: 3 }] })]);
  assert.ok(csv.startsWith('﻿Date,Merchant,Category'));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://evil"")"`), csv);
  assert.ok(csv.includes('"a, ""quoted""\nline"'));
  assert.ok(csv.includes('Café x2 @ 1.50 = 3.00'));
  assert.equal(csv.trim().split('\r\n').length, 2);
});
