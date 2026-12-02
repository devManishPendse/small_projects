import React from 'react';
import Rich from './Rich.jsx';
import { LETTERS } from '../lib/exporters.js';
import { cap } from '../lib/format.js';

/**
 * Print-only markup (hidden on screen). html[data-print="student"|"key"] decides which half prints,
 * see the @media print block in styles.css.
 */
export default function PrintSheet({ quiz }) {
  return (
    <div className="print-root" aria-hidden="true">
      <section className="print-student">
        <h1>{quiz.title}</h1>
        <p className="print-meta">{cap(quiz.difficulty)} &middot; {quiz.questions.length} questions</p>
        <div className="print-fields"><span>Name: ______________________</span><span>Date: ______________</span><span>Score: ______ / {quiz.questions.length}</span></div>
        <ol>
          {quiz.questions.map((q) => (
            <li key={q.id}>
              <p className="print-q"><Rich text={q.question} /></p>
              <ul>{q.options.map((o, i) => <li key={i}><span className="bubble">{LETTERS[i]}</span> <Rich text={o} /></li>)}</ul>
            </li>
          ))}
        </ol>
      </section>
      <section className="print-key">
        <h1>{quiz.title} &mdash; Answer key</h1>
        <p className="print-meta">{cap(quiz.difficulty)} &middot; {quiz.questions.length} questions &middot; teacher copy</p>
        <ol>
          {quiz.questions.map((q) => (
            <li key={q.id}>
              <p className="print-q"><Rich text={q.question} /></p>
              <p><strong>Answer: {LETTERS[q.answerIndex]}.</strong> <Rich text={q.options[q.answerIndex]} /></p>
              {q.explanation && <p className="print-expl"><Rich text={q.explanation} /></p>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
