import React, { useState } from 'react';
import Icon from './Icon.jsx';
import Rich from './Rich.jsx';
import ExportMenu from './ExportMenu.jsx';
import { LETTERS, printSheet } from '../lib/exporters.js';
import { cap } from '../lib/format.js';

/** Teacher view: every question with the correct option highlighted. */
export default function AnswerKey({ quiz, onBack, onToast }) {
  const [showWhy, setShowWhy] = useState(true);
  return (
    <div className="key">
      <div className="page-head">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}><Icon name="left" size={16} /> Back</button>
      </div>
      <section className="card key-head">
        <div>
          <p className="eyebrow">Answer key &middot; teacher view</p>
          <h1>{quiz.title}</h1>
          <p className="muted">{cap(quiz.difficulty)} &middot; {quiz.questions.length} questions</p>
        </div>
        <div className="key-tools">
          <label className="switch">
            <input type="checkbox" checked={showWhy} onChange={(e) => setShowWhy(e.target.checked)} />
            <span>Show explanations</span>
          </label>
          <button type="button" className="btn btn-secondary" onClick={() => printSheet('key')}><Icon name="printer" /> Print key</button>
          <ExportMenu quiz={quiz} onToast={onToast} align="right" />
        </div>
      </section>

      <ol className="key-list">
        {quiz.questions.map((q) => (
          <li key={q.id} className="card key-item">
            <h2><Rich text={q.question} /></h2>
            <ul>
              {q.options.map((o, i) => (
                <li key={i} className={i === q.answerIndex ? 'is-correct' : ''}>
                  <span className="letter" aria-hidden="true">{LETTERS[i]}</span>
                  <span><Rich text={o} /></span>
                  {i === q.answerIndex && <em><Icon name="check" size={14} /> Correct</em>}
                </li>
              ))}
            </ul>
            {showWhy && <p className="explanation"><strong>Why:</strong> <Rich text={q.explanation} /></p>}
          </li>
        ))}
      </ol>
    </div>
  );
}
