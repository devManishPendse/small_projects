export const SEVERITIES = ['blocker', 'major', 'minor', 'nit'];
export const CATEGORIES = ['bug', 'security', 'performance', 'readability', 'tests', 'style'];

export const SEVERITY_LABEL = { blocker: 'Blocker', major: 'Major', minor: 'Minor', nit: 'Nit' };
export const VERDICT_LABEL = { approve: 'Approve', request_changes: 'Request changes', comment: 'Comment' };
export const VERDICT_HINT = {
  approve: 'Looks good to merge',
  request_changes: 'Must be fixed first',
  comment: 'Feedback only',
};
export const STATUS_LETTER = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R', copied: 'C' };

export const severityRank = (s) => SEVERITIES.indexOf(s);

export function worstSeverity(findings) {
  let worst = null;
  for (const f of findings) if (worst === null || severityRank(f.severity) < severityRank(worst)) worst = f.severity;
  return worst;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fallback for insecure contexts / older browsers
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function findingMarkdown(f) {
  const parts = [`**${SEVERITY_LABEL[f.severity]} · ${f.category}** - ${f.title}`, '', f.explanation];
  if (f.suggestion !== null && f.suggestion !== undefined) {
    parts.push('', '```suggestion', ...(f.suggestion === '' ? [] : [f.suggestion]), '```');
  }
  return parts.join('\n');
}

export function timeAgo(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return '';
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 45) return `${days} d ago`;
  return new Date(iso).toLocaleDateString();
}

export const PR_URL_RE = /^(?:https?:\/\/)?(?:www\.)?github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+(?:[/?#].*)?$|^[\w.-]+\/[\w.-]+#\d+$/i;

/** Directory tree for the file list; single-child directory chains are merged ("src/routes"). */
export function buildTree(files) {
  const root = { type: 'dir', name: '', path: '', dirs: new Map(), files: [] };
  files.forEach((file, index) => {
    const parts = file.path.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const name = parts[i];
      if (!node.dirs.has(name)) node.dirs.set(name, { type: 'dir', name, path: parts.slice(0, i + 1).join('/'), dirs: new Map(), files: [] });
      node = node.dirs.get(name);
    }
    node.files.push({ type: 'file', name: parts[parts.length - 1], path: file.path, index, file });
  });

  const finish = (dir) => {
    let children = [...dir.dirs.values()].map(finish).sort((a, b) => a.name.localeCompare(b.name));
    const kids = [...children, ...dir.files.sort((a, b) => a.name.localeCompare(b.name))];
    const out = { type: 'dir', name: dir.name, path: dir.path, children: kids };
    // merge chains: dir with exactly one child which is a dir
    while (out.children.length === 1 && out.children[0].type === 'dir' && out.name) {
      const only = out.children[0];
      out.name = `${out.name}/${only.name}`;
      out.path = only.path;
      out.children = only.children;
    }
    children = null;
    return out;
  };
  return finish(root).children;
}
