// Rule-based analysis for Python (indentation-based blocks).
import { Builder, pick, tick, listify, paramNames, nameToPhrase, clip, plural, uniq, guess } from './common.js';
import { explainRegex } from './regex.js';

/** Blanks strings/comments, returns docstring text per line and the stripped lines. */
function strip(lines) {
  const out = [];
  const comments = [];
  const docs = new Map(); // line index -> docstring text (first line of the literal)
  let triple = null;
  let tripleStart = -1;
  let tripleText = '';
  lines.forEach((line, li) => {
    let res = '';
    let comment = '';
    let i = 0;
    while (i < line.length) {
      if (triple) {
        const end = line.indexOf(triple, i);
        if (end === -1) { tripleText += line.slice(i) + ' '; res += ' '.repeat(line.length - i); i = line.length; } else {
          tripleText += line.slice(i, end);
          res += ' '.repeat(end + 3 - i);
          i = end + 3;
          docs.set(tripleStart, tripleText.replace(/\s+/g, ' ').trim());
          triple = null;
        }
        continue;
      }
      const c = line[i];
      if (c === '#') { comment = line.slice(i + 1); res += ' '.repeat(line.length - i); break; }
      const t3 = line.slice(i, i + 3);
      if (t3 === '"""' || t3 === "'''") { triple = t3; tripleStart = li; tripleText = ''; res += '   '; i += 3; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < line.length && line[j] !== c) { if (line[j] === '\\') j++; j++; }
        res += c + ' '.repeat(Math.max(0, Math.min(j, line.length) - i - 1)) + (j < line.length ? c : '');
        i = j + 1;
        continue;
      }
      res += c; i++;
    }
    out.push(res);
    comments.push(comment.trim());
  });
  return { stripped: out, comments, docs };
}

const indentOf = (s) => s.length - s.trimStart().length;
const depthDelta = (s) => (s.match(/[([{]/g) ?? []).length - (s.match(/[)\]}]/g) ?? []).length;

export function analyzePython({ lines, level }) {
  const b = new Builder(level, lines.length);
  const { stripped: S, comments, docs } = strip(lines);
  const N = lines.length;
  const F = {
    functions: [], classes: [], imports: [], loops: 0, maxLoopDepth: 0, conditionals: 0, tries: 0, throws: 0, awaits: 0, returns: 0,
    activities: new Set(), selfCalls: 0, sorts: 0, scansInLoop: false, growsCollection: false, hooks: [], regexes: [], asyncFns: new Set(),
    fnNames: new Set(), hasWork: true, closures: [], glossaryExtra: new Set(), decorators: [],
  };
  const loopLines = new Set();

  // header may span lines (unbalanced brackets) - returns the last line of the header
  const headerEnd = (i) => { let d = depthDelta(S[i]); let j = i; while (d > 0 && j + 1 < N) { j++; d += depthDelta(S[j]); } return j; };
  // last line of the indented block that follows the header ending at h
  const blockEnd = (i) => {
    const h = headerEnd(i);
    const base = indentOf(S[i]);
    let last = h;
    for (let k = h + 1; k < N; k++) {
      if (!S[k].trim()) continue;
      if (indentOf(S[k]) > base) last = k; else break;
    }
    return last;
  };
  const stmtEnd = (i) => headerEnd(i);

  const docOf = (i) => { // docstring directly after the header
    const h = headerEnd(i);
    for (let k = h + 1; k < N; k++) { if (!lines[k].trim()) continue; return docs.get(k) ?? ''; }
    return '';
  };
  const commentAbove = (i) => {
    const parts = [];
    for (let k = i - 1; k >= 0; k--) { if (!S[k].trim() && comments[k]) { parts.unshift(comments[k]); continue; } break; }
    return parts.join(' ').trim();
  };
  const intent = (i) => { const c = docOf(i) || commentAbove(i); return c && c.length > 3 ? ` It is documented as: “${clip(c, 110).replace(/[.\s]+$/, '')}”.` : ''; };

  // pre-pass: function names
  S.forEach((s, i) => {
    const m = /^\s*(async\s+)?def\s+(\w+)/.exec(s);
    if (m) { F.fnNames.add(m[2]); if (m[1]) F.asyncFns.add(m[2]); }
  });

  const mkCtx = (o = {}) => ({ loopDepth: 0, fn: null, cls: null, vars: new Set(), params: [], ...o });

  function walk(from, to, ctx) {
    let i = from;
    while (i <= to) {
      if (!S[i].trim()) { i++; continue; }
      const next = classify(i, to, ctx);
      if (next != null) { i = next; continue; }
      const e = Math.max(stmtEnd(i), i);
      i = e + 1;
    }
  }
  const body = (i, e, ctx, extra) => { const h = headerEnd(i); if (e > h) walk(h + 1, e, mkCtx({ ...ctx, ...extra })); };

  function classify(i, to, ctx) {
    const t = S[i].trim();
    const tr = lines[i].trim();
    let m;

    // ---- decorators + def / class
    if (t.startsWith('@')) {
      const decos = [];
      let k = i;
      while (k <= to && S[k].trim().startsWith('@')) { decos.push(lines[k].trim()); k++; while (k <= to && !S[k].trim()) k++; }
      if (k <= to && /^\s*(async\s+)?(def|class)\b/.test(S[k])) return handleDef(i, k, decos, ctx);
      return k;
    }
    if (/^(async\s+)?def\s+\w+/.test(t) || /^class\s+\w+/.test(t)) return handleDef(i, i, [], ctx);

    // ---- imports
    if (/^(import|from)\s+[\w.]+/.test(t)) {
      let e = i;
      while (e + 1 <= to && /^(import|from)\s/.test(S[e + 1].trim())) e++;
      const names = lines.slice(i, e + 1).map((l) => (/^from\s+([\w.]+)/.exec(l.trim()) ?? /^import\s+([\w.]+)/.exec(l.trim()) ?? [])[1]).filter(Boolean);
      F.imports.push(...names);
      b.step(i, e, 'Imports', pick(level, {
        e: `First it borrows some tools other people built: ${listify(uniq(names), 3)}.`,
        b: `Imports ${listify(uniq(names), 4)}: ready-made code that this program uses.`,
        i: `Imports ${listify(uniq(names), 4)}.`,
        x: `Dependencies: ${listify(uniq(names), 5)}.`,
      }), 4);
      if (lines.slice(i, e + 1).some((l) => /import\s+\*/.test(l))) b.bug('info', i, 'Wildcard imports (`from x import *`) pollute the namespace and hide where names come from. Import only what you use.', 'wildcard');
      return e + 1;
    }

    // ---- entry point
    if (/^if\s+__name__\s*==\s*/.test(t)) {
      const e = blockEnd(i);
      b.step(i, e, 'Entry point', pick(level, { e: 'This part only runs when you start this file directly, like pressing the big start button.', b: 'The `if __name__ == "__main__"` guard runs the indented code only when the file is executed directly, not when it is imported by another file.', i: 'Script entry-point guard.', x: '__main__ guard (not run on import).' }), 2);
      body(i, e, ctx, {});
      return e + 1;
    }

    // ---- loops
    if ((m = /^(async\s+)?(for|while)\b\s*(.*):\s*$/.exec(t)) || (m = /^(async\s+)?(for|while)\b\s*(.*)$/.exec(t))) {
      const kind = m[2];
      const h = headerEnd(i);
      const e = blockEnd(i);
      const depth = ctx.loopDepth + 1;
      F.loops++; F.maxLoopDepth = Math.max(F.maxLoopDepth, depth);
      const head = lines.slice(i, h + 1).join(' ').trim().replace(/\s+/g, ' ').replace(/:$/, '');
      let simple; let beginner; let inter; let exp;
      let f;
      if ((f = /^(?:async\s+)?for\s+(.+?)\s+in\s+range\((.*)\)$/.exec(head))) {
        const args = f[2].split(',').map((x) => x.trim());
        const from = args.length > 1 ? args[0] : '0';
        const upto = args.length > 1 ? args[1] : args[0];
        simple = `counting from ${tick(from)} up to (but not including) ${tick(upto)}`;
        beginner = `a counter ${tick(f[1])} that runs from ${tick(from)} up to, but not including, ${tick(upto)}`;
        inter = `Counted loop: ${tick(f[1])} over range(${args.join(', ')}).`;
        exp = `for ${f[1]} in range(${args.join(', ')}).`;
      } else if ((f = /^(?:async\s+)?for\s+(.+?)\s+in\s+(.+)$/.exec(head))) {
        simple = `once for every item in ${tick(clip(f[2], 30))}`;
        beginner = `once for each ${tick(f[1])} in ${tick(clip(f[2], 30))}`;
        inter = `Iterates ${tick(f[1])} over ${tick(clip(f[2], 30))}.`;
        exp = `for ${f[1]} in ${clip(f[2], 30)}.`;
        if (/range\(len\(/.test(f[2])) b.improve(i, 'Prefer `for item in items` or `enumerate(items)` over `range(len(items))`; it is shorter and avoids index mistakes.', 'rangelen');
      } else {
        const cond = head.replace(/^while\s+/, '');
        simple = `as long as ${tick(clip(cond, 30))} stays true`;
        beginner = `for as long as ${tick(clip(cond, 30))} is true`;
        inter = `Loops while ${tick(clip(cond, 30))}.`;
        exp = `while ${clip(cond, 30)}.`;
      }
      b.step(i, e, kind === 'while' ? 'While loop' : 'Loop', pick(level, {
        e: `Now it repeats a job again and again: ${simple}${depth > 1 ? ' (inside another repeat, so the work multiplies)' : ''}.`,
        b: `Starts a loop that repeats the indented code ${beginner}.${depth > 1 ? ' It is nested inside another loop.' : ''}`,
        i: `${inter}${depth > 1 ? ` Nested, depth ${depth}.` : ''}`,
        x: `${exp}${depth > 1 ? ` (depth ${depth})` : ''}`,
      }), 2);
      for (let k = i + 1; k <= e; k++) loopLines.add(k);
      body(i, e, ctx, { loopDepth: depth });
      return e + 1;
    }

    // ---- conditionals
    if ((m = /^(if|elif|else)\b\s*(.*?):?\s*$/.exec(t)) && /:\s*$/.test(S[headerEnd(i)].trimEnd())) {
      const kind = m[1];
      const e = blockEnd(i);
      const cond = clip(lines.slice(i, headerEnd(i) + 1).join(' ').trim().replace(/^(if|elif)\s+/, '').replace(/:$/, '').replace(/\s+/g, ' '), 80);
      if (kind === 'if') {
        F.conditionals++;
        b.step(i, e, 'Condition', pick(level, {
          e: `It asks a yes-or-no question: ${tick(cond)}. If the answer is yes, it does the indented part.`,
          b: `Checks whether ${tick(cond)} is true. Only then does the indented block run.`,
          i: `Branches on ${tick(cond)}.`,
          x: `if ${cond}.`,
        }), 2);
      } else if (kind === 'elif') {
        b.step(i, e, 'Else if', pick(level, { e: `If that was not it, it tries another question: ${tick(cond)}.`, b: `Otherwise, checks another condition: ${tick(cond)}.`, i: `elif ${tick(cond)}.`, x: `elif ${cond}.` }), 4);
      } else {
        b.step(i, e, 'Else', pick(level, { e: 'If none of the earlier questions were "yes", it does this instead.', b: 'The fallback: runs when none of the conditions above were true.', i: 'Fallback branch.', x: 'else branch.' }), 4);
      }
      body(i, e, ctx, {});
      return e + 1;
    }

    // ---- try / except / finally / with
    if ((m = /^(try|except|finally)\b(.*):\s*$/.exec(t))) {
      const e = blockEnd(i);
      if (m[1] === 'try') {
        F.tries++;
        b.step(i, e, 'Error handling', pick(level, { e: 'It tries something that might go wrong, and has a plan ready if it does.', b: 'The try block runs risky code; if it raises an error, Python jumps to the matching except block instead of crashing.', i: 'try block guarding the risky section.', x: 'try: exceptions are handled by the except clauses below.' }), 2);
      } else if (m[1] === 'except') {
        const what = m[2].trim();
        const bare = !what;
        const empty = lines.slice(headerEnd(i) + 1, e + 1).filter((l) => l.trim()).every((l) => /^\s*(pass|\.\.\.)\s*$/.test(l));
        b.step(i, e, 'Except', pick(level, {
          e: `If something went wrong, this part runs${what ? ` (${tick(what)})` : ''}.`,
          b: `Runs when an error of the type ${bare ? 'anything' : tick(what.replace(/\s+as\s+\w+$/, ''))} happens in the try block.${empty ? ' The block does nothing, so the error is silently ignored.' : ''}`,
          i: `Handles ${bare ? 'every exception (bare except)' : tick(what)}${empty ? ' but swallows it' : ''}.`,
          x: `except${what ? ' ' + what : ''}${bare ? ': catches BaseException incl. KeyboardInterrupt' : ''}${empty ? ' -> pass (swallowed)' : ''}.`,
        }), 3);
        if (bare) b.bug('warning', i, 'A bare `except:` also catches KeyboardInterrupt and SystemExit and hides bugs. Catch specific exception types.', `bare${i}`);
        else if (/^Exception\b/.test(what)) b.bug('info', i, 'Catching `Exception` is broad; catch the specific errors you can recover from so real bugs are not hidden.', 'broadexc');
        if (empty) b.bug('warning', i, 'The except block is empty (pass), so errors vanish silently. Log them or re-raise.', `swallow${i}`);
      } else {
        b.step(i, e, 'Finally', pick(level, { e: 'This part always runs at the end, whatever happened.', b: 'The finally block runs whether or not an error happened, which makes it ideal for cleanup.', i: 'Cleanup block that always runs.', x: 'finally: runs on every exit path.' }), 3);
      }
      body(i, e, ctx, {});
      return e + 1;
    }
    if ((m = /^(async\s+)?with\s+(.+?)(?:\s+as\s+(\w+))?\s*:\s*$/.exec(t))) {
      const e = blockEnd(i);
      const what = lines[i].trim().replace(/^(async\s+)?with\s+/, '').replace(/:$/, '');
      b.step(i, e, 'With block', pick(level, { e: `It borrows ${tick(clip(what, 30))} and automatically gives it back when done.`, b: `The with statement opens ${tick(clip(what, 30))} and guarantees it is closed or released when the block ends, even if an error happens.`, i: `Context manager: ${tick(clip(what, 40))}.`, x: `with ${clip(what, 40)} (__enter__/__exit__).` }), 3);
      body(i, e, ctx, {});
      return e + 1;
    }

    // ---- return / yield / raise / assert
    if ((m = /^return\b\s*(.*)$/.exec(t))) {
      F.returns++;
      const val = clip((/^return\b\s*(.*)$/.exec(tr)?.[1] ?? '').trim() || 'None', 60);
      const isFn = /^(wrapper|inner|decorator|\w+)$/.test(val) && F.fnNames.has(val);
      if (isFn) { F.closures.push({ line: i }); F.glossaryExtra.add('closure'); }
      b.step(i, stmtEnd(i), 'Returns', pick(level, {
        e: isFn ? `It hands back the little helper function ${tick(val)} instead of a plain answer.` : `It finishes and hands back ${tick(val)}.`,
        b: isFn ? `Returns the inner function ${tick(val)} itself (without calling it), so the caller can use it later.` : `Ends the function and gives ${tick(val)} back to the caller.`,
        i: isFn ? `Returns the function ${tick(val)} (not its result).` : `Returns ${tick(val)}.`,
        x: isFn ? `return ${val} (function object, closure).` : `return ${val}.`,
      }), ctx.fn ? 3 : 4);
      return stmtEnd(i) + 1;
    }
    if ((m = /^yield\b/.exec(t)) || /^\w+\s*=\s*yield\b/.test(t)) {
      F.glossaryExtra.add('generator');
      b.step(i, i, 'Yields a value', pick(level, { e: 'It hands over one item and pauses, ready to continue later.', b: 'yield hands one value to the caller and pauses the function; it resumes right here on the next request.', i: 'Generator yield.', x: 'yield (generator suspension point).' }), 3);
      return i + 1;
    }
    if ((m = /^raise\b\s*(.*)$/.exec(t))) {
      F.throws++;
      const what = clip(/^raise\b\s*(.*)$/.exec(tr)[1] || 'the current error', 60);
      b.step(i, i, 'Raises an error', pick(level, { e: 'It shouts "stop, something is wrong!"', b: `Deliberately raises ${tick(what)} to signal a problem; the nearest matching except block handles it.`, i: `Raises ${tick(what)}.`, x: `raise ${what}.` }), 3);
      return i + 1;
    }
    if (/^assert\b/.test(t)) {
      b.step(i, stmtEnd(i), 'Assertion', pick(level, { e: 'It double-checks that something is true, and stops if it is not.', b: `assert checks that ${tick(clip(tr.replace(/^assert\s+/, ''), 40))} is true and raises AssertionError otherwise.`, i: `Asserts ${tick(clip(tr.replace(/^assert\s+/, ''), 40))}.`, x: 'assert (stripped under -O).' }), 4);
      return stmtEnd(i) + 1;
    }
    if (/\bawait\b/.test(t)) {
      F.awaits++;
      const call = /await\s+([\w.]+)\(/.exec(t)?.[1] ?? 'the operation';
      b.step(i, stmtEnd(i), 'Waits for a result', pick(level, { e: `It waits for ${tick(call)} to finish without freezing everything else.`, b: `await pauses this coroutine until ${tick(call)} finishes; other tasks can run meanwhile.`, i: `Awaits ${tick(call)}.`, x: `await ${call}(…) (yields to the event loop).` }), 3);
      return stmtEnd(i) + 1;
    }
    if (/^print\(/.test(t)) {
      F.activities.add('output');
      b.step(i, stmtEnd(i), 'Prints output', pick(level, { e: `It says something out loud: ${tick(clip(tr.replace(/^print\(|\)$/g, ''), 40))}.`, b: `Prints ${tick(clip(tr.replace(/^print\(|\)$/g, ''), 40))} to the screen.`, i: `Prints ${tick(clip(tr.replace(/^print\(|\)$/g, ''), 40))}.`, x: 'print(…).' }), 5);
      return stmtEnd(i) + 1;
    }
    if (/^\.\.\.$/.test(t)) {
      b.step(i, i, 'Placeholder', pick(level, { e: 'Three dots mean "something goes here later".', b: 'The `...` (Ellipsis) is a placeholder: the function has no body yet and does nothing when called.', i: 'Stub body (`...`).', x: 'Ellipsis stub: no-op body.' }), 3);
      return i + 1;
    }
    if (/^pass$/.test(t)) return i + 1;

    // ---- assignments and calls
    if ((m = /^([\w.,\s\[\]*]+?)\s*(?:[-+*/]?=)\s*(.+)$/.exec(t)) && !/==/.test(t.split('=')[0] + '=') && !/^(if|elif|while|return|for|with|assert)\b/.test(t)) {
      const name = lines[i].trim().split(/\s*[-+*/]?=\s*/)[0];
      const rhs = (/^[\w.,\s\[\]*]+?\s*[-+*/]?=\s*(.+)$/.exec(tr)?.[1] ?? '').trim();
      const e = stmtEnd(i);
      if (/^\w+$/.test(name)) ctx.vars.add(name);
      if (/\bre\.(compile|match|search|fullmatch|findall|sub)\(\s*r?(['"])(.*?)\2/.test(tr)) {
        const mm = /\bre\.\w+\(\s*r?(['"])(.*?)\1/.exec(tr);
        const info = explainRegex(mm[2], '');
        F.regexes.push({ line: i, source: mm[2], flags: '', info });
        b.step(i, e, 'Regular expression', pick(level, { e: `It builds a pattern-matching tool. This one ${info.summary}.`, b: `Uses a regular expression that ${info.summary}.`, i: `Regex ${info.summary}.`, x: `re: /${clip(mm[2], 50)}/ ${info.summary}.` }), 2);
        info.bugs.forEach((bg, k) => b.bug(bg.severity, i, bg.text, `rx${i}-${k}`));
        return e + 1;
      }
      if (/^\[[^\]]*\bfor\b.*\bin\b/.test(rhs) || /^\{[^}]*\bfor\b.*\bin\b/.test(rhs) || /^\(.*\bfor\b.*\bin\b.*\)$/.test(rhs)) {
        F.loops++; F.maxLoopDepth = Math.max(F.maxLoopDepth, ctx.loopDepth + 1 + ((rhs.match(/\bfor\b/g) ?? []).length - 1)); F.growsCollection = true;
        b.step(i, e, 'Comprehension', pick(level, { e: `It builds ${tick(name)} in one go by going through a list and picking or changing things.`, b: `A comprehension: builds ${tick(name)} by looping inside the brackets (optionally with a filter) instead of using a separate for loop.`, i: `Comprehension builds ${tick(name)}.`, x: `${name} = comprehension${(rhs.match(/\bfor\b/g) ?? []).length > 1 ? ' (nested)' : ''}.` }), 3);
        return e + 1;
      }
      if (/\bopen\(/.test(rhs) && !/^\s*with\b/.test(t)) {
        F.activities.add('file');
        b.step(i, e, 'Opens a file', pick(level, { e: `It opens a file and keeps it in ${tick(name)}.`, b: `Opens a file and stores the handle in ${tick(name)}. Remember to close it (or use a with block).`, i: `${tick(name)} = open(…).`, x: `${name} = open(…) (no context manager).` }), 3);
        b.bug('info', i, '`open()` without a `with` block can leak the file handle if an error happens before close(). Use `with open(...) as f:`.', 'open');
        return e + 1;
      }
      const callName = /^(?:await\s+)?([\w.]+)\(/.exec(rhs)?.[1];
      if (callName && F.fnNames.has(callName)) {
        if (callName === ctx.fn) F.selfCalls++;
        b.step(i, e, `Calls ${callName}`, pick(level, { e: `It uses the ${tick(callName)} recipe from above and keeps the result in ${tick(name)}.`, b: `Calls the function ${tick(callName)} (defined in this code) and stores the result in ${tick(name)}.`, i: `${tick(name)} = ${tick(callName + '(…)')}.`, x: `${name} = ${callName}(…).` }), 3);
        return e + 1;
      }
      if (/\b(requests|httpx|urllib|aiohttp)\./.test(rhs)) {
        F.activities.add('network');
        b.step(i, e, 'Network request', pick(level, { e: 'It asks a website for information and waits for the reply.', b: `Makes an HTTP request (${tick(clip(callName ?? rhs, 30))}) and stores the response in ${tick(name)}.`, i: `HTTP call ${tick(clip(callName ?? rhs, 30))} -> ${tick(name)}.`, x: `${callName}(…) - blocking network I/O.` }), 2);
        return e + 1;
      }
      if (/^(\[\s*\]|\{\s*\}|set\(\)|list\(\)|dict\(\)|defaultdict\(|deque\(|\[|\{)/.test(rhs)) F.growsCollection = F.growsCollection || /\[\s*\]|\{\s*\}|set\(\)|list\(\)|dict\(\)|defaultdict|deque/.test(rhs);
      if (/^(\w+)$/.test(name) && /[+]=/.test(t)) {
        b.step(i, e, `Updates ${name}`, pick(level, { e: `It adds to ${tick(name)}.`, b: `Updates ${tick(name)} by adding ${tick(clip(rhs, 30))} to it.`, i: `${tick(name)} += ${tick(clip(rhs, 30))}.`, x: `${name} += ${clip(rhs, 30)}.` }), 5);
        return e + 1;
      }
      b.step(i, e, `Sets ${clip(name, 18)}`, pick(level, { e: `It stores ${tick(clip(rhs, 40))} in a box called ${tick(clip(name, 20))}.`, b: `Gives the variable ${tick(clip(name, 20))} the value ${tick(clip(rhs, 40))}.`, i: `${tick(clip(name, 20))} = ${tick(clip(rhs, 40))}.`, x: `${clip(name, 20)} = ${clip(rhs, 40)}.` }), 5);
      return e + 1;
    }
    if ((m = /^([\w.]+)\(/.exec(t))) {
      const name = m[1];
      const base = name.split('.').pop();
      const e = stmtEnd(i);
      if (/\.(append|add|extend|update|insert|setdefault)\($/.test(name + '(')) F.growsCollection = true;
      if (name === ctx.fn) F.selfCalls++;
      if (base === 'sleep') F.activities.add('timer');
      const local = F.fnNames.has(name);
      b.step(i, e, `Calls ${clip(name, 22)}`, pick(level, {
        e: base === 'sleep' ? 'It takes a little nap before continuing.' : `It asks ${tick(name)} to do a small job.`,
        b: base === 'sleep' ? `${tick(name + '()')} pauses the program for the given number of seconds.` : `Calls ${tick(name)}${local ? ', a function defined in this code' : ''}.`,
        i: base === 'sleep' ? `Sleeps (${tick(clip(tr.replace(/^[\w.]+\(|\)$/g, ''), 20))} s).` : `Calls ${tick(name + '(…)')}${local ? ' (defined above)' : ''}.`,
        x: `${name}(…)${local ? ' [local]' : ''}.`,
      }), local || base === 'sleep' ? 3 : 5);
      return e + 1;
    }
    return null;
  }

  function handleDef(start, defLine, decos, ctx) {
    const t = S[defLine].trim();
    const h = headerEnd(defLine);
    const e = blockEnd(defLine);
    const header = lines.slice(defLine, h + 1).join(' ').trim().replace(/\s+/g, ' ');
    let m;
    if ((m = /^class\s+(\w+)\s*(?:\(([^)]*)\))?\s*:/.exec(header))) {
      const name = m[1];
      F.classes.push(name);
      const parent = m[2]?.trim();
      b.step(start, e, `Class ${name}`, pick(level, {
        e: `This is a blueprint called ${tick(name)}, like a cookie cutter for making many similar things.${intent(defLine)}`,
        b: `Defines a class named ${tick(name)}${parent ? ` that builds on ${tick(parent)}` : ''}. A class bundles data and behaviour so you can create many objects from it.${intent(defLine)}`,
        i: `Class ${tick(name)}${parent ? ` (${tick(parent)})` : ''}, ${plural(e - start + 1, 'line')}.${intent(defLine)}`,
        x: `class ${name}${parent ? `(${parent})` : ''}.${intent(defLine)}`,
      }), 1);
      body(defLine, e, ctx, { cls: name, fn: null, vars: new Set() });
      return e + 1;
    }
    m = /^(async\s+)?def\s+(\w+)\s*\((.*)\)\s*(?:->\s*([^:]+))?\s*:/.exec(header);
    if (!m) return e + 1;
    const isAsync = Boolean(m[1]);
    const name = m[2];
    const rawParams = m[3];
    const params = paramNames(rawParams).filter((p) => p !== 'self' && p !== 'cls');
    const ret = m[4]?.trim();
    const bodyText = S.slice(h + 1, e + 1).join('\n');
    const selfCalls = (bodyText.match(new RegExp(`(?<![\\w.])${name}\\s*\\(`, 'g')) ?? []).length;
    if (selfCalls) { F.selfCalls = Math.max(F.selfCalls, selfCalls); F.glossaryExtra.add('recursion'); }
    const hasInnerDef = /^\s+(async\s+)?def\s+\w+/m.test(bodyText);
    const returnsInner = hasInnerDef && /^\s*return\s+\w+\s*$/m.test(bodyText);
    const decoNames = decos.map((d) => d.replace(/^@/, ''));
    if (decos.length) { F.decorators.push(...decoNames); F.glossaryExtra.add('decorator'); }
    if (isAsync) F.glossaryExtra.add('async / await');
    const isMethod = Boolean(ctx.cls);
    const defaults = [...rawParams.matchAll(/(\w+)\s*(?::[^=,]+)?=\s*([^,]+)/g)].map((d) => `${d[1]}=${d[2].trim()}`);
    F.functions.push({ name, params, line: defLine, end: e, async: isAsync, method: isMethod, isTop: !ctx.fn && !ctx.cls });
    const phrase = nameToPhrase(name);
    const kind = isMethod ? 'Method' : returnsInner ? (hasInnerDef && /def\s+\w+[\s\S]*def\s+\w+/.test(bodyText) ? 'Decorator factory' : 'Decorator') : 'Function';
    const sig = `${name}(${params.join(', ')})`;
    const decoNote = decos.length ? ` Decorated with ${listify(decoNames, 3)}.` : '';
    b.step(start, e, name === 'decorator' || name === 'wrapper' ? (name === 'decorator' ? 'Decorator' : 'Wrapper function') : `${kind} ${name}`, pick(level, {
      e: `This is a recipe called ${tick(name)}. ${params.length ? `To follow it you hand over ${listify(params, 4)}.` : 'It needs nothing handed over.'}${returnsInner ? ' When it is done it hands back another helper function.' : ''}${intent(defLine)}${decoNote}`,
      b: `Defines ${isMethod ? 'a method' : 'a function'} ${tick(name)} that takes ${params.length ? `${plural(params.length, 'input')} (${listify(params, 5)})` : 'no inputs'}${defaults.length ? `; ${listify(defaults, 3)} ${defaults.length === 1 ? 'is' : 'are'} optional with default values` : ''}.${returnsInner ? ' It builds and returns an inner function, which is how decorators work.' : ''}${phrase ? ` Going by the name, ${guess(phrase)}.` : ''}${intent(defLine)}${decoNote}`,
      i: `${kind} ${tick(sig)}${isAsync ? ' (async)' : ''}${defaults.length ? `, defaults: ${defaults.join(', ')}` : ''}${returnsInner ? '; returns an inner function' : ''}${selfCalls ? '; recursive' : ''}.${intent(defLine)}${decoNote}`,
      x: `${tick(sig)}${isAsync ? ' async' : ''}${ret ? ` -> ${ret}` : ''}${returnsInner ? '; higher-order, returns a closure' : ''}${selfCalls ? `; ${plural(selfCalls, 'recursive call')}` : ''}.${decoNote}${intent(defLine)}`,
    }), 1);
    // mutable defaults
    if (/=\s*(\[\s*\]|\{\s*\}|set\(\)|list\(\)|dict\(\))/.test(rawParams)) b.bug('bug', defLine, 'Mutable default argument: the same list/dict is created once and shared by every call, so changes leak between calls. Use `None` and create the object inside the function.', `mutdef${defLine}`);
    if (!ctx.fn && !docs.has(defLine + 1) && !isMethod && e - defLine > 3 && !/^_/.test(name)) b.improve(defLine, `Add a docstring to ${tick(name)} describing its parameters and return value.`, `doc${name}`);
    if (!ctx.fn && !/->|:\s*(int|str|float|bool|list|dict)/.test(header) && !isMethod && params.length) b.improve(defLine, `Add type hints to ${tick(name)} (for example \`def f(x: int) -> int:\`) so editors and mypy can catch mistakes.`, `hints${name}`);
    body(defLine, e, ctx, { fn: name, params, vars: new Set(), loopDepth: 0, cls: ctx.cls });
    return e + 1;
  }

  walk(0, N - 1, mkCtx());

  // ---------------------------------------------------------------- bug / improvement scan
  const whole = S.join('\n');
  const listVars = new Set([...whole.matchAll(/^\s*(\w+)\s*=\s*(\[|list\()/gm)].map((m) => m[1]));
  const inAsync = (i) => F.functions.some((f) => f.async && i >= f.line && i <= f.end);
  S.forEach((s, i) => {
    const t = s.trim();
    if (!t) return;
    if (/(password|passwd|secret|api[_-]?key|token)\s*=\s*["'][^"']{4,}["']/i.test(lines[i]) && !/environ|getenv/.test(lines[i])) b.bug('bug', i, 'A credential appears to be hard-coded in the source. Move it to an environment variable or secret store and rotate it.', 'secret');
    if (/\b(TODO|FIXME|HACK)\b/.test(comments[i])) b.bug('info', i, `Leftover marker in a comment (“${clip(comments[i], 50)}”).`, `todo${i}`);
    if (/[!=]=\s*None\b/.test(t)) b.bug('info', i, 'Compare with None using `is None` / `is not None`, not == / !=.', `none${i}`);
    if (/\bis\s+(not\s+)?(\d|["'])/.test(t) || /\bis\s+(not\s+)?\w+\s*$/.test('') ) b.bug('bug', i, '`is` compares identity, not value. Comparing with a number or string literal is unreliable. Use ==.', `is${i}`);
    if (/\b(eval|exec)\s*\(/.test(t)) b.bug('bug', i, 'eval/exec run arbitrary code from a string, a serious security risk. Use ast.literal_eval or a proper parser.', 'eval');
    if (/\bpickle\.loads?\(/.test(t)) b.bug('warning', i, 'Unpickling untrusted data can execute arbitrary code. Only unpickle data you trust.', 'pickle');
    if (/\bos\.system\(|shell\s*=\s*True/.test(t)) b.bug('warning', i, 'Running shell commands from strings is vulnerable to command injection. Pass an argument list to subprocess.run without shell=True.', `shell${i}`);
    if (/\bexcept\b/.test(t) && /\bexcept\b[^:]*:\s*pass\b/.test(t)) b.bug('warning', i, 'Exception swallowed with `pass`; failures become invisible.', `passexc${i}`);
    if (/\.(index|count)\(/.test(t) && loopLines.has(i)) F.scansInLoop = true;
    const inm = /\bin\s+(\w+)\s*(:|\)|$)/.exec(t);
    if (inm && loopLines.has(i) && listVars.has(inm[1]) && /\b(if|and|or|not)\b/.test(t)) F.scansInLoop = true;
    if (/\bsorted\(|\.sort\(/.test(t)) F.sorts++;
    if (inAsync(i)) {
      const nm = /^(?:\w+\s*=\s*)?([\w.]+)\(/.exec(t)?.[1];
      const base = nm?.split('.').pop();
      if (nm && (F.asyncFns.has(base) || /^asyncio\.(sleep|gather|wait|wait_for)$/.test(nm)) && !/\bawait\b|create_task|ensure_future/.test(t)) b.bug('warning', i, `Missing await: ${tick(nm + '()')} is a coroutine, so without await it never actually runs (Python just warns "coroutine was never awaited").`, `await${i}`);
    }
    if (/\+=\s*["'f]/.test(lines[i]) && loopLines.has(i)) b.improve(i, 'Building a string with += inside a loop is slow for large inputs; collect the pieces in a list and use "".join(parts).', 'strconcat');
    if (/\.append\(/.test(t) && loopLines.has(i) && /^\s*(for|if)\b/.test(S[i - 1] ?? '') ) b.improve(i, 'A loop that only appends to a list can often be a list comprehension, which is shorter and faster.', 'listcomp');
    if (/^\s*global\s/.test(s)) b.bug('info', i, '`global` makes functions depend on hidden shared state, which is hard to test. Pass values in and return results instead.', `global${i}`);
  });
  if (F.functions.length && !/\b(def test_|unittest|pytest|assert )/.test(whole)) b.improve(null, 'Add unit tests (pytest) covering the normal path and the edge cases (empty input, None, very large values).', 'tests');
  if (F.maxLoopDepth >= 3) b.improve(null, 'Deeply nested loops are slow and hard to read. Extract helpers or use dictionaries/sets for lookups.', 'nest');
  if (F.scansInLoop) b.improve(null, 'Searching a list inside a loop is quadratic. Convert it to a set or dict once and look values up in O(1).', 'lookup');

  return { steps: b.finalSteps(), bugs: b.bugs, improvements: b.improvements, facts: F };
}
