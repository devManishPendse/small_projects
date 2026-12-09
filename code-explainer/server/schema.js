// The explanation contract shared by the live (Claude) path and the offline demo engine.
// - EXPLANATION_SCHEMA is sent to Claude as a JSON schema (structured outputs).
// - normalizeExplanation() validates + sanitises ANY explanation object (never trust model output).

export class InvalidExplanationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidExplanationError';
  }
}

const lineRange = {
  type: 'array',
  items: { type: 'integer' },
  description: 'Exactly two 1-based line numbers [start, end], inclusive, referring to the numbered code. Use [] when not tied to specific lines.',
};

export const EXPLANATION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'whatItDoes', 'steps', 'complexity', 'bugs', 'improvements', 'glossary'],
  properties: {
    summary: { type: 'string', description: 'One sentence (max ~30 words) saying what the code does.' },
    whatItDoes: { type: 'string', description: 'Plain-English explanation in 1-3 short paragraphs separated by blank lines.' },
    steps: {
      type: 'array',
      description: 'Ordered walkthrough. Each step covers one logical chunk of code.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['lines', 'title', 'text'],
        properties: {
          lines: lineRange,
          title: { type: 'string', description: 'Short label, 2-6 words.' },
          text: { type: 'string', description: 'What this chunk does and why, in plain English.' },
        },
      },
    },
    complexity: {
      type: 'object',
      additionalProperties: false,
      required: ['applicable', 'time', 'space', 'explanation'],
      properties: {
        applicable: { type: 'boolean', description: 'false for markup, config, styles, regexes or code with no meaningful algorithmic cost.' },
        time: { type: 'string', description: 'Big-O time complexity, e.g. "O(n log n)". Empty string if not applicable.' },
        space: { type: 'string', description: 'Big-O extra space, e.g. "O(1)". Empty string if not applicable.' },
        explanation: { type: 'string', description: 'One or two sentences justifying the estimate and naming n.' },
      },
    },
    bugs: {
      type: 'array',
      description: 'Potential bugs, risks and edge cases. Empty array if there are none worth mentioning.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'lines', 'text'],
        properties: {
          severity: { type: 'string', enum: ['info', 'warning', 'bug'] },
          lines: lineRange,
          text: { type: 'string' },
        },
      },
    },
    improvements: {
      type: 'array',
      description: 'Concrete suggestions to make the code clearer, safer or faster.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['lines', 'text'],
        properties: { lines: lineRange, text: { type: 'string' } },
      },
    },
    glossary: {
      type: 'array',
      description: 'Terms from the code that a reader at the requested level may not know.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['term', 'definition'],
        properties: { term: { type: 'string' }, definition: { type: 'string' } },
      },
    },
  },
};

const LIMITS = { summary: 400, whatItDoes: 3000, title: 80, text: 900, steps: 40, bugs: 12, improvements: 12, glossary: 14, term: 60, definition: 400 };
const SEVERITIES = new Set(['info', 'warning', 'bug']);

const str = (v, max) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');

/** Coerces a [start, end] pair into a valid in-range tuple, or null when it is unusable. */
export function normalizeRange(value, lineCount) {
  if (!Array.isArray(value) || value.length === 0 || lineCount < 1) return null;
  const nums = value.map(Number).filter(Number.isFinite).map(Math.round);
  if (nums.length === 0) return null;
  let start = nums[0];
  let end = nums.length > 1 ? nums[1] : nums[0];
  if (start > end) [start, end] = [end, start];
  if (end < 1 || start > lineCount) return null;
  return [Math.max(1, start), Math.min(lineCount, end)];
}

/**
 * Validates and cleans an explanation object. Throws InvalidExplanationError when the
 * object is unusable (not an object, or no summary / steps at all).
 */
export function normalizeExplanation(raw, { lineCount }) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new InvalidExplanationError('Explanation is not an object');

  const summary = str(raw.summary, LIMITS.summary);
  const whatItDoes = str(raw.whatItDoes, LIMITS.whatItDoes);
  if (!summary && !whatItDoes) throw new InvalidExplanationError('Explanation has no summary');

  const steps = (Array.isArray(raw.steps) ? raw.steps : [])
    .map((s) => ({ lines: normalizeRange(s?.lines, lineCount), title: str(s?.title, LIMITS.title), text: str(s?.text, LIMITS.text) }))
    .filter((s) => s.text)
    .slice(0, LIMITS.steps);

  const c = raw.complexity && typeof raw.complexity === 'object' ? raw.complexity : {};
  const time = str(c.time, 60);
  const space = str(c.space, 60);
  const complexity = {
    applicable: Boolean(c.applicable) && Boolean(time || space),
    time,
    space,
    explanation: str(c.explanation, 500),
  };

  const bugs = (Array.isArray(raw.bugs) ? raw.bugs : [])
    .map((b) => ({
      severity: SEVERITIES.has(b?.severity) ? b.severity : 'info',
      lines: normalizeRange(b?.lines, lineCount),
      text: str(b?.text, LIMITS.text),
    }))
    .filter((b) => b.text)
    .slice(0, LIMITS.bugs);

  const improvements = (Array.isArray(raw.improvements) ? raw.improvements : [])
    .map((i) => ({ lines: normalizeRange(i?.lines, lineCount), text: str(i?.text, LIMITS.text) }))
    .filter((i) => i.text)
    .slice(0, LIMITS.improvements);

  const seen = new Set();
  const glossary = (Array.isArray(raw.glossary) ? raw.glossary : [])
    .map((g) => ({ term: str(g?.term, LIMITS.term), definition: str(g?.definition, LIMITS.definition) }))
    .filter((g) => g.term && g.definition && !seen.has(g.term.toLowerCase()) && seen.add(g.term.toLowerCase()))
    .slice(0, LIMITS.glossary);

  return { summary: summary || whatItDoes.split('\n')[0].slice(0, LIMITS.summary), whatItDoes: whatItDoes || summary, steps, complexity, bugs, improvements, glossary };
}
