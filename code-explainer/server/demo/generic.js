// Fallback for unknown / plain-text input: an honest structural overview split on blank lines.
import { Builder, pick, tick, clip, plural } from './common.js';

export function analyzeGeneric({ lines, level }) {
  const b = new Builder(level, lines.length);
  const facts = { functions: [], classes: [], loops: 0, conditionals: 0, tries: 0, throws: 0, awaits: 0, activities: new Set(), glossaryExtra: new Set(), hasWork: false, selfCalls: 0, closures: [] };

  // group into paragraphs separated by blank lines
  const groups = [];
  let start = null;
  lines.forEach((l, i) => {
    if (l.trim()) { if (start === null) start = i; } else if (start !== null) { groups.push([start, i - 1]); start = null; }
  });
  if (start !== null) groups.push([start, lines.length - 1]);

  groups.slice(0, 12).forEach(([s, e], k) => {
    const first = clip(lines[s].trim(), 60);
    b.step(s, e, `Block ${k + 1}`, pick(level, {
      e: `A group of ${plural(e - s + 1, 'line')} that starts with ${tick(first)}.`,
      b: `A block of ${plural(e - s + 1, 'line')} beginning with ${tick(first)}. The language was not recognised, so only the structure can be described.`,
      i: `Lines ${s + 1}-${e + 1}: ${tick(first)}…`,
      x: `Block @${s + 1}-${e + 1}: ${tick(first)}…`,
    }), 3);
  });

  const nonBlank = lines.filter((l) => l.trim()).length;
  const narrative = {
    summary: `Text of ${plural(lines.length, 'line')} (${nonBlank} non-empty) in a language the offline engine does not recognise.`,
    whatItDoes: 'The offline demo engine could not identify a programming language here, so it can only describe the layout: the input is split into blocks separated by blank lines. Pick a language manually from the menu (or add an Anthropic API key for Claude to explain any language) to get a detailed explanation.',
  };
  return { steps: b.finalSteps(), bugs: [], improvements: [{ lines: null, text: 'Choose the correct language in the selector to unlock language-specific analysis.' }], facts, narrative, complexity: { applicable: false, time: '', space: '', explanation: '' }, skipIdioms: true };
}
