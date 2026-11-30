// Small text helpers shared by the rules parser, the executor and the LLM provider.
// All user-supplied text is treated as untrusted: markup and control characters are removed
// before it is stored in a task title or echoed back in a reply.

export const MAX_TITLE_LENGTH = 200;
export const MAX_MESSAGE_LENGTH = 1000;

/** Removes HTML-like tags, angle brackets and control characters; collapses whitespace. */
export function stripMarkup(value) {
  return String(value ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function capitalize(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

const EDGE_CONNECTORS = /^(?:to|about|that|of|for|on|at|by|due|before|until|till|called|named|titled)\b[\s,:;-]*/i;
const TRAILING_CONNECTORS = /[\s,:;-]*\b(?:on|at|by|in|due|before|until|till|for|to|from|this|next|every|and|then)$/i;

/** Produces a display-ready task title: no markup, no dangling prepositions, first letter capitalised. */
export function cleanTitle(raw) {
  let title = stripMarkup(raw).replace(/^["'“‘]+|["'”’]+$/g, '');
  for (let previous = ''; previous !== title;) {
    previous = title;
    title = title.replace(EDGE_CONNECTORS, '').replace(TRAILING_CONNECTORS, '').replace(/^[\s,.:;!?-]+|[\s,.:;!?-]+$/g, '');
  }
  return capitalize(title.slice(0, MAX_TITLE_LENGTH).trim());
}

/** Shortens text for inclusion in a reply. */
export function clip(text, max = 60) {
  const clean = stripMarkup(text);
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

const MAX_REPLY_LENGTH = 1500;

/** Cleans model-written text for the UI: no markup or control characters, but line breaks are kept. */
export function sanitizeReply(text) {
  return String(text ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_REPLY_LENGTH);
}
