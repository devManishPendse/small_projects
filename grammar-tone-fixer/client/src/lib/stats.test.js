import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countWords, readingSeconds, formatReading, pctChange, textStats } from './stats.js';

test('countWords handles punctuation, apostrophes, hyphens and empty text', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords("Don't stop - it's well-known, right?"), 5);
  assert.equal(countWords('one\ntwo\n\nthree'), 3);
});

test('reading time uses ~230 wpm and formats seconds / minutes', () => {
  assert.equal(readingSeconds(0), 0);
  assert.equal(readingSeconds(1), 1);
  assert.equal(readingSeconds(230), 60);
  assert.equal(formatReading(0), '0 sec');
  assert.equal(formatReading(34), '34 sec');
  assert.equal(formatReading(90), '1.5 min');
  assert.equal(formatReading(120), '2 min');
});

test('pctChange is signed and safe for zero baselines', () => {
  assert.equal(pctChange(100, 75), -25);
  assert.equal(pctChange(50, 75), 50);
  assert.equal(pctChange(0, 10), 0);
});

test('textStats bundles words, chars and seconds', () => {
  assert.deepEqual(textStats('Hello world'), { words: 2, chars: 11, seconds: 1 });
});
