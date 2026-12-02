import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANK } from '../demo/bank.js';
import { matchTopic, generateDemoQuiz, clozeFromText, pickFromBank } from '../demo/engine.js';
import { splitSentences, termsInSentence } from '../demo/text.js';
import { validateQuizPayload, makeRng } from '../validate.js';

const TEXT = `The Amazon rainforest covers about 5.5 million square kilometres across nine countries. Brazil contains roughly 60% of the forest, followed by Peru and Colombia. The Amazon River discharges more water than any other river on Earth. In 1542, Francisco de Orellana became the first European to travel the length of the river. Scientists estimate that the forest is home to around 390 billion individual trees and 16,000 species. Deforestation threatens the ecosystem, because the trees store large amounts of carbon.`;

test('bank has 6 topics with at least 12 questions each across all difficulties', () => {
  assert.equal(BANK.length, 6);
  for (const t of BANK) {
    assert.ok(t.questions.length >= 12, t.name);
    for (const d of ['easy', 'medium', 'hard']) assert.ok(t.questions.some((q) => q.difficulty === d), `${t.name} ${d}`);
    // every curated question must itself pass the same validator used for live output
    const { problems, questions } = validateQuizPayload({
      title: t.name,
      questions: t.questions.map((q) => ({ question: q.question, options: [q.correct, ...q.wrong], answerIndex: 0, explanation: q.explanation, difficulty: q.difficulty })),
    });
    assert.deepEqual(problems, [], t.name);
    assert.equal(questions.length, t.questions.length);
  }
});

test('fuzzy topic matching handles typos, phrases and rejects unknown topics', () => {
  assert.equal(matchTopic('javascript')?.entry.id, 'javascript');
  assert.equal(matchTopic('Pythn basics')?.entry.id, 'python');
  assert.equal(matchTopic('planets')?.entry.id, 'solar-system');
  assert.equal(matchTopic('http status codes')?.entry.id, 'http-web');
  assert.equal(matchTopic('personal finance')?.entry.id, 'basic-finance');
  assert.equal(matchTopic('capital cities')?.entry.id, 'world-geography');
  assert.equal(matchTopic('World War 2'), null);
  assert.equal(matchTopic('medieval cooking'), null);
});

test('pickFromBank honours count and prefers the requested difficulty', () => {
  const entry = BANK[0];
  const easy = pickFromBank(entry, 'easy', 5, makeRng(1));
  assert.equal(easy.length, 5);
  assert.ok(easy.every((q) => q.difficulty === 'easy'));
  const hard = pickFromBank(entry, 'hard', 5, makeRng(1));
  assert.ok(hard.every((q) => q.difficulty === 'hard'));
  assert.equal(pickFromBank(entry, 'medium', 99, makeRng(1)).length, entry.questions.length);
});

test('demo quiz from the bank is deterministic per seed and varies across seeds', async () => {
  const req = { topic: 'solar system', sourceText: '', difficulty: 'medium', count: 6 };
  const a = await generateDemoQuiz({ ...req, seed: 5 });
  const b = await generateDemoQuiz({ ...req, seed: 5 });
  const c = await generateDemoQuiz({ ...req, seed: 6 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.questions.map((q) => q.question), c.questions.map((q) => q.question));
  assert.equal(a.source, 'demo-bank');
});

test('unknown topic without source text raises a helpful 422', async () => {
  await assert.rejects(
    generateDemoQuiz({ topic: 'Medieval cooking', sourceText: '', difficulty: 'easy', count: 5 }),
    (e) => e.status === 422 && e.code === 'unknown_topic' && e.extra.suggestions.includes('Python'),
  );
});

test('sentence splitter respects abbreviations and bullets', () => {
  const s = splitSentences('Dr. Smith, e.g. a chemist, won in 1999. He retired later!\n- Second bullet point here.\n1. Numbered item follows.');
  assert.equal(s.length, 4);
  assert.match(s[0], /^Dr\. Smith, e\.g\. a chemist/);
  assert.ok(termsInSentence('In 1542, Francisco de Orellana travelled 6,400 km.').some((t) => t.type === 'number' && t.text === '1542'));
});

test('cloze engine builds valid MCQs from pasted text', () => {
  const { questions } = clozeFromText(TEXT, { difficulty: 'medium', count: 5, rng: makeRng(3) });
  assert.equal(questions.length, 5);
  const { problems } = validateQuizPayload({ title: 't', questions });
  assert.deepEqual(problems, []);
  for (const q of questions) {
    assert.match(q.question, /_____/);
    assert.ok(TEXT.toLowerCase().includes(q.options[q.answerIndex].toLowerCase()), 'answer comes from the text');
    assert.ok(!q.question.toLowerCase().includes(q.options[q.answerIndex].toLowerCase()), 'answer is blanked out');
  }
});

test('cloze numbers get numeric distractors', () => {
  const { questions } = clozeFromText(TEXT, { difficulty: 'hard', count: 8, rng: makeRng(2) });
  const numeric = questions.filter((q) => /^\d/.test(q.options[0]));
  assert.ok(numeric.length >= 1);
  for (const q of numeric) assert.ok(q.options.every((o) => /^\d[\d,.]*%?$/.test(o)), q.options.join('|'));
});

test('text-based demo quiz: notes mention fewer questions than requested; too-short text fails', async () => {
  const quiz = await generateDemoQuiz({ topic: 'Amazon', sourceText: TEXT, difficulty: 'easy', count: 20, seed: 1 });
  assert.equal(quiz.source, 'demo-cloze');
  assert.ok(quiz.questions.length > 0 && quiz.questions.length < 20);
  assert.ok(quiz.notes.some((n) => /supports/.test(n)));
  await assert.rejects(
    generateDemoQuiz({ topic: '', sourceText: 'Short bit of text without much to work with here ok.'.repeat(1).slice(0, 55), difficulty: 'easy', count: 5 }),
    (e) => e.status === 422,
  );
  await assert.rejects(
    generateDemoQuiz({ topic: '', sourceText: 'aaa bbb ccc. '.repeat(10), difficulty: 'easy', count: 5 }),
    (e) => e.code === 'text_too_short',
  );
});

const NOTES = `The Apollo program was run by NASA from 1961 to 1972. Apollo 11 launched on 16 July 1969 aboard a Saturn V rocket. The final mission, Apollo 17, left the Moon in December 1972, and no human has travelled beyond low Earth orbit since. Neil Armstrong and Buzz Aldrin landed the lunar module Eagle in the Sea of Tranquility on 20 July 1969.`;

test('cloze blanks on closed vocabularies (months) get distractors from the same set', () => {
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  let checked = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    for (const difficulty of ['easy', 'medium', 'hard']) {
      const { questions } = clozeFromText(NOTES, { difficulty, count: 10, rng: makeRng(seed) });
      for (const q of questions.filter((x) => MONTHS.includes(x.options[x.answerIndex].toLowerCase()))) {
        checked++;
        assert.ok(q.options.every((o) => MONTHS.includes(o.toLowerCase())), q.options.join('|'));
      }
    }
  }
  assert.ok(checked > 0, 'the fixture must produce at least one month question');
});

test('cloze never builds two questions from the same sentence', () => {
  for (const seed of [1, 2, 3]) {
    const { questions } = clozeFromText(NOTES, { difficulty: 'medium', count: 20, rng: makeRng(seed) });
    const sources = questions.map((q) => q.explanation);
    assert.equal(new Set(sources).size, sources.length, 'each question quotes a different source sentence');
  }
});
