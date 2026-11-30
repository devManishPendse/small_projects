// Shared review vocabulary + validation. Every finding - heuristic or from Claude - goes through
// validateFindings() so that the UI and the GitHub poster can trust file/line anchors.
import { findFile, lineText, mapLineToPosition } from '../diff.js';

export const SEVERITIES = ['blocker', 'major', 'minor', 'nit'];
export const CATEGORIES = ['bug', 'security', 'performance', 'readability', 'tests', 'style'];
export const VERDICTS = ['approve', 'request_changes', 'comment'];

export const severityRank = (s) => {
  const i = SEVERITIES.indexOf(s);
  return i === -1 ? SEVERITIES.length : i;
};

const MAX_TITLE = 120;
const MAX_TEXT = 2000;

const clip = (value, max) => {
  const s = String(value ?? '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** Cleans a suggested replacement. '' means "delete the line"; null means "no suggestion". */
export function normalizeSuggestion(value, originalLine) {
  if (value === null || value === undefined) return null;
  let s = String(value);
  // models sometimes wrap the replacement in a Markdown fence - unwrap it
  const fenced = s.match(/^\s*```[\w-]*\n([\s\S]*?)\n?```\s*$/);
  if (fenced) s = fenced[1];
  s = s.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  if (s.includes('```')) return null; // would break out of the ```suggestion block
  if (s.length > MAX_TEXT) return null;
  if (originalLine != null && s === originalLine) return null;
  return s;
}

function resolveFile(files, name) {
  const raw = String(name ?? '').trim().replace(/^\.\//, '');
  return findFile(files, raw) ?? findFile(files, raw.replace(/^[ab]\//, '')) ?? null;
}

/**
 * Normalises raw findings and drops the ones that cannot be shown inline:
 * unknown file, or a line number that is not part of the diff's new side.
 */
export function validateFindings(raw, files, { maxFindings = 60, source = 'claude' } = {}) {
  const dropped = [];
  const seen = new Set();
  const kept = [];

  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== 'object') continue;
    const title = clip(item.title, MAX_TITLE);
    const file = resolveFile(files, item.file);
    const line = Number.parseInt(item.line, 10);

    if (!title) {
      dropped.push({ title: '(untitled)', reason: 'missing title' });
      continue;
    }
    if (!file) {
      dropped.push({ title, reason: `file not in diff: ${item.file}` });
      continue;
    }
    if (mapLineToPosition(file, line, 'RIGHT') === null) {
      dropped.push({ title, reason: `line ${item.line} of ${file.path} is not part of the diff` });
      continue;
    }

    const severity = SEVERITIES.includes(String(item.severity).toLowerCase()) ? String(item.severity).toLowerCase() : 'minor';
    const category = CATEGORIES.includes(String(item.category).toLowerCase()) ? String(item.category).toLowerCase() : 'readability';
    const key = `${file.path}:${line}:${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    kept.push({
      severity,
      category,
      file: file.path,
      line,
      title,
      explanation: clip(item.explanation, MAX_TEXT),
      suggestion: normalizeSuggestion(item.suggestion, lineText(file, line)),
      source,
      ...(item.rule ? { rule: String(item.rule) } : {}),
    });
  }

  kept.sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || a.file.localeCompare(b.file) || a.line - b.line,
  );
  const truncatedBy = Math.max(0, kept.length - maxFindings);
  const findings = kept.slice(0, maxFindings).map((f, i) => ({ id: `f${i + 1}`, ...f }));
  return { findings, dropped, truncatedBy };
}

export function countBySeverity(findings) {
  const counts = { blocker: 0, major: 0, minor: 0, nit: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

export function countByCategory(findings) {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const f of findings) counts[f.category] += 1;
  return counts;
}

export function verdictFromFindings(findings) {
  const c = countBySeverity(findings);
  if (c.blocker > 0 || c.major > 0) return 'request_changes';
  if (c.minor > 0) return 'comment';
  return 'approve';
}

export function buildStats(findings) {
  return { total: findings.length, bySeverity: countBySeverity(findings), byCategory: countByCategory(findings) };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A plain-Markdown overall assessment, used by the demo reviewer and as a fallback for Claude. */
export function composeSummary({ files, findings, verdict, intro = '' }) {
  const c = countBySeverity(findings);
  const adds = files.reduce((n, f) => n + f.additions, 0);
  const dels = files.reduce((n, f) => n + f.deletions, 0);
  const lines = [];
  lines.push(`${intro}Reviewed ${plural(files.length, 'file')} (+${adds} / -${dels}) and found ${plural(findings.length, 'issue')}: ${c.blocker} blocker, ${c.major} major, ${c.minor} minor, ${c.nit} nit.`);

  const verdictText = {
    request_changes: 'I recommend **requesting changes**: at least one blocker or major issue should be fixed before merging.',
    comment: 'I would leave **comments** rather than block the merge: nothing critical, but several points are worth addressing.',
    approve: 'This looks good to **approve**: no blockers or major problems were found.',
  }[verdict];
  lines.push('', verdictText);

  const top = findings.slice(0, 4);
  if (top.length) {
    lines.push('', '**Most important points**');
    for (const f of top) lines.push(`- \`${f.file}:${f.line}\` - ${f.title} (${f.severity}, ${f.category})`);
  }
  return lines.join('\n');
}
