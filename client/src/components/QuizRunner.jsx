import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Rich from './Rich.jsx';
import Modal from './Modal.jsx';
import { LETTERS } from '../lib/exporters.js';
import { cap } from '../lib/format.js';

const KEY_INDEX = { 1: 0, 2: 1, 3: 2, 4: 3, a: 0, b: 1, c: 2, d: 3 };

/**
 * One question at a time. answers[i]: null = unanswered, -1 = timed out, 0..3 = chosen option.
 * Instant feedback locks an answer once chosen; "end" feedback lets you change answers and go back.
 */
export default function QuizRunner({ title, questions, settings, retry, onFinish, onQuit }) {
  const total = questions.length;
  const instant = settings.feedback === 'instant';
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState(() => Array(total).fill(null));
  const [timeLeft, setTimeLeft] = useState(settings.timer || 0);
  const [dialog, setDialog] = useState(null); // 'finish' | 'quit' | null
  const startedAt = useRef(Date.now());
  const headingRef = useRef(null);

  const q = questions[index];
  const answer = answers[index];
  const answered = answer !== null;
  const locked = instant && answered;
  const isLast = index === total - 1;
  const unanswered = answers.filter((a) => a === null).length;

  const goTo = (i) => {
    setIndex(i);
    setTimeLeft(answers[i] === null ? settings.timer || 0 : 0);
  };

  const finish = (finalAnswers = answers) => onFinish({ answers: finalAnswers, durationSec: (Date.now() - startedAt.current) / 1000 });

  const next = () => {
    if (!isLast) return goTo(index + 1);
    if (unanswered > 0 && !instant) return setDialog('finish');
    return finish();
  };

  const select = (i) => {
    if (locked || dialog) return;
    setAnswers((prev) => prev.map((a, k) => (k === index ? i : a)));
  };

  // Per-question countdown (only while the question is unanswered)
  useEffect(() => {
    if (!settings.timer || answered || dialog) return undefined;
    const id = setInterval(() => setTimeLeft((t) => Math.max(0, t - 1)), 1000);
    return () => clearInterval(id);
  }, [index, answered, settings.timer, dialog]);

  useEffect(() => {
    if (!settings.timer || timeLeft !== 0 || answered) return;
    const updated = answers.map((a, k) => (k === index ? -1 : a));
    setAnswers(updated);
    if (!instant) { // no feedback to read: move on automatically
      if (isLast) finish(updated); else { setIndex(index + 1); setTimeLeft(updated[index + 1] === null ? settings.timer : 0); }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft]);

  // keep keyboard focus predictable: move to the question heading whenever the question changes
  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, [index]);

  useEffect(() => {
    const onKey = (e) => {
      if (dialog || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (k in KEY_INDEX) { e.preventDefault(); select(KEY_INDEX[k]); }
      else if ((k === 'enter' || k === 'arrowright') && (answered || !instant) && e.target?.tagName !== 'BUTTON') { e.preventDefault(); next(); }
      else if (k === 'arrowleft' && !instant && index > 0) { e.preventDefault(); goTo(index - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const correct = answered && answer === q.answerIndex;
  const progress = Math.round(((index + (instant ? (answered ? 1 : 0) : 0)) / total) * 100);
  const lowTime = settings.timer && !answered && timeLeft <= 5;

  return (
    <div className="runner">
      <div className="runner-top">
        <div className="runner-title">
          <span className="eyebrow">{retry ? 'Retry: missed questions' : title}</span>
          <span className="counter">Question {index + 1} of {total}</span>
        </div>
        <div className="runner-tools">
          {settings.timer > 0 && (
            <span className={`timer ${lowTime ? 'low' : ''} ${answered ? 'idle' : ''}`} role="timer" aria-label={answered ? 'Timer stopped' : `${timeLeft} seconds left`}>
              <Icon name="clock" size={16} /> {answered ? '--' : `${timeLeft}s`}
            </span>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDialog('quit')}><Icon name="x" size={16} /> Exit</button>
        </div>
      </div>

      <div className="progress" role="progressbar" aria-label="Quiz progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
        <span style={{ width: `${progress}%` }} />
      </div>

      <section className="card question-card" aria-labelledby="q-text">
        <div className="q-head">
          <span className={`pill pill-diff ${q.difficulty}`}>{cap(q.difficulty)}</span>
          {!instant && <span className="muted small">{total - unanswered} of {total} answered</span>}
        </div>
        <h2 id="q-text" ref={headingRef} tabIndex={-1} className="q-text"><Rich text={q.question} /></h2>

        <div className="options" role="group" aria-labelledby="q-text">
          {q.options.map((opt, i) => {
            const isPicked = answer === i;
            const state = locked
              ? (i === q.answerIndex ? 'correct' : isPicked ? 'wrong' : 'dim')
              : (isPicked ? 'picked' : '');
            return (
              <button
                key={i}
                type="button"
                className={`option ${state}`}
                aria-pressed={isPicked}
                disabled={locked}
                onClick={() => select(i)}
              >
                <span className="letter" aria-hidden="true">{LETTERS[i]}</span>
                <span className="option-text"><Rich text={opt} /></span>
                <span className="option-mark" aria-hidden="true">
                  {state === 'correct' && <Icon name="check" size={18} />}
                  {state === 'wrong' && <Icon name="x" size={18} />}
                  {!locked && <kbd>{i + 1}</kbd>}
                </span>
              </button>
            );
          })}
        </div>

        <div className="sr-only" role="status" aria-live="assertive">
          {instant && answered && (answer === -1 ? `Time is up. The correct answer is ${LETTERS[q.answerIndex]}.` : correct ? 'Correct.' : `Incorrect. The correct answer is ${LETTERS[q.answerIndex]}.`)}
        </div>

        {instant && answered && (
          <div className={`feedback ${answer === -1 ? 'timeout' : correct ? 'right' : 'wrong'}`}>
            <strong>{answer === -1 ? "Time's up" : correct ? 'Correct' : 'Not quite'}</strong>
            {answer !== -1 && !correct && <span> &mdash; the answer is {LETTERS[q.answerIndex]}. <Rich text={q.options[q.answerIndex]} /></span>}
            {answer === -1 && <span> &mdash; the answer is {LETTERS[q.answerIndex]}. <Rich text={q.options[q.answerIndex]} /></span>}
            <p><Rich text={q.explanation} /></p>
          </div>
        )}
      </section>

      <div className="runner-nav">
        <button type="button" className="btn btn-ghost" onClick={() => goTo(index - 1)} disabled={instant || index === 0}>
          <Icon name="left" /> Previous
        </button>
        <button type="button" className="btn btn-primary" onClick={next} disabled={instant && !answered}>
          {isLast ? 'Finish quiz' : 'Next'} <Icon name={isLast ? 'check' : 'right'} />
        </button>
      </div>
      <p className="kbd-tip center">
        <kbd>1</kbd>&ndash;<kbd>4</kbd> / <kbd>A</kbd>&ndash;<kbd>D</kbd> choose &middot; <kbd>Enter</kbd> next{!instant && <> &middot; <kbd>&larr;</kbd> back</>}
      </p>

      <Modal
        open={dialog === 'finish'}
        title="Finish with unanswered questions?"
        onClose={() => setDialog(null)}
        actions={<>
          <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>Keep answering</button>
          <button type="button" className="btn btn-primary" onClick={() => { setDialog(null); finish(); }}>Finish anyway</button>
        </>}
      >
        {unanswered} question{unanswered === 1 ? ' is' : 's are'} still unanswered and will count as incorrect.
      </Modal>
      <Modal
        open={dialog === 'quit'}
        title="Leave this quiz?"
        onClose={() => setDialog(null)}
        actions={<>
          <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>Stay</button>
          <button type="button" className="btn btn-danger" onClick={onQuit}>Leave quiz</button>
        </>}
      >
        Your answers so far will be discarded. The quiz stays available under recent quizzes.
      </Modal>
    </div>
  );
}
