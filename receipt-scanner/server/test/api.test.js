// HTTP-level tests: boot the real Express app on an ephemeral port in demo mode with a temp data dir.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

const { createStore } = await import('../store.js');
const { createApp } = await import('../app.js');
const { SAMPLES_DIR } = await import('../samples.js');

let server, base, tmp, store;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'receiptlens-'));
  store = createStore(tmp);
  const app = createApp(store, { rateLimitMax: 0 });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://localhost:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const api = (url, opts) => fetch(base + url, opts);
const post = (url, body, method = 'POST') => api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function scanFile(file, name = path.basename(file)) {
  const form = new FormData();
  form.append('image', new Blob([fs.readFileSync(file)], { type: 'image/png' }), name);
  return api('/api/scan', { method: 'POST', body: form });
}
const sample = (id) => path.join(SAMPLES_DIR, `receipt-${id}.png`);

test('health reports demo mode and sets security headers', async () => {
  const res = await api('/api/health');
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.mode, 'demo');
  assert.equal(body.model, null);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('GET /api/samples lists six samples whose images are served', async () => {
  const list = await (await api('/api/samples')).json();
  assert.equal(list.length, 6);
  const img = await api(list[0].url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal((await api('/api/samples/nope/image')).status, 404);
});

test('POST /api/scan: every sample image extracts to the receipt that is drawn on it', async () => {
  const expectations = { grocery: ['Green Basket Market', 57.25], cafe: ['Corner Brew Café', 23.34], gas: ['Northway Fuel & Go', 41.74], pharmacy: ['Wellspring Pharmacy', 63.48], restaurant: ['Olive & Ember Trattoria', 161.09], hardware: ['Bolt & Board Hardware', 128.03] };
  for (const [id, [merchant, total]] of Object.entries(expectations)) {
    const res = await scanFile(sample(id), 'IMG_0001.png'); // the file name must not matter for the bundled samples
    assert.equal(res.status, 200, id);
    const body = await res.json();
    assert.equal(body.mode, 'demo');
    assert.equal(body.demo, true);
    assert.equal(body.label, 'Demo extraction (sample data)');
    assert.equal(body.extraction.merchant, merchant);
    assert.equal(body.extraction.total, total);
    assert.match(body.imageId, /^rc_[a-f0-9]{16}$/);
    assert.equal((await api(body.imageUrl)).status, 200);
    assert.equal(body.check.ok, id !== 'hardware', `${id} check`);
  }
});

test('scan result is deterministic for identical bytes', async () => {
  const a = await (await scanFile(sample('gas'), 'a.png')).json();
  const b = await (await scanFile(sample('gas'), 'b.png')).json();
  assert.deepEqual(a.extraction, b.extraction);
});

test('POST /api/scan validation: missing file, wrong type, spoofed type, too large', async () => {
  const none = await api('/api/scan', { method: 'POST', body: new FormData() });
  assert.equal(none.status, 400);
  assert.equal((await none.json()).code, 'no_file');

  const text = new FormData();
  text.append('image', new Blob(['hello world, definitely not an image'], { type: 'image/png' }), 'fake.png'); // claims PNG, bytes say otherwise
  const spoofed = await api('/api/scan', { method: 'POST', body: text });
  assert.equal(spoofed.status, 415);

  const svg = new FormData();
  svg.append('image', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: 'image/svg+xml' }), 'x.svg');
  assert.equal((await api('/api/scan', { method: 'POST', body: svg })).status, 415);

  const big = new FormData();
  big.append('image', new Blob([Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(8 * 1024 * 1024 + 10)])], { type: 'image/jpeg' }), 'big.jpg');
  const tooBig = await api('/api/scan', { method: 'POST', body: big });
  assert.equal(tooBig.status, 413);
  assert.match((await tooBig.json()).error, /8 MB/);

  const wrongField = new FormData();
  wrongField.append('photo', new Blob([fs.readFileSync(sample('cafe'))]), 'a.png');
  assert.equal((await api('/api/scan', { method: 'POST', body: wrongField })).status, 400);
});

test('expenses CRUD, receipt image attachment and cleanup', async () => {
  const scan = await (await scanFile(sample('cafe'))).json();
  const create = await post('/api/expenses', { ...scan.extraction, source: 'demo', imageId: scan.imageId });
  assert.equal(create.status, 201);
  const created = await create.json();
  assert.match(created.id, /^ex_/);
  assert.equal(created.imageId, scan.imageId);
  assert.equal(created.check.ok, true);

  const one = await (await api(`/api/expenses/${created.id}`)).json();
  assert.equal(one.merchant, 'Corner Brew Café');

  const put = await post(`/api/expenses/${created.id}`, { ...scan.extraction, merchant: 'Corner Brew', total: 24.34, source: 'demo' }, 'PUT');
  assert.equal(put.status, 200);
  const updated = await put.json();
  assert.equal(updated.merchant, 'Corner Brew');
  assert.equal(updated.imageId, scan.imageId, 'image stays attached on update');
  assert.equal(updated.check.ok, false, '24.34 no longer matches items + tax + tip');
  assert.equal(updated.check.expectedTotal, 23.34);

  const patch = await post(`/api/expenses/${created.id}`, { category: 'Other' }, 'PATCH');
  assert.equal((await patch.json()).category, 'Other');

  assert.equal((await api(`/api/expenses/${created.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await api(`/api/expenses/${created.id}`)).status, 404);
  assert.equal((await api(`/api/receipts/${scan.imageId}`)).status, 404, 'orphaned image is removed with its expense');
  assert.equal((await api('/api/expenses/ex_nope', { method: 'DELETE' })).status, 404);
});

test('expenses validation returns 400 with every problem listed', async () => {
  const res = await post('/api/expenses', { merchant: '', date: 'yesterday', total: 'abc', category: 'Pets' });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.ok(body.errors.length >= 3);
  assert.equal((await post('/api/expenses', { merchant: 'A', date: '2026-01-01', total: 1, imageId: 'rc_0000000000000000' })).status, 400, 'unknown image id');
  assert.equal((await post('/api/expenses', { merchant: 'A', date: '2026-01-01', total: 1, imageId: '../../etc/passwd' })).status, 400, 'malformed image id');
  const badJson = await api('/api/expenses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope' });
  assert.equal(badJson.status, 400);
  assert.equal((await api('/api/receipts/..%2F..%2Fpackage.json')).status, 404);
});

test('list filters, sorting, summary and exports', async () => {
  store.clear();
  const rows = [
    { merchant: 'Alpha Cafe', date: '2026-11-02', category: 'Dining', total: 10 },
    { merchant: 'Beta Gas', date: '2026-11-20', category: 'Transport', total: 40 },
    { merchant: 'Gamma, "Market"', date: '2026-10-05', category: 'Groceries', total: 25 },
  ];
  for (const r of rows) assert.equal((await post('/api/expenses', r)).status, 201);

  const all = await (await api('/api/expenses?sort=total&order=desc')).json();
  assert.deepEqual(all.expenses.map((e) => e.total), [40, 25, 10]);
  const nov = await (await api('/api/expenses?from=2026-11-01&to=2026-11-30')).json();
  assert.equal(nov.count, 2);
  assert.equal((await (await api('/api/expenses?category=Dining')).json()).count, 1);
  assert.equal((await (await api('/api/expenses?q=gas')).json()).count, 1);
  assert.equal((await api('/api/expenses?sort=bogus')).status, 400);
  assert.equal((await api('/api/expenses?from=2026-99-01')).status, 400);

  const sum = await (await api('/api/expenses/summary?today=2026-11-28')).json();
  assert.equal(sum.thisMonth.total, 50);
  assert.equal(sum.lastMonth.total, 25);
  assert.equal(sum.topCategory.category, 'Transport');
  assert.equal(sum.average, 25);
  assert.equal((await api('/api/expenses/summary?today=soon')).status, 400);

  const csvRes = await api('/api/expenses/export.csv?category=Groceries');
  assert.match(csvRes.headers.get('content-type'), /text\/csv/);
  assert.match(csvRes.headers.get('content-disposition'), /attachment; filename="receiptlens-expenses-\d{4}-\d{2}-\d{2}\.csv"/);
  const csv = await csvRes.text();
  assert.ok(csv.includes('"Gamma, ""Market"""'));
  assert.equal(csv.trim().split('\r\n').length, 2, 'header + the single filtered row');

  const json = await (await api('/api/expenses/export.json')).json();
  assert.equal(json.count, 3);
});

test('data persists to disk and reloads', async () => {
  const reloaded = createStore(tmp);
  assert.equal(reloaded.all().length, store.all().length);
  assert.ok(fs.existsSync(path.join(tmp, 'expenses.json')));
});

test('orphaned scan images are swept after the TTL, but saved ones are kept', async () => {
  store.clear();
  const orphan = await (await scanFile(sample('gas'))).json();
  const kept = await (await scanFile(sample('cafe'))).json();
  await post('/api/expenses', { ...kept.extraction, imageId: kept.imageId });
  assert.equal(store.sweepOrphans(60_000), 0, 'fresh images are never swept');
  assert.equal(store.sweepOrphans(-1), 1);
  assert.equal((await api(`/api/receipts/${orphan.imageId}`)).status, 404);
  assert.equal((await api(`/api/receipts/${kept.imageId}`)).status, 200);
});

test('unknown API routes return JSON 404, not HTML', async () => {
  const res = await api('/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /json/);
});

test('rate limiter returns 429 on /api/scan once the limit is exceeded', async () => {
  const limited = createApp(createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'receiptlens-rl-'))), { rateLimitMax: 2 });
  const srv = await new Promise((r) => { const s = limited.listen(0, () => r(s)); });
  try {
    const url = `http://localhost:${srv.address().port}/api/scan`;
    const statuses = [];
    for (let i = 0; i < 4; i++) {
      const form = new FormData();
      form.append('image', new Blob([fs.readFileSync(sample('cafe'))]), 'a.png');
      statuses.push((await fetch(url, { method: 'POST', body: form })).status);
    }
    assert.deepEqual(statuses, [200, 200, 429, 429]);
  } finally {
    srv.close();
  }
});

test('RATE_LIMIT_PER_MIN=0 disables the limiter (it must not fall back to the default of 30)', async () => {
  const prev = process.env.RATE_LIMIT_PER_MIN;
  process.env.RATE_LIMIT_PER_MIN = '0';
  const app = createApp(createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'receiptlens-rl0-'))));
  if (prev === undefined) delete process.env.RATE_LIMIT_PER_MIN; else process.env.RATE_LIMIT_PER_MIN = prev;
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  try {
    const url = `http://localhost:${srv.address().port}/api/scan`;
    const bytes = fs.readFileSync(sample('cafe'));
    let last = 0;
    for (let i = 0; i < 35; i++) {
      const form = new FormData();
      form.append('image', new Blob([bytes]), 'a.png');
      last = (await fetch(url, { method: 'POST', body: form })).status;
    }
    assert.equal(last, 200);
  } finally {
    srv.close();
  }
});
