// Rule-based analysis for Bash / shell scripts.
import { Builder, pick, tick, listify, clip, plural, uniq } from './common.js';
import { MAX_SPAN } from './scan.js';

const COMMANDS = {
  ls: 'lists files', cd: 'changes the current directory', cp: 'copies files', mv: 'moves or renames files', rm: 'deletes files', mkdir: 'creates a directory', rmdir: 'removes an empty directory',
  cat: 'prints a file', echo: 'prints text', grep: 'searches text for a pattern', sed: 'edits text with a stream editor', awk: 'processes text column by column', sort: 'sorts lines', uniq: 'removes repeated lines',
  head: 'shows the first lines', tail: 'shows the last lines', wc: 'counts lines, words or bytes', cut: 'cuts columns out of text', xargs: 'builds commands from input', find: 'searches for files', tar: 'creates or extracts archives',
  curl: 'transfers data over HTTP', wget: 'downloads files', ssh: 'runs commands on a remote machine', scp: 'copies files over SSH', rsync: 'synchronises directories', chmod: 'changes file permissions', chown: 'changes file ownership',
  date: 'prints the date and time', sleep: 'waits', git: 'runs a git command', npm: 'runs an npm command', docker: 'runs a Docker command', kubectl: 'talks to Kubernetes', python: 'runs a Python script', python3: 'runs a Python script', node: 'runs a Node.js script',
  systemctl: 'controls system services', sudo: 'runs a command as administrator', apt: 'installs system packages', 'apt-get': 'installs system packages', pip: 'installs Python packages', export: 'sets an environment variable', source: 'runs another script in this shell',
  exit: 'ends the script', trap: 'runs cleanup when a signal arrives', read: 'reads input from the user', printf: 'prints formatted text', test: 'checks a condition', touch: 'creates an empty file', du: 'measures disk usage', df: 'shows free disk space', ps: 'lists processes', kill: 'stops a process', gzip: 'compresses a file', unzip: 'extracts a zip file', jq: 'queries JSON',
};

const blockStart = /^(if|for|while|until|case|select)\b/;

export function analyzeBash({ lines, level }) {
  const b = new Builder(level, lines.length);
  const N = lines.length;
  const F = { functions: [], classes: [], loops: 0, maxLoopDepth: 0, conditionals: 0, tries: 0, throws: 0, awaits: 0, activities: new Set(), glossaryExtra: new Set(), hasWork: true, selfCalls: 0, closures: [], sorts: 0, scansInLoop: false, growsCollection: false, pipelines: 0 };

  // strip comments (keeps quotes)
  const S = lines.map((l) => {
    let out = ''; let q = null;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { out += c; if (c === q && l[i - 1] !== '\\') q = null; continue; }
      if (c === '"' || c === "'") { q = c; out += c; continue; }
      if (c === '#' && (i === 0 || /\s/.test(l[i - 1])) && !(l[i - 1] === '$')) break;
      out += c;
    }
    return out.trimEnd();
  });
  const commentOf = (i) => (/^\s*#(?!!)\s*(.*)$/.exec(lines[i])?.[1] ?? '');
  const intentAbove = (i) => { const parts = []; for (let k = i - 1; k >= 0; k--) { if (!lines[k].trim()) break; const c = commentOf(k); if (c && /^\s*#/.test(lines[k]) && !/^#!/.test(lines[k])) parts.unshift(c); else break; } const c = parts.join(' ').trim(); return c.length > 3 ? ` The comment says: “${clip(c, 90)}”.` : ''; };

  // Per-line facts are computed once; the block walkers below then only do array lookups and never look further
  // than MAX_SPAN lines ahead, so thousands of unclosed `if`/`{` lines cannot make the analysis quadratic.
  const KIND = S.map((l) => {
    const x = l.trim();
    return { opens: /^if\b/.test(x) ? 'fi' : /^(for|while|until|select)\b/.test(x) ? 'done' : /^case\b/.test(x) ? 'esac' : null, closes: new Set(['fi', 'done', 'esac'].filter((w) => new RegExp(`(^|;\\s*)${w}\\b`).test(x))) };
  });
  const BRACE = S.map((l) => (l.match(/\{/g) ?? []).length - (l.match(/\}/g) ?? []).length);

  // block end by keyword matching
  const endOfBlock = (i) => {
    const open = KIND[i].opens;
    if (!open) return i;
    let depth = 0;
    const limit = Math.min(N - 1, i + MAX_SPAN);
    for (let k = i; k <= limit; k++) {
      if (KIND[k].opens === open) depth++;
      if (KIND[k].closes.has(open)) { depth--; if (depth === 0) return k; }
    }
    return limit;
  };
  const braceEnd = (i) => { let d = 0; const limit = Math.min(N - 1, i + MAX_SPAN); for (let k = i; k <= limit; k++) { d += BRACE[k]; if (d <= 0) return k; } return limit; };
  const heredocEnd = (i) => { const m = /<<-?\s*['"]?(\w+)['"]?/.exec(S[i]); if (!m) return i; for (let k = i + 1; k < N; k++) if (lines[k].trim() === m[1]) return k; return i; };

  const cmdName = (t) => {
    const s = t.replace(/^(\w+=\S*\s+)+/, '').replace(/^(sudo|time|nohup|exec)\s+/, '');
    return /^([\w./-]+)/.exec(s)?.[1]?.split('/').pop() ?? '';
  };

  function walk(from, to, ctx) {
    let i = from;
    while (i <= to) {
      const t = S[i].trim();
      if (!t && !(i === 0 && /^#!/.test(lines[0]))) { i++; continue; }
      const next = classify(i, to, ctx);
      i = next ?? i + 1;
    }
  }

  function classify(i, to, ctx) {
    const t = S[i].trim();
    const raw = lines[i].trim();
    let m;
    if (i === 0 && /^#!/.test(raw)) {
      const interp = raw.replace(/^#!\s*/, '').replace(/^\/usr\/bin\/env\s+/, '');
      b.step(i, i, 'Shebang', pick(level, { e: `The very first line tells the computer which helper program should read this file: ${tick(interp)}.`, b: `The shebang (#!) line names the program that runs this script: ${tick(interp)}. It lets you start the file directly with ./script.sh.`, i: `Shebang: ${tick(interp)}.`, x: `#! ${interp}.` }), 3);
      return i + 1;
    }
    if (/^set\s+-[a-zA-Z]+/.test(t) || /^set\s+-o\b/.test(t)) {
      const flags = t.replace(/^set\s+/, '');
      F.glossaryExtra.add('exit code');
      b.step(i, i, 'Safety flags', pick(level, { e: 'It switches on safety rules so the script stops when something goes wrong.', b: `${tick('set ' + flags)} changes shell behaviour: ${/e/.test(flags) ? '-e stops the script when a command fails; ' : ''}${/u/.test(flags) ? '-u treats unset variables as errors; ' : ''}${/pipefail/.test(flags) ? 'pipefail makes a pipeline fail if any part fails; ' : ''}${/x/.test(flags) ? '-x prints each command as it runs; ' : ''}`.replace(/; $/, '.'), i: `Strict mode: ${tick('set ' + flags)}.`, x: `set ${flags}.` }), 2);
      return i + 1;
    }
    // function definitions
    if ((m = /^(?:function\s+)?([\w-]+)\s*\(\)\s*\{?\s*$/.exec(t)) || (m = /^function\s+([\w-]+)\s*\{?\s*$/.exec(t))) {
      const e = braceEnd(S[i].includes('{') ? i : i + 1);
      F.functions.push({ name: m[1], params: [], line: i, end: e, isTop: true });
      const bodyText = S.slice(i + 1, e).join('\n');
      const uses = uniq([...bodyText.matchAll(/\$([1-9])/g)].map((x) => x[1]));
      b.step(i, e, `Function ${m[1]}`, pick(level, { e: `It teaches the script a new recipe called ${tick(m[1])}.${intentAbove(i)}`, b: `Defines a shell function named ${tick(m[1])}. Functions group commands under one name so you can run them several times. Inside, $1, $2 ... are the arguments passed in${uses.length ? ` (this one uses ${uses.map((u) => '$' + u).join(', ')})` : ''}.${intentAbove(i)}`, i: `Function ${tick(m[1])}()${uses.length ? ` taking ${uses.length} argument(s)` : ''}.${intentAbove(i)}`, x: `${m[1]}() { … } - ${plural(e - i + 1, 'line')}.${intentAbove(i)}` }), 1);
      walk(i + 1, e - 1, ctx);
      return e + 1;
    }
    // if
    if (/^if\b/.test(t)) {
      const e = endOfBlock(i);
      F.conditionals++;
      const cond = clip(raw.replace(/^if\s+/, '').replace(/;?\s*then\s*$/, '').replace(/;\s*then.*$/, ''), 70);
      const readable = condPhrase(cond);
      b.step(i, e, 'Condition', pick(level, { e: `It asks a question: ${readable || tick(cond)}. Only if the answer is yes does it do the next part.`, b: `Checks whether ${readable || tick(cond)}. The commands between then and fi run only when the test succeeds${/\belse\b/.test(S.slice(i, e + 1).join('\n')) ? '; the else part handles the other case' : ''}.`, i: `if ${tick(cond)}${readable ? ` (${readable})` : ''}.`, x: `if ${cond}.` }), 2);
      if (/\[\s[^\]]*\]/.test(cond) && !/\[\[/.test(cond)) b.bug('info', i, 'Single-bracket tests `[ ... ]` word-split unquoted variables and lack pattern matching. In Bash prefer `[[ ... ]]`.', `bracket${i}`);
      if (/\[\s*\$\w+\s*(=|-eq)/.test(cond) && !/"/.test(cond)) b.bug('warning', i, 'The variable in this test is not quoted. If it is empty or contains spaces the test breaks with "unary operator expected" or compares the wrong thing. Write "$var".', `unq${i}`);
      walk(i + 1, e - 1, ctx);
      return e + 1;
    }
    if (/^(else|elif)\b/.test(t)) { return i + 1; }
    // loops
    if (/^(for|while|until|select)\b/.test(t)) {
      const e = endOfBlock(i);
      const depth = ctx.depth + 1;
      F.loops++; F.maxLoopDepth = Math.max(F.maxLoopDepth, depth);
      let simple; let beginner;
      let f;
      if ((f = /^for\s+(\w+)\s+in\s+(.+?);?\s*(do)?$/.exec(raw))) {
        simple = `once for each item in ${tick(clip(f[2], 40))}`; beginner = `for each ${tick(f[1])} in ${tick(clip(f[2], 40))}`;
        if (/\$\(\s*ls\b/.test(f[2])) b.bug('warning', i, 'Looping over `$(ls ...)` breaks on file names containing spaces or newlines. Use a glob (for f in dir/*) or `find -print0 | while read -r -d ""`.', `lsloop${i}`);
        if (/\$\w+/.test(f[2]) && !/"/.test(f[2])) b.bug('info', i, 'The list is built from an unquoted expansion, so it is split on whitespace. Quote it or use an array.', `forunq${i}`);
      } else if ((f = /^(while|until)\s+(.+?);?\s*(do)?$/.exec(raw))) {
        simple = `${f[1] === 'until' ? 'until' : 'as long as'} ${tick(clip(f[2], 40))} ${f[1] === 'until' ? 'becomes true' : 'is true'}`; beginner = simple;
      } else { simple = 'until it is told to stop'; beginner = simple; }
      b.step(i, e, 'Loop', pick(level, { e: `Now it repeats a job ${simple}.`, b: `A loop that repeats the commands between do and done ${beginner}.`, i: `Loop ${beginner}.${depth > 1 ? ` Nested (depth ${depth}).` : ''}`, x: `${raw.replace(/;?\s*do$/, '')}${depth > 1 ? ` (depth ${depth})` : ''}.` }), 2);
      walk(i + 1, e - 1, { ...ctx, depth });
      return e + 1;
    }
    if (/^case\b/.test(t)) {
      const e = endOfBlock(i);
      const arms = S.slice(i, e + 1).filter((l) => /\)\s*$|\)\s+\S/.test(l) && /^\s*[^()]+\)/.test(l)).length;
      b.step(i, e, 'Case', pick(level, { e: 'It looks at one thing and picks the matching path, like choosing a door.', b: `case compares ${tick(clip(raw.replace(/^case\s+/, '').replace(/\s+in$/, ''), 30))} with ${plural(arms, 'pattern')} and runs the commands of the first match.`, i: `case with ${plural(arms, 'branch', 'branches')}.`, x: `case ${clip(raw.replace(/^case\s+/, ''), 30)} (${arms} arms).` }), 2);
      return e + 1;
    }
    // variable assignments
    if ((m = /^(?:export\s+|local\s+|readonly\s+|declare\s+(?:-\w+\s+)?)?([A-Za-z_]\w*)=(.*)$/.exec(t))) {
      const mr = /^(?:export\s+|local\s+|readonly\s+|declare\s+(?:-\w+\s+)?)?([A-Za-z_]\w*)=(.*)$/.exec(raw);
      const name = m[1]; const val = (mr?.[2] ?? m[2]).trim();
      const sub = /\$\((.*)\)|`(.*)`/.exec(val);
      const arg = /^\$([0-9@#*])$/.exec(val);
      const env = /^export\s/.test(t);
      b.step(i, i, 'Variable', pick(level, {
        e: sub ? `It runs a tiny command and keeps its answer in a box called ${tick(name)}.` : arg ? `It keeps the ${arg[1] === '1' ? 'first thing you typed after the script name' : 'script input'} in a box called ${tick(name)}.` : `It stores ${tick(clip(val, 30))} in a box called ${tick(name)}.`,
        b: sub ? `Runs ${tick(clip(sub[1] ?? sub[2], 40))} and stores its output in the variable ${tick(name)} (command substitution).` : arg ? `${tick(name)} holds ${arg[1] === '1' ? 'the first command-line argument' : 'a script argument'} ($${arg[1]}).` : `Sets the variable ${tick(name)} to ${tick(clip(val, 30))}${env ? ' and exports it so child programs can see it' : ''}.`,
        i: `${tick(name)}=${tick(clip(val, 36))}${env ? ' (exported)' : ''}.`, x: `${name}=${clip(val, 36)}${env ? ' [export]' : ''}.`,
      }), 3);
      if (sub) F.glossaryExtra.add('command substitution');
      return i + 1;
    }
    // standalone `exit`
    if ((m = /^exit\b\s*(\d*)/.exec(t))) {
      F.throws++;
      const code = m[1] || '0';
      b.step(i, i, 'Exit', pick(level, { e: code === '0' ? 'It finishes happily.' : 'It stops right here because something went wrong.', b: `exit ${code} ends the script with status ${code} (${code === '0' ? 'success' : 'failure'}). Other programs can read this status.`, i: `Exits with status ${code}.`, x: `exit ${code}.` }), 3);
      return i + 1;
    }
    // pipelines / commands
    const end = /<<-?\s*['"]?\w+['"]?/.test(t) ? heredocEnd(i) : i;
    const full = clip(raw, 70);
    if (/\b(curl|wget)\b.*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(t)) b.bug('warning', i, 'Piping curl/wget straight into a shell runs remote code without inspection. Download it, review it and verify a checksum first.', `curlsh${i}`);
    const segs = splitPipes(t);
    const names = segs.map(cmdName).filter(Boolean);
    if (names.length === 0) return end + 1;
    const first = names[0];
    if (segs.length > 1) {
      F.pipelines++; F.glossaryExtra.add('pipe (|)');
      b.step(i, end, 'Pipeline', pick(level, {
        e: `It chains tools like a conveyor belt: ${names.map((n) => tick(n)).join(' then ')}. Each one passes its result to the next.`,
        b: `A pipeline connects commands with | so the output of one becomes the input of the next: ${names.map((n) => `${tick(n)} (${COMMANDS[n] ?? 'runs a program'})`).slice(0, 4).join(' -> ')}.`,
        i: `Pipeline: ${names.map((n) => tick(n)).join(' | ')}.`, x: `${names.join(' | ')}.`,
      }), 2);
      if (/^cat\s+\S+\s*\|/.test(t) && !/\|\s*(sort|xargs|tee)/.test(t.slice(4))) b.bug('info', i, 'Useless use of cat: `cat file | cmd` can be `cmd < file` (or `cmd file`) and saves a process.', `cat${i}`);
    } else {
      const desc = COMMANDS[first];
      const risky = /^rm\b/.test(t.replace(/^sudo\s+/, '')) && /(-\w*r\w*f|-\w*f\w*r|-rf)/.test(t);
      b.step(i, end, first === 'echo' || first === 'printf' ? 'Prints output' : `Runs ${clip(first, 18)}`, pick(level, {
        e: first === 'echo' || first === 'printf' ? `It prints a message: ${tick(clip(t.replace(/^(echo|printf)\s+/, ''), 40))}.` : `It asks the computer to run ${tick(first)}${desc ? ` (${desc})` : ''}.`,
        b: `Runs ${tick(first)}${desc ? `, which ${desc}` : ''}: ${tick(full)}.`,
        i: first === 'echo' || first === 'printf' ? `Prints ${tick(clip(t.replace(/^(echo|printf)\s+/, ''), 45))}.` : `${tick(first)}${desc ? ` - ${desc}` : ''}: ${tick(clip(raw, 55))}.`, x: `${clip(raw, 70)}.`,
      }), first === 'echo' || first === 'printf' ? 5 : (['tar', 'rm', 'curl', 'cp', 'mv', 'cd', 'git', 'docker', 'rsync', 'ssh'].includes(first) ? 2 : 4));
      if (risky && /\$\w+|\$\{/.test(t) && !/"\$/.test(t)) b.bug('bug', i, 'rm -rf with an unquoted variable is dangerous: if the variable is empty or contains spaces it can delete the wrong files (famously `rm -rf $DIR/`). Quote it ("$DIR") and check it is set (${DIR:?}).', `rmrf${i}`);
      else if (first === 'rm' && /\$\w+/.test(t) && !/"\$/.test(t)) b.bug('warning', i, 'Unquoted variable in rm: file names with spaces will be split into several arguments and the wrong files may be removed. Use "$var".', `rm${i}`);
      if (first === 'cd' && !/\|\||&&|;|if\b/.test(t)) b.bug('warning', i, '`cd` is not checked: if it fails the script keeps running in the wrong directory (and later commands such as rm may hit the wrong files). Use `cd "$dir" || exit 1`.', `cd${i}`);
      if (first === 'tar' || first === 'cp' || first === 'mv') { if (/\$\w+/.test(t) && !/"[^"]*\$\w+[^"]*"/.test(t)) b.bug('info', i, `Unquoted variable(s) in ${first}: values with spaces will be split into separate arguments. Quote them ("$var").`, `unq${first}${i}`); }
    }
    return end + 1;
  }

  const splitPipes = (t) => { const parts = []; let q = null; let cur = ''; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { cur += c; if (c === q) q = null; continue; } if (c === '"' || c === "'") { q = c; cur += c; continue; } if (c === '|' && t[i + 1] !== '|' && t[i - 1] !== '|') { parts.push(cur.trim()); cur = ''; continue; } cur += c; } if (cur.trim()) parts.push(cur.trim()); return parts; };

  function condPhrase(c) {
    let m;
    if ((m = /\[\[?\s*-z\s+"?\$?\{?(\w+)\}?"?\s*\]?\]/.exec(c))) return `the variable ${tick(m[1])} is empty (not provided)`;
    if ((m = /\[\[?\s*-n\s+"?\$?\{?(\w+)\}?"?\s*\]?\]/.exec(c))) return `the variable ${tick(m[1])} is not empty`;
    if ((m = /\[\[?\s*-f\s+(\S+?)\s*\]?\]/.exec(c))) return `the file ${tick(m[1])} exists`;
    if ((m = /\[\[?\s*-d\s+(\S+?)\s*\]?\]/.exec(c))) return `the directory ${tick(m[1])} exists`;
    if ((m = /\[\[?\s*"?(\$\w+|\$\{\w+\})"?\s*(-eq|==|=)\s*(\S+?)\s*\]?\]/.exec(c))) return `${tick(m[1])} equals ${tick(m[3])}`;
    if ((m = /\[\[?\s*"?(\$\w+)"?\s*(-ne|!=)\s*(\S+?)\s*\]?\]/.exec(c))) return `${tick(m[1])} is not ${tick(m[3])}`;
    return '';
  }

  walk(0, N - 1, { depth: 0 });

  // global checks
  const whole = S.join('\n');
  if (!/^set\s+-[a-z]*e/m.test(whole) && N > 4 && lines.some((l) => /^\s*(rm|tar|cp|mv|curl|cd)\b/.test(l))) b.bug('info', null, 'The script does not use `set -euo pipefail`, so a failing command is silently ignored and the script carries on. Add it near the top.', 'strict');
  S.forEach((s, i) => {
    if (/`[^`]+`/.test(s)) b.bug('info', i, 'Backticks are the old form of command substitution and do not nest. Use $(...).', `backtick${i}`);
    if (/(password|secret|token|api[_-]?key)=["']?[^"'$\s]{4,}/i.test(lines[i])) b.bug('bug', i, 'A credential appears to be hard-coded in the script. Read it from the environment or a secret manager.', 'secret');
    if (/\|\s*tail\s+-n\s*\+\d+/.test(s) && /ls\s+-t/.test(s)) F.glossaryExtra.add('pipe (|)');
  });
  const usesArgs = /\$1\b/.test(whole);
  if (usesArgs && !/\$\{?1:\?|-z\s+"?\$1|\$#/.test(whole)) b.improve(null, 'Validate the arguments (check $# or use ${1:?usage}) and print a usage message when they are missing.', 'args');
  if (F.functions.length === 0 && N > 25) b.improve(null, 'Split long scripts into functions with a `main` entry point; it is easier to read and test.', 'funcs');
  if (/\bls\b.*\|\s*(tail|head|grep|xargs)/.test(whole)) b.improve(null, 'Parsing `ls` output is fragile. Use `find` with `-print0`, or globbing, to handle odd file names.', 'lsparse');
  if (/\brm\b/.test(whole) && !/--/.test(whole)) b.improve(null, 'Use `--` before file arguments (rm -f -- "$f") so names starting with - are not read as options.', 'dashdash');
  b.improve(null, 'Run the script through ShellCheck (shellcheck script.sh); it finds most quoting and portability mistakes automatically.', 'shellcheck');

  F.growsCollection = false;
  const complexity = F.loops
    ? { applicable: true, time: F.maxLoopDepth > 1 ? `O(n^${F.maxLoopDepth})` : 'O(n)', space: 'O(1)', explanation: `The loop runs once per item it iterates over (n = number of items or files), launching external commands each time, so wall-clock time is dominated by process start-up. Space is O(1) apart from what the commands themselves use.` }
    : { applicable: true, time: 'O(1)', space: 'O(1)', explanation: 'The script runs a fixed list of commands; the real cost is whatever those programs do with their input (for example tar scales with the size of the data).' };

  return { steps: b.finalSteps(), bugs: b.bugs, improvements: b.improvements, facts: F, complexity, narrative: bashNarrative(), skipIdioms: true };

  function bashNarrative() {
    const cmds = uniq(lines.map((l) => cmdName(l.trim().replace(/^#.*/, ''))).filter((c) => c && COMMANDS[c] && !['echo', 'exit', 'export', 'test'].includes(c)));
    const comment = lines.map((l) => /^#(?!!)\s*(.+)$/.exec(l.trim())?.[1]).find((c) => c && c.length > 8);
    const tarBackup = /\btar\b/.test(whole) && /\bdate\b/.test(whole);
    const prune = /tail\s+-n\s*\+\d+/.test(whole) && /\brm\b/.test(whole);
    let summary;
    if (tarBackup && prune) summary = 'A backup script: it archives a directory into a timestamped .tar.gz file and then deletes all but the newest few backups.';
    else if (tarBackup) summary = 'A backup script that archives a directory into a timestamped .tar.gz file.';
    else summary = `A Bash script (${plural(N, 'line')}) that ${cmds.length ? `runs ${listify(cmds, 4).replace(/`/g, '')}` : 'runs a short sequence of commands'}${F.loops ? ', loops over items' : ''}${F.conditionals ? ' and checks conditions' : ''}.`;
    const para = pick(level, {
      e: `This is a list of chores for the computer, written for the terminal. It does them one after another${F.conditionals ? ', and checks that it was given what it needs first' : ''}${tarBackup ? ': it packs a folder into one tidy bundle named with today\'s date' : ''}${prune ? ', and then tidies up by throwing away the oldest bundles' : ''}.`,
      b: `A shell script is a text file of terminal commands that run top to bottom. This one ${tarBackup ? 'takes a directory from the command line ($1), packs it into a compressed archive whose name includes the current date and time, and' : 'runs commands'}${prune ? ' then lists the existing backups newest-first, skips the 7 newest and removes the rest' : ''}${comment && !tarBackup ? ` (comment: “${clip(comment, 70)}”)` : ''}.`,
      i: tarBackup && prune ? `Validates $1, changes into it, archives it with tar -czf into a timestamped file, then keeps only the ${Number(/tail\s+-n\s*\+(\d+)/.exec(whole)?.[1] ?? 8) - 1} newest backups by deleting the rest (ls -t | tail -n +${/tail\s+-n\s*\+(\d+)/.exec(whole)?.[1] ?? 8}).` : `${summary.replace(/\.$/, '')}${usesArgs ? '; takes its input from positional arguments' : ''}${F.conditionals ? ' and validates it' : ''}.`,
      x: `${summary.replace(/\.$/, '')}. ${/^set\s+-[a-z]*e/m.test(whole) ? 'Strict mode enabled.' : 'No strict mode (set -euo pipefail), so errors are not fatal.'}${prune ? ' Retention via `ls -t | tail -n +8 | rm` is fragile with unusual file names.' : ''}`,
    });
    return { summary, whatItDoes: para };
  }
}
