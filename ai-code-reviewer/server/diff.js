// Unified-diff parser and line -> diff-position mapper.
//
// parseUnifiedDiff(text) understands `git diff` / GitHub .diff output as well as plain `diff -u`:
// multiple hunks, renames/copies (with similarity), added/deleted files, mode changes,
// binary files, quoted paths and the "\ No newline at end of file" marker.
//
// Every line carries:
//   type    'add' | 'del' | 'context'
//   oldNo   line number on the old (LEFT) side, or null for additions
//   newNo   line number on the new (RIGHT) side, or null for deletions
//   position  GitHub's review "position": the 1-based index of the line below the file's first
//             `@@` header, counting through later hunk headers and "\ No newline" markers.
//             (The first `@@` header itself has position 0.)

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

/** Decodes git's C-style quoted paths: "a/caf\303\251.txt" -> a/café.txt */
export function unquotePath(raw) {
  let s = String(raw).trim();
  if (!(s.length >= 2 && s.startsWith('"') && s.endsWith('"'))) return s;
  s = s.slice(1, -1);
  // octal escapes are UTF-8 bytes
  const bytes = [];
  let out = '';
  const flush = () => {
    if (bytes.length) {
      out += Buffer.from(bytes).toString('utf8');
      bytes.length = 0;
    }
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      const oct = s.slice(i, i + 4);
      if (/^\\[0-7]{3}$/.test(oct)) {
        bytes.push(parseInt(oct.slice(1), 8));
        i += 3;
        continue;
      }
      flush();
      const next = s[i + 1];
      const map = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', a: '\x07', b: '\b', f: '\f', v: '\v' };
      out += map[next] ?? next;
      i += 1;
      continue;
    }
    flush();
    out += ch;
  }
  flush();
  return out;
}

const stripPrefix = (p, prefix) => (p.startsWith(prefix) ? p.slice(prefix.length) : p);

/** Splits the remainder of a `diff --git a/x b/y` header into [oldPath, newPath] (prefixes removed). */
export function parseGitHeaderPaths(rest) {
  let a;
  let b;
  const r = rest.trim();
  if (r.startsWith('"')) {
    const m = r.match(/^("(?:[^"\\]|\\.)*")\s+(.*)$/);
    if (m) {
      a = unquotePath(m[1]);
      b = unquotePath(m[2]);
    }
  } else if (/\s"/.test(r)) {
    const idx = r.indexOf(' "');
    a = unquotePath(r.slice(0, idx));
    b = unquotePath(r.slice(idx + 1));
  } else {
    const L = r.length;
    const n = (L - 5) / 2;
    if (Number.isInteger(n) && n > 0 && r.slice(2, 2 + n) === r.slice(L - n) && r.startsWith('a/')) {
      a = r.slice(0, 2 + n);
      b = r.slice(L - n - 2);
    } else {
      const m = r.match(/^(a\/.+?) (b\/.+)$/) || r.match(/^(\S+) (\S+)$/);
      if (m) {
        a = m[1];
        b = m[2];
      }
    }
  }
  if (!a || !b) return [null, null];
  return [stripPrefix(a, 'a/'), stripPrefix(b, 'b/')];
}

function newFile() {
  return {
    oldPath: null,
    newPath: null,
    path: null,
    status: 'modified',
    binary: false,
    similarity: null,
    oldMode: null,
    newMode: null,
    additions: 0,
    deletions: 0,
    hunks: [],
    warnings: [],
    patchOmitted: false,
    _git: false,
    _sawOld: false,
  };
}

function cleanFilePath(raw) {
  // "--- a/src/x.js\t2020-01-01 ..." -> "a/src/x.js"
  let p = String(raw).replace(/\t.*$/, '').trim();
  p = unquotePath(p);
  return p;
}

function finalizeFile(f) {
  if (f.newPath === '/dev/null') f.newPath = null;
  if (f.oldPath === '/dev/null') f.oldPath = null;
  if (!f.oldPath && f.newPath && f.status === 'modified') f.status = 'added';
  if (!f.newPath && f.oldPath && f.status === 'modified') f.status = 'deleted';
  f.path = f.newPath ?? f.oldPath;
  delete f._git;
  delete f._sawOld;
  return f;
}

export function parseUnifiedDiff(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const lines = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  if (lines[lines.length - 1] === '') lines.pop();

  const files = [];
  let cur = null;
  let i = 0;

  const start = () => {
    cur = newFile();
    files.push(cur);
    return cur;
  };

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith('diff --git ')) {
      start();
      cur._git = true;
      const [a, b] = parseGitHeaderPaths(line.slice('diff --git '.length));
      cur.oldPath = a;
      cur.newPath = b;
      i++;
      continue;
    }

    // plain `diff -u` (no `diff --git` line): a new file begins at "--- x" followed by "+++ y"
    if (line.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ') && (!cur || cur.hunks.length > 0 || cur._sawOld)) {
      start();
    }

    if (!cur) {
      i++;
      continue; // preamble (e.g. format-patch headers)
    }

    if (line.startsWith('@@')) {
      const m = HUNK_RE.exec(line);
      if (!m) {
        cur.warnings.push(`Unrecognised hunk header: ${line.slice(0, 80)}`);
        i++;
        continue;
      }
      i = readHunk(cur, lines, i, m);
      continue;
    }

    if (line.startsWith('--- ')) {
      cur._sawOld = true;
      const p = cleanFilePath(line.slice(4));
      cur.oldPath = p === '/dev/null' ? '/dev/null' : cur._git || /^a\//.test(p) ? stripPrefix(p, 'a/') : p;
    } else if (line.startsWith('+++ ')) {
      const p = cleanFilePath(line.slice(4));
      cur.newPath = p === '/dev/null' ? '/dev/null' : cur._git || /^b\//.test(p) ? stripPrefix(p, 'b/') : p;
    } else if (line.startsWith('new file mode ')) {
      cur.status = 'added';
      cur.newMode = line.slice(14).trim();
    } else if (line.startsWith('deleted file mode ')) {
      cur.status = 'deleted';
      cur.oldMode = line.slice(18).trim();
    } else if (line.startsWith('old mode ')) {
      cur.oldMode = line.slice(9).trim();
    } else if (line.startsWith('new mode ')) {
      cur.newMode = line.slice(9).trim();
    } else if (line.startsWith('similarity index ')) {
      cur.similarity = parseInt(line.slice(17), 10);
    } else if (line.startsWith('rename from ')) {
      cur.status = 'renamed';
      cur.oldPath = unquotePath(line.slice(12));
    } else if (line.startsWith('rename to ')) {
      cur.status = 'renamed';
      cur.newPath = unquotePath(line.slice(10));
    } else if (line.startsWith('copy from ')) {
      cur.status = 'copied';
      cur.oldPath = unquotePath(line.slice(10));
    } else if (line.startsWith('copy to ')) {
      cur.status = 'copied';
      cur.newPath = unquotePath(line.slice(8));
    } else if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      cur.binary = true;
      if (line.startsWith('Binary files ')) {
        // plain-diff style: "Binary files a/x and b/y differ" (needed when there is no ---/+++ pair)
        const m = line.match(/^Binary files (.+) and (.+) differ$/);
        if (m && !cur._git) {
          cur.oldPath = m[1] === '/dev/null' ? '/dev/null' : stripPrefix(unquotePath(m[1]), 'a/');
          cur.newPath = m[2] === '/dev/null' ? '/dev/null' : stripPrefix(unquotePath(m[2]), 'b/');
        } else if (m && cur._git) {
          if (m[1] === '/dev/null') cur.status = 'added';
          if (m[2] === '/dev/null') cur.status = 'deleted';
        }
      } else {
        // skip the base85 payload up to the next file header
        while (i + 1 < lines.length && !lines[i + 1].startsWith('diff --git ')) i++;
      }
    }
    i++;
  }

  return files.filter((f) => f.oldPath || f.newPath).map(finalizeFile);
}

function readHunk(file, lines, startIdx, m) {
  const oldStart = parseInt(m[1], 10);
  const oldCount = m[2] === undefined ? 1 : parseInt(m[2], 10);
  const newStart = parseInt(m[3], 10);
  const newCount = m[4] === undefined ? 1 : parseInt(m[4], 10);

  // position bookkeeping: first header = 0, everything after it increments by one
  const first = file.hunks.length === 0;
  const prev = file.hunks[file.hunks.length - 1];
  let position = first ? 0 : lastPosition(prev) + 1;

  const hunk = {
    header: lines[startIdx],
    section: m[5] || '',
    oldStart,
    oldLines: oldCount,
    newStart,
    newLines: newCount,
    position,
    lines: [],
  };
  file.hunks.push(hunk);

  let oldNo = oldStart;
  let newNo = newStart;
  let oldRemain = oldCount;
  let newRemain = newCount;
  let i = startIdx + 1;

  while (i < lines.length) {
    const l = lines[i];
    const c = l[0];
    if (c === '\\') {
      // "\ No newline at end of file" applies to the previous line and occupies a position
      position += 1;
      const last = hunk.lines[hunk.lines.length - 1];
      if (last) last.noNewline = true;
      i++;
      continue;
    }
    if (oldRemain <= 0 && newRemain <= 0) break;
    if (c === '+' && newRemain > 0) {
      position += 1;
      hunk.lines.push({ type: 'add', text: l.slice(1), oldNo: null, newNo: newNo++, position });
      newRemain--;
      file.additions++;
    } else if (c === '-' && oldRemain > 0) {
      position += 1;
      hunk.lines.push({ type: 'del', text: l.slice(1), oldNo: oldNo++, newNo: null, position });
      oldRemain--;
      file.deletions++;
    } else if ((c === ' ' || l === '') && oldRemain > 0 && newRemain > 0) {
      position += 1;
      hunk.lines.push({ type: 'context', text: l.slice(1), oldNo: oldNo++, newNo: newNo++, position });
      oldRemain--;
      newRemain--;
    } else {
      file.warnings.push(`Hunk ${hunk.header} ended early (line counts did not match).`);
      break;
    }
    i++;
  }
  hunk.endPosition = position;
  return i;
}

const lastPosition = (hunk) => hunk.endPosition ?? hunk.position;

// ---------------------------------------------------------------------------------------------
// line -> position mapping
// ---------------------------------------------------------------------------------------------

const indexCache = new WeakMap();

/** Maps of line number -> { position, type } for each side of a parsed file. */
export function buildLineIndex(file) {
  const cached = indexCache.get(file);
  if (cached) return cached;
  const right = new Map();
  const left = new Map();
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.newNo != null) right.set(line.newNo, { position: line.position, type: line.type, text: line.text });
      if (line.oldNo != null) left.set(line.oldNo, { position: line.position, type: line.type, text: line.text });
    }
  }
  const index = { right, left };
  indexCache.set(file, index);
  return index;
}

export function findFile(files, filePath) {
  return files.find((f) => f.path === filePath || f.newPath === filePath) ?? null;
}

/**
 * Returns the GitHub diff `position` for a file line, or null if the line is not part of the diff
 * (and therefore cannot carry an inline review comment).
 * side: 'RIGHT' = new file line numbers (default), 'LEFT' = old file line numbers.
 */
export function mapLineToPosition(file, line, side = 'RIGHT') {
  if (!file || !Number.isInteger(line) || line < 1) return null;
  const index = buildLineIndex(file);
  const hit = (side === 'LEFT' ? index.left : index.right).get(line);
  return hit ? hit.position : null;
}

/** The text of a line on the given side, or null if it is not in the diff. */
export function lineText(file, line, side = 'RIGHT') {
  if (!file || !Number.isInteger(line)) return null;
  const index = buildLineIndex(file);
  return (side === 'LEFT' ? index.left : index.right).get(line)?.text ?? null;
}

export function isLineInDiff(files, filePath, line, side = 'RIGHT') {
  return mapLineToPosition(findFile(files, filePath), line, side) !== null;
}

/** All text of a hunk's new side, handy for heuristics & prompts. */
export function addedLines(file) {
  const out = [];
  for (const hunk of file.hunks) for (const l of hunk.lines) if (l.type === 'add') out.push(l);
  return out;
}

export function diffStats(files) {
  return files.reduce(
    (acc, f) => ({ additions: acc.additions + f.additions, deletions: acc.deletions + f.deletions, files: acc.files + 1 }),
    { additions: 0, deletions: 0, files: 0 },
  );
}
