import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { SAMPLE_NOTES, SAMPLE_TOPIC } from '../lib/samples.js';
import { timeAgo, cap } from '../lib/format.js';

const DIFFICULTIES = ['easy', 'medium', 'hard'];

export default function Generator({
  health, topics, limits, busy, error, prefs, recent,
  onGenerate, onCancel, onOpenRecent, onRemoveRecent, onClearRecent, onDismissError,
}) {
  const [topic, setTopic] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [showSource, setShowSource] = useState(false);
  const [difficulty, setDifficulty] = useState(prefs.difficulty);
  const [count, setCount] = useState(prefs.count);
  const [fieldError, setFieldError] = useState('');
  const errorRef = useRef(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [error]);
  const maxSource = limits?.maxSourceChars ?? 20000;
  const demo = health && health.mode !== 'claude';

  const payload = (over = {}) => ({ topic: topic.trim(), sourceText: sourceText.trim(), difficulty, count, ...over });

  const submit = (e) => {
    e.preventDefault();
    const p = payload();
    if (!p.topic && !p.sourceText) {
      setFieldError('Enter a topic or paste some notes to get started.');
      return;
    }
    setFieldError('');
    onGenerate(p);
  };

  const quick = (name) => {
    setTopic(name);
    setSourceText('');
    setFieldError('');
    onGenerate({ topic: name, sourceText: '', difficulty, count });
  };

  const loadSample = () => {
    setTopic(SAMPLE_TOPIC);
    setSourceText(SAMPLE_NOTES);
    setShowSource(true);
    setFieldError('');
  };

  return (
    <div className="home">
      <section className="hero">
        <p className="eyebrow">AI quiz generator</p>
        <h1>Turn any topic into a quiz in seconds</h1>
        <p className="lead">
          Enter a topic or paste your notes. QuizForge writes multiple-choice questions with answers and explanations, lets you take them
          one at a time, and exports a printable answer key for teachers.
        </p>
      </section>

      <div className="home-grid">
        <form className="card form-card" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="topic">Topic</label>
            <input
              id="topic"
              type="text"
              value={topic}
              maxLength={200}
              autoComplete="off"
              placeholder="e.g. Solar System or Roman history"
              onChange={(e) => { setTopic(e.target.value); setFieldError(''); }}
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? 'topic-error' : undefined}
              disabled={busy}
            />
            {fieldError && <p id="topic-error" className="field-error" role="alert">{fieldError}</p>}
          </div>

          <div className="examples">
            <span className="examples-label">Try an example</span>
            <div className="chips">
              {(topics || []).map((t) => (
                <button key={t.id} type="button" className="chip" onClick={() => quick(t.name)} disabled={busy} title={t.description}>{t.name}</button>
              ))}
            </div>
          </div>

          <div className="field">
            <div className="field-row">
              <button
                type="button"
                className="link-btn"
                aria-expanded={showSource}
                aria-controls="source-panel"
                onClick={() => setShowSource((s) => !s)}
              >
                <Icon name="down" size={16} className={showSource ? 'rot' : 'rot-closed'} />
                Base questions on your own text <span className="muted">(optional)</span>
              </button>
              <button type="button" className="link-btn" onClick={loadSample} disabled={busy}>Load sample notes</button>
            </div>
            {showSource && (
              <div id="source-panel">
                <label htmlFor="source" className="sr-only">Source text</label>
                <textarea
                  id="source"
                  rows={7}
                  value={sourceText}
                  maxLength={maxSource}
                  onChange={(e) => setSourceText(e.target.value)}
                  placeholder="Paste an article, lecture notes or a chapter. Questions will be based only on this text."
                  disabled={busy}
                />
                <p className="hint"><span>{sourceText.length.toLocaleString()} / {maxSource.toLocaleString()} characters</span>
                  {sourceText && <button type="button" className="link-btn" onClick={() => setSourceText('')}>Clear text</button>}</p>
              </div>
            )}
          </div>

          <div className="field-grid">
            <fieldset className="field">
              <legend>Difficulty</legend>
              <div className="segmented" role="radiogroup" aria-label="Difficulty">
                {DIFFICULTIES.map((d) => (
                  <label key={d} className={difficulty === d ? 'on' : ''}>
                    <input type="radio" name="difficulty" value={d} checked={difficulty === d} onChange={() => setDifficulty(d)} disabled={busy} />
                    {cap(d)}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="field">
              <label htmlFor="count">Questions <output htmlFor="count" className="count-out">{count}</output></label>
              <input
                id="count"
                type="range"
                min={limits?.minCount ?? 3}
                max={limits?.maxCount ?? 20}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                aria-valuetext={`${count} questions`}
                disabled={busy}
              />
              <div className="range-scale" aria-hidden="true"><span>{limits?.minCount ?? 3}</span><span>{limits?.maxCount ?? 20}</span></div>
            </div>
          </div>

          {error && (
            <div className="alert error" role="alert" ref={errorRef}>
              <Icon name="alert" />
              <div>
                <strong>Couldn&apos;t generate the quiz</strong>
                <p>{error.message}</p>
                <div className="alert-actions">
                  {!error.suggestions && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => submit({ preventDefault() {} })}>
                      <Icon name="retry" size={16} /> Try again
                    </button>
                  )}
                  <button type="button" className="link-btn" onClick={onDismissError}>Dismiss</button>
                </div>
              </div>
            </div>
          )}

          <div className="form-actions">
            <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
              {busy ? <><span className="spinner" aria-hidden="true" /> Generating&hellip;</> : <><Icon name="sparkles" /> Generate quiz</>}
            </button>
            {busy && <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>}
          </div>
          <p className="sr-only" role="status" aria-live="polite">{busy ? 'Generating your quiz' : ''}</p>

          {demo && (
            <p className="demo-note">
              <strong>Demo mode.</strong> Topics: the built-in bank covers {topics?.length ?? 6} subjects; anything else needs pasted notes (fill-in-the-blank
              questions are built offline from your text). Add <code>ANTHROPIC_API_KEY</code> to <code>server/.env</code> for any topic.
            </p>
          )}

        </form>

        <aside className="side" aria-label="Recent quizzes">
          {busy ? (
            <div className="card skeleton-card" aria-hidden="true">
              <div className="sk sk-title" />
              <div className="sk sk-line" /><div className="sk sk-line short" />
              <div className="sk sk-option" /><div className="sk sk-option" /><div className="sk sk-option" /><div className="sk sk-option" />
              <p className="skeleton-caption">Writing your questions&hellip;</p>
            </div>
          ) : (
            <div className="card recent-card">
              <div className="card-head">
                <h2><Icon name="history" size={18} /> Recent quizzes</h2>
                {recent.length > 0 && <button type="button" className="link-btn" onClick={onClearRecent}>Clear all</button>}
              </div>
              {recent.length === 0 ? (
                <div className="empty">
                  <p><strong>No quizzes yet</strong></p>
                  <p className="muted">Pick an example topic on the left or load the sample notes. Your last 8 quizzes are kept in this browser.</p>
                </div>
              ) : (
                <ul className="recent-list">
                  {recent.map((r) => (
                    <li key={r.id}>
                      <button type="button" className="recent-open" onClick={() => onOpenRecent(r)}>
                        <span className="recent-title">{r.quiz.title}</span>
                        <span className="recent-meta">
                          {cap(r.quiz.difficulty)} &middot; {r.quiz.questions.length} questions &middot; {timeAgo(r.savedAt)}
                          {r.bestPercent != null && <span className="pill pill-score">Best {r.bestPercent}%</span>}
                        </span>
                      </button>
                      <button type="button" className="icon-btn" onClick={() => onRemoveRecent(r.id)} aria-label={`Remove ${r.quiz.title} from recent quizzes`}>
                        <Icon name="trash" size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
