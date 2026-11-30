// Demo-mode reviewer: deterministic, offline, pattern based. It reads the *added* lines of the
// actual diff, so the findings always match the PR you loaded - there is no canned output.
import { VERDICTS, composeSummary, validateFindings, verdictFromFindings } from './common.js';
import { addedLines } from '../diff.js';

export const LONG_LINE = 140;
export const LONG_FUNCTION_LINES = 60;
export const LARGE_FILE_ADDITIONS = 500;

const JS_EXT = new Set(['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'vue', 'svelte']);
const PY_EXT = new Set(['py']);
const OTHER_CODE_EXT = new Set(['go', 'rb', 'java', 'kt', 'php', 'cs', 'rs', 'swift', 'sh', 'bash', 'sql', 'yml', 'yaml', 'toml', 'tf', 'env', 'ini', 'conf', 'properties', 'gradle', 'json']);

const extOf = (p) => (p.split('/').pop().split('.').slice(1).pop() ?? '').toLowerCase();

export function languageOf(path) {
  const ext = extOf(path);
  if (JS_EXT.has(ext)) return 'js';
  if (PY_EXT.has(ext)) return 'py';
  if (OTHER_CODE_EXT.has(ext)) return 'other';
  return 'text';
}

export const isTestFile = (p) =>
  /(^|\/)(__tests__|tests?|spec|specs|e2e|cypress)\//i.test(p) || /\.(test|spec)\.[a-z0-9]+$/i.test(p) || /(^|\/)test_[^/]+\.py$/i.test(p) || /_test\.(py|go)$/i.test(p);

const isLockfile = (p) => /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|Cargo\.lock|poetry\.lock|Gemfile\.lock|go\.sum|composer\.lock)$/.test(p);
const isGenerated = (p) => isLockfile(p) || /\.min\.(js|css)$/.test(p) || /\.(map|snap|svg|lock)$/.test(p) || /(^|\/)(dist|build|vendor|node_modules|coverage)\//.test(p);

const isCommentLine = (text, lang) => {
  const t = text.trim();
  if (lang === 'py') return t.startsWith('#');
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
};

/** Replaces the contents of string literals with underscores (same length) so regexes ignore them. */
export function maskStrings(text) {
  return text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (m) => m[0] + '_'.repeat(Math.max(0, m.length - 2)) + m[0]);
}

const stripTrailingComment = (text) => maskStrings(text).replace(/\s\/\/.*$/, '');

const upperSnake = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toUpperCase();

// ---------------------------------------------------------------------------------------------
// secret detection
// ---------------------------------------------------------------------------------------------

const SECRET_PATTERNS = [
  { name: 'a private key', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----/ },
  { name: 'an AWS access key ID', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'a GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'a Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'a live Stripe key', re: /\b[sr]k_live_[A-Za-z0-9]{16,}/ },
  { name: 'an Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: 'an API key (sk-...)', re: /\bsk-[A-Za-z0-9]{32,}\b/ },
  { name: 'a Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
];
const GENERIC_SECRET = /\b([A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret|token)[A-Za-z0-9_.-]*)["']?\s*[:=]\s*(["'])([^"'\s]{8,})\2/i;
const URL_CREDS = /:\/\/([^/\s:@"']+):([^/\s:@"']{3,})@/;
const PLACEHOLDER = /^(x{3,}|\*{3,}|changeme|change[-_]?me|your[-_ ]?.*|<.*>|\$\{.*\}|\{\{.*\}\}|example.*|sample.*|dummy.*|placeholder.*|password\d*|secret\d*|todo.*|null|undefined|true|false|process\.env.*|env\..*|%s|\[.*\])$/i;

function findSecret(text, ctx) {
  for (const p of SECRET_PATTERNS) if (p.re.test(text)) return { kind: p.name, generic: false };
  const m = GENERIC_SECRET.exec(text);
  if (m && !ctx.isTest && !PLACEHOLDER.test(m[3]) && !/process\.env|os\.environ|getenv|ENV\[/.test(text)) {
    return { kind: `a hard-coded credential (\`${m[1]}\`)`, generic: true, name: m[1], literal: m[2] + m[3] + m[2] };
  }
  const u = URL_CREDS.exec(text);
  if (u && !PLACEHOLDER.test(u[2])) return { kind: 'credentials embedded in a URL', generic: false };
  return null;
}

// ---------------------------------------------------------------------------------------------
// line rules. Each returns undefined (no match) or { severity, category, title, explanation, suggestion? }
// ---------------------------------------------------------------------------------------------

const SENSITIVE_WORD = /\b(password|passwd|secret|token|api[_-]?key|authorization|credentials?)\b/i;

const balanced = (s) => {
  let d = 0;
  for (const ch of maskStrings(s)) {
    if (ch === '(') d++;
    if (ch === ')') d--;
    if (d < 0) return false;
  }
  return d === 0;
};

const RULES = [
  {
    id: 'secret',
    cap: 5,
    check(line, ctx) {
      if (isLockfile(ctx.file.path) || /\.(png|jpe?g|gif|ico|pdf)$/i.test(ctx.file.path)) return;
      const hit = findSecret(line.text, ctx);
      if (!hit) return;
      let suggestion = null;
      if (hit.generic && ctx.lang === 'js') {
        suggestion = line.text.replace(hit.literal, `process.env.${upperSnake(hit.name)}`);
      } else if (hit.generic && ctx.lang === 'py') {
        suggestion = line.text.replace(hit.literal, `os.environ["${upperSnake(hit.name)}"]`);
      }
      return {
        severity: 'blocker',
        category: 'security',
        title: `Possible secret committed: ${hit.kind}`,
        explanation: `This line appears to contain ${hit.kind}. The value is intentionally not repeated here. Anything committed to git stays in the history even after it is deleted, so treat it as leaked: **rotate it**, then load it from an environment variable or a secret manager instead of source code.`,
        suggestion,
      };
    },
  },
  {
    id: 'sensitive-log',
    cap: 3,
    check(line, ctx) {
      if (ctx.lang === 'text' || ctx.isTest) return;
      const m = /\b(console\.(?:log|info|debug|warn|error)|logger\.\w+|logging\.\w+|print)\s*\(/.exec(line.text);
      if (m && SENSITIVE_WORD.test(line.text.slice(m.index + m[0].length))) {
        return {
          severity: 'major',
          category: 'security',
          title: 'Sensitive value written to logs',
          explanation: 'This log statement appears to print a password, token, secret or authorization value. Log output is usually stored and shipped to third parties; log an identifier or a redacted marker instead.',
        };
      }
    },
  },
  {
    id: 'debugger',
    cap: 3,
    check(line, ctx) {
      const t = line.text.trim();
      if (ctx.lang === 'js' && /^debugger;?$/.test(t)) {
        return { severity: 'major', category: 'bug', title: 'debugger statement left in code', explanation: 'A `debugger` statement pauses execution whenever dev tools are open and should never ship.', suggestion: '' };
      }
      if (ctx.lang === 'py' && /^(breakpoint\(\)|(import pdb;\s*)?pdb\.set_trace\(\))$/.test(t)) {
        return { severity: 'major', category: 'bug', title: 'Debugger breakpoint left in code', explanation: 'A breakpoint like this halts the process in production. Remove it before merging.', suggestion: '' };
      }
    },
  },
  {
    id: 'console-log',
    cap: 3,
    check(line, ctx) {
      if (ctx.isTest || isCommentLine(line.text, ctx.lang)) return;
      if (/(^|\/)(scripts?|bin|cli|tools?)\//.test(ctx.file.path)) return;
      const t = line.text.trim();
      if (ctx.lang === 'js' && /\bconsole\.(log|debug|trace|dir)\s*\(/.test(t) && !SENSITIVE_WORD.test(t)) {
        const removable = /^console\.(log|debug|trace|dir)\(.*\);?$/.test(t) && balanced(t);
        return {
          severity: 'minor',
          category: 'readability',
          title: `Leftover console.${/console\.(\w+)/.exec(t)[1]}`,
          explanation: 'Debug output like this is noisy in production and can leak data. Remove it, or route it through your logger at an appropriate level.',
          suggestion: removable ? '' : null,
        };
      }
      if (ctx.lang === 'py' && /^print\(.*\)$/.test(t) && balanced(t)) {
        return { severity: 'nit', category: 'style', title: 'print() left in code', explanation: 'Use the `logging` module so output can be filtered, formatted and silenced.', suggestion: '' };
      }
    },
  },
  {
    id: 'todo',
    cap: 3,
    check(line, ctx) {
      if (ctx.lang === 'text' && !/\.md$/.test(ctx.file.path)) return;
      if (/\.md$/.test(ctx.file.path)) return;
      const m = /(?:\/\/|#|\/\*|\*|<!--)\s*(TODO|FIXME|HACK|XXX)\b:?\s*(.*)$/.exec(line.text);
      if (!m) return;
      const hard = m[1] === 'FIXME' || m[1] === 'HACK' || m[1] === 'XXX';
      return {
        severity: hard ? 'minor' : 'nit',
        category: 'readability',
        title: `${m[1]} comment added`,
        explanation: `${m[1]} notes tend to outlive the PR that introduced them. Either resolve it now or link it to a tracked issue (\`${m[1]}(#123): ${m[2].slice(0, 40).trim() || 'explain what is missing'}\`).`,
      };
    },
  },
  {
    id: 'eval',
    cap: 3,
    check(line, ctx) {
      if (ctx.isTest || isCommentLine(line.text, ctx.lang)) return;
      const code = maskStrings(line.text);
      if ((ctx.lang === 'js' && (/(^|[^\w.$])eval\s*\(/.test(code) || /\bnew Function\s*\(/.test(code))) || (ctx.lang === 'py' && /(^|[^\w.])(eval|exec)\s*\(/.test(code))) {
        return {
          severity: 'major',
          category: 'security',
          title: 'Dynamic code execution (eval)',
          explanation: '`eval`-style execution runs arbitrary strings as code. If any part of the string can be influenced by a user this becomes remote code execution. Use `JSON.parse`, a lookup table or a proper parser instead.',
        };
      }
    },
  },
  {
    id: 'xss',
    cap: 3,
    check(line, ctx) {
      if (ctx.lang !== 'js' || ctx.isTest || isCommentLine(line.text, ctx.lang)) return;
      const code = line.text;
      const assign = /\.innerHTML\s*(\+?=)(?!=)\s*(.*)$/.exec(code);
      if (assign || /\binsertAdjacentHTML\s*\(/.test(code) || /\bdocument\.write(ln)?\s*\(/.test(code) || /dangerouslySetInnerHTML/.test(code)) {
        const simple = assign && !assign[2].includes('<') && assign[1] === '=';
        return {
          severity: 'major',
          category: 'security',
          title: 'Unescaped HTML injection (XSS risk)',
          explanation: 'Writing strings into the DOM as HTML executes any markup or script they contain. If the value includes user input this is a cross-site scripting hole. Prefer `textContent` / `createElement`, or sanitise the HTML with a vetted library.',
          suggestion: simple ? code.replace('.innerHTML', '.textContent') : null,
        };
      }
    },
  },
  {
    id: 'sql-concat',
    cap: 3,
    check(line, ctx) {
      if (ctx.lang === 'text' || isCommentLine(line.text, ctx.lang)) return;
      const t = line.text;
      const sql = /\b(select\s.+\sfrom\s|insert\s+into\s|update\s+\w+\s+set\s|delete\s+from\s)/i.test(t);
      if (!sql) return;
      const interpolated = /["'`]\s*\+\s*[\w(]|[\w)]\s*\+\s*["'`]|\$\{[^}]+\}|\bf["'].*\{[^}]+\}|["']\s*%\s*[\w(]|\.format\(/.test(t);
      if (interpolated) {
        return {
          severity: 'blocker',
          category: 'security',
          title: 'Possible SQL injection via string building',
          explanation: 'This SQL statement is assembled by concatenating or interpolating values. If any of them come from a request, an attacker can change the query. Use parameterised queries / bound parameters (`db.query("... WHERE id = $1", [id])`) or your query builder.',
        };
      }
      if (/select\s+\*\s+from/i.test(t) && ctx.lang !== 'text') {
        return { severity: 'nit', category: 'performance', title: 'SELECT * fetches every column', explanation: 'Select only the columns you need: it reduces I/O, makes the query covering-index friendly and keeps the code stable when columns are added.' };
      }
    },
  },
  {
    id: 'loose-equality',
    cap: 3,
    check(line, ctx) {
      if (ctx.lang !== 'js' || isCommentLine(line.text, ctx.lang)) return;
      const masked = stripTrailingComment(line.text);
      const re = /(^|[^=!<>+\-*/%&|^])(==|!=)(?!=)(\s*(?:null|undefined)\b)?/g;
      let m;
      let found = false;
      const positions = [];
      while ((m = re.exec(masked))) {
        if (m[3]) continue; // `x == null` is a common, deliberate idiom
        found = true;
        positions.push(m.index + m[1].length);
      }
      if (!found) return;
      let suggestion = line.text;
      positions.forEach((pos, n) => {
        const at = pos + n + 2; // each earlier insertion shifted the text by one character
        suggestion = `${suggestion.slice(0, at)}=${suggestion.slice(at)}`;
      });
      return {
        severity: 'minor',
        category: 'bug',
        title: 'Loose equality (== / !=)',
        explanation: '`==` coerces types (`0 == ""`, `"1" == 1`), which hides bugs. Use `===` / `!==` unless the coercion is intentional.',
        suggestion,
      };
    },
  },
  {
    id: 'weak-crypto',
    cap: 2,
    check(line, ctx) {
      if (ctx.isTest || isCommentLine(line.text, ctx.lang)) return;
      if (/createHash\(\s*['"](md5|sha1)['"]\s*\)/i.test(line.text) || /hashlib\.(md5|sha1)\(/.test(line.text)) {
        return { severity: 'minor', category: 'security', title: 'Weak hash algorithm (MD5/SHA-1)', explanation: 'MD5 and SHA-1 are broken for security purposes. Use SHA-256+ for integrity and bcrypt/scrypt/argon2 for passwords.' };
      }
      if (/Math\.random\(\)/.test(line.text) && /(token|secret|password|nonce|session|otp|salt)/i.test(line.text)) {
        return { severity: 'major', category: 'security', title: 'Math.random() used for a security value', explanation: '`Math.random()` is predictable. Use `crypto.randomBytes` / `crypto.randomUUID()` for tokens, nonces and identifiers that must not be guessed.' };
      }
    },
  },
  {
    id: 'tls-off',
    cap: 2,
    check(line, ctx) {
      if (ctx.isTest) return;
      if (/rejectUnauthorized\s*:\s*false/.test(line.text) || /NODE_TLS_REJECT_UNAUTHORIZED['"\]]?\s*=\s*['"]?0/.test(line.text) || /verify\s*=\s*False/.test(line.text)) {
        return { severity: 'major', category: 'security', title: 'TLS certificate verification disabled', explanation: 'Turning off certificate checks makes every HTTPS call vulnerable to man-in-the-middle attacks. Trust the right CA instead of disabling verification.' };
      }
      if (/chmod\s+(-R\s+)?0?777\b|0o777\b/.test(line.text)) {
        return { severity: 'major', category: 'security', title: 'World-writable permissions (777)', explanation: 'Granting everyone read/write/execute access is almost never needed. Use the narrowest mode that works (e.g. 755 or 644).' };
      }
    },
  },
  {
    id: 'focused-test',
    cap: 3,
    check(line, ctx) {
      if (ctx.lang !== 'js') return;
      const m = /\b(it|test|describe)\.only\s*\(/.exec(line.text);
      if (m || /(^|\s)(fit|fdescribe)\s*\(/.test(line.text)) {
        return {
          severity: 'major',
          category: 'tests',
          title: 'Focused test (.only) left in',
          explanation: 'A focused test makes the runner skip every other test, so CI can go green while most of the suite is not running.',
          suggestion: m ? line.text.replace(/\.only\s*\(/, '(') : null,
        };
      }
    },
  },
  {
    id: 'lint-suppression',
    cap: 2,
    check(line, ctx) {
      if (/eslint-disable|@ts-ignore|@ts-nocheck|#\s*noqa|#\s*type:\s*ignore/.test(line.text) && ctx.lang !== 'text') {
        return { severity: 'nit', category: 'style', title: 'Lint or type check suppressed', explanation: 'Suppressions hide the problem rather than fix it. If it is really needed, narrow it to a single rule and add a short comment saying why.' };
      }
    },
  },
  {
    id: 'var',
    cap: 2,
    check(line, ctx) {
      if (ctx.lang === 'js' && /^\s*var\s+[\w$]+/.test(line.text) && !isCommentLine(line.text, 'js')) {
        return { severity: 'nit', category: 'style', title: 'Prefer let/const over var', explanation: '`var` is function-scoped and hoisted, which causes surprising bugs. Use `const` by default and `let` when you must reassign.', suggestion: line.text.replace(/\bvar\b/, 'let') };
      }
    },
  },
  {
    id: 'ts-any',
    cap: 2,
    check(line, ctx) {
      if (/\.(ts|tsx)$/.test(ctx.file.path) && (/:\s*any\b/.test(line.text) || /\bas any\b/.test(line.text)) && !isCommentLine(line.text, 'js')) {
        return { severity: 'nit', category: 'style', title: "TypeScript 'any' used", explanation: 'Using `any` switches off type checking for this value. Prefer a precise type, a generic, or `unknown` with narrowing.' };
      }
    },
  },
  {
    id: 'long-line',
    cap: 3,
    check(line, ctx) {
      if (line.text.length <= LONG_LINE) return;
      if (ctx.lang === 'text' || /https?:\/\//.test(line.text) || /\.json$/.test(ctx.file.path) || isGenerated(ctx.file.path)) return;
      return {
        severity: 'nit',
        category: 'style',
        title: `Very long line (${line.text.length} characters)`,
        explanation: `Lines over ${LONG_LINE} characters are hard to read in diffs and side-by-side views. Consider wrapping or extracting a variable.`,
      };
    },
  },
  {
    id: 'plain-http',
    cap: 2,
    check(line, ctx) {
      if (ctx.lang === 'text' || ctx.isTest || isCommentLine(line.text, ctx.lang)) return;
      const m = /["'`]http:\/\/(?!localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|example\.|www\.w3\.org|schemas\.)[\w.-]+/i.exec(line.text);
      if (m) {
        return { severity: 'nit', category: 'security', title: 'Plain http:// URL', explanation: 'Unencrypted HTTP can be read or modified in transit. Use https:// unless this is a local-only endpoint.' };
      }
    },
  },
  {
    id: 'localhost-url',
    cap: 2,
    check(line, ctx) {
      if (ctx.lang !== 'js' || ctx.isTest || isCommentLine(line.text, ctx.lang)) return;
      if (/["'`]https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(line.text) && !/proxy|target|listen|console\./.test(line.text)) {
        return { severity: 'nit', category: 'readability', title: 'Hard-coded localhost URL', explanation: 'Hard-coded hosts break in staging and production. Read the base URL from configuration or an environment variable.' };
      }
    },
  },
  {
    id: 'async-foreach',
    cap: 3,
    check(line, ctx) {
      if (ctx.lang === 'js' && /\.forEach\(\s*async\b/.test(line.text)) {
        return { severity: 'major', category: 'bug', title: 'async callback inside forEach', explanation: '`forEach` ignores the promises returned by an async callback, so errors are lost and the code after the loop runs before the work finishes. Use `for...of` with `await`, or `await Promise.all(items.map(...))`.' };
      }
    },
  },
  {
    id: 'missing-await',
    cap: 3,
    check(line, ctx, i, lines) {
      if (ctx.isTest || isCommentLine(line.text, ctx.lang)) return;
      const t = line.text.trim();
      if (ctx.lang === 'js') {
        const stmt = /^(fetch|axios(\.\w+)?|fs\.promises\.\w+|[\w$]+\.(save|insertOne|insertMany|updateOne|updateMany|deleteOne|deleteMany|query|sendMail|publish|sendMessage))\s*\(/.test(t);
        if (!stmt || /\.(then|catch|finally)\s*\(/.test(t)) return;
        const next = lines[i + 1]?.text.trim() ?? '';
        if (/^\.(then|catch|finally)\b/.test(next)) return;
        return {
          severity: 'major',
          category: 'bug',
          title: 'Promise result is not awaited',
          explanation: 'This call returns a promise but its result is neither awaited nor returned, so failures become unhandled rejections and later code may run before it completes. Add `await` (in an async function) or return/handle the promise.',
        };
      }
      if (ctx.lang === 'py' && /^asyncio\.sleep\(/.test(t)) {
        return { severity: 'major', category: 'bug', title: 'Coroutine is never awaited', explanation: '`asyncio.sleep(...)` only creates a coroutine; without `await` it does nothing. Use `await asyncio.sleep(...)`.', suggestion: line.text.replace('asyncio.sleep(', 'await asyncio.sleep(') };
      }
    },
  },
  {
    id: 'empty-catch',
    cap: 3,
    check(line, ctx, i, lines) {
      if (ctx.isTest) return;
      const t = line.text.trim();
      if (ctx.lang === 'js') {
        const oneLine = /\bcatch\s*(\([^)]*\))?\s*\{\s*\}/.test(t);
        const openLine = /\bcatch\s*(\([^)]*\))?\s*\{\s*$/.test(t);
        const next = lines[i + 1];
        const empty = oneLine || (openLine && next && next.newNo === line.newNo + 1 && /^\}/.test(next.text.trim()));
        if (empty) return { severity: 'major', category: 'bug', title: 'Empty catch block swallows errors', explanation: 'Silently ignoring an exception hides failures and makes debugging painful. Handle it, rethrow it, or at least log it with context. If ignoring is intentional, say why in a comment.' };
      }
      if (ctx.lang === 'py') {
        const inline = /^except\b.*:\s*pass$/.test(t);
        const header = /^except\b.*:\s*$/.test(t);
        const next = lines[i + 1];
        if (inline || (header && next && next.newNo === line.newNo + 1 && /^pass\b/.test(next.text.trim()))) {
          return { severity: 'major', category: 'bug', title: 'Exception silently ignored (except: pass)', explanation: 'Swallowing exceptions hides real failures. Catch the narrowest exception type and log or handle it.' };
        }
      }
    },
  },
];

// ---------------------------------------------------------------------------------------------
// block rules (functions, loops)
// ---------------------------------------------------------------------------------------------

const JS_FN_START = [
  /^\s*(export\s+)?(default\s+)?(async\s+)?function\b[^{]*\{\s*$/,
  /^\s*(export\s+)?(const|let)\s+[\w$]+\s*=\s*(async\s*)?(\([^)]*\)|[\w$]+)\s*=>\s*\{\s*$/,
  /^\s*(public\s+|private\s+|static\s+|async\s+)*(?!if\b|for\b|while\b|switch\b|catch\b|function\b)[\w$]+\s*\([^)]*\)\s*(:\s*[\w<>[\]| ]+)?\s*\{\s*$/,
];
const PY_FN_START = /^(\s*)(async\s+)?def\s+(\w+)/;

function fnNameJs(text) {
  return (/function\s+([\w$]+)/.exec(text) || /(?:const|let)\s+([\w$]+)/.exec(text) || /^\s*(?:public\s+|private\s+|static\s+|async\s+)*([\w$]+)\s*\(/.exec(text) || [])[1] ?? 'anonymous';
}

const braceDelta = (text) => {
  const code = stripTrailingComment(text);
  let d = 0;
  for (const ch of code) {
    if (ch === '{') d++;
    if (ch === '}') d--;
  }
  return d;
};

/** Contiguous runs of added lines inside one hunk (so line numbers are consecutive). */
function addedRuns(file) {
  const runs = [];
  for (const hunk of file.hunks) {
    let run = [];
    for (const l of hunk.lines) {
      if (l.type === 'add') run.push(l);
      else {
        if (run.length) runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
  }
  return runs;
}

/** Added + context lines per hunk (new side only), for function-length analysis. */
function newSideRuns(file) {
  return file.hunks.map((h) => h.lines.filter((l) => l.type !== 'del'));
}

function findNewFunctions(file, lang) {
  const found = [];
  for (const run of newSideRuns(file)) {
    for (let i = 0; i < run.length; i++) {
      const l = run[i];
      if (l.type !== 'add') continue;
      if (lang === 'js' && JS_FN_START.some((re) => re.test(l.text))) {
        let depth = 0;
        let j = i;
        for (; j < run.length; j++) {
          depth += braceDelta(run[j].text);
          if (depth <= 0) break;
        }
        const closed = j < run.length;
        const length = (closed ? j : run.length - 1) - i + 1;
        found.push({ line: l.newNo, name: fnNameJs(l.text), length, closed, added: run.slice(i, j + 1).filter((x) => x.type === 'add').length });
      } else if (lang === 'py') {
        const m = PY_FN_START.exec(l.text);
        if (!m) continue;
        const base = m[1].length;
        let j = i + 1;
        for (; j < run.length; j++) {
          const t = run[j].text;
          if (!t.trim()) continue;
          const indent = /^\s*/.exec(t)[0].length;
          if (indent <= base) break;
        }
        found.push({ line: l.newNo, name: m[3], length: j - i, closed: j < run.length, added: run.slice(i, j).filter((x) => x.type === 'add').length });
      }
    }
  }
  return found;
}

function blockFindings(file, lang, isTest) {
  const out = [];
  if (isTest) return out;

  const fns = findNewFunctions(file, lang);
  let longCount = 0;
  for (const fn of fns) {
    if (fn.length >= LONG_FUNCTION_LINES && longCount < 3) {
      longCount++;
      out.push({
        line: fn.line,
        severity: 'minor',
        category: 'readability',
        title: `Very long function: ${fn.name} (${fn.closed ? '' : 'at least '}${fn.length} lines)`,
        explanation: `Functions this long are hard to read, test and review. Look for sections that can be extracted into well-named helpers (aim for well under ${LONG_FUNCTION_LINES} lines).`,
        rule: 'long-function',
      });
    }
  }

  if (lang === 'js') {
    let loops = 0;
    for (const run of addedRuns(file)) {
      for (let i = 0; i < run.length && loops < 2; i++) {
        if (!/^\s*for\s*\(/.test(run[i].text) || /^\s*for\s+await/.test(run[i].text)) continue;
        let depth = 0;
        for (let j = i; j < run.length && j < i + 15; j++) {
          depth += braceDelta(run[j].text);
          if (j > i && /\bawait\b/.test(run[j].text)) {
            loops++;
            out.push({
              line: run[j].newNo,
              severity: 'minor',
              category: 'performance',
              title: 'Sequential await inside a loop',
              explanation: 'Each iteration waits for the previous one to finish. If the calls are independent, start them together with `await Promise.all(items.map(...))` (mind rate limits) to cut total latency.',
              rule: 'await-in-loop',
            });
            break;
          }
          if (depth <= 0 && j > i) break;
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// dependency changes
// ---------------------------------------------------------------------------------------------

const DEP_VALUE = /^(?:[~^<>=]*\d[\w.\-+*xX <>=|^~]*|\*|latest|next|git\+.*|https?:.*|github:.*|file:.*|workspace:.*)$/;
const NOT_DEPS = new Set(['node', 'npm', 'yarn', 'pnpm', 'version', 'vscode', 'engines']);

function dependencyFindings(file) {
  const out = [];
  const base = file.path.split('/').pop();
  if (base === 'package.json') {
    for (const hunk of file.hunks) {
      for (const l of hunk.lines) {
        if (l.type !== 'add') continue;
        const m = /^\s*"(@?[\w./-]+)"\s*:\s*"([^"]+)"\s*,?\s*$/.exec(l.text);
        if (!m || NOT_DEPS.has(m[1]) || !DEP_VALUE.test(m[2])) continue;
        const [, name, range] = m;
        const loose = range === '*' || range === 'latest' || /^(git\+|https?:|github:)/.test(range);
        out.push({
          line: l.newNo,
          severity: loose ? 'minor' : 'nit',
          category: 'security',
          title: loose ? `Unpinned dependency: ${name}@${range}` : `New dependency: ${name}@${range}`,
          explanation: loose
            ? `\`${range}\` can pull in a different (possibly malicious or breaking) release on every install. Pin a semver range and commit the lockfile.`
            : `Every dependency adds supply-chain risk, install size and maintenance. Confirm \`${name}\` is maintained, licence-compatible and not replaceable with the standard library or an existing dependency.`,
          rule: 'dependency',
        });
      }
    }
  } else if (/(^|\/)requirements[\w.-]*\.txt$/.test(file.path)) {
    for (const l of addedLines(file)) {
      const m = /^([A-Za-z0-9_.-]+)\s*(?:([=<>~!]=?)\s*([\w.*]+))?\s*$/.exec(l.text);
      if (!m) continue;
      out.push({
        line: l.newNo,
        severity: m[2] ? 'nit' : 'minor',
        category: 'security',
        title: m[2] ? `New dependency: ${m[1]}` : `Unpinned dependency: ${m[1]}`,
        explanation: m[2] ? 'Check that this package is maintained, licence-compatible and really needed.' : 'Without a version pin every install may resolve to a different release. Pin it (e.g. `==1.2.3`).',
        rule: 'dependency',
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// reviewer entry point
// ---------------------------------------------------------------------------------------------

export function heuristicReview({ pr, files }) {
  const raw = [];
  const suppressed = {};
  const sourceFiles = [];
  let testsTouched = false;
  let depFinding = false;

  for (const file of files) {
    if (file.binary || !file.hunks.length) continue;
    const lang = languageOf(file.path);
    const test = isTestFile(file.path);
    if (test) testsTouched = true;
    if (isGenerated(file.path) && !isLockfile(file.path)) continue;
    if (isLockfile(file.path)) continue;

    const ctx = { file, lang, isTest: test };
    const counts = {};
    const add = (ruleId, finding) => {
      counts[ruleId] = (counts[ruleId] ?? 0) + 1;
      const cap = RULES.find((r) => r.id === ruleId)?.cap ?? 3;
      if (counts[ruleId] > cap) {
        suppressed[ruleId] = (suppressed[ruleId] ?? 0) + 1;
        return;
      }
      raw.push({ file: file.path, ...finding, rule: ruleId });
    };

    for (const hunk of file.hunks) {
      const lines = hunk.lines.filter((l) => l.type !== 'del');
      lines.forEach((l, i) => {
        if (l.type !== 'add') return;
        for (const rule of RULES) {
          const f = rule.check(l, ctx, i, lines);
          if (f) add(rule.id, { line: l.newNo, ...f });
        }
      });
    }

    for (const f of blockFindings(file, lang, test)) {
      const { rule, ...rest } = f;
      add(rule, rest);
    }
    for (const f of dependencyFindings(file)) {
      depFinding = true;
      const { rule, ...rest } = f;
      add(rule, rest);
    }

    if (file.additions > LARGE_FILE_ADDITIONS && !isGenerated(file.path) && lang !== 'text') {
      const first = addedLines(file)[0];
      raw.push({
        file: file.path,
        line: first.newNo,
        severity: 'minor',
        category: 'readability',
        title: `Large change in one file (+${file.additions} lines)`,
        explanation: 'Very large diffs are hard to review thoroughly. Consider splitting this file or the PR into smaller, focused changes.',
        rule: 'large-file',
      });
    }

    if (!test && (lang === 'js' || lang === 'py')) {
      const fns = findNewFunctions(file, lang);
      if (fns.length) sourceFiles.push({ file, fns, additions: file.additions });
    }
  }

  // PR-level: new code without any test file in the change set
  if (sourceFiles.length && !testsTouched) {
    const biggest = sourceFiles.sort((a, b) => b.additions - a.additions)[0];
    const fn = biggest.fns[0];
    const total = sourceFiles.reduce((n, s) => n + s.fns.length, 0);
    raw.push({
      file: biggest.file.path,
      line: fn.line,
      severity: 'minor',
      category: 'tests',
      title: 'New code without tests',
      explanation: `This PR adds ${total} new function${total === 1 ? '' : 's'} (starting with \`${fn.name}\`) but touches no test files. Add tests for the new behaviour, especially the error paths.`,
      rule: 'no-tests',
    });
  }

  // PR-level: dependency manifest changed but the lockfile did not
  const manifest = files.find((f) => f.path.split('/').pop() === 'package.json' && f.additions > 0);
  if (manifest && depFinding && !files.some((f) => isLockfile(f.path))) {
    const first = raw.find((r) => r.rule === 'dependency' && r.file === manifest.path);
    if (first) {
      raw.push({
        file: manifest.path,
        line: first.line,
        severity: 'minor',
        category: 'readability',
        title: 'package.json changed but no lockfile update',
        explanation: 'Dependencies changed without a matching lockfile change, so installs are not reproducible. Run `npm install` and commit `package-lock.json`.',
        rule: 'lockfile',
      });
    }
  }

  const { findings } = validateFindings(raw, files, { source: 'heuristic', maxFindings: 80 });
  const verdict = verdictFromFindings(findings);
  const good = [];
  if (testsTouched) good.push('tests were added or updated alongside the code');
  if (!findings.some((f) => f.rule === 'secret')) good.push('no hard-coded secrets were detected in the added lines');
  const adds = files.reduce((n, f) => n + f.additions, 0);
  if (adds < 300) good.push(`the change is small and focused (+${adds} lines)`);

  let summary = composeSummary({
    files,
    findings,
    verdict,
  });
  if (good.length) summary += `\n\n**What looks good:** ${good.join('; ')}.`;
  const hidden = Object.values(suppressed).reduce((n, v) => n + v, 0);
  if (hidden) summary += `\n\n_${hidden} additional repeated finding${hidden === 1 ? '' : 's'} of the same kinds were left out to keep the review readable._`;
  summary += '\n\n_Demo-mode review: generated by pattern-matching heuristics, not by an AI model. Set `ANTHROPIC_API_KEY` for a deeper, context-aware review._';

  return { verdict: VERDICTS.includes(verdict) ? verdict : 'comment', summary, findings, suppressed: hidden };
}
