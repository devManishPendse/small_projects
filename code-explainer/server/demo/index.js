// Offline "demo" engine: deterministic, rule-based explanations produced from the user's actual code.
import { getLanguage } from '../languages.js';
import { splitLines, estimateComplexity } from './common.js';
import { selectGlossary } from './glossary.js';
import { detectIdioms } from './idioms.js';
import { buildNarrative } from './narrative.js';
import { analyzeClike } from './clike.js';
import { analyzePython } from './python.js';
import { analyzeSql } from './sql.js';
import { analyzeBash } from './bash.js';
import { analyzeMarkup } from './markup.js';
import { analyzeRegexLanguage } from './regexlang.js';
import { analyzeGeneric } from './generic.js';

const ENGINES = {
  clike: analyzeClike,
  python: analyzePython,
  sql: analyzeSql,
  bash: analyzeBash,
  markup: analyzeMarkup,
  css: analyzeMarkup,
  json: analyzeMarkup,
  regex: analyzeRegexLanguage,
  generic: analyzeGeneric,
};

/**
 * @param {{code: string, language: string, level: string}} input
 * @returns an explanation object (see schema.js) - not yet normalised
 */
export function explainDemo({ code, language, level }) {
  const lang = getLanguage(language);
  const lines = splitLines(code);
  while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop(); // trailing blank lines
  const engine = ENGINES[lang.family] ?? analyzeGeneric;
  let result;
  try {
    result = engine({ code: lines.join('\n'), lines, language: lang.id, level });
  } catch {
    // a heuristic must never take the request down: fall back to the structural overview
    result = analyzeGeneric({ code: lines.join('\n'), lines, language: lang.id, level });
  }

  const facts = result.facts;
  const joined = lines.join('\n');
  const idioms = result.skipIdioms ? [] : detectIdioms({ code: joined, language: lang.id, facts });

  // narrative: engines may supply their own (SQL, regex, markup) via result.narrative
  const narrative = result.narrative ?? buildNarrative({ language: lang.id, level, facts, idioms, lineCount: lines.length, stepCount: result.steps.length });

  // idiom-provided extras
  const bugs = [...result.bugs];
  const improvements = [...result.improvements];
  for (const { idiom } of idioms) {
    for (const bug of idiom.bugs ?? []) {
      if (bug.re.test(joined)) {
        const idx = lines.findIndex((l) => bug.re.test(l));
        bugs.unshift({ severity: bug.severity, lines: idx >= 0 ? [idx + 1, idx + 1] : null, text: bug.text });
      }
    }
    for (const text of idiom.improvements ?? []) improvements.unshift({ lines: null, text });
  }
  const order = { bug: 0, warning: 1, info: 2 };
  bugs.sort((a, b) => order[a.severity] - order[b.severity]);

  const idiomComplexity = idioms.find((i) => i.idiom.complexity)?.idiom.complexity();
  const complexity = result.complexity ?? idiomComplexity ?? estimateComplexity({ ...facts, usesBinarySearch: idioms.some((i) => i.idiom.forceLog) }, level);
  const glossaryExtra = [...(facts.glossaryExtra ?? []), ...idioms.flatMap((i) => i.idiom.glossary)];
  const glossary = selectGlossary(joined, lang.id, level, glossaryExtra);

  return {
    summary: narrative.summary,
    whatItDoes: narrative.whatItDoes,
    steps: result.steps,
    complexity,
    bugs,
    improvements: dedupe(improvements).slice(0, 8),
    glossary,
  };
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((i) => !seen.has(i.text) && seen.add(i.text));
}
