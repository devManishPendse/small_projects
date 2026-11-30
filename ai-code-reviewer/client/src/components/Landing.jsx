import React, { useState } from 'react';
import { IconBolt, IconEye, IconShield, IconSend, IconInfo, IconAlert } from './Icons.jsx';
import { PR_URL_RE } from '../lib/format.js';
import { EXAMPLE_DIFF } from '../lib/example.js';

export default function Landing({ health, busy, error, onSubmit, onRetry }) {
  const [tab, setTab] = useState('url');
  const [url, setUrl] = useState('');
  const [diff, setDiff] = useState('');
  const [fieldError, setFieldError] = useState('');

  const maxKb = health?.limits?.maxPastedDiffKb ?? 1500;

  const submit = (e) => {
    e.preventDefault();
    if (tab === 'url') {
      const value = url.trim();
      if (!PR_URL_RE.test(value)) {
        setFieldError('Enter a pull request URL like https://github.com/owner/repo/pull/123');
        return;
      }
      setFieldError('');
      onSubmit({ url: value });
    } else {
      if (!diff.trim()) {
        setFieldError('Paste a unified diff (the output of git diff) first.');
        return;
      }
      if (diff.length > maxKb * 1024) {
        setFieldError(`That diff is larger than ${maxKb} KB. Paste a smaller one or use a PR URL.`);
        return;
      }
      setFieldError('');
      onSubmit({ diff });
    }
  };

  const message = fieldError || error;

  return (
    <div className="landing">
      <section className="hero">
        <p className="eyebrow">Code review, minus the waiting</p>
        <h1>Review any GitHub pull request in seconds.</h1>
        <p className="lead">
          Paste a PR link. PRPilot reads the diff, ranks what matters from blocker to nit, anchors each finding to the exact line, and posts the review to GitHub only after you have previewed it.
        </p>

        <form className="card intake" onSubmit={submit} noValidate>
          <div className="tabs" role="tablist" aria-label="Input type">
            {[['url', 'Pull request URL'], ['diff', 'Paste a diff']].map(([id, label]) => (
              <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} className={`tab ${tab === id ? 'is-active' : ''}`} onClick={() => { setTab(id); setFieldError(''); }}>
                {label}
              </button>
            ))}
          </div>

          {tab === 'url' ? (
            <div role="tabpanel" id="panel-url" aria-labelledby="tab-url" className="field-group">
              <label htmlFor="pr-url" className="label">GitHub pull request URL</label>
              <input
                id="pr-url"
                className="input"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck="false"
                placeholder="https://github.com/owner/repo/pull/123"
                value={url}
                onChange={(e) => { setUrl(e.target.value); setFieldError(''); }}
                aria-invalid={Boolean(message)}
                aria-describedby="intake-help intake-error"
              />
              <p id="intake-help" className="help">
                Public repositories work without a token. Add <code>GITHUB_TOKEN</code> to <code>server/.env</code> for private repos and to post reviews.
              </p>
            </div>
          ) : (
            <div role="tabpanel" id="panel-diff" aria-labelledby="tab-diff" className="field-group">
              <div className="label-row">
                <label htmlFor="pr-diff" className="label">Unified diff</label>
                <button type="button" className="link-btn" onClick={() => { setDiff(EXAMPLE_DIFF); setFieldError(''); }}>
                  Load an example diff
                </button>
              </div>
              <textarea id="pr-diff" className="input mono" rows={9} spellCheck="false" placeholder={'diff --git a/src/app.js b/src/app.js\n--- a/src/app.js\n+++ b/src/app.js\n@@ -1,3 +1,4 @@ ...'} value={diff} onChange={(e) => { setDiff(e.target.value); setFieldError(''); }} aria-invalid={Boolean(message)} aria-describedby="intake-help intake-error" />
              <p id="intake-help" className="help">Paste the output of <code>git diff</code> or a GitHub <code>.diff</code> file. Nothing leaves your machine except to the configured Claude API.</p>
            </div>
          )}

          <div id="intake-error" role="alert" className="form-error" hidden={!message}>
            <IconAlert size={15} />
            <span>{message}</span>
            {error && !fieldError && onRetry && (
              <button type="button" className="link-btn" onClick={onRetry}>Retry</button>
            )}
          </div>

          <div className="intake-actions">
            <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
              {busy ? <><span className="spinner" aria-hidden="true" /> Loading pull request&hellip;</> : <><IconSend size={16} /> Review {tab === 'url' ? 'pull request' : 'diff'}</>}
            </button>
            <button type="button" className="btn btn-secondary btn-lg" disabled={busy} onClick={() => onSubmit({ sample: true })}>
              Try the sample PR
            </button>
          </div>
        </form>

        {health && health.mode === 'demo' && (
          <p className="notice" role="note">
            <IconInfo size={15} />
            <span><strong>Demo mode.</strong> No <code>ANTHROPIC_API_KEY</code> found, so an offline heuristic reviewer is used (secrets, SQL injection, XSS, swallowed errors and more). Add a key for a context-aware Claude review.</span>
          </p>
        )}
      </section>

      <section className="features" aria-label="What PRPilot does">
        {[
          [IconEye, 'Findings anchored to lines', 'Severity-ranked findings (blocker, major, minor, nit) with a category, an explanation and an optional one-click GitHub suggestion.'],
          [IconShield, 'Dry run before anything is posted', 'See the exact review payload first. Posting is gated behind a token and an explicit confirmation.'],
          [IconBolt, 'Works offline', 'The sample PR and the heuristic reviewer need no network and no API key.'],
        ].map(([Icon, title, text]) => (
          <article key={title} className="feature">
            <span className="feature-icon"><Icon size={18} /></span>
            <h2>{title}</h2>
            <p>{text}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
