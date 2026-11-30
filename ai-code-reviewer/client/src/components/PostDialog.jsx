import React, { useCallback, useEffect, useRef, useState } from 'react';
import { IconAlert, IconCheck, IconCopy, IconExternal, IconLock, IconX } from './Icons.jsx';
import { SEVERITY_LABEL, VERDICT_LABEL, copyText } from '../lib/format.js';
import { api } from '../lib/api.js';
import { useToast } from './Toasts.jsx';

const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, details > summary, [tabindex]:not([tabindex="-1"])';

export default function PostDialog({ open, onClose, buildBody, verdict }) {
  const { toast } = useToast();
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [stage, setStage] = useState('preview'); // preview -> confirm -> posting -> done
  const [result, setResult] = useState(null);
  const [postError, setPostError] = useState('');
  const dialogRef = useRef(null);
  const openerRef = useRef(null);
  const openedAt = useRef(0);

  const buildRef = useRef(buildBody);
  buildRef.current = buildBody;
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const loadPreview = useCallback(async () => {
    setState({ status: 'loading', data: null, error: '' });
    try {
      const data = await api.postReview({ ...buildRef.current(), dryRun: true });
      setState({ status: 'ready', data, error: '' });
    } catch (err) {
      setState({ status: 'error', data: null, error: err.message });
    }
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    openerRef.current = document.activeElement;
    openedAt.current = Date.now();
    setStage('preview');
    setResult(null);
    setPostError('');
    loadPreview();
    document.body.classList.add('modal-open');
    const t = setTimeout(() => dialogRef.current?.querySelector('button')?.focus(), 30);
    const onEsc = (e) => {
      if (e.key === 'Escape' && stageRef.current !== 'posting') closeRef.current();
    };
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('keydown', onEsc);
      clearTimeout(t);
      document.body.classList.remove('modal-open');
      openerRef.current?.focus?.();
    };
  }, [open, loadPreview]);

  const onKeyDown = (e) => {
    if (e.key !== 'Tab') return;
    const items = [...dialogRef.current.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const post = async () => {
    setStage('posting');
    setPostError('');
    try {
      const res = await api.postReview({ ...buildRef.current(), dryRun: false, confirm: true });
      setResult(res);
      setStage('done');
      toast('Review posted to GitHub');
    } catch (err) {
      setPostError(err.message);
      setStage('confirm');
    }
  };

  const copyPayload = async () => {
    const ok = await copyText(JSON.stringify(state.data.payload, null, 2));
    toast(ok ? 'Payload copied' : 'Could not copy to the clipboard', ok ? 'success' : 'error');
  };

  if (!open) return null;
  const d = state.data;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && stage !== 'posting' && Date.now() - openedAt.current > 400) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="post-title" ref={dialogRef} onKeyDown={onKeyDown}>
        <header className="modal-head">
          <div>
            <h2 id="post-title">{stage === 'done' ? 'Review posted' : 'Preview review before posting'}</h2>
            <p className="muted">
              {stage === 'done' ? 'Your review is now on the pull request.' : 'This is a dry run: nothing has been sent to GitHub.'}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog" disabled={stage === 'posting'}><IconX /></button>
        </header>

        <div className="modal-body" aria-live="polite">
          {state.status === 'loading' && (
            <div className="skeleton-stack" aria-busy="true" aria-label="Building preview">
              <span className="skeleton" style={{ width: '40%' }} />
              <span className="skeleton" style={{ width: '95%', height: 72 }} />
              <span className="skeleton" style={{ width: '88%', height: 48 }} />
              <span className="skeleton" style={{ width: '70%', height: 48 }} />
            </div>
          )}

          {state.status === 'error' && (
            <div className="form-error" role="alert">
              <IconAlert size={15} /> <span>{state.error}</span>
              <button type="button" className="link-btn" onClick={loadPreview}>Retry</button>
            </div>
          )}

          {stage === 'done' && result && (
            <div className="success-panel">
              <span className="success-icon"><IconCheck size={22} /></span>
              <p><strong>{result.event === 'APPROVE' ? 'Approval' : result.event === 'REQUEST_CHANGES' ? 'Change request' : 'Review'}</strong> posted with {result.degraded ? 'all findings in the review body' : `${result.inlineCount} inline comment${result.inlineCount === 1 ? '' : 's'}`}.</p>
              {result.degraded && <p className="note note-warn">GitHub rejected the inline placement, so PRPilot retried with the findings inside the review body.</p>}
              {result.htmlUrl && (
                <a className="btn btn-primary" href={result.htmlUrl} target="_blank" rel="noopener noreferrer">View review on GitHub <IconExternal size={14} /></a>
              )}
            </div>
          )}

          {d && stage !== 'done' && (
            <>
              <dl className="kv">
                <div><dt>Target</dt><dd>{d.target ? <a href={d.target.url} target="_blank" rel="noopener noreferrer">{d.target.owner}/{d.target.repo}#{d.target.number}</a> : <span className="muted">Not a GitHub pull request</span>}</dd></div>
                <div><dt>Event</dt><dd><code>{d.event}</code> <span className="muted">({VERDICT_LABEL[verdict]})</span></dd></div>
                <div><dt>Inline comments</dt><dd>{d.inline.length}</dd></div>
                <div><dt>In review body</dt><dd>{d.fallback.length}</dd></div>
              </dl>

              {d.warnings.map((w) => <p key={w} className="note note-warn"><IconAlert size={14} /> {w}</p>)}

              <section>
                <h3>Review body</h3>
                <pre className="payload-text">{d.payload.body}</pre>
              </section>

              <section>
                <h3>Inline comments <span className="muted">({d.inline.length})</span></h3>
                {d.inline.length === 0 ? <p className="muted">No inline comments will be posted.</p> : (
                  <ul className="comment-list">
                    {d.inline.map((c) => (
                      <li key={c.findingId} className="comment-item">
                        <details>
                          <summary>
                            <span className={`sev-badge sev-${c.severity}`}>{SEVERITY_LABEL[c.severity]}</span>
                            <code>{c.path}:{c.line}</code>
                            <span className="muted"> &middot; side {c.side}, diff position {c.position}</span>
                          </summary>
                          <pre className="payload-text">{c.body}</pre>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {d.fallback.length > 0 && (
                <section>
                  <h3>Moved into the review body <span className="muted">({d.fallback.length})</span></h3>
                  <ul className="comment-list">
                    {d.fallback.map((c) => (
                      <li key={c.findingId} className="comment-item">
                        <span className={`sev-badge sev-${c.severity}`}>{SEVERITY_LABEL[c.severity]}</span> <code>{c.path}:{c.line}</code> {c.title}
                        <div className="muted">{c.reason}</div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <details className="raw">
                <summary>Raw JSON payload (POST /repos/&hellip;/pulls/&hellip;/reviews)</summary>
                <pre className="payload-json">{JSON.stringify(d.payload, null, 2)}</pre>
              </details>
            </>
          )}
        </div>

        <footer className="modal-foot">
          {stage === 'done' ? (
            <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
          ) : (
            <>
              {d && !d.canPost && (
                <p className="gate" role="note"><IconLock size={14} /> <span>Posting disabled: {d.blockedReason}</span></p>
              )}
              {stage === 'confirm' || stage === 'posting' ? (
                <div className="confirm-bar">
                  <p><strong>Publish this review on {d?.target ? `${d.target.owner}/${d.target.repo}#${d.target.number}` : 'GitHub'}?</strong> It will be visible to everyone with access and cannot be undone from here.</p>
                  {postError && <p className="form-error" role="alert"><IconAlert size={15} /> <span>{postError}</span></p>}
                  <div className="foot-actions">
                    <button type="button" className="btn btn-secondary" onClick={() => setStage('preview')} disabled={stage === 'posting'}>Back</button>
                    <button type="button" className="btn btn-danger" onClick={post} disabled={stage === 'posting'}>
                      {stage === 'posting' ? <><span className="spinner" aria-hidden="true" /> Posting&hellip;</> : `Yes, post review (${d.inline.length} comment${d.inline.length === 1 ? '' : 's'})`}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="foot-actions">
                  <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
                  <button type="button" className="btn btn-secondary" onClick={copyPayload} disabled={!d}><IconCopy size={14} /> Copy payload</button>
                  <button type="button" className="btn btn-primary" onClick={() => setStage('confirm')} disabled={!d || !d.canPost} title={d && !d.canPost ? d.blockedReason : undefined}>
                    Post to GitHub&hellip;
                  </button>
                </div>
              )}
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
