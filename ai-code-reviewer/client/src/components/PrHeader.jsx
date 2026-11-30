import React, { useState } from 'react';
import { IconBranch, IconExternal } from './Icons.jsx';
import { timeAgo } from '../lib/format.js';

const STATE_LABEL = { open: 'Open', closed: 'Closed', merged: 'Merged' };

export default function PrHeader({ session }) {
  const { pr, source } = session;
  const [showBody, setShowBody] = useState(false);
  const total = pr.additions + pr.deletions;
  const addPct = total ? Math.round((pr.additions / total) * 100) : 0;
  const initial = (pr.author?.login || '?').slice(0, 1).toUpperCase();
  const repoLabel = pr.owner ? `${pr.owner}/${pr.repo}` : source === 'diff' ? 'Pasted diff' : 'Sample';

  return (
    <section className="card pr-card" aria-labelledby="pr-title">
      <div className="pr-top">
        <div className="pr-title-wrap">
          <p className="pr-repo">
            <span>{repoLabel}</span>
            {source === 'sample' && <span className="chip chip-accent">Sample</span>}
            {source === 'diff' && <span className="chip">Pasted diff</span>}
          </p>
          <h1 id="pr-title" className="pr-title">
            {pr.title}
            {pr.number ? <span className="pr-number"> #{pr.number}</span> : null}
          </h1>
        </div>
        <div className="pr-state">
          <span className={`state state-${pr.state}${pr.draft ? ' is-draft' : ''}`}>{pr.draft ? 'Draft' : STATE_LABEL[pr.state] ?? pr.state}</span>
          {pr.htmlUrl && source !== 'sample' && (
            <a className="btn btn-ghost btn-sm" href={pr.htmlUrl} target="_blank" rel="noopener noreferrer">
              Open on GitHub <IconExternal size={13} />
            </a>
          )}
        </div>
      </div>

      <dl className="pr-meta">
        <div>
          <dt>Author</dt>
          <dd>
            <span className="avatar" aria-hidden="true">{initial}</span>
            {pr.author?.login}
            {pr.createdAt && <span className="muted"> &middot; {timeAgo(pr.createdAt)}</span>}
          </dd>
        </div>
        <div>
          <dt>Branch</dt>
          <dd className="branches">
            <IconBranch size={14} />
            <code>{pr.headRef}</code>
            <span aria-label="into">&rarr;</span>
            <code>{pr.baseRef}</code>
          </dd>
        </div>
        <div>
          <dt>Changes</dt>
          <dd>
            <span className="stat-add">+{pr.additions}</span> <span className="stat-del">&minus;{pr.deletions}</span>
            <span className="statbar" aria-hidden="true"><i style={{ width: `${addPct}%` }} /></span>
          </dd>
        </div>
        <div>
          <dt>Files</dt>
          <dd>{pr.changedFiles}{pr.commits ? <span className="muted"> &middot; {pr.commits} commit{pr.commits === 1 ? '' : 's'}</span> : null}</dd>
        </div>
      </dl>

      {pr.labels?.length > 0 && (
        <ul className="labels" aria-label="Labels">
          {pr.labels.map((l) => <li key={l} className="chip">{l}</li>)}
        </ul>
      )}

      {pr.body && (
        <div className="pr-body">
          <button type="button" className="link-btn" aria-expanded={showBody} onClick={() => setShowBody((v) => !v)}>
            {showBody ? 'Hide description' : 'Show description'}
          </button>
          {showBody && <pre className="pr-desc">{pr.body}</pre>}
        </div>
      )}
    </section>
  );
}
