import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUnifiedDiff } from '../diff.js';
import { heuristicReview, maskStrings, isTestFile } from '../review/heuristics.js';
import { SAMPLE_DIFF } from './helpers.js';

/** Builds a one-file diff that adds `lines` to `path`. */
function addDiff(path, lines, { context = [] } = {}) {
  const body = [...context.map((l) => ` ${l}`), ...lines.map((l) => `+${l}`)].join('\n');
  return parseUnifiedDiff(`diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,${context.length} +1,${context.length + lines.length} @@\n${body}\n`);
}
const review = (path, lines, opts) => heuristicReview({ pr: { title: 't' }, files: addDiff(path, lines, opts) });
const rules = (r) => r.findings.map((f) => f.title);

test('flags debug leftovers and offers to delete the line', () => {
  const r = review('src/a.js', ['export function f() {', "  console.log('x', y);", '  debugger;', '}']);
  const log = r.findings.find((f) => f.title.startsWith('Leftover console'));
  assert.equal(log.line, 2);
  assert.equal(log.suggestion, '');
  assert.ok(r.findings.some((f) => f.title.startsWith('debugger statement') && f.severity === 'major'));
});

test('detects hard-coded secrets without echoing the value, and suggests env vars', () => {
  const key = 'live_' + 'ab12cd34'.repeat(4);
  const r = review('src/config.js', [`const stripeApiKey = '${key}';`]);
  const f = r.findings[0];
  assert.equal(f.severity, 'blocker');
  assert.equal(f.category, 'security');
  assert.ok(!f.title.includes(key));
  assert.ok(!f.explanation.includes(key));
  assert.match(f.suggestion, /process\.env\.STRIPE_API_KEY/);
  assert.equal(r.verdict, 'request_changes');
});

test('recognises well-known token formats (built at runtime so no real-looking token is committed)', () => {
  const aws = 'AK' + 'IA' + 'ABCDEFGHIJKLMNOP';
  const gh = 'gh' + 'p_' + 'a1B2c3D4'.repeat(5);
  const r1 = review('deploy.sh', [`export KEY=${aws}`]);
  const r2 = review('notes.txt', [`token ${gh}`]);
  assert.match(r1.findings[0].title, /AWS access key/);
  assert.match(r2.findings[0].title, /GitHub token/);
});

test('does not flag placeholders, env lookups or test fixtures as secrets', () => {
  const r = review('src/a.js', ["const apiKey = process.env.API_KEY;", "const password = 'changeme';", "const token = '<your-token>';"]);
  assert.equal(r.findings.filter((f) => f.category === 'security').length, 0);
  const t = review('src/a.test.js', ["const password = 'correct-horse-battery';"]);
  assert.equal(t.findings.length, 0);
});

test('SQL built by concatenation is a blocker; parameterised queries are fine', () => {
  const bad = review('src/db.js', ['const sql = "SELECT * FROM users WHERE id = " + id;']);
  assert.ok(bad.findings.some((f) => f.severity === 'blocker' && /SQL injection/.test(f.title)));
  const good = review('src/db.js', ["const rows = await db.query('SELECT id FROM users WHERE id = $1', [id]);"]);
  assert.equal(good.findings.filter((f) => /SQL injection/.test(f.title)).length, 0);
  const py = review('app/db.py', ['cur.execute(f"DELETE FROM t WHERE id = {tid}")']);
  assert.ok(py.findings.some((f) => /SQL injection/.test(f.title)));
});

test('eval, innerHTML and TLS-off are security findings; textContent suggested for simple innerHTML', () => {
  const r = review('web/app.js', ['const v = eval(input);', 'el.innerHTML = name;', "const agent = new https.Agent({ rejectUnauthorized: false });"]);
  assert.ok(r.findings.some((f) => /eval/.test(f.title)));
  const xss = r.findings.find((f) => /HTML injection/.test(f.title));
  assert.equal(xss.suggestion, 'el.textContent = name;');
  assert.ok(r.findings.some((f) => /TLS/.test(f.title)));
  const safe = review('web/app.js', ["el.textContent = name;", "const obj = { eval: 1 };"]);
  assert.equal(safe.findings.length, 0);
});

test('loose equality is flagged with a === suggestion, but `== null` and strings are ignored', () => {
  const r = review('src/a.js', ['if (a == b && c != d) {}', 'if (x == null) {}', "const s = 'a == b';", 'if (a === b) {}']);
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].line, 1);
  assert.equal(r.findings[0].suggestion, 'if (a === b && c !== d) {}');
});

test('empty catch blocks (single line and multi-line) and python except: pass', () => {
  const r = review('src/a.js', ['try { run(); } catch (e) {}', 'try {', '  run();', '} catch (e) {', '}']);
  assert.equal(r.findings.filter((f) => /Empty catch/.test(f.title)).length, 2);
  const py = review('a.py', ['try:', '    run()', 'except Exception:', '    pass']);
  assert.ok(py.findings.some((f) => /except: pass/.test(f.title)));
  const handled = review('src/a.js', ['try {', '  run();', '} catch (e) {', '  log(e);', '}']);
  assert.equal(handled.findings.length, 0);
});

test('missing await and async forEach', () => {
  const r = review('src/a.js', ['async function f() {', '  fetch(url);', '  await fetch(url);', '  fetch(url).then(ok);', '  items.forEach(async (i) => { await g(i); });', '}']);
  const titles = rules(r);
  assert.equal(titles.filter((t) => /not awaited/.test(t)).length, 1);
  assert.ok(titles.some((t) => /async callback inside forEach/.test(t)));
});

test('TODO/FIXME, long lines, var, focused tests', () => {
  const longLine = `const text = "${'x'.repeat(150)}";`;
  const r = review('src/a.js', ['// TODO: handle errors', '// FIXME broken', longLine, 'var legacy = 1;']);
  const titles = rules(r);
  assert.ok(titles.includes('TODO comment added'));
  assert.ok(titles.includes('FIXME comment added'));
  assert.ok(titles.some((t) => /Very long line/.test(t)));
  assert.ok(titles.some((t) => /let\/const/.test(t)));
  const t = review('src/a.test.js', ["describe.only('x', () => {});"]);
  assert.equal(t.findings[0].suggestion, "describe('x', () => {});");
  assert.equal(t.findings[0].severity, 'major');
});

test('very long functions are reported once with their length', () => {
  const body = Array.from({ length: 70 }, (_, i) => `  total += ${i};`);
  const r = review('src/big.js', ['export function compute() {', '  let total = 0;', ...body, '  return total;', '}']);
  const f = r.findings.find((x) => /Very long function: compute/.test(x.title));
  assert.ok(f, 'expected long-function finding');
  assert.equal(f.line, 1);
});

test('new functions without tests are flagged; touching a test file silences it', () => {
  const withoutTests = review('src/util.js', ['export function add(a, b) {', '  return a + b;', '}']);
  assert.ok(withoutTests.findings.some((f) => f.category === 'tests'));
  const files = [...addDiff('src/util.js', ['export function add(a, b) {', '  return a + b;', '}']), ...addDiff('src/util.test.js', ["test('add', () => {});"])];
  const r = heuristicReview({ pr: {}, files });
  assert.equal(r.findings.filter((f) => f.category === 'tests').length, 0);
  assert.match(r.summary, /tests were added/);
});

test('dependency changes: unpinned versions, new deps, missing lockfile', () => {
  const r = review('package.json', ['    "left-pad": "latest",', '    "dayjs": "^1.11.0",'], { context: ['  "dependencies": {'] });
  const titles = rules(r);
  assert.ok(titles.some((t) => /Unpinned dependency: left-pad/.test(t)));
  assert.ok(titles.some((t) => /New dependency: dayjs/.test(t)));
  assert.ok(titles.some((t) => /no lockfile update/.test(t)));
  const req = review('requirements.txt', ['flask', 'requests==2.31.0']);
  assert.ok(req.findings.some((f) => /Unpinned dependency: flask/.test(f.title)));
});

test('large files and lockfiles', () => {
  const lines = Array.from({ length: 520 }, (_, i) => `const v${i} = ${i};`);
  const r = review('src/big.js', lines);
  assert.ok(r.findings.some((f) => /Large change in one file/.test(f.title)));
  const lock = review('package-lock.json', ['    "resolved": "https://registry.npmjs.org/x/-/x-1.0.0.tgz",']);
  assert.equal(lock.findings.length, 0);
});

test('a clean change is approved and says so', () => {
  const r = review('src/ok.js', ['export const double = (n) => n * 2;']);
  assert.equal(r.verdict, 'approve');
  assert.equal(r.findings.filter((f) => f.severity !== 'minor' && f.severity !== 'nit').length, 0);
  assert.match(r.summary, /approve/);
});

test('caps repeated findings per rule and file, and reports how many were left out', () => {
  const r = review('src/a.js', Array.from({ length: 10 }, (_, i) => `console.log(${i});`));
  assert.equal(r.findings.filter((f) => /console/.test(f.title)).length, 3);
  assert.match(r.summary, /7 additional repeated/);
});

test('sample PR produces realistic findings anchored inside the diff', () => {
  const files = parseUnifiedDiff(SAMPLE_DIFF);
  const r = heuristicReview({ pr: { title: 'Sample' }, files });
  assert.equal(r.verdict, 'request_changes');
  const titles = rules(r).join(' | ');
  for (const needle of ['secret', 'SQL injection', 'HTML injection', 'not awaited', 'Empty catch', 'Leftover console', 'Loose equality', 'without tests', 'lockfile']) {
    assert.match(titles, new RegExp(needle, 'i'), `missing finding: ${needle}`);
  }
  assert.ok(r.findings.every((f) => /^f\d+$/.test(f.id)));
});

test('helpers', () => {
  assert.equal(maskStrings('a == "b == c"'), 'a == "______"');
  assert.equal(isTestFile('src/__tests__/a.js'), true);
  assert.equal(isTestFile('tests/test_api.py'), true);
  assert.equal(isTestFile('src/contest.js'), false);
});
