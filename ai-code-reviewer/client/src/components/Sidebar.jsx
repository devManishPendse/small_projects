import React, { useMemo, useState } from 'react';
import { IconChevron, IconFile, IconFolder } from './Icons.jsx';
import { CATEGORIES, SEVERITIES, SEVERITY_LABEL, STATUS_LETTER, buildTree, worstSeverity } from '../lib/format.js';

function TreeNode({ node, depth, counts, activePath, onSelect }) {
  const [open, setOpen] = useState(true);
  if (node.type === 'dir') {
    return (
      <li>
        <button type="button" className="tree-row tree-dir" style={{ paddingLeft: 8 + depth * 14 }} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <IconChevron size={12} className={open ? 'chev open' : 'chev'} />
          <IconFolder size={14} />
          <span className="tree-name">{node.name}</span>
        </button>
        {open && (
          <ul role="group">
            {node.children.map((c) => (
              <TreeNode key={c.path + c.type} node={c} depth={depth + 1} counts={counts} activePath={activePath} onSelect={onSelect} />
            ))}
          </ul>
        )}
      </li>
    );
  }
  const c = counts.get(node.path);
  return (
    <li>
      <button type="button" className={`tree-row tree-file ${activePath === node.path ? 'is-active' : ''}`} style={{ paddingLeft: 8 + depth * 14 + 16 }} onClick={() => onSelect(node.index)} title={node.path}>
        <IconFile size={14} />
        <span className="tree-name">{node.name}</span>
        <span className={`status status-${node.file.status}`} aria-label={node.file.status}>{STATUS_LETTER[node.file.status] ?? 'M'}</span>
        {c?.total > 0 && (
          <span className={`count sev-${c.worst}`} aria-label={`${c.total} finding${c.total === 1 ? '' : 's'}, worst ${c.worst}`}>
            {c.total}
          </span>
        )}
      </button>
    </li>
  );
}

export default function Sidebar({ files, findings, visible, filters, setFilters, activePath, onSelect, onCollapseAll, onExpandAll, reviewReady }) {
  const tree = useMemo(() => buildTree(files), [files]);

  const counts = useMemo(() => {
    const map = new Map();
    for (const f of files) map.set(f.path, { total: 0, worst: null });
    const byFile = new Map();
    for (const f of visible) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);
    for (const [path, list] of byFile) map.set(path, { total: list.length, worst: worstSeverity(list) });
    return map;
  }, [files, visible]);

  const sevCount = (s) => findings.filter((f) => f.severity === s).length;
  const catCount = (c) => findings.filter((f) => f.category === c).length;
  const toggle = (group, key) => setFilters((f) => ({ ...f, [group]: { ...f[group], [key]: !f[group][key] } }));
  const filtered = Object.values(filters.severities).some((v) => !v) || Object.values(filters.categories).some((v) => !v) || filters.onlyFindings;

  return (
    <nav className="sidebar" aria-label="Files and filters">
      <section className="side-section">
        <div className="side-head">
          <h2>Files changed <span className="muted">({files.length})</span></h2>
          <span className="side-actions">
            <button type="button" className="link-btn" onClick={onExpandAll}>Expand</button>
            <button type="button" className="link-btn" onClick={onCollapseAll}>Collapse</button>
          </span>
        </div>
        <ul className="tree" role="tree" aria-label="Changed files">
          {tree.map((n) => (
            <TreeNode key={n.path + n.type} node={n} depth={0} counts={counts} activePath={activePath} onSelect={onSelect} />
          ))}
        </ul>
      </section>

      <section className="side-section" aria-labelledby="filters-h">
        <div className="side-head">
          <h2 id="filters-h">Filters</h2>
          {filtered && (
            <button type="button" className="link-btn" onClick={() => setFilters({ severities: Object.fromEntries(SEVERITIES.map((s) => [s, true])), categories: Object.fromEntries(CATEGORIES.map((c) => [c, true])), onlyFindings: false })}>
              Reset
            </button>
          )}
        </div>
        {!reviewReady ? (
          <p className="help">Filters appear when the review is ready.</p>
        ) : (
          <>
            <fieldset className="chip-group">
              <legend>Severity</legend>
              {SEVERITIES.map((s) => (
                <label key={s} className={`filter-chip sev-${s} ${filters.severities[s] ? 'is-on' : ''}`}>
                  <input type="checkbox" checked={filters.severities[s]} onChange={() => toggle('severities', s)} />
                  <span>{SEVERITY_LABEL[s]}</span>
                  <b>{sevCount(s)}</b>
                </label>
              ))}
            </fieldset>
            <fieldset className="chip-group">
              <legend>Category</legend>
              {CATEGORIES.map((c) => (
                <label key={c} className={`filter-chip ${filters.categories[c] ? 'is-on' : ''}`}>
                  <input type="checkbox" checked={filters.categories[c]} onChange={() => toggle('categories', c)} />
                  <span className="cap">{c}</span>
                  <b>{catCount(c)}</b>
                </label>
              ))}
            </fieldset>
            <label className="check">
              <input type="checkbox" checked={filters.onlyFindings} onChange={() => setFilters((f) => ({ ...f, onlyFindings: !f.onlyFindings }))} />
              <span>Only files with findings</span>
            </label>
          </>
        )}
      </section>
    </nav>
  );
}
