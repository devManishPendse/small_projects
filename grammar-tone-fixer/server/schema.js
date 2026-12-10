// Shared constants + validation used by the HTTP layer, the demo engine and the Claude client.
export const MODES = ['formal', 'casual', 'short', 'grammar'];
export const AUDIENCES = ['general', 'executive', 'customer', 'colleague', 'friend'];
export const CHANGE_TYPES = [
  'spelling', 'grammar', 'punctuation', 'capitalization', 'contraction',
  'vocabulary', 'wordiness', 'tone', 'structure',
];
export const MAX_CHANGES = 200;

export const MAX_INPUT_CHARS = Number(process.env.MAX_INPUT_CHARS) > 0 ? Number(process.env.MAX_INPUT_CHARS) : 8000;

/** JSON Schema handed to Claude (structured outputs): { rewritten, changes: [{type, before, after, reason}] } */
export const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    rewritten: { type: 'string', description: 'The full rewritten text, preserving paragraph breaks.' },
    changes: {
      type: 'array',
      description: 'Every meaningful edit, in the order it appears in the text.',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: CHANGE_TYPES },
          before: { type: 'string', description: 'The original word or phrase (empty if text was only added).' },
          after: { type: 'string', description: 'The replacement (empty if text was only removed).' },
          reason: { type: 'string', description: 'One short sentence explaining why, e.g. "Fixed subject-verb agreement".' },
        },
        required: ['type', 'before', 'after', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['rewritten', 'changes'],
  additionalProperties: false,
};

const clip = (v, n) => String(v ?? '').slice(0, n);

/**
 * Cleans a list of changes coming from the demo engine or from the model:
 * coerces types, drops no-ops, optionally merges identical edits into one row with a `count`.
 */
export function normalizeChanges(list, { merge = false } = {}) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Map();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const before = clip(raw.before, 300).trim();
    const after = clip(raw.after, 300).trim();
    const reason = clip(raw.reason, 300).trim();
    if (before === after || !reason) continue;
    const type = CHANGE_TYPES.includes(raw.type) ? raw.type : 'grammar';
    const key = `${type}\u0000${before}\u0000${after}\u0000${reason}`;
    if (merge && seen.has(key)) { seen.get(key).count += 1; continue; }
    const item = { type, before, after, reason };
    if (merge) item.count = 1;
    seen.set(key, item);
    out.push(item);
    if (out.length >= MAX_CHANGES) break;
  }
  if (merge) for (const c of out) if (c.count === 1) delete c.count;
  return out;
}

/** Validates the body of POST /api/rewrite. Returns { error } or { value }. */
export function validateRewriteRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Request body must be a JSON object' };
  const { text, mode } = body;
  if (typeof text !== 'string') return { error: '"text" is required and must be a string' };
  if (!text.trim()) return { error: 'Please enter some text to rewrite' };
  if (text.length > MAX_INPUT_CHARS) return { error: `Text is too long (max ${MAX_INPUT_CHARS} characters)` };
  if (!MODES.includes(mode)) return { error: `"mode" must be one of: ${MODES.join(', ')}` };

  let intensity = 2;
  if (body.intensity !== undefined && body.intensity !== null) {
    intensity = Number(body.intensity);
    if (!Number.isInteger(intensity) || intensity < 1 || intensity > 3) return { error: '"intensity" must be 1, 2 or 3' };
  }
  let audience = 'general';
  if (body.audience !== undefined && body.audience !== null && body.audience !== '') {
    if (!AUDIENCES.includes(body.audience)) return { error: `"audience" must be one of: ${AUDIENCES.join(', ')}` };
    audience = body.audience;
  }
  return { value: { text, mode, intensity, audience } };
}
