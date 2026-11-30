import React, { memo, useState } from 'react';
import { IconAlert, IconChevron, IconCopy } from './Icons.jsx';
import Markdown from './Markdown.jsx';
import { SEVERITY_LABEL, STATUS_LETTER, copyText, findingMarkdown } from '../lib/format.js';
import { useToast } from './Toasts.jsx';

const ROW_LIMIT = 1500;

export const FindingCard = memo(function FindingCard({ finding, original, excluded, onToggle }) {
  const { toast } = useToast();
  const copy = async () => {
    const ok = await copyText(findingMarkdown(finding));
    toast(ok ? 'Comment copied' : 'Could not copy to the clipboard', ok ? 'success' : 'error');
  };
  const id = `inc-${finding.id}`;
  return (
    <article className={`finding sev-${finding.severity} ${excluded ? 'is-excluded' : ''}`} aria-label={`${SEVERITY_LABEL[finding.severity]} finding: ${finding.title}`}>
      <header className="finding-head">
        <span className={`sev-badge sev-${finding.severity}`}>{SEVERITY_LABEL[finding.severity]}</span>
        <span className="chip cap">{finding.category}</span>
        <h3 className="finding-title">{finding.title}</h3>
      </header>
      <Markdown className="finding-body">{finding.explanation}</Markdown>
      {finding.suggestion !== null && finding.suggestion !== undefined && (
        <div className="suggestion" aria-label="Suggested change">
          <div className="suggestion-label">Suggested change{finding.suggestion === '' ? ' (remove this line)' : ''}</div>
          <pre>
            {original !== null && original !== undefined && <code className="s-del">{'- '}{original}</code>}
            {finding.suggestion !== '' && <code className="s-add">{'+ '}{finding.suggestion}</code>}
          </pre>
        </div>
      )}
      <footer className="finding-foot">
        <label htmlFor={id} className="check">
          <input id={id} type="checkbox" checked={!excluded} onChange={() => onToggle(finding.id)} />
          <span>Include in review</span>
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>
          <IconCopy size={13} /> Copy comment
        </button>
      </footer>
    </article>
  );
});

function rowsOf(file, limit) {
  const rows = [];
  let n = 0;
  for (const hunk of file.hunks) {
    rows.push({ kind: 'hunk', hunk });
    for (const line of hunk.lines) {
      if (n >= limit) return { rows, truncated: true };
      rows.push({ kind: 'line', line });
      n++;
    }
  }
  return { rows, truncated: false };
}

const DiffFile = memo(function DiffFile({ file, index, findings, excluded, onToggleFinding, collapsed, onToggleCollapse }) {
  const [showAll, setShowAll] = useState(false);
  const byLine = new Map();
  for (const f of findings) byLine.set(f.line, [...(byLine.get(f.line) ?? []), f]);
  const lineCount = file.hunks.reduce((n, h) => n + h.lines.length, 0);
  const { rows, truncated } = collapsed ? { rows: [], truncated: false } : rowsOf(file, showAll ? Infinity : ROW_LIMIT);
  const label = file.status === 'renamed' || file.status === 'copied' ? `${file.oldPath} → ${file.path}` : file.path;

  return (
    <section className="diff-file" id={`file-${index}`} aria-label={file.path}>
      <h2 className="diff-file-head">
        <button type="button" className="diff-toggle" aria-expanded={!collapsed} aria-controls={`file-body-${index}`} onClick={() => onToggleCollapse(file.path)}>
          <IconChevron size={14} className={collapsed ? 'chev' : 'chev open'} />
          <span className="file-path">{label}</span>
          <span className={`status status-${file.status}`}>{STATUS_LETTER[file.status] ?? 'M'}</span>
          <span className="file-stats"><span className="stat-add">+{file.additions}</span> <span className="stat-del">&minus;{file.deletions}</span></span>
          {findings.length > 0 && <span className="chip chip-accent">{findings.length} finding{findings.length === 1 ? '' : 's'}</span>}
        </button>
      </h2>

      {!collapsed && (
        <div id={`file-body-${index}`} className="diff-body">
          {file.binary ? (
            <p className="diff-note">Binary file not shown.</p>
          ) : file.patchOmitted ? (
            <p className="diff-note"><IconAlert size={14} /> GitHub did not include a patch for this file (it is too large). Open it on GitHub to review it.</p>
          ) : file.hunks.length === 0 ? (
            <p className="diff-note">{file.status === 'renamed' ? `Renamed${file.similarity != null ? ` (${file.similarity}% similar)` : ''} with no content changes.` : 'No content changes (mode change only).'}</p>
          ) : (
            <div className="diff-scroll">
              <table className="diff" aria-label={`Diff of ${file.path}`}>
                <colgroup>
                  <col className="c-ln" />
                  <col className="c-ln" />
                  <col className="c-sign" />
                  <col />
                </colgroup>
                <tbody>
                  {rows.map((row, i) => {
                    if (row.kind === 'hunk') {
                      return (
                        <tr key={`h${i}`} className="row-hunk">
                          <td colSpan={4}><code>{row.hunk.header}</code></td>
                        </tr>
                      );
                    }
                    const { line } = row;
                    const here = line.type !== 'del' ? byLine.get(line.newNo) : undefined;
                    return (
                      <React.Fragment key={`l${i}`}>
                        <tr className={`row-${line.type}${here ? ' has-finding' : ''}`} data-line={line.newNo ?? ''}>
                          <td className="ln">{line.oldNo ?? ''}</td>
                          <td className={`ln ln-new ${here ? `mark sev-${here[0].severity}` : ''}`}>{line.newNo ?? ''}</td>
                          <td className="sign" aria-hidden="true">{line.type === 'add' ? '+' : line.type === 'del' ? '-' : ''}</td>
                          <td className="code">
                            <code>{line.text || ' '}</code>
                            {line.noNewline && <span className="noeol">{'↵'} no newline at end of file</span>}
                          </td>
                        </tr>
                        {here && (
                          <tr className="row-annot">
                            <td colSpan={4}>
                              <div className="annot-stack">
                                {here.map((f) => (
                                  <FindingCard key={f.id} finding={f} original={line.text} excluded={Boolean(excluded[f.id])} onToggle={onToggleFinding} />
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
              {truncated && (
                <div className="diff-more">
                  <span>Showing the first {ROW_LIMIT} of {lineCount} lines.</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowAll(true)}>Show all lines</button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
});

export default function DiffViewer({ files, findingsByFile, excluded, onToggleFinding, collapsed, onToggleCollapse, onlyFindings }) {
  const shown = files.map((file, index) => ({ file, index })).filter(({ file }) => !onlyFindings || (findingsByFile.get(file.path)?.length ?? 0) > 0);
  if (!shown.length) {
    return (
      <div className="empty-state card">
        <p><strong>No files match the current filters.</strong></p>
        <p className="muted">Reset the filters in the sidebar to see every changed file.</p>
      </div>
    );
  }
  return (
    <div className="diff-list">
      {shown.map(({ file, index }) => (
        <DiffFile
          key={file.path}
          file={file}
          index={index}
          findings={findingsByFile.get(file.path) ?? []}
          excluded={excluded}
          onToggleFinding={onToggleFinding}
          collapsed={Boolean(collapsed[file.path])}
          onToggleCollapse={onToggleCollapse}
        />
      ))}
    </div>
  );
}
