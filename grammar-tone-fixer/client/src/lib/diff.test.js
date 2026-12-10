import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffWords, tokenize, summarizeDiff } from './diff.js';

const original = (d) => d.ops.filter((o) => o.type !== 'ins').map((o) => o.a).join('') + d.tailA;
const rewritten = (d) => d.ops.filter((o) => o.type !== 'del').map((o) => o.b).join('') + d.tailB;

test('tokenizer separates words and punctuation and keeps apostrophes inside words', () => {
  const { tokens } = tokenize("Don't stop, ok?");
  assert.deepEqual(tokens.map((t) => t.t), ["Don't", 'stop', ',', 'ok', '?']);
  assert.equal(tokens[1].pre, ' ');
});

test('identical text has only equal ops', () => {
  const d = diffWords('Hello brave new world.', 'Hello brave new world.');
  assert.equal(d.ops.length, 1);
  assert.equal(d.ops[0].type, 'equal');
});

test('a replaced word becomes del then ins, surrounded by equal runs', () => {
  const d = diffWords('We will utilize the tool.', 'We will use the tool.');
  assert.deepEqual(d.ops.map((o) => o.type), ['equal', 'del', 'ins', 'equal']);
  assert.equal(d.ops[1].a.trim(), 'utilize');
  assert.equal(d.ops[2].b.trim(), 'use');
});

test('pure removal and pure addition', () => {
  const rem = diffWords('This is really very good.', 'This is good.');
  assert.deepEqual(summarizeDiff(rem.ops), { removed: 2, added: 0 });
  const add = diffWords('Send the file', 'Please send the file');
  assert.deepEqual(summarizeDiff(add.ops), { removed: 1, added: 2 });
});

test('both sides can be reconstructed exactly (whitespace included)', () => {
  const a = 'hey john,\n\ni just  wanted to   reach out.\nthx!!';
  const b = 'Dear John,\n\nI wanted to reach out.\nThank you!';
  const d = diffWords(a, b);
  assert.equal(original(d), a);
  assert.equal(rewritten(d), b);
});

test('empty inputs are handled', () => {
  assert.deepEqual(diffWords('', '').ops, []);
  const d = diffWords('', 'hello');
  assert.deepEqual(d.ops.map((o) => o.type), ['ins']);
  const e = diffWords('hello', '');
  assert.deepEqual(e.ops.map((o) => o.type), ['del']);
});

test('case changes are detected (Thursday vs thursday)', () => {
  const d = diffWords('meet on thursday', 'meet on Thursday');
  assert.equal(summarizeDiff(d.ops).removed, 1);
  assert.equal(summarizeDiff(d.ops).added, 1);
});

test('large inputs fall back gracefully and stay reconstructable', () => {
  const a = Array.from({ length: 4000 }, (_, i) => `alpha${i}`).join(' ');
  const b = Array.from({ length: 4000 }, (_, i) => `beta${i}`).join(' ');
  const d = diffWords(a, b);
  assert.equal(original(d), a);
  assert.equal(rewritten(d), b);
});

test('unicode letters are treated as word characters', () => {
  const d = diffWords('Café au lait', 'Café au lait');
  assert.equal(d.ops.length, 1);
  assert.equal(tokenize('naïve résumé').tokens.length, 2);
});
