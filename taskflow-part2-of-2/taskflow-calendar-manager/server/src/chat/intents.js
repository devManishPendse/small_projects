// Deterministic message -> intent classification for the rules provider.
// A message that is not a recognisable command becomes { type: 'unknown' } so it can be used as the
// answer to a clarifying question ("tomorrow at 5pm", "2", "call John").
import { DateTime } from 'luxon';
import { parseWhen, removeSpans } from './dates.js';
import { tokenize } from './matcher.js';
import { cleanTitle, stripMarkup } from './text.js';

const POLITE_PREFIX = /^(?:(?:hey|hi|hello|ok|okay|so|well|alright)[\s,!.]+)?(?:(?:(?:can|could|would|will) you(?: please)?|please|i(?:'d| would)? (?:like|want|need) you to|i(?:'d| would) like to|i want to)\s+)*/i;
const POLITE_SUFFIX = /[\s,.!?]*(?:please|thanks|thank you|thx)?[\s,.!?]*$/i;

const THANKS = /^(?:ok(?:ay)?,?\s*)?(?:thanks|thank you|thx|ty|cheers|great|perfect|awesome|cool|nice|got it|sounds good|that'?s all)(?:\s+(?:a lot|so much|very much|again|you|man|mate|assistant|bot|taskflow))*[\s!.]*$/i;
const GREETING = /^(?:hi|hello|hey|yo|hiya|howdy|greetings|good (?:morning|afternoon|evening)|how are you)\b[\s,!.]*(?:there|taskflow|assistant|bot|team)?[\s!.?]*$/i;
const HELP = /^(?:\/?help\b.*|what can you do.*|what can i (?:ask|say).*|how does this work.*|how do i use.*|commands|examples|who are you.*)$/i;

const COMPLETE = [
  /^(?:mark|set|flag)\s+(.*?)\s*(?:as\s+)?(?:done|complete|completed|finished)$/i,
  /^(?:(?:tick|check|cross)\s+off|(?:i(?:'ve| have|'m| am)\s+)?(?:complete|finish|finished|completed|done with|done))\s+(.+)$/i,
  /^(.+?)\s+(?:is|are|has been|have been)\s+(?:now\s+)?(?:done|complete|completed|finished)$/i,
];
const DELETE = /^(?:delete|remove|cancel|drop|scrap|clear)\s+(.+)$/i;
const RESCHEDULE_TO = /^(?:move|reschedule|postpone|push(?:\s+back)?|shift|delay|change)\s+(.+)\s+(?:to|until|till|for)\s+(.+)$/i;
const RESCHEDULE_LOOSE = /^(?:move|reschedule|postpone|push(?:\s+back)?|shift|delay)\s+(.+)$/i;
const BULK = /^(?:all|every|everything)\b/i;

const LIST_START = /^(?:pending|upcoming|overdue|outstanding|open|what(?:'s|s)?|which|show|list|display|view|see|check|give me|tell me|do i have|have i got|am i free|any|how many|my\s+(?:tasks|reminders|agenda|schedule|todos?|calendar)\b|(?:tasks|reminders|agenda|todos?)\b|(?:today|tomorrow)'?s?\s+(?:tasks|agenda|schedule|reminders))\b/i;
const LIST_TOPIC = /\b(?:tasks?|reminders?|todos?|to-do|agenda|schedule|calendar|plans?|pending|upcoming|due|have|got|on|coming|left|remaining|overdue|outstanding|busy|free|priority|done|completed|open)\b/i;

const REMINDER_PREFIXES = [
  /^remind(?:er)?s?\s+me\b[\s,:-]*(?:to\b|about\b|that\b|of\b)?\s*(.*)$/i,
  /^(?:set|create|add|make|schedule|put)\s+(?:up\s+)?(?:a|an|the|my)?\s*(?:new\s+)?reminders?\b[\s,:-]*(?:(?:for|to|about|that|called|named|titled|of)\b)?\s*(.*)$/i,
  /^reminders?\b[\s,:-]*(?:(?:to|about|for|that)\b)?\s*(.*)$/i,
  /^(?:don'?t forget|remember)\s+(?:to\s+)?(.*)$/i,
];
const TASK_PREFIXES = [
  /^(?:add|create|make|new|set\s*up|put|log|schedule|book|plan)\s+(?:a|an|the|my)?\s*(?:new\s+)?(?:task|todo|to-do|item)s?\b[\s,:-]*(?:(?:called|named|titled|for|to|about|that)\b)?\s*(.*)$/i,
  /^(?:task|todo|to-do)\b[\s,:-]*(.*)$/i,
  /^(?:add|create|schedule|book|put|log)\s+(?:a|an|the|my)?\s*(.+)$/i,
  /^(?:(?:i\s+)?(?:need|have|got|must)\s+to|(?:i\s+)?gotta|need\s+to)\s+(.+)$/i,
];
const CALENDAR_SUFFIX = /\s+(?:to|on|in|into)\s+(?:my|the)\s+(?:tasks?(?:\s+list)?|to-?do(?:\s+list)?|list|calendar|schedule)$/i;

function firstMatch(patterns, text) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match;
  }
  return null;
}

function extractPriority(text) {
  const rules = [
    [/\b(high|medium|low|normal)[- ]priority\b/i, (m) => (m[1].toLowerCase() === 'normal' ? 'medium' : m[1].toLowerCase())],
    [/\bpriority[:\s]+(high|medium|low)\b/i, (m) => m[1].toLowerCase()],
    [/\b(?:urgent(?:ly)?|asap|critical)\b/i, () => 'high'],
  ];
  for (const [pattern, toPriority] of rules) {
    const match = text.match(pattern);
    if (match) return { priority: toPriority(match), rest: text.replace(pattern, ' ').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim() };
  }
  return { priority: undefined, rest: text };
}

/** Pulls a task reference out of free text: strips a trailing date phrase and remembers the day it names. */
function extractReference(text, ctx) {
  const quoted = text.match(/["“](.+?)["”]/);
  const parsed = parseWhen(text, ctx);
  const stripped = parsed ? removeSpans(text, parsed.spans) : text;
  return {
    query: quoted ? quoted[1] : stripped,
    onDate: parsed?.when.dateCertain ? parsed.when.date : null,
    when: parsed?.when ?? null,
  };
}

function parseCreate(rest, kind, leadingPriority, ctx) {
  const { priority = leadingPriority, rest: withoutPriority } = extractPriority(rest);
  let working = withoutPriority;
  const quoted = working.match(/["“](.+?)["”]/);
  if (quoted) working = working.replace(quoted[0], ' ');

  const parsed = parseWhen(working, ctx);
  if (parsed) working = removeSpans(working, parsed.spans);
  working = working.replace(CALENDAR_SUFFIX, '');

  return { type: 'create', kind, priority, when: parsed?.when ?? null, title: cleanTitle(quoted ? quoted[1] : working) };
}

/** Maps "today / this week / next week / on friday ..." to an ISO-date range and a label for the reply. */
function listRange(text, ctx) {
  const today = DateTime.fromJSDate(ctx.now).setZone(ctx.timezone).startOf('day');
  const day = (dt) => ({ from: dt.toISODate(), to: dt.toISODate() });
  if (/\b(?:today|tonight)\b/i.test(text)) return { ...day(today), label: 'today' };
  if (/\btomorrow\b/i.test(text)) return { ...day(today.plus({ days: 1 })), label: 'tomorrow' };
  if (/\bnext week\b/i.test(text)) {
    const monday = today.plus({ weeks: 1 }).startOf('week');
    return { from: monday.toISODate(), to: monday.endOf('week').toISODate(), label: 'next week' };
  }
  if (/\bthis week\b/i.test(text)) return { from: today.toISODate(), to: today.endOf('week').toISODate(), label: 'this week' };
  if (/\bweekend\b/i.test(text)) {
    const saturday = today.startOf('week').plus({ days: 5 });
    return { from: (saturday < today ? today : saturday).toISODate(), to: saturday.plus({ days: 1 }).toISODate(), label: 'this weekend' };
  }
  const parsed = parseWhen(text, ctx);
  if (parsed?.when.dateCertain) {
    return { ...day(parsed.when.date), label: `on ${parsed.when.date.setLocale('en-US').toFormat('ccc d LLL')}` };
  }
  return { from: undefined, to: undefined, label: 'over the next month' };
}

function parseList(body, ctx) {
  const lower = body.toLowerCase();
  const range = listRange(body, ctx);
  const done = /\b(?:done|completed|finished)\b/.test(lower);
  const open = /\b(?:pending|open|outstanding|unfinished|incomplete|to-?do|to do|not done|left|remaining|overdue)\b/.test(lower);
  const priority = /\b(?:high|urgent|important)\b/.test(lower) ? 'high' : /\blow[- ]priority\b/.test(lower) ? 'low' : undefined;
  return {
    type: 'list',
    ...range,
    status: done ? 'done' : open ? 'open' : 'any',
    priority,
    kind: /\breminders?\b/.test(lower) && !/\btasks?\b/.test(lower) ? 'reminder' : undefined,
  };
}

function parseReschedule(body, ctx) {
  const split = body.match(RESCHEDULE_TO);
  if (split) {
    const target = parseWhen(split[2], ctx);
    if (target) {
      const reference = extractReference(split[1].replace(/\s+from\s+.+$/i, ''), ctx);
      return { type: 'reschedule', query: reference.query, onDate: reference.onDate, when: target.when };
    }
  }
  const loose = body.match(RESCHEDULE_LOOSE);
  if (!loose) return null;
  const { query, onDate, when } = extractReference(loose[1], ctx);
  return { type: 'reschedule', query, onDate: when ? null : onDate, when };
}

/**
 * @param {string} message
 * @param {{ now: Date, timezone: string }} ctx
 */
export function parseMessage(message, ctx) {
  const text = stripMarkup(message);
  if (THANKS.test(text)) return { type: 'thanks' };
  if (GREETING.test(text)) return { type: 'greeting' };
  const body = text.replace(POLITE_PREFIX, '').replace(POLITE_SUFFIX, '').trim();
  if (HELP.test(body)) return { type: 'help' };

  for (const pattern of COMPLETE) {
    const match = body.match(pattern);
    if (match) return { type: 'complete', ...extractReference(match[1], ctx) };
  }

  const remove = body.match(DELETE);
  if (remove) {
    if (BULK.test(remove[1])) return { type: 'unsupported' };
    const { query, onDate } = extractReference(remove[1].replace(/^(?:my|the|that|this)\s+/i, ''), ctx);
    return { type: 'delete', query, onDate };
  }

  const reschedule = parseReschedule(body, ctx);
  if (reschedule) return reschedule;

  if (LIST_START.test(body) && LIST_TOPIC.test(body)) return parseList(body, ctx);

  const { priority, rest: unprioritised } = extractPriority(body);
  const reminder = firstMatch(REMINDER_PREFIXES, unprioritised);
  if (reminder) return parseCreate(reminder[1], 'reminder', priority, ctx);
  const task = firstMatch(TASK_PREFIXES, unprioritised);
  if (task) return parseCreate(task[1], 'task', priority, ctx);

  const parsed = parseWhen(body, ctx);
  return { type: 'unknown', text: body, when: parsed?.when ?? null, title: cleanTitle(parsed ? removeSpans(body, parsed.spans) : body) };
}

/** True when the extracted reference contains no usable words ("it", "this task"). */
export function hasNoReference(query) {
  return tokenize(query).length === 0;
}
