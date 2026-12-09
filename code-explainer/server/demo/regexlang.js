// "Regular expression" language: the whole input is one pattern (optionally written as /pattern/flags).
import { Builder, pick, tick, clip, plural } from './common.js';
import { splitRegexLiteral, explainRegex } from './regex.js';

export function analyzeRegexLanguage({ code, lines, level }) {
  const b = new Builder(level, lines.length);
  const trimmed = code.trim();
  const lit = splitRegexLiteral(trimmed);
  const source = lit ? lit.source : trimmed;
  const flags = lit ? lit.flags : '';
  const info = explainRegex(source, flags);
  const offset = code.indexOf(source);
  const lineOf = (idx) => code.slice(0, offset + idx).split('\n').length - 1;
  const F = { functions: [], classes: [], loops: 0, conditionals: 0, tries: 0, throws: 0, awaits: 0, activities: new Set(), glossaryExtra: new Set(['capture group', 'quantifier', 'character class', 'anchor']), hasWork: false, selfCalls: 0, closures: [], regexes: [{ source, flags, info }] };

  b.step(0, lines.length - 1, 'The whole pattern', pick(level, {
    e: `This is a "pattern" that can recognise a certain shape of text. It ${info.summary}.`,
    b: `A regular expression is a compact pattern for finding or validating text. This one ${info.summary}. The steps below read it left to right, one piece at a time.`,
    i: `Pattern ${info.summary}.`, x: `/${clip(source, 60)}/${flags} ${info.summary}.`,
  }), 1);
  info.pieces.slice(0, 12).forEach((p, k) => {
    const l1 = lineOf(p.start);
    const l2 = lineOf(Math.max(p.start, p.end - 1));
    b.step(l1, l2, `Part ${k + 1}`, `${tick(clip(source.slice(p.start, p.end), 50))} - ${p.desc}.`, 3);
  });
  if (flags) b.step(0, 0, 'Flags', pick(level, { e: `Extra switches after the pattern: ${info.flags.join(', ')}.`, b: `The flags after the closing slash change how the whole pattern behaves: ${info.flags.join('; ')}.`, i: `Flags: ${info.flags.join(', ')}.`, x: `Flags /${flags}: ${info.flags.join(', ')}.` }), 2);
  info.bugs.forEach((bg, k) => b.bug(bg.severity, 0, bg.text, `rx${k}`));
  info.improvements.forEach((tx, k) => b.improve(null, tx, `rximp${k}`));

  const emailish = /@/.test(source);
  const narrative = {
    summary: `A regular expression that ${info.summary}${emailish ? ' (it looks like an email-address check)' : ''}.`,
    whatItDoes: pick(level, {
      e: `Think of this as a stencil: text that fits the stencil is a match, text that does not is rejected. This stencil ${info.summary}.`,
      b: `Regular expressions describe text patterns. Characters like ^ and $ mark the start and end, [ ] list allowed characters, + and * mean "repeat", and ( ) remember parts of the match. This pattern ${info.summary}.${info.valid ? '' : ` It is not valid: ${info.error}.`}`,
      i: `${plural(info.pieces.length, 'top-level piece')}, ${plural(info.captureCount, 'capture group')}${flags ? `, flags ${flags}` : ''}; ${info.summary}.`,
      x: `Pattern of ${source.length} chars, ${plural(info.captureCount, 'capture group')}, flags: ${flags || 'none'}. ${info.valid ? 'Compiles in JavaScript.' : 'Does NOT compile: ' + info.error}`,
    }),
  };
  return { steps: b.finalSteps(), bugs: b.bugs, improvements: b.improvements, facts: F, narrative, complexity: { applicable: false, time: '', space: '', explanation: '' }, skipIdioms: true };
}
