// Rule-based analysis for brace languages: JavaScript, TypeScript, Java, C#, Go, Rust, C, C++.
import { Builder, pick, tick, listify, paramNames, nameToPhrase, clip, plural, uniq, guess } from './common.js';
import { strip, net, lead, endOf, metricsOf } from './scan.js';
import { explainRegex } from './regex.js';

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'do', 'try', 'finally', 'new', 'throw', 'await', 'case', 'default', 'using', 'lock', 'foreach', 'sizeof', 'typeof', 'synchronized', 'select', 'func', 'fn', 'match', 'loop', 'unsafe', 'in', 'is', 'as', 'not', 'and', 'or', 'delete']);
const ARRAY_LOOPS = /\.(forEach|map|filter|reduce|flatMap|some|every|find|findIndex|sort|Select|Where|ForEach|stream\(\)\.\w+)\(/;
const SCAN_CALLS = /\.(includes|indexOf|find|findIndex|some|filter|contains|Contains|lastIndexOf)\(/;

const hasFn = (s) => /\bfunction\b|=>/.test(s);

/** @param {{code: string, lines: string[], language: string, level: string}} input */
export function analyzeClike({ lines, language, level }) {
  const b = new Builder(level, lines.length);
  const { stripped: S, comments, regexes } = strip(lines, language);
  const N = lines.length;
  const T = S.map((s) => s.trim().replace(/^[)}\]]+\s*/, '').replace(/;+$/, ''));
  const TR = lines.map((s) => s.trim().replace(/^[)}\]]+\s*/, '').replace(/;+$/, ''));
  const jsLike = language === 'javascript' || language === 'typescript';
  const F = {
    functions: [], classes: [], imports: [], loops: 0, maxLoopDepth: 0, conditionals: 0, tries: 0, throws: 0, awaits: 0, returns: 0,
    activities: new Set(), selfCalls: 0, sorts: 0, scansInLoop: false, growsCollection: false, hooks: [], regexes: [], asyncFns: new Set(),
    fnNames: new Set(), types: [], hasWork: true, exports: 0, listeners: [], timers: 0, closures: [], glossaryExtra: new Set(),
  };

  const commentAbove = (i) => {
    const parts = [];
    for (let k = i - 1; k >= 0; k--) {
      if (!S[k].trim() && comments[k]) { parts.unshift(comments[k].replace(/^[*\s/]+/, '')); continue; }
      break;
    }
    const joined = parts.join(' ').trim();
    return joined && joined.length > 3 ? clip(joined, 110) : '';
  };
  const intentNote = (i) => { const c = commentAbove(i); return c ? ` The comment above says: “${c}”.` : ''; };

  const HEADER_MAX = 600;
  // Pre-pass: names of functions declared anywhere (so calls can be linked to their definitions).
  S.forEach((s, i) => {
    const t = T[i];
    let m;
    if ((m = /^(?:export\s+)?(?:default\s+)?(async\s+)?function\s*\*?\s*([\w$]+)/.exec(t))) { F.fnNames.add(m[2]); if (m[1]) F.asyncFns.add(m[2]); }
    else if ((m = /^(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?=\s*(async\s+)?(?:function\b|\([^)]*\)\s*(?::\s*[\w<>\[\]|. ]+)?\s*=>|[\w$]+\s*=>)/.exec(t))) { F.fnNames.add(m[1]); if (m[2]) F.asyncFns.add(m[1]); }
    else if (language === 'go' && (m = /^func\s*(?:\([^)]*\)\s*)?(\w+)/.exec(t))) F.fnNames.add(m[1]);
    else if (language === 'rust' && (m = /^(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/.exec(t))) F.fnNames.add(m[1]);
    else if (language === 'csharp' && t.length <= HEADER_MAX && (m = /\basync\b[^(]{0,200}?\b(\w+)\s*\(/.exec(t))) F.asyncFns.add(m[1]);
  });

  const loopLines = new Set();
  const makeCtx = (over = {}) => ({ loopDepth: 0, fn: null, cls: null, vars: new Set(), params: [], ...over });

  // ---------------------------------------------------------------- walking
  function walk(from, to, ctx) {
    let i = from;
    while (i <= to) {
      if (!S[i].trim()) { i++; continue; }
      const next = classify(i, to, ctx);
      if (next != null) { i = next; continue; }
      // unrecognised: skip the whole statement, but look inside blocks (callbacks, objects)
      const e = endOf(S, i);
      if (e > i) walk(i + 1, Math.min(e - 1, to), ctx);
      i = Math.max(e, i) + 1;
    }
  }

  const bodyOf = (i, e, ctx, extra) => { if (e > i) walk(i + 1, e - 1, makeCtx({ ...ctx, ...extra })); };
  const nextAfter = (e) => (lead(S[e]) > 0 && net(S[e]) + lead(S[e]) > 0 ? e : e + 1);

  function classify(i, to, ctx) {
    const t = T[i];
    const tr = TR[i];
    const raw = lines[i];
    let m;

    // ---- package declaration
    if ((m = /^package\s+([\w.]+)/.exec(tr))) {
      b.step(i, i, 'Package', pick(level, { e: `This file belongs to the group called ${tick(m[1])}.`, b: `Declares that this file is part of the package ${tick(m[1])}${m[1] === 'main' ? ', the special package that Go turns into a runnable program' : ''}.`, i: `Package ${tick(m[1])}${m[1] === 'main' ? ' (executable)' : ''}.`, x: `package ${m[1]}${m[1] === 'main' ? ' (entry point: func main)' : ''}.` }), 5);
      return i + 1;
    }
    // ---- imports / using
    if (/^(import\s|#include|using\s+[\w.]+\s*;|package\s|use\s+[\w:{}, *]+;|const\s+\{?[\w$,\s]+\}?\s*=\s*require\()/.test(t) || /^(export\s+)?(\*|\{[^}]*\})\s+from\s/.test(t)) {
      let e = i;
      while (e + 1 <= to && /^(import\s|#include|using\s+[\w.]+\s*;|package\s|use\s|const\s+\{?[\w$,\s]+\}?\s*=\s*require\()/.test(T[e + 1]) ) e++;
      if (/^import\s*\($/.test(t)) e = endOf(S, i);
      const text = raw.trim();
      F.imports.push(...lines.slice(i, e + 1).map((l) => l.trim()));
      const names = lines.slice(i, e + 1).flatMap((l) => (/import\s+(.+?)\s+from\s+['"]([^'"]+)['"]/.exec(l) ? [/from\s+['"]([^'"]+)/.exec(l)[1]] : [(/["<]([\w./+-]+)[">]/.exec(l) ?? [])[1] ?? (/(?:import|using|use|package)\s+([\w.:]+)/.exec(l) ?? [])[1]].filter(Boolean)));
      b.step(i, e, 'Imports', pick(level, {
        e: `First it borrows some tools that other people already built${names.length ? `: ${listify(uniq(names), 3)}` : ''}.`,
        b: `Brings in ${e > i ? 'libraries' : 'a library'} that this code depends on${names.length ? ` (${listify(uniq(names), 4)})` : ''}, so their ready-made features can be used below.`,
        i: `Imports ${names.length ? listify(uniq(names), 4) : 'dependencies'}.`,
        x: `Dependencies: ${names.length ? listify(uniq(names), 5) : clip(text, 60)}.`,
      }), 4);
      return e + 1;
    }

    // ---- classes, interfaces, structs, enums
    if ((m = /^(?:export\s+)?(?:default\s+)?(?:(?:public|private|protected|internal|abstract|final|static|sealed|partial|pub)\s+)*(class|interface|enum|struct|trait|impl|record|type)\s+([\w$<>:]+)(?:\s+(?:extends|implements|:|for|struct|interface)\s*([\w.<>, ]+))?/.exec(t)) && (/[{]\s*$/.test(S[i].trim()) || /^(type|interface|struct)/.test(m[1]) || net(S[i]) > 0)) {
      const kind = m[1];
      const name = m[2].replace(/<.*$/, '');
      if (kind === 'type' && language === 'go' && !/\b(struct|interface)\b/.test(t)) return null;
      const e = endOf(S, i);
      if (['interface', 'type', 'enum', 'trait'].includes(kind)) F.types.push(name); else F.classes.push(name);
      const parent = m[3] && kind !== 'impl' ? m[3].trim() : '';
      const noun = { class: 'class', interface: 'interface', enum: 'enumeration', struct: 'struct', trait: 'trait', impl: 'implementation block', record: 'record', type: 'type' }[kind];
      b.step(i, e, `${noun[0].toUpperCase()}${noun.slice(1)} ${name}`, pick(level, {
        e: `This is a blueprint called ${tick(name)}. Think of it like a cookie cutter: you can stamp out many things that all look and act the same way.${intentNote(i)}`,
        b: `Defines a ${noun} named ${tick(name)}${parent ? `, based on ${tick(parent)}` : ''}. A ${noun} groups related data and behaviour so it can be reused.${intentNote(i)}`,
        i: `Declares ${noun} ${tick(name)}${parent ? ` (${kind === 'impl' ? 'for' : 'extends/implements'} ${tick(parent)})` : ''}, spanning ${plural(e - i + 1, 'line')}.${intentNote(i)}`,
        x: `${noun[0].toUpperCase()}${noun.slice(1)} ${tick(name)}${parent ? ` : ${tick(parent)}` : ''}.${intentNote(i)}`,
      }), 1);
      bodyOf(i, e, ctx, { cls: name, fn: null, vars: new Set() });
      return e + 1;
    }

    // ---- function / method declarations
    const fn = matchFunction(t, S[i], ctx);
    if (fn) {
      const e = endOf(S, i);
      return handleFunction(i, e, fn, ctx);
    }

    // ---- control flow: loops
    if ((m = /^(?:\w+:\s*)?(for|foreach|while|until|loop|do)\b\s*(.*)$/.exec(t)) && !/^\w+\s*=/.test(t) && (m[1] !== 'do' || /\{\s*$|^do$/.test(t) || m[2] === '')) {
      const kind = m[1];
      let e = endOf(S, i);
      if (e === i && /\)\s*$/.test(S[i].trim()) && i + 1 <= to && !/^\{/.test(S[i + 1].trim())) e = i + 1;
      const depth = ctx.loopDepth + 1;
      F.loops++;
      F.maxLoopDepth = Math.max(F.maxLoopDepth, depth);
      const header = clip(raw.trim().replace(/\s*\{\s*$/, ''), 70);
      const over = describeLoop(kind, header);
      b.step(i, e, kind === 'while' || kind === 'do' ? 'While loop' : 'Loop', pick(level, {
        e: `Now it does the same job again and again: ${over.simple}${depth > 1 ? ' (and this happens inside another repeat, so it multiplies the work)' : ''}.`,
        b: `Starts a loop that repeats its body ${over.beginner}. Loops let one piece of code handle many items.${depth > 1 ? ' This loop sits inside another loop (nested).' : ''}`,
        i: `${over.intermediate}${depth > 1 ? ` Nested at depth ${depth}.` : ''}`,
        x: `${over.expert}${depth > 1 ? ` (depth ${depth})` : ''}`,
      }), 2);
      for (let k = i + 1; k <= e; k++) loopLines.add(k);
      bodyOf(i, e, ctx, { loopDepth: depth });
      return nextAfter(e);
    }

    // ---- conditionals
    if ((m = /^(else\s+if|if|else|elif|switch|match)\b\s*(.*)$/.exec(t)) && !/^else\s*[;,]/.test(t)) {
      const kind = m[1].replace(/\s+/g, ' ');
      const isChainHead = kind === 'if' || kind === 'switch' || kind === 'match';
      let e = endOf(S, i, isChainHead);
      if (e === i && /^(if|else if|for|while)\b/.test(t) && /\)\s*$/.test(S[i].trim()) && i + 1 <= to && !/^\{/.test(S[i + 1].trim())) e = i + 1;
      const cparts = conditionParts(tr, kind);
      const cond = clip(cparts.cond, 80);
      const thenCode = cparts.then ? tick(clip(cparts.then, 40)) : '';
      const then = thenCode ? ` -> ${thenCode}` : '';
      if (isChainHead) F.conditionals++;
      if (kind === 'if') {
        const branches = (lines.slice(i, e + 1).join('\n').match(/\belse\b/g) ?? []).length;
        b.step(i, e, 'Condition', pick(level, {
          e: `It asks a yes-or-no question: ${tick(cond)}. If the answer is yes it follows this path${thenCode ? ': ' + thenCode : ''}${branches ? '; otherwise it takes another path' : ''}.`,
          b: `Checks whether ${tick(cond)} is true. Only if it is, ${thenCode ? thenCode + ' runs' : 'the indented block runs'}${branches ? '; the else part handles every other case' : ''}.`,
          i: `Branches on ${tick(cond)}${then}${branches ? ` (${plural(branches, 'else branch', 'else branches')})` : ''}.${earlyExit(i, e) ? ' It exits early when this holds.' : ''}`,
          x: `Conditional on ${tick(cond)}${then}${earlyExit(i, e) ? ' (early exit / guard clause)' : ''}.`,
        }), 2);
      } else if (kind === 'else if') {
        b.step(i, e, 'Else if', pick(level, { e: `If that was not it, it tries another question: ${tick(cond)}.`, b: `Otherwise, checks a second condition: ${tick(cond)}.`, i: `Else-if branch on ${tick(cond)}.`, x: `Else-if: ${tick(cond)}.` }), 4);
      } else if (kind === 'else') {
        b.step(i, e, 'Else', pick(level, { e: 'If none of the earlier questions were "yes", it does this instead.', b: 'The fallback: runs when none of the conditions above were true.', i: 'Fallback branch when no earlier condition matched.', x: 'Default branch.' }), 4);
      } else {
        const cases = lines.slice(i, e + 1).filter((l) => /^\s*(case\b|default\b)/.test(l) || /=>/.test(l) && kind === 'match').length;
        b.step(i, e, 'Switch', pick(level, {
          e: `It looks at one thing and picks the matching path out of ${cases || 'several'} choices, like choosing a door.`,
          b: `Compares ${tick(cond)} against ${plural(cases || 0, 'case')} and runs the block of the one that matches.`,
          i: `${kind === 'match' ? 'Match' : 'Switch'} on ${tick(cond)} with ${plural(cases || 0, 'case')}.`,
          x: `${kind === 'match' ? 'Match' : 'Switch'} (${tick(cond)}), ${plural(cases || 0, 'arm')}.`,
        }), 2);
        F.conditionals += 0;
      }
      bodyOf(i, e, ctx, {});
      return nextAfter(e);
    }

    // ---- try / catch / finally
    if ((m = /^(try|catch|finally)\b\s*(.*)$/.exec(t))) {
      const kind = m[1];
      if (kind === 'try') {
        const e = endOf(S, i, true);
        F.tries++;
        b.step(i, e, 'Error handling', pick(level, {
          e: 'It tries something that might go wrong, and has a plan ready in case it does.',
          b: 'Wraps risky code in try/catch: if something inside fails, execution jumps to the catch block instead of crashing the program.',
          i: 'try/catch around the risky section; errors are handled in the catch block.',
          x: `Exception boundary spanning ${plural(e - i + 1, 'line')}.`,
        }), 2);
        const pre = endOf(S, i);
        bodyOf(i, pre, ctx, {});
        return nextAfter(pre);
      }
      const e = endOf(S, i);
      const caught = /\(([^)]*)\)/.exec(t)?.[1]?.trim();
      const empty = lines.slice(i + 1, e).every((l, k) => !S[i + 1 + k].trim()) ;
      b.step(i, e, kind === 'catch' ? 'Catch' : 'Finally', kind === 'catch'
        ? pick(level, {
          e: `If something went wrong, this part runs${caught ? ` (the problem is called ${tick(caught.split(/\s+/).pop())})` : ''}.`,
          b: `Runs when an error happens in the try block${caught ? `; the error is available as ${tick(caught)}` : ''}.${empty ? ' Here it does nothing at all, so the error is silently ignored.' : ''}`,
          i: `Handles errors${caught ? ` (${tick(caught)})` : ''}${empty ? ' - but the block is empty, so failures are swallowed' : ''}.`,
          x: `catch${caught ? ` (${caught})` : ''}${empty ? ': empty handler swallows the exception' : ''}.`,
        })
        : pick(level, { e: 'This part always runs at the end, no matter what happened.', b: 'Runs whether or not an error occurred, which is useful for cleanup.', i: 'Cleanup block that always runs.', x: 'finally: runs on every exit path.' }), 3);
      bodyOf(i, e, ctx, {});
      return nextAfter(e);
    }

    // ---- JS/TS-only statements
    if (jsLike) {
      // React hooks
      if ((m = /^(?:const|let)\s+(\[[^\]]+\]|[\w$]+)\s*=\s*(useState|useRef|useMemo|useCallback|useContext|useReducer)\b/.exec(t))) {
        const e = endOf(S, i);
        F.hooks.push(m[2]);
        return emitHook(i, e, m);
      }
      if ((m = /^(useEffect|useLayoutEffect)\s*\(/.exec(t))) {
        const e = endOf(S, i);
        F.hooks.push(m[1]);
        const block = S.slice(i, e + 1).join('\n');
        const deps = /,\s*\[([^\]]*)\]\s*\)\s*;?\s*$/.exec(block);
        const cleanup = /return\s*(\(\s*\)\s*=>|function)/.test(block);
        b.step(i, e, 'Side effect', pick(level, {
          e: `This tells the screen piece: "after you show yourself, go do this extra job${deps ? ' (and do it again only when ' + (deps[1].trim() ? tick(deps[1].trim()) : 'nothing') + ' changes)' : ''}".${cleanup ? ' It also says how to tidy up afterwards.' : ''}`,
          b: `useEffect runs code after the component renders (a "side effect", like fetching data). ${deps ? (deps[1].trim() ? `Because of the dependency list [${deps[1].trim()}], it runs again only when those values change.` : 'The empty dependency list means it runs just once, when the component first appears.') : 'There is no dependency list, so it runs after every render.'}${cleanup ? ' The function it returns is the cleanup, run before the next effect or when the component disappears.' : ''}`,
          i: `Effect ${deps ? `with deps [${deps[1].trim()}]` : 'with no dependency array (runs every render)'}${cleanup ? ', returns a cleanup function' : ''}.`,
          x: `${m[1]}(${deps ? `deps: [${deps[1].trim()}]` : 'no deps -> every render'})${cleanup ? ' + cleanup' : ' (no cleanup)'}.`,
        }), 1);
        bodyOf(i, e, ctx, { inEffect: true });
        return nextAfter(e);
      }
      // returned function (closure / factory)
      if (/^return\s+(async\s+)?(function\b|\([^)]*\)\s*=>|[\w$]+\s*=>)/.test(t)) {
        const e = endOf(S, i);
        const inner = S.slice(i, e + 1).join('\n');
        const outerNames = [...ctx.vars, ...ctx.params].filter((v) => new RegExp(`(?<![\\w$.])${v.replace('$', '\\$')}(?![\\w$])`).test(inner));
        if (ctx.inEffect) {
          b.step(i, e, 'Cleanup', pick(level, { e: 'It leaves a note on how to tidy up: this part runs when the screen piece goes away or before the job is redone.', b: 'The function returned from useEffect is its cleanup. React runs it before the effect re-runs and when the component is removed, so things like requests, timers and listeners can be stopped.', i: 'Returns the effect cleanup function.', x: 'Effect cleanup (runs before re-run / on unmount).' }), 2);
          F.returns++;
          return nextAfter(e);
        }
        const remembered = outerNames.length ? ` It "remembers" ${listify(outerNames, 4)} from the outer function (a closure).` : '';
        F.closures.push({ line: i, outerNames });
        F.glossaryExtra.add('closure');
        b.step(i, e, 'Returns a function', pick(level, {
          e: `Instead of giving back a number or a word, it hands back a brand-new little helper.${outerNames.length ? ` The helper remembers ${listify(outerNames, 3)}, like a kid who keeps a note in their pocket.` : ''}`,
          b: `Returns a new function. Because it is created inside ${ctx.fn ? tick(ctx.fn) : 'the outer function'}, it can still use that function's variables later.${remembered}`,
          i: `Returns an inner function (closure).${remembered}`,
          x: `Returns a closure${outerNames.length ? ` capturing ${listify(outerNames, 4)}` : ''}.`,
        }), 1);
        bodyOf(i, e, ctx, { fn: ctx.fn ? `${ctx.fn} (inner)` : 'inner function', params: paramNames(/\(([^)]*)\)/.exec(t)?.[1] ?? /^return\s+(?:async\s+)?([\w$]+)\s*=>/.exec(t)?.[1] ?? '') });
        F.returns++;
        return nextAfter(e);
      }
      // regex literal assigned to a name
    }

    // ---- Go specifics
    if (language === 'go') {
      if ((m = /^go\s+(func\b|[\w.]+)\s*\(?/.exec(t))) {
        const e = endOf(S, i);
        const target = m[1] === 'func' ? 'an inline function' : tick(m[1]);
        F.activities.add('concurrency');
        b.step(i, e, 'Start goroutine', pick(level, {
          e: `It sends out a helper to do ${target} at the same time as everything else.`,
          b: `The ${tick('go')} keyword starts ${target} in a goroutine, a lightweight thread, so it runs concurrently with the code that follows.`,
          i: `Launches ${target} as a goroutine.`,
          x: `go ${target}: schedules a goroutine.`,
        }), 2);
        if (e > i) bodyOf(i, e, ctx, {});
        return e + 1;
      }
      if ((m = /^defer\s+(.+)$/.exec(t))) {
        b.step(i, endOf(S, i), 'Deferred call', pick(level, { e: `It leaves itself a note: "do this last, right before I leave": ${tick(clip(m[1], 40))}.`, b: `${tick('defer')} schedules ${tick(clip(m[1], 50))} to run when the surrounding function returns, whatever path it takes.`, i: `Defers ${tick(clip(m[1], 50))} until the function returns (cleanup).`, x: `defer ${clip(m[1], 50)} (runs LIFO on return).` }), 3);
        return endOf(S, i) + 1;
      }
      if ((m = /^select\s*\{/.exec(t))) {
        const e = endOf(S, i);
        b.step(i, e, 'Select', pick(level, { e: 'It waits at several doors and goes through whichever opens first.', b: 'select waits on several channel operations and runs the case that becomes ready first.', i: 'select multiplexes several channel operations.', x: 'select over channel operations (random choice if several are ready).' }), 2);
        bodyOf(i, e, ctx, {});
        return e + 1;
      }
      if ((m = /^(\w+)\s*(?::=|=)\s*make\(\s*(chan\s+[\w.*\[\]]+|\[\][\w.*]+|map\[[^\]]+\][\w.*]+)\s*(?:,\s*(\w+))?\)/.exec(t))) {
        const isChan = m[2].startsWith('chan');
        F.growsCollection = true;
        if (isChan) F.glossaryExtra.add('channel');
        b.step(i, i, isChan ? 'Create channel' : 'Create collection', pick(level, {
          e: isChan ? `It builds a pipe called ${tick(m[1])} that helpers can pass things through${m[3] ? ` (it can hold ${m[3]} things waiting in line)` : ''}.` : `It makes an empty container called ${tick(m[1])}.`,
          b: isChan ? `Creates a channel ${tick(m[1])} of type ${tick(m[2].replace('chan ', ''))}${m[3] ? ` with a buffer of ${m[3]}, so that many sends can happen before anyone has to receive` : ' (unbuffered: a send waits for a receive)'}.` : `Creates ${tick(m[1])} with make(${m[2]}${m[3] ? ', ' + m[3] : ''}).`,
          i: isChan ? `${tick(m[1])}: ${m[3] ? `buffered (${m[3]})` : 'unbuffered'} ${tick(m[2])}.` : `Allocates ${tick(m[2])}.`,
          x: isChan ? `${m[1]} := make(${m[2]}${m[3] ? ', ' + m[3] : ''}) (${m[3] ? 'buffered' : 'synchronous rendezvous'}).` : `make(${m[2]}).`,
        }), 3);
        return i + 1;
      }
    }

    // ---- Go channel / wait-group / var statements
    if (language === 'go') {
      if ((m = /^([\w.]+)\s*<-\s*(.+)$/.exec(tr))) {
        F.activities.add('concurrency');
        b.step(i, endOf(S, i), 'Send to channel', pick(level, { e: `It drops ${tick(clip(m[2], 30))} onto the pipe called ${tick(m[1])} for another helper to pick up.`, b: `Sends the value ${tick(clip(m[2], 30))} into the channel ${tick(m[1])}. If the channel is full (or unbuffered with no receiver) this line waits.`, i: `Sends ${tick(clip(m[2], 30))} on ${tick(m[1])}.`, x: `${m[1]} <- ${clip(m[2], 30)} (blocks when full / no receiver).` }), 3);
        return endOf(S, i) + 1;
      }
      if ((m = /^close\(([\w.]+)\)/.exec(tr))) {
        b.step(i, i, 'Close channel', pick(level, { e: `It says "no more items are coming" on the pipe ${tick(m[1])}.`, b: `Closes the channel ${tick(m[1])}: receivers can still drain what is left, and then loops using range over it end.`, i: `Closes ${tick(m[1])}, signalling that no more values will be sent.`, x: `close(${m[1]}): wakes receivers; further sends panic.` }), 2);
        return i + 1;
      }
      if ((m = /^([\w.]+)\.(Add|Wait|Done)\(([^)]*)\)/.exec(tr)) && /wg|group|WaitGroup/i.test(m[1])) {
        const act = m[2];
        b.step(i, i, `WaitGroup ${act}`, pick(level, {
          e: act === 'Wait' ? 'It stops and waits until every helper says "I am finished".' : act === 'Add' ? 'It adds one more helper to the "still working" counter.' : 'It ticks one helper off the "still working" counter.',
          b: act === 'Wait' ? `${tick(m[1] + '.Wait()')} blocks until the counter reaches zero, meaning every goroutine has finished.` : act === 'Add' ? `${tick(m[1] + '.Add(' + (m[3] || '1') + ')')} increases the counter of goroutines to wait for.` : `${tick(m[1] + '.Done()')} decreases the counter; it is called when a goroutine is finished.`,
          i: act === 'Wait' ? `Blocks until all goroutines have called Done.` : act === 'Add' ? `Registers ${m[3] || '1'} more goroutine with the WaitGroup.` : 'Marks this goroutine as finished.',
          x: `wg.${act}(${m[3]}).`,
        }), act === 'Wait' ? 1 : 3);
        return i + 1;
      }
      if ((m = /^var\s+(\w+)\s+([\w.*\[\]]+)/.exec(tr))) {
        ctx.vars.add(m[1]);
        b.step(i, i, 'Declare variable', pick(level, { e: `It gets a box called ${tick(m[1])} for a ${tick(m[2])}.`, b: `Declares the variable ${tick(m[1])} of type ${tick(m[2])}; Go sets it to the zero value for that type.`, i: `${tick(m[1])} ${tick(m[2])} (zero value).`, x: `var ${m[1]} ${m[2]}.` }), 4);
        return i + 1;
      }
    }

    // ---- throw / panic
    if (/^(throw\b|panic\()/.test(t) || /\bthrow\s+new\b/.test(t)) {
      F.throws++;
      const what = clip(raw.trim().replace(/;$/, ''), 70);
      b.step(i, endOf(S, i), 'Raises an error', pick(level, { e: 'It shouts "stop, something is wrong!" and gives up on the normal path.', b: `Deliberately raises an error (${tick(what)}) to signal that something went wrong; the nearest catch block handles it.`, i: `Throws: ${tick(what)}.`, x: `Throws ${tick(what.replace(/^throw\s+/, ''))}.` }), 3);
      return endOf(S, i) + 1;
    }

    // ---- await (statement or assignment)
    if (/\bawait\b/.test(t) && !/^(if|for|while|return)\b/.test(t)) {
      F.awaits++;
      const tickC = (c) => (/\s/.test(c) ? c : tick(c));
      const call = /new\s+Promise\(.*setTimeout|\bsleep\(|\bdelay\(/.test(tr) ? 'a timed delay' : /await\s+(?:new\s+)?([\w$.]+)/.exec(t)?.[1] ?? 'the operation';
      const target = /^(?:const|let|var)\s+([\w$]+|\{[^}]*\}|\[[^\]]*\])\s*=/.exec(t)?.[1];
      const e = endOf(S, i);
      b.step(i, e, 'Waits for a result', pick(level, {
        e: `It waits patiently for ${tickC(call)} to finish${target ? ` and keeps the answer in ${tick(target)}` : ''}, but the rest of the app is not frozen while it waits.`,
        b: `${tick('await')} pauses this function until ${tickC(call)} finishes${target ? `, then stores its result in ${tick(target)}` : ''}. Other code keeps running in the meantime.`,
        i: `Awaits ${tickC(call)}${target ? ` -> ${tick(target)}` : ''}.`,
        x: `await ${call}(…)${target ? ` => ${target}` : ''} (suspends; yields to the event loop).`,
      }), 3);
      return e + 1;
    }

    // ---- event listeners / timers / network / output (statement level)
    if ((m = /addEventListener\(\s*(['"`])([\w:-]+)\1/.exec(raw))) {
      const target = /(querySelector(?:All)?|getElementById|getElementsBy\w+)\(\s*['"`]([^'"`]+)['"`]\s*\)/.exec(raw)?.[2] ?? /^([\w$.]+)\.addEventListener/.exec(t)?.[1];
      const e = endOf(S, i);
      F.listeners.push(m[2]); F.activities.add('dom');
      b.step(i, e, 'Event listener', pick(level, {
        e: `It listens for "${m[2]}" on ${target ? tick(target) : 'the page'}, like waiting for a doorbell. When it happens, it runs the helper.`,
        b: `Registers an event listener: whenever a "${m[2]}" event happens${target ? ` on ${tick(target)}` : ''}, the function you pass in is called.`,
        i: `Listens for "${m[2]}"${target ? ` on ${tick(target)}` : ''}.`,
        x: `addEventListener("${m[2]}")${target ? ` on ${tick(target)}` : ''}.`,
      }), 2);
      if (e > i) bodyOf(i, e, ctx, {});
      return e + 1;
    }
    if ((m = /^(?:[\w$.]+\s*=\s*)?(setTimeout|setInterval)\(/.exec(t))) {
      const e = endOf(S, i);
      const delay = /,\s*([\w$.]+|\d+)\s*\)\s*;?\s*$/.exec(S.slice(i, e + 1).join(' ').replace(/\s+/g, ' '))?.[1];
      const interval = m[1] === 'setInterval';
      F.timers++; F.activities.add('timer');
      const stored = /^([\w$.]+)\s*=/.exec(t)?.[1];
      b.step(i, e, interval ? 'Repeating timer' : 'Delayed call', pick(level, {
        e: `It sets a ${interval ? 'repeating alarm' : 'timer'}${delay ? ` for ${tick(delay)}${/^\d+$/.test(delay) ? ' milliseconds' : ''}` : ''}. When it rings, the helper runs.${stored ? ` The alarm is saved in ${tick(stored)} so it can be cancelled.` : ''}`,
        b: `${interval ? 'setInterval' : 'setTimeout'} schedules the function to run ${interval ? 'repeatedly every' : 'once after'} ${delay ? tick(delay) + (/^\d+$/.test(delay) ? ' ms' : ' milliseconds') : 'a delay'}.${stored ? ` Its id is stored in ${tick(stored)} so it can be cancelled later.` : ''}`,
        i: `${interval ? 'Interval' : 'Timer'}${delay ? ` (${delay}${/^\d+$/.test(delay) ? ' ms' : ''})` : ''}${stored ? `, handle saved in ${tick(stored)}` : ''}.`,
        x: `${m[1]}(…, ${delay ?? '?'})${stored ? ` -> ${stored}` : ''}.`,
      }), 1);
      if (e > i) bodyOf(i, e, ctx, {});
      return e + 1;
    }
    if ((m = /^(clearTimeout|clearInterval)\(\s*([\w$.]+)/.exec(t))) {
      b.step(i, i, 'Cancels a timer', pick(level, { e: `It cancels the alarm saved in ${tick(m[2])} before it can ring.`, b: `${m[1]} cancels the scheduled call stored in ${tick(m[2])}. If it has not fired yet, it never will.`, i: `Cancels the pending timer ${tick(m[2])}.`, x: `${m[1]}(${m[2]}).` }), 1);
      return i + 1;
    }
    if (/\b(fetch|axios(\.\w+)?|requests\.\w+|http\.(Get|Post)|HttpClient|\.getForObject)\s*\(/.test(t) && !/function|=>\s*\{?\s*$/.test(t.slice(0, 0))) {
      F.activities.add('network');
      const call = /(fetch|axios(?:\.\w+)?|http\.(?:Get|Post)|\w*HttpClient\w*)/.exec(t)?.[1] ?? 'a request';
      const url = /\(\s*([`'"][^`'"]*[`'"]|[\w$.]+)/.exec(t.slice(t.indexOf(call)))?.[1];
      const e = endOf(S, i);
      b.step(i, e, 'Network request', pick(level, {
        e: `It sends a message over the internet to ask for something${url ? ` (${tick(raw.match(/\(\s*([`'"][^`'"]*[`'"]|[\w$.]+)/)?.[1] ?? url)})` : ''}, then waits for the reply.`,
        b: `Makes an HTTP request using ${tick(call)}${url ? ` to ${tick(raw.match(/\(\s*([`'"][^`'"]*[`'"]|[\w$.]+)/)?.[1] ?? url)}` : ''}. The response arrives later, so the following steps handle it.`,
        i: `HTTP request via ${tick(call)}${url ? ` to ${tick(clip(raw.match(/\(\s*([`'"][^`'"]*[`'"]|[\w$.]+)/)?.[1] ?? url, 40))}` : ''}.`,
        x: `${call}(…) - network I/O${/\.then\(/.test(S.slice(i, e + 1).join('')) ? ', promise chain' : ''}.`,
      }), 1);
      if (e > i) bodyOf(i, e, ctx, {});
      return e + 1;
    }
    if (ARRAY_LOOPS.test(t) && hasFn(S.slice(i, endOf(S, i) + 1).join(' '))) {
      const e = endOf(S, i);
      const meth = ARRAY_LOOPS.exec(t)[1];
      const depth = ctx.loopDepth + 1;
      F.loops++; F.maxLoopDepth = Math.max(F.maxLoopDepth, depth);
      if (meth === 'sort') F.sorts++;
      const desc = { forEach: 'runs a function for each item', map: 'builds a new list by transforming each item', filter: 'keeps only the items that pass a test', reduce: 'folds all items into a single value', some: 'checks if any item passes a test', every: 'checks if every item passes a test', find: 'finds the first matching item', findIndex: 'finds the position of the first match', flatMap: 'transforms each item into a list and flattens the result', sort: 'sorts the items with a comparison function' }[meth] ?? 'applies a function to each item';
      b.step(i, e, `.${meth}() over items`, pick(level, {
        e: `It goes through the list one item at a time and ${desc}.`,
        b: `${tick('.' + meth + '()')} ${desc}. It is a built-in loop: the function you pass in is called for every item.`,
        i: `${tick('.' + meth + '()')} ${desc}.`,
        x: `.${meth}(): ${desc}${depth > 1 ? ` (nested, depth ${depth})` : ''}.`,
      }), 3);
      for (let k = i; k <= e; k++) loopLines.add(k);
      bodyOf(i, e, ctx, { loopDepth: depth });
      return e + 1;
    }

    // ---- variable declarations / assignments
    if ((m = /^(?:export\s+)?(?:const|let|var)\s+([\w$]+|\[[^\]]*\]|\{[^}]*\})\s*(?::\s*[^=]+)?(?:=\s*(.*))?$/.exec(t))) {
      const name = m[1];
      const mr = /^(?:export\s+)?(?:const|let|var)\s+([\w$]+|\[[^\]]*\]|\{[^}]*\})\s*(?::\s*[^=]+)?(?:=\s*(.*))?$/.exec(tr) ?? m;
      const rhs = (mr[2] ?? '').trim();
      const e = endOf(S, i);
      if (/^[\w$]+$/.test(name)) ctx.vars.add(name);
      else name.replace(/[\[\]{}]/g, '').split(',').map((s) => s.trim().split(':').pop().trim()).filter(Boolean).forEach((v) => ctx.vars.add(v));
      // regex assigned
      const rx = regexes.find((r) => r.line >= i && r.line <= e);
      if (rx) return emitRegex(i, e, rx, name);
      const call = /^(?:await\s+)?(?:new\s+)?([\w$.]+)\s*\(/.exec(rhs);
      const decl = m[0].startsWith('let') ? 'Declares' : 'Creates';
      if (!rhs) {
        const stateful = ctx.fn && ctx.vars.size >= 0;
        b.step(i, e, 'Variable', pick(level, { e: `It gets an empty box called ${tick(name)} to remember something later.`, b: `Declares a variable ${tick(name)} with no value yet${stateful ? '; later code in this function fills it in' : ''}.`, i: `Declares ${tick(name)} (unset)${ctx.fn ? ' - state shared with inner functions' : ''}.`, x: `${tick(name)} declared, initially undefined.` }), 4);
        return e + 1;
      }
      if (call && F.fnNames.has(call[1])) {
        b.step(i, e, `Calls ${call[1]}`, pick(level, {
          e: `It uses the ${tick(call[1])} recipe from above and keeps the result in ${tick(name)}.`,
          b: `Calls the function ${tick(call[1])} (defined earlier in this code) and stores what it returns in ${tick(name)}.`,
          i: `${tick(name)} = ${tick(call[1] + '(…)')} using the function defined above.`,
          x: `${tick(name)} = ${tick(call[1] + '(…)')}.`,
        }), 2);
        if (e > i) bodyOf(i, e, ctx, {});
        return e + 1;
      }
      if (!/^[\w$]+$/.test(name) && !call) {
        const vars = name.replace(/[\[\]{}]/g, '').split(',').map((v) => v.trim().split(':').pop().trim()).filter(Boolean);
        b.step(i, e, 'Unpacks values', pick(level, { e: `It takes ${tick(clip(rhs, 30))} apart and puts the pieces into separate boxes: ${listify(vars, 4)}.`, b: `Destructuring: pulls ${listify(vars, 4)} out of ${tick(clip(rhs, 30))} into separate variables in one line.`, i: `Destructures ${tick(clip(rhs, 30))} into ${listify(vars, 4)}.`, x: `Destructuring assignment -> ${listify(vars, 4)}.` }), 4);
        return e + 1;
      }
      if (/^new\s+(?!Map|Set|WeakMap|Array)[A-Z]\w*/.test(rhs) && !/^new\s+(Map|Set)/.test(rhs)) {
        const cls = /^new\s+([\w.]+)/.exec(rhs)[1];
        b.step(i, e, 'New object', pick(level, { e: `It creates ${tick(name)}, a brand-new ${tick(cls)} to work with.`, b: `Creates ${tick(name)} by calling ${tick('new ' + cls + '()')}, which builds a fresh ${tick(cls)} object.`, i: `${tick(name)} = new ${tick(cls)}.`, x: `${tick(name)} = new ${cls}(…).` }), 3);
        return e + 1;
      }
      if (/^(new\s+)?(Map|Set|WeakMap)\b|^new\s+\w+/.test(rhs) || /^\[\s*\]|^\{\s*\}$|^\[\]\w+\{|^make\(|^vec!|Vec::new|ArrayList|HashMap/.test(rhs)) {
        F.growsCollection = F.growsCollection || /Map|Set|Array|List|Vec|\[\]|\{\}/.test(rhs);
        b.step(i, e, 'New collection', pick(level, { e: `It makes a fresh, empty container named ${tick(name)}.`, b: `${decl} ${tick(name)} as a new ${tick(clip(rhs.replace(/\(.*$/, ''), 30))}, ready to hold data.`, i: `${tick(name)} = ${tick(clip(rhs, 40))}.`, x: `${tick(name)} := ${tick(clip(rhs, 40))}.` }), 3);
        return e + 1;
      }
      if (e > i || /=>|function/.test(rhs)) { if (e > i) { b.step(i, e, `Sets ${clip(name, 20)}`, pick(level, { e: `It builds ${tick(name)} from several pieces.`, b: `${decl} ${tick(name)} from a longer expression spread over ${plural(e - i + 1, 'line')}.`, i: `${tick(name)} = multi-line expression.`, x: `${tick(name)} = …(${plural(e - i + 1, 'line')}).` }), 4); bodyOf(i, e, ctx, {}); return e + 1; } }
      b.step(i, e, `Sets ${clip(name, 20)}`, pick(level, { e: `It stores ${tick(clip(rhs, 40))} in a box called ${tick(name)}.`, b: `${decl} the variable ${tick(name)} and gives it the value ${tick(clip(rhs, 40))}.`, i: `${tick(name)} = ${tick(clip(rhs, 40))}.`, x: `${tick(name)} = ${tick(clip(rhs, 40))}.` }), 5);
      return e + 1;
    }
    // Go short declaration, Java/C#/C typed declarations
    if ((m = /^(?:(?:final|var|let|mut|static|readonly|const)\s+)*(?:[\w.<>\[\],?*&]+\s+)?([\w]+)\s*(?::=|=)\s*(.+?);?$/.exec(t)) && !/^(return|if|else|for|while|case|throw|await|[\w.]+\s*(\+|-)=)/.test(t) && !/==/.test(t.split('=')[0] + '=') && !/^[\w.$]+\[.*\]\s*=/.test(t)) {
      const name = m[1];
      const rhs = m[2];
      const e = endOf(S, i);
      const isDecl = language === 'go' ? /:=/.test(t) : /^(?:final\s+|var\s+|let\s+|mut\s+|const\s+)?[\w.<>\[\],?*&]+\s+\w+\s*=/.test(t) || /^let\s/.test(t);
      if (isDecl) {
        ctx.vars.add(name);
        const call = /^(?:await\s+)?(?:new\s+)?([\w$.]+)\s*[(<]/.exec(rhs);
        if (call && F.fnNames.has(call[1])) {
          b.step(i, e, `Calls ${call[1]}`, pick(level, { e: `It uses the ${tick(call[1])} recipe from above and keeps the answer in ${tick(name)}.`, b: `Calls ${tick(call[1])} (defined in this code) and stores the result in ${tick(name)}.`, i: `${tick(name)} = ${tick(call[1] + '(…)')}.`, x: `${tick(name)} = ${tick(call[1] + '(…)')}.` }), 3);
          return e + 1;
        }
        if (/new\s+\w+|make\(|\[\]|Vec::new|vec!|HashMap|ArrayList/.test(rhs)) {
          F.growsCollection = true;
          b.step(i, e, 'New object', pick(level, { e: `It creates ${tick(name)}, a new thing to work with.`, b: `Creates ${tick(name)} as ${tick(clip(rhs.replace(/;$/, ''), 40))}.`, i: `${tick(name)} = ${tick(clip(rhs.replace(/;$/, ''), 40))}.`, x: `${tick(name)} = ${tick(clip(rhs.replace(/;$/, ''), 40))}.` }), 3);
          return e + 1;
        }
        b.step(i, e, `Sets ${clip(name, 20)}`, pick(level, { e: `It stores ${tick(clip(rhs, 40))} in ${tick(name)}.`, b: `Creates the variable ${tick(name)} with the value ${tick(clip(rhs.replace(/;$/, ''), 40))}.`, i: `${tick(name)} = ${tick(clip(rhs.replace(/;$/, ''), 40))}.`, x: `${tick(name)} = ${tick(clip(rhs.replace(/;$/, ''), 40))}.` }), 5);
        return e + 1;
      }
    }

    // ---- return
    if ((m = /^return\b\s*(.*)$/.exec(t)) || /^Ok\(|^Some\(|^Err\(/.test(t)) {
      F.returns++;
      const mr = /^return\b\s*(.*)$/.exec(tr);
      const val = clip((mr?.[1] ?? tr).replace(/;$/, '') || 'nothing', 60);
      const e = endOf(S, i);
      b.step(i, e, 'Returns', pick(level, {
        e: val === 'nothing' ? 'It stops here and hands back nothing.' : `It finishes and hands back ${tick(val)}.`,
        b: val === 'nothing' ? 'Leaves the function early without giving back a value.' : `Ends the function and gives ${tick(val)} back to whoever called it.`,
        i: val === 'nothing' ? 'Returns early.' : `Returns ${tick(val)}.`,
        x: val === 'nothing' ? 'Early return (void).' : `return ${tick(val)}.`,
      }), ctx.fn ? 3 : 4);
      return e + 1;
    }

    // ---- console / print
    if ((m = /^(console\.(log|error|warn|info)|System\.out\.print(?:ln)?|Console\.Write(?:Line)?|fmt\.(Print\w*|Fprint\w*)|printf|println!|print!|std::cout|cout|fprintf|puts)\b/.exec(t))) {
      F.activities.add('output');
      const what = clip(raw.trim().replace(/^[\w.:]+\s*\(?/, '').replace(/\)?;?\s*$/, ''), 50);
      const e = endOf(S, i);
      b.step(i, e, 'Prints output', pick(level, { e: `It says something out loud on the screen${what ? `: ${tick(what)}` : ''}.`, b: `Prints ${what ? tick(what) : 'a message'} to the console/terminal so a person can read it.`, i: `Logs ${what ? tick(what) : 'a message'}.`, x: `${m[1]}(${what}).` }), 5);
      return e + 1;
    }

    // ---- calls used as statements
    if ((m = /^(?:[\w$]+\.)*([\w$]+)\s*\(/.exec(t)) && !KEYWORDS.has(m[1])) {
      const e = endOf(S, i);
      const name = m[1];
      const full = /^((?:[\w$]+\.)*[\w$]+)\s*\(/.exec(t)[1];
      if (name === full && name === ctx.fn) F.selfCalls++;
      const local = F.fnNames.has(name);
      const rx = regexes.find((r) => r.line >= i && r.line <= e);
      if (rx) return emitRegex(i, e, rx, null);
      if (e > i || local) {
        b.step(i, e, `Calls ${clip(full, 24)}`, pick(level, {
          e: `It asks ${tick(full)} to do some work${local ? ' (a recipe defined earlier in this code)' : ''}.`,
          b: `Calls ${tick(full)}${local ? ', a function defined earlier in this code' : ''}${e > i ? `; the call (and the functions passed into it) spans ${plural(e - i + 1, 'line')}` : ''}.`,
          i: `Calls ${tick(full + '(…)')}${local ? ' (defined above)' : ''}.`,
          x: `${full}(…)${local ? ' [local]' : ''}.`,
        }), local ? 2 : 4);
        if (e > i) bodyOf(i, e, ctx, {});
        return e + 1;
      }
      if (/\.(push|add|append|put|set|insert|Add|offer)\(/.test(t)) F.growsCollection = true;
      b.step(i, e, `Calls ${clip(full, 24)}`, pick(level, { e: `It asks ${tick(full)} to do a small job.`, b: `Calls ${tick(full)}.`, i: `Calls ${tick(full + '(…)')}.`, x: `${full}(…).` }), 5);
      return e + 1;
    }

    // regex literal on its own statement (e.g. inside a call argument)
    const rx = regexes.find((r) => r.line === i);
    if (rx) return emitRegex(i, endOf(S, i), rx, null);

    return null;
  }

  // ---------------------------------------------------------------- helpers
  function matchFunction(t, s, ctx) {
    let m;
    if ((m = /^(?:export\s+)?(?:default\s+)?(async\s+)?function\s*\*?\s*([\w$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)?/.exec(t)) && language !== 'go' && language !== 'rust') return { name: m[2] || 'anonymous', params: m[3], async: Boolean(m[1]) };
    if (jsLike) {
      if ((m = /^(?:export\s+)?(?:default\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?=\s*(async\s+)?(?:function\b[^(]*\(([^)]*)\)|\(([^)]*)\)\s*(?::\s*[^=]+?)?\s*=>|([\w$]+)\s*=>)/.exec(t))) return { name: m[1], params: m[3] ?? m[4] ?? m[5] ?? '', async: Boolean(m[2]), assigned: true };
      if (ctx.cls && (m = /^(?:(?:public|private|protected|static|async|get|set|readonly)\s+)*(async\s+)?([\w$]+)\s*(?:<[^>]*>)?\s*\(([^)]*)\)\s*(?::\s*[^{]+)?\{\s*$/.exec(t)) && !KEYWORDS.has(m[2])) return { name: m[2], params: m[3], async: Boolean(m[1] || /\basync\b/.test(t)), method: true };
    }
    if (language === 'go' && (m = /^func\s*(?:\(\s*(?:\w+\s+)?\*?([\w.]+)\s*\)\s*)?([\w]+)\s*(?:\[[^\]]*\])?\s*\(([^)]*)\)\s*(.*?)\s*\{?\s*$/.exec(t)) && /\{\s*$/.test(s.trimEnd())) return { name: m[2], params: m[3], ret: m[4], receiver: m[1], goStyle: true };
    if (language === 'rust' && (m = /^(?:pub(?:\([^)]*\))?\s+)?(async\s+)?(?:unsafe\s+)?fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(([^)]*)\)?\s*(?:->\s*([^{]+?))?\s*(?:where\b.*)?\{?\s*$/.exec(t)) && /\{\s*$|\(\s*$|\)\s*$/.test(s.trimEnd())) return { name: m[2], params: m[3], async: Boolean(m[1]), ret: m[4], goStyle: true, rustStyle: true };
    // The modifier list and the type words overlap (`new`, `async`, ...), so this header pattern can backtrack heavily;
    // real method headers are short, so very long lines are never tried against it.
    if (['java', 'csharp', 'c', 'cpp'].includes(language) && t.length <= HEADER_MAX) {
      m = /^(?:(?:public|private|protected|internal|static|final|abstract|virtual|override|async|sealed|extern|inline|unsafe|synchronized|native|partial|new|constexpr|explicit)\s+)*(?:(?:[A-Za-z_][\w<>\[\],.?*&:]*)\s+)+\**&?(~?[\w]+)\s*\(([^;{}]*)\)?\s*(?:const\s*)?(?:throws\s+[\w, .]+)?\s*(?:override\s*)?(?:\{|=>.*)?\s*$/.exec(t);
      const first = /^(?:(?:public|private|protected|internal|static|final|abstract|virtual|override|async|sealed|extern|inline|unsafe|synchronized|native|partial|new|constexpr|explicit)\s+)*([A-Za-z_][\w<>\[\],.?*&:]*)\s/.exec(t)?.[1];
      if (m && !KEYWORDS.has(m[1]) && !KEYWORDS.has(first ?? '') && /\{\s*$|\)\s*$|\(\s*$/.test(s.trimEnd()) && !/;\s*$/.test(s.trim())) return { name: m[1], params: m[2], async: /\basync\b/.test(t), method: Boolean(ctx.cls) };
      // constructors: Name(args) {
      if (ctx.cls && (m = new RegExp(`^(?:(?:public|private|protected|internal)\\s+)?${ctx.cls}\\s*\\(([^)]*)\\)\\s*(?::[^{]+)?\\{?\\s*$`).exec(t))) return { name: ctx.cls, params: m[1], isCtor: true };
    }
    return null;
  }

  function handleFunction(i, e, fn, ctx) {
    const params = paramNames(fn.params, language === 'go' ? 'go' : undefined);
    const name = fn.name;
    const isTop = !ctx.fn && !ctx.cls;
    const bodyText = S.slice(i + 1, e + 1).join('\n');
    const selfRe = new RegExp(`(?<![\\w$.])${name.replace('$', '\\$')}\\s*\\(`, 'g');
    const selfCalls = name === 'anonymous' ? 0 : (bodyText.match(selfRe) ?? []).length;
    if (selfCalls > 0) { F.selfCalls = Math.max(F.selfCalls, selfCalls); F.glossaryExtra.add('recursion'); }
    const returnsCount = (bodyText.match(/(^|\s|;)return\b/g) ?? []).length;
    // returns that sit directly in this function's body (not inside nested callbacks)
    const M = metricsOf(S);
    let depth = M.net[i] + M.lead[i];
    const topReturns = [];
    for (let k = i + 1; k < e; k++) {
      if (/^return\b/.test(T[k]) && depth === 1) topReturns.push(T[k]);
      depth += M.net[k];
    }
    const phrase = fn.isCtor ? 'builds a new instance' : nameToPhrase(name);
    const async = fn.async;
    F.functions.push({ name, params, line: i, end: e, async, method: fn.method, isTop });
    if (async) { F.asyncFns.add(name); F.glossaryExtra.add('async / await'); }
    const len = e - i + 1;
    const isHookName = /^use[A-Z]/.test(name);
    const returnsFn = topReturns.some((r) => /^return\s+(async\s+)?(function\b|\([^)]*\)\s*=>|[\w$]+\s*=>)/.test(r));
    const kind = fn.isCtor ? 'Constructor' : fn.method ? 'Method' : isHookName ? 'Custom hook' : 'Function';
    const sig = `${name}(${params.join(', ')})`;
    const note = (extra) => `${extra}${intentNote(i)}`;
    b.step(i, e, `${kind} ${name}`, pick(level, {
      e: note(`This is a recipe called ${tick(name)}. ${params.length ? `To follow it you hand over ${listify(params, 4)}.` : 'It does not need anything handed over.'}${returnsFn ? ' When it finishes, it gives back another little helper.' : ''}${phrase && !fn.isCtor && !isHookName ? ` Going by the name, ${guess(phrase)}.` : ''}`),
      b: note(`Defines ${fn.method ? 'a method' : 'a function'} named ${tick(name)} that takes ${params.length ? `${plural(params.length, 'input')} (${listify(params, 5)})` : 'no inputs'}${async ? '. It is async, so it can wait for slow work without freezing the app' : ''}. A function is a reusable block of code you can call by name.${returnsFn ? ' It returns another function.' : ''}${phrase && !isHookName ? ` Going by its name, ${guess(phrase)}.` : ''}${isHookName ? ' Because the name starts with "use" it is a React hook.' : ''}`),
      i: note(`${kind} ${tick(sig)}${async ? ' (async)' : ''}, ${plural(len, 'line')}${returnsFn ? '; returns a function' : ''}${selfCalls ? '; calls itself (recursion)' : ''}${phrase && !isHookName ? ` - ${phrase}` : ''}.`),
      x: note(`${tick(sig)}${async ? ' async' : ''}${fn.ret ? ` -> ${fn.ret.trim()}` : ''}; ${plural(returnsCount, 'return path')}${selfCalls ? `, ${plural(selfCalls, 'recursive call')}` : ''}${returnsFn ? ', higher-order (returns a closure)' : ''}.`),
    }), 1);
    bodyOf(i, e, ctx, { fn: name, params, vars: new Set(), loopDepth: 0, cls: ctx.cls });
    return nextAfter(e);
  }

  function describeLoop(kind, header) {
    let m;
    if ((m = /^for\s*\(?\s*(?:const|let|var)?\s*([\w$]+)\s+(of|in)\s+([^)]+)\)?/.exec(header))) {
      const what = m[2] === 'of' ? 'item' : 'key';
      return { simple: `once for every ${what} in ${tick(m[3].trim())}`, beginner: `once for each ${what} (${tick(m[1])}) in ${tick(m[3].trim())}`, intermediate: `Iterates ${tick(m[1])} over ${tick(m[3].trim())}.`, expert: `for-${m[2]} over ${tick(m[3].trim())}.` };
    }
    if ((m = /^for\s*\(?\s*(?:(?:int|long|var|let|const|size_t|auto|i32|usize)\s+)?([\w$]+)\s*(?:=|:=)\s*([^;]+);\s*([^;]+);/.exec(header))) {
      return { simple: `counting from ${tick(m[2].trim())} while ${tick(m[3].trim())}`, beginner: `with a counter ${tick(m[1])} that starts at ${tick(m[2].trim())} and keeps going while ${tick(m[3].trim())}`, intermediate: `Counted loop: ${tick(m[1])} from ${tick(m[2].trim())} while ${tick(m[3].trim())}.`, expert: `for(${m[1]} = ${m[2].trim()}; ${m[3].trim()}; …).` };
    }
    if ((m = /^for\s+(?:_|[\w$]+)\s*(?:,\s*([\w$]+))?\s*:=\s*range\s+(.+?)\s*\{?$/.exec(header)) || (m = /^for\s+([\w$]+)\s+in\s+(.+?)\s*\{?$/.exec(header))) {
      const target = m[2] ?? m[1];
      return { simple: `once for every item in ${tick(target)}`, beginner: `once for every item coming out of ${tick(target)}`, intermediate: `Ranges over ${tick(target)}.`, expert: `for-range over ${tick(target)}${/results|jobs|ch|chan/i.test(target) ? ' (a channel: blocks until closed)' : ''}.` };
    }
    if ((m = /^(?:foreach|for)\s*\(\s*(?:var|[\w<>\[\],.]+)\s+([\w$]+)\s*(?::|in)\s*([^)]+)\)/.exec(header))) {
      return { simple: `once for every item in ${tick(m[2].trim())}`, beginner: `for each ${tick(m[1])} in ${tick(m[2].trim())}`, intermediate: `Enhanced for over ${tick(m[2].trim())}.`, expert: `foreach ${m[1]} in ${m[2].trim()}.` };
    }
    if ((m = /^while\s*\(?(.+?)\)?\s*\{?$/.exec(header))) {
      return { simple: `as long as ${tick(clip(m[1], 40))} stays true`, beginner: `for as long as the condition ${tick(clip(m[1], 40))} is true`, intermediate: `Loops while ${tick(clip(m[1], 40))}.`, expert: `while (${clip(m[1], 40)}).` };
    }
    return { simple: 'until it is told to stop', beginner: 'until a stop condition is reached', intermediate: 'Loop construct.', expert: 'Loop.' };
  }

  /** Splits "if (cond) stmt" / "if cond {" into the condition and any same-line consequence. */
  function conditionParts(str, kind) {
    const rest = str.replace(/^(else\s+if|if|switch|match|else)\b\s*/, '');
    if (rest.startsWith('(')) {
      let depth = 0;
      for (let k = 0; k < rest.length; k++) {
        if (rest[k] === '(') depth++;
        else if (rest[k] === ')' && --depth === 0) {
          const after = rest.slice(k + 1).replace(/^\s*\{?\s*/, '').replace(/\s*[{}]\s*$/, '').trim();
          return { cond: rest.slice(1, k).trim() || kind, then: after && !after.startsWith('//') ? after : '' };
        }
      }
    }
    const cond = rest.replace(/\s*\{\s*$/, '').replace(/:\s*$/, '').trim();
    return { cond: cond || kind, then: '' };
  }

  const earlyExit = (i, e) => /\b(return|throw|continue|break|panic)\b/.test(S.slice(i, Math.min(e, i + 3) + 1).join(' ')) && !/\belse\b/.test(S.slice(i, e + 1).join(' '));

  function emitHook(i, e, m) {
    const names = m[1].replace(/[\[\]\s]/g, '').split(',');
    const init = /use\w+\(\s*([^)]*)\)?/.exec(S[i])?.[1]?.trim() || 'nothing';
    const hook = m[2];
    if (hook === 'useState') {
      b.step(i, e, 'State', pick(level, {
        e: `This gives the screen piece a memory slot called ${tick(names[0])}. It starts as ${tick(init)}. When ${tick(names[1] ?? 'the setter')} is used, the screen refreshes with the new value.`,
        b: `${tick('useState')} creates a piece of state: ${tick(names[0])} holds the current value (starting at ${tick(init)}) and ${tick(names[1] ?? 'the setter')} updates it and re-renders the component.`,
        i: `State ${tick(names[0])} / ${tick(names[1] ?? 'setter')}, initial ${tick(init)}.`,
        x: `useState(${init}) -> [${names.join(', ')}].`,
      }), 2);
    } else {
      b.step(i, e, hook.replace('use', '') + ' hook', pick(level, {
        e: `A special helper (${tick(hook)}) that gives the screen piece an extra ability${names[0] ? `, stored in ${tick(names[0])}` : ''}.`,
        b: `${tick(hook)} is a React hook${names[0] ? `; its result is stored in ${tick(names[0])}` : ''}. Hooks let function components remember values or optimise work between renders.`,
        i: `${hook}${names[0] ? ` -> ${tick(names[0])}` : ''}.`,
        x: `${hook}(…) -> ${names[0] ?? '_'}.`,
      }), 3);
    }
    return e + 1;
  }

  function emitRegex(i, e, rx, name) {
    const info = explainRegex(rx.source, rx.flags);
    F.regexes.push({ ...rx, info });
    F.glossaryExtra.add('capture group');
    const nameBit = name ? ` ${tick(name)}` : '';
    b.step(i, e, 'Regular expression', pick(level, {
      e: `It writes a secret "pattern"${nameBit} that can recognise a certain kind of text. This one ${info.summary}. The pieces are explained next.`,
      b: `Defines a regular expression${nameBit}: a compact pattern for matching text. This one ${info.summary}. The next steps walk through it piece by piece, left to right.`,
      i: `Regex${nameBit} ${info.summary}.`,
      x: `/${clip(rx.source, 60)}/${rx.flags} ${info.summary}.`,
    }), 1);
    info.pieces.slice(0, 8).forEach((p, k) => {
      b.step(i, i, `Pattern part ${k + 1}`, `${tick(clip(rx.source.slice(p.start, p.end), 40))} - ${p.desc}.`, level === 'expert' ? 5 : 4);
    });
    info.bugs.forEach((bg, k) => b.bug(bg.severity, rx.line, bg.text, `rx${rx.line}-${k}`));
    info.improvements.slice(0, 2).forEach((tx, k) => b.improve(rx.line, tx, `rximp${k}`));
    return e + 1;
  }

  // ---------------------------------------------------------------- run
  walk(0, N - 1, makeCtx());
  F.hasWork = true;

  // ---------------------------------------------------------------- bug / improvement scan (every line)
  scanBugs();
  const steps = b.finalSteps();
  return { steps, bugs: b.bugs, improvements: b.improvements, facts: F, regexInfos: F.regexes, comments };

  function scanBugs() {
    const stringVars = new Set([...lines.join('\n').matchAll(/\bString\s+(\w+)/g)].map((m) => m[1]));
    const whole = S.join('\n');
    const rawWhole = lines.join('\n');
    const inAsync = (idx) => F.functions.some((f) => f.async && idx >= f.line && idx <= f.end);

    S.forEach((s, i) => {
      const t = s.trim();
      if (!t) return;
      // ---- all languages
      if (/(password|passwd|secret|api[_-]?key|token|private[_-]?key)\s*[:=]\s*["'`][^"'`]{4,}["'`]/i.test(lines[i]) && !/process\.env|getenv|os\.environ/.test(lines[i])) {
        b.bug('bug', i, 'A credential appears to be hard-coded in the source. Anyone with access to the repository can read it; move it to an environment variable or secret store and rotate it.', 'secret');
      }
      if (/\b(TODO|FIXME|HACK|XXX)\b/.test(comments[i])) b.bug('info', i, `Leftover marker in a comment (“${clip(comments[i], 50)}”): unfinished work or known issue.`, `todo${i}`);

      // off-by-one in for loops
      if (/\bfor\b/.test(t) && /<=\s*[\w.$]+(\.length|\.size\(\)|\.Count|\.len\(\)|\.Length)(?![\w$])/.test(t)) {
        b.bug('bug', i, 'Off-by-one: the loop uses <= with the collection length, so the last iteration reads one element past the end (valid indexes are 0 to length - 1). Use < instead.', `off${i}`);
      }
      // assignment in condition
      if (/\bif\s*\(\s*[\w.]+\s*=\s*[^=]/.test(t) && !/[!=<>]=/.test(t.replace(/\bif\s*\(\s*[\w.]+\s*=/, ''))) {
        b.bug('bug', i, 'Assignment (=) inside an if condition. This assigns instead of comparing and the condition is almost always true. Did you mean == or ===?', `asg${i}`);
      }
      // ---- JS / TS
      if (jsLike) {
        if (/(^|[^=!<>])[!=]=(?!=)/.test(t.replace(/=>/g, '  ')) ) {
          const nullCheck = /[!=]=\s*null\b/.test(t);
          b.bug(nullCheck ? 'info' : 'warning', i, nullCheck ? '`== null` also matches undefined; that is a common idiom, but be explicit if that is not intended.' : 'Loose equality (== / !=) converts types before comparing (for example 0 == "" is true). Prefer === and !== to avoid surprises.', nullCheck ? 'eqnull' : 'looseeq');
        }
        if (/^\s*var\s/.test(s) || /\bvar\s+[\w$]+\s*=/.test(t)) b.bug('info', i, '`var` is function-scoped and hoisted, which causes subtle bugs. Use `const` (or `let` when the value changes).', 'var');
        if (/\.forEach\(\s*async\b/.test(t)) b.bug('warning', i, 'forEach does not wait for async callbacks, so the code after it continues before the work finishes. Use `for...of` with await, or `Promise.all(items.map(...))`.', `fe${i}`);
        if (/\b(eval\s*\(|new Function\s*\()/.test(t)) b.bug('bug', i, 'eval / new Function executes arbitrary strings as code, which is a serious security risk and blocks optimisation.', 'eval');
        if (/\.(innerHTML|outerHTML)\s*=|document\.write\(|dangerouslySetInnerHTML/.test(t)) b.bug('warning', i, 'Writing HTML from strings can enable cross-site scripting (XSS) if any part is user-controlled. Use textContent or sanitise the input.', 'xss');
        if (/\bparseInt\(\s*[^,)]+\)/.test(t)) b.bug('info', i, 'parseInt without a radix can misparse some inputs; call parseInt(value, 10) or use Number().', 'parseint');
        if (/\bJSON\.parse\(/.test(t) && !F.tries) b.bug('info', i, 'JSON.parse throws on invalid input and there is no try/catch here.', 'jsonparse');
        // missing await (statement starts with a call to an async function / fetch)
        {
          const stmtStart = /^(?:(?:const|let|var)\s+[\w${}\[\],\s]+=\s*)?([\w$.]+)\(/.exec(t);
          const callee = stmtStart?.[1]?.split('.').pop();
          if (callee && (F.asyncFns.has(callee) || stmtStart[1] === 'fetch')) {
            const stmt = S.slice(i, endOf(S, i) + 1).join(' ');
            if (!/\b(await|return|yield)\b|\.then\(|\.catch\(|\bPromise\b/.test(stmt)) {
              b.bug('warning', i, `Possible missing await: ${tick(callee + '()')} returns a Promise but the result is neither awaited nor chained. Errors will go unhandled and later code may run too early.`, `await${i}`);
            }
          }
        }
        if (/\bsetInterval\(/.test(t) && !/clearInterval/.test(whole)) b.bug('info', i, 'setInterval is never cleared in this snippet, so the timer keeps running (and leaking) until the page closes. Keep the id and call clearInterval.', 'interval');
        if (/\buseEffect\(/.test(t)) {
          const e = endOf(S, i);
          const block = S.slice(i, e + 1).join('\n');
          const hasDeps = /,\s*\[[^\]]*\]\s*\)\s*;?\s*$/.test(block);
          if (!hasDeps) b.bug('warning', i, 'useEffect has no dependency array, so it runs after every render. If it sets state it can loop forever. Add a dependency array (use [] to run once).', `deps${i}`);
          if (/(addEventListener|setInterval|subscribe\(|new WebSocket|\.on\()/.test(block) && !/return\s*(\(\s*\)\s*=>|function)/.test(block)) b.bug('warning', i, 'This effect starts a listener/timer/subscription but does not return a cleanup function, which leaks resources every time it re-runs.', `cleanup${i}`);
          if (/fetch\(/.test(block) && !/AbortController|ignore|cancel|isMounted/.test(block)) b.bug('info', i, 'The effect fetches data without cancelling it on cleanup; a slow earlier response can overwrite a newer one (race condition).', `race${i}`);
        }
        if (/\.map\(/.test(t) && /<\w+/.test(S.slice(i, Math.min(N, i + 4)).join(' ')) && !/key=/.test(S.slice(i, Math.min(N, i + 6)).join(' '))) b.bug('warning', i, 'Elements rendered from .map() need a stable `key` prop so React can track them.', `key${i}`);
        if (/:\s*any\b|\bas any\b|<any>/.test(t)) b.bug('info', i, '`any` switches off type checking for this value. Prefer a precise type or `unknown` plus narrowing.', 'any');
      }
      // ---- Java
      if (language === 'java') {
        const eq = !/[=!]=/.test(t) ? null : /([\w.]+(?:\([^()]*\))?)\s*(==|!=)\s*([\w.]+(?:\([^()]*\))?|"[^"]*")/.exec(t);
        if (eq && !/^\d/.test(eq[1]) && !/^(null|true|false|\d|'|this$)/.test(eq[3]) && (stringVars.has(eq[1]) || stringVars.has(eq[3]) || /"/.test(lines[i].slice(lines[i].indexOf('=') - 2, lines[i].indexOf('=') + 8)))) {
          b.bug('bug', i, `Comparing with ${eq[2]} checks whether both sides are the same object, not whether the text is equal. For Strings use ${tick('a.equals(b)')} (or Objects.equals for null safety).`, `streq${i}`);
        }
        if (/printStackTrace\(\)/.test(t)) b.bug('info', i, 'printStackTrace writes to stderr and bypasses your logging. Use a logger and include context.', 'pst');
        if (/catch\s*\(\s*(Exception|Throwable)\b/.test(t)) b.bug('info', i, 'Catching Exception/Throwable is very broad and can hide programming errors. Catch the specific exceptions you can handle.', 'broadcatch');
        if (/\b(List|Map|Set|ArrayList|HashMap)\s+\w+\s*=/.test(t) && !/</.test(t)) b.bug('info', i, 'Raw generic type used. Add type parameters (for example List<String>) so the compiler can check element types.', `raw${i}`);
      }
      // ---- C#
      if (language === 'csharp') {
        if (/\.(Result|Wait\(\))\b/.test(t)) b.bug('warning', i, 'Blocking on a Task with .Result / .Wait() can deadlock and wastes a thread. Use await all the way up.', `block${i}`);
        if (/\basync\s+void\b/.test(t) && !/event|Handler|_Click/i.test(t)) b.bug('warning', i, '`async void` methods cannot be awaited and their exceptions can crash the process. Return Task instead (async void is only for event handlers).', `asyncvoid${i}`);
        if (/new\s+HttpClient\(\)/.test(t)) b.bug('info', i, 'Creating an HttpClient per use can exhaust sockets. Reuse one instance or use IHttpClientFactory.', 'httpclient');
        if (/catch\s*(\(\s*Exception\s*\w*\s*\))?\s*\{?\s*$/.test(t)) b.bug('info', i, 'Catching the base Exception type is broad; catch specific exceptions you can handle.', 'broadcatchcs');
      }
      // ---- Go
      if (language === 'go') {
        if (/(^|\s)_\s*(,\s*\w+)?\s*(:=|=)\s*[\w.]+\(/.test(t) || /,\s*_\s*(:=|=)\s*[\w.]+\(/.test(t)) b.bug('warning', i, 'A returned error (or value) is discarded with the blank identifier `_`. Handle it, or document why it is safe to ignore.', `blank${i}`);
        if (/\bpanic\(/.test(t)) b.bug('info', i, 'panic crashes the goroutine (and the program unless recovered). Return an error for expected failures.', `panic${i}`);
        if (/wg\.Add\(/.test(t) && F.functions.some((f) => i > f.line && i <= f.end && /^(go\s+func|func)/.test(T[f.line]) && f.name !== 'main' && /wg\s+\*?sync\.WaitGroup/.test(lines[f.line]))) b.bug('bug', i, 'wg.Add must be called before starting the goroutine, not inside it, or Wait() may return too early.', 'wgadd');
      }
      // ---- C / C++
      if (language === 'c' || language === 'cpp') {
        if (/\bgets\s*\(/.test(t)) b.bug('bug', i, 'gets() cannot limit input size and was removed from the C standard. Use fgets(buf, size, stdin).', 'gets');
        if (/\b(strcpy|strcat|sprintf|vsprintf)\s*\(/.test(t)) b.bug('warning', i, 'This function does not check the destination size (buffer overflow risk). Use the bounded version (strncpy / snprintf) or std::string.', `buf${i}`);
        if (/scanf\s*\(\s*"%s"/.test(lines[i])) b.bug('warning', i, 'scanf("%s") has no width limit and can overflow the buffer. Use a width like "%63s".', `scanf${i}`);
        if (/\bmalloc\(|\bcalloc\(|\bnew\s+\w/.test(t) && !/\bfree\(|\bdelete\b|unique_ptr|shared_ptr|make_unique|make_shared/.test(whole)) b.bug('warning', i, 'Memory is allocated but never freed in this snippet (leak). Pair every malloc/new with free/delete, or use smart pointers in C++.', 'leak');
        if (/using\s+namespace\s+std\s*;/.test(t)) b.bug('info', i, '`using namespace std;` pollutes the global namespace; prefer std:: prefixes in headers and larger files.', 'usingstd');
      }
      // ---- Rust
      if (language === 'rust') {
        if (/\.unwrap\(\)|\.expect\(/.test(t)) b.bug('warning', i, 'unwrap()/expect() panics on None/Err. Propagate with `?` or handle the failure explicitly.', `unwrap${i}`);
        if (/\bunsafe\b/.test(t)) b.bug('info', i, 'unsafe code opts out of compiler guarantees; keep it small and document the invariants.', `unsafe${i}`);
      }
      // empty catch / swallowed errors
      if (/\bcatch\b/.test(t)) {
        const next = (() => { for (let k = i + 1; k < N; k++) if (S[k].trim()) return k; return -1; })();
        const sameLineEmpty = /\{\s*\}\s*$/.test(t);
        if (sameLineEmpty || (/\{\s*$/.test(t) && next !== -1 && /^\}/.test(S[next].trim()))) b.bug('warning', i, 'Empty catch block: errors are silently swallowed, so failures become invisible and hard to debug. Log, rethrow or handle them.', `emptycatch${i}`);
      }
    });

    // ---- global heuristics
    if (jsLike && /fetch\(/.test(whole) && !/\.ok\b|\.status\b/.test(whole)) b.bug('info', null, 'fetch only rejects on network failure. HTTP errors such as 404 or 500 still resolve, so check `response.ok` before using the body.', 'fetchok');
    if (jsLike && /\.then\(/.test(whole) && !/\.catch\(|try\s*\{|await/.test(whole)) b.bug('warning', null, 'A promise chain without .catch() leaves rejections unhandled.', 'nocatch');
    if (language === 'go') {
      const errAssign = (whole.match(/\berr\s*(:=|=)/g) ?? []).length;
      const errCheck = (whole.match(/err\s*!=\s*nil/g) ?? []).length;
      if (errAssign > errCheck) b.bug('warning', null, `An error value is assigned ${errAssign} time(s) but checked with \`err != nil\` only ${errCheck} time(s). Unchecked errors let failures pass silently.`, 'errcheck');
      if (/\bgo\b/.test(whole) && /fmt\.Print/.test(whole)) b.bug('info', null, 'Goroutines run concurrently, so the order of printed output is not guaranteed between runs.', 'goorder');
      if (/<-\s*\w+/.test(whole) && /\bmake\(chan\b/.test(whole) && !/close\(/.test(whole)) b.bug('info', null, 'Channels are created but never closed; receivers using `range` will block forever once the senders are done.', 'noclose');
    }
    if (language === 'java' && /System\.out\.print/.test(whole)) b.bug('info', null, 'System.out.println is not a logging framework; use SLF4J/Log4j in real services.', 'sysout');
    if (jsLike && !F.tries && F.awaits > 0) b.bug('info', null, 'Awaited calls are not wrapped in try/catch, so a rejection will propagate to the caller as an unhandled error.', 'awaittry');
    // ---- improvements
    const longFns = F.functions.filter((f) => f.end - f.line > 40);
    if (longFns.length) b.improve(longFns[0].line, `${tick(longFns[0].name)} is ${longFns[0].end - longFns[0].line + 1} lines long. Split it into smaller functions with one job each so it is easier to read and test.`, 'longfn');
    if (F.maxLoopDepth >= 3 || F.functions.length === 0 && F.maxLoopDepth >= 2) b.improve(null, 'Deeply nested loops are hard to follow and slow on large inputs. Extract inner loops into helpers or use a lookup (Map/Set) to avoid scanning.', 'nest');
    if (jsLike) {
      if (language === 'javascript' && F.functions.length && !/\/\*\*/.test(rawWhole)) b.improve(F.functions[0].line, 'Add JSDoc comments (or migrate to TypeScript) so parameter and return types are documented and checked by the editor.', 'jsdoc');
      if (/\bfunction\b/.test(whole) && F.functions.some((f) => f.isTop) && !/export|module\.exports/.test(whole) && F.functions.length > 1) b.improve(null, 'Group related functions into a module and export only the public ones.', 'module');
      if (F.scansInLoop) b.improve(null, 'Searching an array inside a loop is quadratic. Build a Set or Map once and look values up in O(1).', 'lookup');
    }
    if (F.functions.length && !/\b(test|describe|it|assert|expect|@Test|func Test|#\[test\])\b/.test(whole)) b.improve(null, 'Add unit tests for the main paths and the edge cases (empty input, null, boundaries), so refactors stay safe.', 'tests');
    if (F.imports.length === 0 && F.functions.length === 0 && N > 6) b.improve(null, 'Wrap the top-level statements in functions so the logic can be reused and tested.', 'wrap');
    // scansInLoop: second pass using structure facts
    S.forEach((s, i) => {
      if (SCAN_CALLS.test(s)) {
        const insideLoop = loopLines.has(i);
        if (insideLoop) F.scansInLoop = true;
      }
    });
  }
}

