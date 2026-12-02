import React from 'react';
import Icon from './Icon.jsx';
import Rich from './Rich.jsx';
import ExportMenu from './ExportMenu.jsx';
import { cap, sourceLabel } from '../lib/format.js';

const TIMERS = [0, 15, 30, 60];

export default function Overview({ quiz, settings, onSettings, onStart, onKey, onNew, onToast }) {
  const byDiff = quiz.questions.reduce((acc, q) => ({ ...acc, [q.difficulty]: (acc[q.difficulty] || 0) + 1 }), {});
  return (
    <div className="overview">
      <div className="page-head">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onNew}><Icon name="left" size={16} /> New quiz</button>
      </div>

      <section className="card overview-card">
        <p className="eyebrow">Your quiz is ready</p>
        <h1>{quiz.title}</h1>
        <div className="meta-row">
          <span className="pill">{cap(quiz.difficulty)}</span>
          <span className="pill">{quiz.questions.length} questions</span>
          {Object.entries(byDiff).map(([d, n]) => <span key={d} className="pill pill-quiet">{n} {d}</span>)}
          <span className={`pill ${quiz.source === 'claude' ? 'pill-live' : 'pill-demo'}`}>{sourceLabel(quiz)}</span>
        </div>
        {quiz.notes?.length > 0 && (
          <ul className="notes">{quiz.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        )}

        <div className="settings">
          <fieldset className="field">
            <legend>Feedback</legend>
            <div className="segmented" role="radiogroup" aria-label="When to show feedback">
              {[['instant', 'After each answer'], ['end', 'At the end']].map(([v, label]) => (
                <label key={v} className={settings.feedback === v ? 'on' : ''}>
                  <input type="radio" name="feedback" value={v} checked={settings.feedback === v} onChange={() => onSettings({ ...settings, feedback: v })} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="field">
            <legend>Timer per question</legend>
            <div className="segmented" role="radiogroup" aria-label="Timer per question">
              {TIMERS.map((t) => (
                <label key={t} className={settings.timer === t ? 'on' : ''}>
                  <input type="radio" name="timer" value={t} checked={settings.timer === t} onChange={() => onSettings({ ...settings, timer: t })} />
                  {t === 0 ? 'Off' : `${t}s`}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="overview-actions">
          <button type="button" className="btn btn-primary btn-lg" onClick={onStart}><Icon name="play" /> Start quiz</button>
          <button type="button" className="btn btn-secondary btn-lg" onClick={onKey}><Icon name="key" /> Answer key</button>
          <ExportMenu quiz={quiz} onToast={onToast} variant="secondary" />
        </div>
        <p className="kbd-tip">Tip: during the quiz press <kbd>1</kbd>&ndash;<kbd>4</kbd> or <kbd>A</kbd>&ndash;<kbd>D</kbd> to answer and <kbd>Enter</kbd> for the next question.</p>
      </section>

      <section className="card peek">
        <h2>What&apos;s inside</h2>
        <ol>
          {quiz.questions.slice(0, 5).map((q) => <li key={q.id}><span><Rich text={q.question} /></span></li>)}
        </ol>
        {quiz.questions.length > 5 && <p className="muted">+ {quiz.questions.length - 5} more questions</p>}
      </section>
    </div>
  );
}
