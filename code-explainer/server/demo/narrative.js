// Builds the one-line summary and the "What it does" paragraphs from the facts a language engine collected.
import { pick, tick, listify, plural } from './common.js';
import { getLanguage } from '../languages.js';

const ACTIVITY = {
  network: 'talks to a server over HTTP', output: 'prints output', dom: 'reacts to events on a web page', timer: 'uses timers',
  concurrency: 'runs work concurrently', file: 'reads or writes files', database: 'talks to a database',
};

const article = (word) => (/^[aeiou]/i.test(word) ? 'An' : 'A');

export function buildNarrative({ language, level, facts, idioms, lineCount, stepCount }) {
  const lang = getLanguage(language);
  const langName = lang.label.split(' / ')[0];
  const fns = facts.functions?.filter((f) => f.isTop !== false) ?? [];
  const methods = facts.functions?.filter((f) => f.method) ?? [];
  const classes = facts.classes ?? [];
  const types = facts.types ?? [];
  const activities = [...(facts.activities ?? [])].map((a) => ACTIVITY[a]).filter(Boolean);

  // ---- summary
  let summary;
  const lead = idioms[0];
  if (lead) summary = lead.idiom.summary(lead.detail);
  else {
    const bits = [];
    if (classes.length) bits.push(`defines ${plural(classes.length, 'class', 'classes')} (${listify(classes, 3)})${methods.length ? ` with ${plural(methods.length, 'method')} ${listify(methods.map((m) => m.name), 3)}` : ''}`);
    if (types.length) bits.push(`declares ${plural(types.length, 'type')} (${listify(types, 3)})`);
    if (fns.length) bits.push(`defines ${fns.length === 1 ? 'the function' : plural(fns.length, 'function')} ${listify(fns.map((f) => f.name), 3)}`);
    if (facts.loops) bits.push('loops over data');
    if (facts.conditionals) bits.push('makes decisions with conditions');
    for (const a of activities.slice(0, 2)) bits.push(a);
    if (!bits.length) bits.push('runs a short sequence of statements');
    const one = bits.length > 2 ? `${bits.slice(0, 2).join(', ')} and ${bits[2]}` : bits.join(' and ');
    summary = `${article(langName)} ${langName} snippet (${plural(lineCount, 'line')}) that ${one}.`;
  }

  // ---- paragraphs
  const paras = [];
  if (lead) paras.push(lead.idiom.paragraph(level, lead.detail));
  for (const extra of idioms.slice(1, 2)) paras.push(extra.idiom.paragraph(level, extra.detail));

  const structure = [];
  if (classes.length) structure.push(plural(classes.length, 'class', 'classes'));
  if (types.length) structure.push(plural(types.length, 'type definition'));
  if (fns.length) structure.push(plural(fns.length, 'function'));
  if (facts.loops) structure.push(plural(facts.loops, 'loop'));
  if (facts.conditionals) structure.push(plural(facts.conditionals, 'condition'));
  if (facts.tries) structure.push(plural(facts.tries, 'error handler'));
  const structureText = structure.length ? listify(structure.map((s) => s), 5).replace(/`/g, '') : '';

  if (!lead) {
    paras.push(pick(level, {
      e: `This is a small set of instructions written in ${langName}. ${fns.length ? `It teaches the computer ${fns.length === 1 ? 'one recipe' : plural(fns.length, 'recipe')}, called ${listify(fns.map((f) => f.name), 3)}.` : 'The computer reads it from top to bottom, one instruction at a time.'}`,
      b: `This ${langName} code has ${lineCount} lines. ${structureText ? `It contains ${structureText}. ` : ''}The computer reads it from top to bottom; the walkthrough below follows the same order and shows which lines each step covers.`,
      i: `${langName}, ${plural(lineCount, 'line')}${structureText ? `: ${structureText}` : ''}. ${activities.length ? `It ${activities.join(' and ')}.` : ''}`.trim(),
      x: `${langName}, ${plural(lineCount, 'line')}${structureText ? ` - ${structureText}` : ''}${activities.length ? `; side effects: ${activities.join(', ')}` : '; no I/O side effects detected'}.`,
    }));
  } else if (structureText) {
    paras.push(pick(level, {
      e: `In total it has ${structureText}.`,
      b: `In total the code has ${structureText}; click a step below to see exactly which lines it refers to.`,
      i: `Structure: ${structureText}.${activities.length ? ` Side effects: ${activities.join(', ')}.` : ''}`,
      x: `Structure: ${structureText}${activities.length ? `; effects: ${activities.join(', ')}` : ''}.`,
    }));
  }

  const handling = facts.tries ? `It handles errors with ${language === 'python' ? 'try/except' : 'try/catch'}.` : facts.throws ? 'It signals problems by throwing errors.' : '';
  if (handling && level !== 'eli5') paras.push(handling);
  if (facts.awaits && level !== 'eli5') paras.push(pick(level, { b: 'Because some steps use await, the function pauses at those points while the slow work finishes, without freezing the rest of the program.', i: 'Contains awaited operations, so execution is asynchronous.', x: 'Asynchronous control flow (await points).' }));

  return { summary, whatItDoes: paras.filter(Boolean).join('\n\n'), stepCount };
}
