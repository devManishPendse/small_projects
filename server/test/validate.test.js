import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateQuestion, validateQuizPayload, shuffleQuestion, finalizeQuiz, parseRequest, makeRng,
} from '../validate.js';

const good = () => ({
  question: 'What is 2 + 2?',
  options: ['3', '4', '5', '22'],
  answerIndex: 1,
  explanation: 'Basic arithmetic.',
  difficulty: 'easy',
});

test('validateQuestion accepts a well-formed question and trims whitespace', () => {
  const res = validateQuestion({ ...good(), question: '  What is   2 + 2?  ' });
  assert.ok(res.question);
  assert.equal(res.question.question, 'What is 2 + 2?');
  assert.equal(res.question.options.length, 4);
});

test('validateQuestion rejects wrong option counts, duplicates, bad answerIndex', () => {
  assert.match(validateQuestion({ ...good(), options: ['a', 'b', 'c'] }).error, /exactly 4/);
  assert.match(validateQuestion({ ...good(), options: ['a', 'b', 'c', 'c'] }).error, /duplicate/);
  assert.match(validateQuestion({ ...good(), options: ['Yes', 'yes ', 'No', 'Maybe'] }).error, /duplicate/, 'case/space-insensitive');
  assert.match(validateQuestion({ ...good(), answerIndex: 4 }).error, /answerIndex/);
  assert.match(validateQuestion({ ...good(), answerIndex: '1' }).error, /answerIndex/);
  assert.match(validateQuestion({ ...good(), question: '' }).error, /question text/);
  assert.match(validateQuestion({ ...good(), options: ['a', '', 'c', 'd'] }).error, /empty/);
});

test('validateQuestion strips "A) " style labels and defaults the difficulty', () => {
  const res = validateQuestion({ ...good(), options: ['A) 3', 'B) 4', 'C) 5', 'D) 22'], difficulty: 'weird' }, 'hard');
  assert.deepEqual(res.question.options, ['3', '4', '5', '22']);
  assert.equal(res.question.difficulty, 'hard');
});

test('shuffleQuestion keeps the correct answer text and changes order across seeds', () => {
  const q = good();
  const positions = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const s = shuffleQuestion(q, makeRng(seed));
    assert.equal(s.options[s.answerIndex], '4');
    assert.deepEqual([...s.options].sort(), [...q.options].sort());
    positions.add(s.answerIndex);
  }
  assert.equal(positions.size, 4, 'correct answer should land in every slot over many seeds');
});

test('validateQuizPayload drops invalid and duplicate questions and reports problems', () => {
  const dup = good();
  const bad = { ...good(), question: 'Another?', options: ['x', 'x', 'y', 'z'] };
  const { questions, problems, title } = validateQuizPayload({ title: ' Math ', questions: [good(), dup, bad, null] });
  assert.equal(title, 'Math');
  assert.equal(questions.length, 1);
  assert.equal(problems.length, 3);
  assert.deepEqual(validateQuizPayload({}).questions, []);
});

test('finalizeQuiz produces ids, shuffled options and a valid structure', () => {
  const qs = Array.from({ length: 12 }, (_, i) => ({ ...good(), question: `Question number ${i}?`, answerIndex: 0, options: ['right', 'w1', 'w2', 'w3'] }));
  const quiz = finalizeQuiz({ title: 'T', topic: 'x', difficulty: 'easy', questions: qs, source: 'demo-bank', seed: 7 });
  assert.equal(quiz.questions.length, 12);
  assert.ok(quiz.id && quiz.createdAt);
  for (const q of quiz.questions) {
    assert.equal(q.options.length, 4);
    assert.equal(q.options[q.answerIndex], 'right');
    assert.equal(new Set(q.options).size, 4);
  }
  assert.ok(new Set(quiz.questions.map((q) => q.answerIndex)).size > 1, 'answer positions are shuffled');
});

test('parseRequest validates topic, difficulty, count, source length', () => {
  assert.equal(parseRequest({}).error, 'Enter a topic or paste some source text.');
  assert.match(parseRequest({ topic: 'x'.repeat(201) }).error, /too long/);
  assert.match(parseRequest({ topic: 'JS', difficulty: 'insane' }).error, /Difficulty/);
  assert.match(parseRequest({ topic: 'JS', count: 2 }).error, /between 3 and 20/);
  assert.match(parseRequest({ topic: 'JS', count: 21 }).error, /between 3 and 20/);
  assert.match(parseRequest({ topic: 'JS', count: 'ten' }).error, /between 3 and 20/);
  assert.match(parseRequest({ topic: 'JS', sourceText: 'y'.repeat(50) }, { maxSourceChars: 10 }).error, /Source text is too long/);
  assert.match(parseRequest({ topic: 42 }).error, /string/);
  const ok = parseRequest({ topic: ' JavaScript ', difficulty: 'HARD', count: 5 });
  assert.deepEqual(ok.value, { topic: 'JavaScript', sourceText: '', difficulty: 'hard', count: 5, seed: undefined });
  assert.equal(parseRequest({ topic: 'JS' }).value.count, 10, 'count defaults to 10');
});
