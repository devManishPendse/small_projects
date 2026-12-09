import { useMemo } from 'react';
import RichText from './RichText.jsx';
import { highlightLines } from '../highlight.js';
import { CopyIcon, DownloadIcon, CheckIcon, AlertIcon, ClockIcon } from './Icons.jsx';

const SEVERITY = { bug: 'Bug', warning: 'Warning', info: 'Note' };
const rangeText = (r) => (r[0] === r[1] ? `line ${r[0]}` : `lines ${r[0]}-${r[1]}`);

/** Nesting depth of each step: a step whose range sits inside the previous broader step is indented. */
function stepDepths(steps) {
  const stack = [];
  return steps.map((s) => {
    if (!s.lines) { stack.length = 0; return 0; }
    while (stack.length && !(s.lines[0] >= stack[stack.length - 1][0] && s.lines[1] <= stack[stack.length - 1][1])) stack.pop();
    const depth = Math.min(stack.length, 3);
    stack.push(s.lines);
    return depth;
  });
}

function LineLink({ lines, onSelect, active }) {
  if (!lines) return null;
  return (
    <button type="button" className={`line-link${active ? ' is-on' : ''}`} onClick={() => onSelect(lines)} aria-label={`Highlight ${rangeText(lines)}`}>
      {rangeText(lines)}
    </button>
  );
}

export default function Results({ result, activeStep, activeRange, onSelectStep, onSelectRange, onCopy, onDownload, copied }) {
  const { explanation: ex, meta } = result;
  const depths = useMemo(() => stepDepths(ex.steps), [ex.steps]);
  const lineHtml = useMemo(() => highlightLines(result.code, meta.language), [result.code, meta.language]);
  const sameRange = (r) => activeRange && r && activeRange[0] === r[0] && activeRange[1] === r[1];

  return (
    <div className="results">
      <section className="card summary-card" aria-labelledby="sec-summary">
        <div className="summary-top">
          <h2 id="sec-summary" className="eyebrow">Summary</h2>
          <div className="actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onCopy}>
              {copied ? <CheckIcon width={16} height={16} /> : <CopyIcon width={16} height={16} />}
              {copied ? 'Copied' : 'Copy as Markdown'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onDownload}><DownloadIcon width={16} height={16} />.md</button>
          </div>
        </div>
        <p className="summary-text"><RichText text={ex.summary} /></p>
        <ul className="meta-chips" aria-label="Details about this explanation">
          <li>{meta.languageLabel}{meta.detected ? ' (auto-detected)' : ''}</li>
          <li>Level: {meta.level}</li>
          <li>{meta.lineCount} line{meta.lineCount === 1 ? '' : 's'}</li>
          <li className={meta.mode === 'claude' ? 'chip-live' : 'chip-demo'}>{meta.mode === 'claude' ? `Claude · ${meta.model}` : 'Demo engine (rule-based, offline)'}</li>
          <li><ClockIcon width={13} height={13} /> {meta.ms < 1000 ? `${meta.ms} ms` : `${(meta.ms / 1000).toFixed(1)} s`}</li>
        </ul>
        {meta.mode === 'demo' ? <p className="demo-note">This explanation was produced by CodeLens&apos;s offline heuristics, not an AI model. Add an API key on the server for Claude-quality explanations.</p> : null}
      </section>

      <section className="card" aria-labelledby="sec-what">
        <h2 id="sec-what">What it does</h2>
        {ex.whatItDoes.split(/\n{2,}/).map((p, i) => <p key={i} className="prose"><RichText text={p} /></p>)}
      </section>

      <section className="card" aria-labelledby="sec-steps">
        <div className="section-head">
          <h2 id="sec-steps">Step-by-step walkthrough</h2>
          <span className="hint">Select a step to highlight its lines</span>
        </div>
        {ex.steps.length ? (
          <ol className="steps">
            {ex.steps.map((s, i) => (
              <li key={i} className={`depth-${depths[i]}`}>
                <button type="button" className={`step${activeStep === i ? ' is-active' : ''}`} aria-pressed={activeStep === i} onClick={() => onSelectStep(i)}>
                  <span className="step-num" aria-hidden="true">{i + 1}</span>
                  <span className="step-main">
                    <span className="step-head">
                      {s.title ? <span className="step-title">{s.title}</span> : null}
                      {s.lines ? <span className="pill">{rangeText(s.lines)}</span> : null}
                    </span>
                    <span className="step-text"><RichText text={s.text} /></span>
                    {activeStep === i && s.lines ? (
                      <span className="excerpt" aria-hidden="true">
                        {lineHtml.slice(s.lines[0] - 1, Math.min(s.lines[1], s.lines[0] + 7)).map((html, k) => (
                          <span key={k} className="excerpt-line"><span className="ln">{s.lines[0] + k}</span><code className="lc" dangerouslySetInnerHTML={{ __html: html || ' ' }} /></span>
                        ))}
                        {s.lines[1] - s.lines[0] > 7 ? <span className="excerpt-more">… {s.lines[1] - s.lines[0] - 7} more lines</span> : null}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        ) : <p className="muted">No steps were produced for this snippet.</p>}
      </section>

      <section className="card" aria-labelledby="sec-complexity">
        <h2 id="sec-complexity">Complexity</h2>
        {ex.complexity.applicable ? (
          <>
            <div className="stats">
              <div className="stat"><span className="stat-label">Time</span><span className="stat-value">{ex.complexity.time || 'n/a'}</span></div>
              <div className="stat"><span className="stat-label">Space</span><span className="stat-value">{ex.complexity.space || 'n/a'}</span></div>
            </div>
            {ex.complexity.explanation ? <p className="prose"><RichText text={ex.complexity.explanation} /></p> : null}
          </>
        ) : <p className="muted">Not applicable. This kind of code (markup, styles, data or a pattern) has no meaningful algorithmic cost to estimate.</p>}
      </section>

      <section className="card" aria-labelledby="sec-bugs">
        <div className="section-head">
          <h2 id="sec-bugs">Potential bugs and edge cases</h2>
          {ex.bugs.length ? <span className="count">{ex.bugs.length}</span> : null}
        </div>
        {ex.bugs.length ? (
          <ul className="issues">
            {ex.bugs.map((b, i) => (
              <li key={i} className="issue">
                <span className={`sev sev-${b.severity}`}><AlertIcon width={14} height={14} />{SEVERITY[b.severity]}</span>
                <span className="issue-text"><RichText text={b.text} /></span>
                <LineLink lines={b.lines} onSelect={onSelectRange} active={sameRange(b.lines)} />
              </li>
            ))}
          </ul>
        ) : <p className="positive"><CheckIcon width={16} height={16} /> No obvious problems found in this snippet.</p>}
      </section>

      <section className="card" aria-labelledby="sec-improve">
        <h2 id="sec-improve">Suggested improvements</h2>
        {ex.improvements.length ? (
          <ul className="issues plain">
            {ex.improvements.map((im, i) => (
              <li key={i} className="issue">
                <span className="bullet" aria-hidden="true" />
                <span className="issue-text"><RichText text={im.text} /></span>
                <LineLink lines={im.lines} onSelect={onSelectRange} active={sameRange(im.lines)} />
              </li>
            ))}
          </ul>
        ) : <p className="muted">Nothing to suggest. This looks tidy.</p>}
      </section>

      <section className="card" aria-labelledby="sec-glossary">
        <h2 id="sec-glossary">Glossary</h2>
        {ex.glossary.length ? (
          <dl className="glossary">
            {ex.glossary.map((g) => (<div key={g.term} className="gloss"><dt>{g.term}</dt><dd><RichText text={g.definition} /></dd></div>))}
          </dl>
        ) : <p className="muted">No special terms to define.</p>}
      </section>
    </div>
  );
}
