import React, { useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import Rich from './Rich.jsx';
import ScoreRing from './ScoreRing.jsx';
import ExportMenu from './ExportMenu.jsx';
import { LETTERS } from '../lib/exporters.js';
import { fmtDuration } from '../lib/format.js';

export function scoreRun(questions, answers) {
  const rows = questions.map((q, i) => ({ q, picked: answers[i], right: answers[i] === q.answerIndex, skipped: answers[i] === null || answers[i] === -1 }));
  const correct = rows.filter((r) => r.right).length;
  return { rows, correct, wrong: rows.length - correct, skipped: rows.filter((r) => r.skipped).length, percent: rows.length ? Math.round((correct / rows.length) * 100) : 0 };
}

function verdict(p) {
  if (p === 100) return ['Perfect score', 'Flawless. Every answer was right.'];
  if (p >= 80) return ['Great work', 'You clearly know this material.'];
  if (p >= 50) return ['Getting there', 'Review the misses below and retry them.'];
  return ['Keep practising', 'Check the explanations, then retry the questions you missed.'];
}

export default function Results({ quiz, result, retry, onRetryWrong, onRetakeAll, onKey, onNew, onToast }) {
  const [filter, setFilter] = useState('all');
  const s = useMemo(() => scoreRun(result.questions, result.answers), [result]);
  const [headline, sub] = verdict(s.percent);
  const rows = filter === 'wrong' ? s.rows.filter((r) => !r.right) : s.rows;

  return (
    <div className="results">
      <section className="card results-hero">
        <ScoreRing percent={s.percent} correct={s.correct} total={s.rows.length} />
        <div className="results-summary">
          <p className="eyebrow">{retry ? 'Retry complete' : quiz.title}</p>
          <h1>{headline}</h1>
          <p className="lead">{sub}</p>
          <dl className="stats">
            <div><dt>Correct</dt><dd className="good">{s.correct}</dd></div>
            <div><dt>Incorrect</dt><dd className="bad">{s.wrong - s.skipped}</dd></div>
            <div><dt>Unanswered</dt><dd>{s.skipped}</dd></div>
            <div><dt>Time</dt><dd>{fmtDuration(result.durationSec)}</dd></div>
          </dl>
          <div className="results-actions">
            {s.wrong > 0 ? (
              <button type="button" className="btn btn-primary" onClick={() => onRetryWrong(s.rows.filter((r) => !r.right).map((r) => r.q))}>
                <Icon name="retry" /> Retry {s.wrong} missed
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={onRetakeAll}><Icon name="retry" /> Take it again</button>
            )}
            {s.wrong > 0 && <button type="button" className="btn btn-secondary" onClick={onRetakeAll}>Retake full quiz</button>}
            <button type="button" className="btn btn-secondary" onClick={onKey}><Icon name="key" /> Answer key</button>
            <ExportMenu quiz={quiz} onToast={onToast} />
            <button type="button" className="btn btn-ghost" onClick={onNew}><Icon name="plus" /> New quiz</button>
          </div>
        </div>
      </section>

      <section className="review" aria-labelledby="review-h">
        <div className="review-head">
          <h2 id="review-h">Review</h2>
          <div className="segmented segmented-sm" role="radiogroup" aria-label="Filter questions">
            {[['all', `All (${s.rows.length})`], ['wrong', `Missed (${s.wrong})`]].map(([v, label]) => (
              <label key={v} className={filter === v ? 'on' : ''}>
                <input type="radio" name="filter" value={v} checked={filter === v} onChange={() => setFilter(v)} />{label}
              </label>
            ))}
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="card empty"><p><strong>Nothing missed</strong></p><p className="muted">Every question was answered correctly.</p></div>
        ) : (
          <ol className="review-list">
            {rows.map(({ q, picked, right, skipped }) => (
              <li key={q.id} className={`card review-item ${right ? 'right' : 'wrong'}`}>
                <div className="review-q">
                  <span className={`status ${right ? 'right' : 'wrong'}`}>
                    <Icon name={right ? 'check' : 'x'} size={14} /><span className="sr-only">{right ? 'Correct' : 'Incorrect'}</span>
                  </span>
                  <h3><Rich text={q.question} /></h3>
                </div>
                <ul className="review-options">
                  {q.options.map((o, i) => {
                    const isRight = i === q.answerIndex;
                    const isPicked = picked === i;
                    return (
                      <li key={i} className={isRight ? 'is-correct' : isPicked ? 'is-wrong' : ''}>
                        <span className="letter" aria-hidden="true">{LETTERS[i]}</span>
                        <span><Rich text={o} /></span>
                        {isRight && <em>Correct answer</em>}
                        {isPicked && !isRight && <em>Your answer</em>}
                      </li>
                    );
                  })}
                </ul>
                {skipped && <p className="muted small">{picked === -1 ? 'Time ran out on this question.' : 'You did not answer this question.'}</p>}
                <p className="explanation"><strong>Why:</strong> <Rich text={q.explanation} /></p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
