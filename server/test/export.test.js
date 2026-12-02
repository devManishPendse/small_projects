// The export helpers live in the client bundle but are pure functions, so they are tested here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toJSON, toMarkdown, fileName } from '../../client/src/lib/exporters.js';

const quiz = {
  id: 'abc',
  title: 'HTTP & Web quiz',
  topic: 'http',
  difficulty: 'medium',
  source: 'demo-bank',
  createdAt: '2026-01-01T00:00:00.000Z',
  questions: [
    { id: 'q1', question: 'What does 404 mean?', options: ['Forbidden', 'Not Found', 'Teapot', 'Gone'], answerIndex: 1, explanation: 'The resource does not exist.', difficulty: 'easy' },
    { id: 'q2', question: 'Default HTTPS port?', options: ['80', '8080', '443', '21'], answerIndex: 2, explanation: 'TLS uses 443.', difficulty: 'easy' },
  ],
};

test('toJSON matches the documented schema and omits client-only ids', () => {
  const out = JSON.parse(toJSON(quiz));
  assert.equal(out.title, 'HTTP & Web quiz');
  assert.equal(out.questions.length, 2);
  assert.deepEqual(Object.keys(out.questions[0]).sort(), ['answerIndex', 'difficulty', 'explanation', 'options', 'question']);
  assert.equal(out.questions[1].options[out.questions[1].answerIndex], '443');
});

test('toMarkdown lists options, answers, explanations and an answer key table', () => {
  const md = toMarkdown(quiz);
  assert.match(md, /^# HTTP & Web quiz/);
  assert.match(md, /## 1\. What does 404 mean\?/);
  assert.match(md, /- B\. Not Found/);
  assert.match(md, /\*\*Answer:\*\* C\. 443/);
  assert.match(md, /> TLS uses 443\./);
  assert.match(md, /\| 2 \| C \|/);
  const student = toMarkdown(quiz, { answers: false });
  assert.ok(!/Answer/.test(student), 'student copy has no answers');
});

test('fileName creates a safe slug', () => {
  assert.equal(fileName(quiz, 'json'), 'http-web-quiz.json');
  assert.equal(fileName({ title: '???' }, 'md'), 'quiz.md');
});
