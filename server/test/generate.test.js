// Tests the LIVE path (validate -> repair/regenerate once) with a fake Claude, so no API key is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateQuiz } from '../generate.js';
import { buildUserPrompt, QUIZ_SCHEMA } from '../llm.js';

const mk = (i, over = {}) => ({
  question: `Live question number ${i}?`,
  options: [`right ${i}`, `wrong a${i}`, `wrong b${i}`, `wrong c${i}`],
  answerIndex: 0,
  explanation: 'Because.',
  difficulty: 'medium',
  ...over,
});
const req = { topic: 'Rust', sourceText: '', difficulty: 'medium', count: 4 };
const fake = (replies) => {
  const calls = [];
  const fn = async (prompt) => { calls.push(prompt); const r = replies.shift(); return { json: r, text: JSON.stringify(r) }; };
  fn.calls = calls;
  return fn;
};

test('valid first reply is used as-is (no regeneration) and options are shuffled', async () => {
  const call = fake([{ title: 'Rust', questions: [mk(1), mk(2), mk(3), mk(4)] }]);
  const quiz = await generateQuiz(req, { live: true, callClaude: call });
  assert.equal(call.calls.length, 1);
  assert.equal(quiz.source, 'claude');
  assert.equal(quiz.questions.length, 4);
  for (const q of quiz.questions) assert.match(q.options[q.answerIndex], /^right/);
});

test('invalid questions trigger exactly one repair call that asks only for the missing ones', async () => {
  const broken = mk(2, { options: ['same', 'same', 'x', 'y'] });
  const call = fake([
    { title: 'Rust', questions: [mk(1), broken, mk(3, { answerIndex: 9 }), mk(4)] },
    { title: 'ignored', questions: [mk(5), mk(6), mk(1)] },
  ]);
  const quiz = await generateQuiz(req, { live: true, callClaude: call });
  assert.equal(call.calls.length, 2);
  assert.match(call.calls[1], /Write 2 multiple-choice questions/);
  assert.match(call.calls[1], /duplicate options/);
  assert.match(call.calls[1], /Live question number 1\?/, 'tells the model not to repeat existing questions');
  assert.equal(quiz.questions.length, 4);
  assert.equal(new Set(quiz.questions.map((q) => q.question)).size, 4, 'no duplicate questions after merge');
});

test('unparseable JSON on the first try is repaired by the second call', async () => {
  const call = fake([null, { title: 'T', questions: [mk(1), mk(2), mk(3), mk(4)] }]);
  const quiz = await generateQuiz(req, { live: true, callClaude: call });
  assert.equal(call.calls.length, 2);
  assert.equal(quiz.title, 'T');
});

test('partial result after the repair pass is returned with an explanatory note', async () => {
  const call = fake([{ title: 'T', questions: [mk(1)] }, { title: 'T', questions: [mk(2)] }]);
  const quiz = await generateQuiz(req, { live: true, callClaude: call });
  assert.equal(quiz.questions.length, 2);
  assert.ok(quiz.notes.some((n) => /2 valid questions/.test(n)));
});

test('two useless replies produce a 502 QuizError', async () => {
  const call = fake([null, { title: 'x', questions: [] }]);
  await assert.rejects(generateQuiz(req, { live: true, callClaude: call }), (e) => e.status === 502 && e.code === 'invalid_model_output');
});

test('extra questions are trimmed to the requested count', async () => {
  const call = fake([{ title: 'T', questions: [1, 2, 3, 4, 5, 6].map((i) => mk(i)) }]);
  const quiz = await generateQuiz(req, { live: true, callClaude: call });
  assert.equal(quiz.questions.length, 4);
});

test('prompt includes difficulty, topic and fences source text as data; schema requires all fields', () => {
  const p = buildUserPrompt({ topic: 'Rust', difficulty: 'hard', count: 5, sourceText: 'Ownership moves values.' });
  assert.match(p, /5 multiple-choice questions at hard difficulty about: Rust/);
  assert.match(p, /<source_text>\nOwnership moves values\.\n<\/source_text>/);
  assert.deepEqual(QUIZ_SCHEMA.properties.questions.items.required, ['question', 'options', 'answerIndex', 'explanation', 'difficulty']);
});

test('a failing repair call keeps the questions that were already valid', async () => {
  let n = 0;
  const call = async () => {
    if (n++ === 0) return { json: { title: 'T', questions: [mk(1), mk(2)] }, text: '' };
    throw new Error('network down');
  };
  const quiz = await generateQuiz(req, { live: true, callClaude: call });
  assert.equal(quiz.questions.length, 2);
  assert.ok(quiz.notes.some((n2) => /2 valid questions/.test(n2)));
});

test('a truncated reply (max_tokens) is reported in the error message', async () => {
  const call = async () => ({ json: null, text: '{"title":', stopReason: 'max_tokens' });
  await assert.rejects(generateQuiz(req, { live: true, callClaude: call }), (e) => e.code === 'invalid_model_output' && /cut off/.test(e.message));
});
