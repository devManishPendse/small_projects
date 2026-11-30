// Rules provider: deterministic chat without an LLM.
//
// Flow: classify the message (intents.js) -> check what is still missing or ambiguous -> ask a short
// question, or hand the finished intent to the executor. The conversation is stateless on the server:
// a follow-up answer ("tomorrow at 5pm", "2") is matched to the earlier request by replaying the user's
// previous messages from `history` through the same deterministic steps.
import { DateTime } from 'luxon';
import { getWindow } from '../limits.js';
import { resolveEnd, resolveStart } from './dates.js';
import { formatDateTime, formatDay, formatWindow } from './format.js';
import { hasNoReference, parseMessage } from './intents.js';
import { pickCandidate } from './matcher.js';
import { clip } from './text.js';

const MAX_REPLAYED_ANSWERS = 4;
const AFFIRMATIVE = /^(?:y|yes|yeah|yep|yup|sure|ok|okay|please do|do it|go ahead|that works|sounds good)\b/i;

const EXAMPLES = [
  'remind me to call John tomorrow at 5pm',
  'add task submit report by Friday',
  'create a high priority task to review PR next Monday 10am',
  'what do I have today?  (also: tomorrow, this week, pending, high priority)',
  'mark submit report as done',
  'move call John to Friday 3pm',
  'delete call John',
];

const FALLBACK = 'I am not sure how to help with that yet. I can add tasks and reminders, show your schedule, mark tasks done, '
  + 'reschedule or delete them. Try "remind me to call John tomorrow at 5pm", or say "help" for more examples.';

function merge(previous, next) {
  if (!previous) return next;
  if (!next) return previous;
  return {
    date: next.dateCertain || !previous.dateCertain ? next.date : previous.date,
    dateCertain: previous.dateCertain || next.dateCertain,
    time: next.time ?? previous.time,
    endTime: next.endTime ?? previous.endTime,
  };
}

/**
 * Builds the rules provider bound to one request.
 * @param {{ executor: ReturnType<import('./executor.js').createExecutor>, timezone: string, now: Date }} deps
 */
export function createRulesProvider({ executor, timezone, now }) {
  const ctx = { now, timezone };
  const nowDt = DateTime.fromJSDate(now).setZone(timezone).setLocale('en-US');
  const window = getWindow(timezone, now);

  const ask = (field, question) => ({ state: 'ask', field, question });
  const ready = (extra = {}) => ({ state: 'ready', ...extra });

  // ---- what is still missing? ---------------------------------------------------------------------------------

  /** Checks a date-bearing intent against the 1-month window and (for reminders) the past. */
  function checkWhen(intent, { reminder }) {
    const start = resolveStart(intent.when);
    const range = executor.rangeProblem(start ?? intent.when.date);
    if (range) return { state: 'range', field: 'range', question: range.reply, alternative: range.alternative };
    if (reminder && start && start <= nowDt) {
      return ask('time', `${formatDateTime(start, nowDt)} has already passed. What future time should I use for the reminder?`);
    }
    return null;
  }

  async function checkCreate(intent) {
    const reminder = intent.kind === 'reminder';
    if (intent.when) {
      const problem = checkWhen(intent, { reminder });
      if (problem) return problem;
    }
    if (!intent.title) {
      return ask('title', reminder ? 'What should I remind you about?' : 'What should I call the task?');
    }
    const label = `"${clip(intent.title)}"`;
    if (reminder) {
      if (!intent.when) return ask('when', `When should I remind you about ${label}? For example "tomorrow at 5pm" or "in 2 hours".`);
      if (!intent.when.time) return ask('time', `What time on ${formatDay(intent.when.date, nowDt)} should I remind you about ${label}?`);
    } else if (!intent.when) {
      return ask('when', `When is ${label} due? For example "tomorrow", "Friday 3pm" or "12 Dec".`);
    }
    return null;
  }

  async function checkTarget(intent, action) {
    if (hasNoReference(intent.query ?? '')) return ask('query', 'Which task do you mean? Tell me its name.');
    if (intent.type === 'reschedule' && !intent.when) {
      return ask('when', `When should I move "${clip(intent.query)}" to? For example "Friday 3pm" or "tomorrow".`);
    }
    if (intent.when) {
      const problem = checkWhen(intent, { reminder: false });
      if (problem) return problem;
    }

    if (intent.pick) return ready({ task: intent.pick });
    const found = await executor.resolve({ query: intent.query, onDate: intent.onDate }, action);
    if (found.status === 'many') return { state: 'select', field: 'select', question: found.result.reply, candidates: found.candidates };
    if (found.status === 'none') return ready({ failure: found.result });

    const { task } = found;
    const start = intent.when && resolveStart(intent.when);
    if (task.kind === 'reminder' && start && start <= nowDt) {
      return ask('time', `${formatDateTime(start, nowDt)} has already passed. What future time should I use?`);
    }
    return ready({ task });
  }

  /** @returns {Promise<{state:'ask'|'range'|'select'|'ready', [key:string]: any}>} */
  async function advance(intent) {
    switch (intent.type) {
      case 'create': return (await checkCreate(intent)) ?? ready();
      case 'complete': return checkTarget(intent, 'complete');
      case 'delete':
      case 'reschedule': return checkTarget(intent, 'modify');
      default: return ready();
    }
  }

  // ---- folding a follow-up answer into the pending request ----------------------------------------------------

  function absorb(intent, answer, state) {
    const reply = parseMessage(answer, ctx);
    if (reply.type !== 'unknown') return intent;
    const next = { ...intent };

    switch (state.field) {
      case 'title':
        if (reply.title) next.title = reply.title;
        break;
      case 'query':
        if (reply.title) next.query = reply.title;
        break;
      case 'select': {
        const picked = pickCandidate(state.candidates, answer, ctx);
        if (picked) next.pick = picked;
        return next;
      }
      case 'range':
        if (AFFIRMATIVE.test(answer.trim())) {
          next.when = { ...intent.when, date: state.alternative, dateCertain: true };
          return next;
        }
        break;
      default:
        break;
    }
    if (reply.when) next.when = merge(intent.when, reply.when);
    return next;
  }

  // ---- finding the request a new message is answering ---------------------------------------------------------

  /** Replays earlier user turns; returns the still-unfinished request, or null. */
  async function recoverPending(history) {
    const userTurns = history.filter((turn) => turn.role === 'user').map((turn) => turn.content);
    const answers = [];
    for (let i = userTurns.length - 1; i >= 0; i -= 1) {
      const parsed = parseMessage(userTurns[i], ctx);
      if (parsed.type !== 'unknown') {
        let intent = parsed;
        let state = await advance(intent);
        if (state.state === 'ready') return null;
        for (const answer of answers) {
          intent = absorb(intent, answer, state);
          state = await advance(intent);
          if (state.state === 'ready') return null;
        }
        return { intent, state };
      }
      answers.unshift(userTurns[i]);
      if (answers.length > MAX_REPLAYED_ANSWERS) return null;
    }
    return null;
  }

  // ---- performing a finished request --------------------------------------------------------------------------

  function startFor(when) {
    return resolveStart(when)?.toISO() ?? when.date.toISODate();
  }

  async function perform(intent, state) {
    if (state.failure) return state.failure;
    const ref = state.task ? { task: state.task } : null;
    switch (intent.type) {
      case 'create':
        return executor.create({
          kind: intent.kind,
          title: intent.title,
          start: startFor(intent.when),
          end: resolveEnd(intent.when)?.toISO(),
          priority: intent.priority,
        });
      case 'complete': return executor.complete({ ref });
      case 'delete': return executor.remove({ ref });
      case 'reschedule': return executor.update({ ref, start: startFor(intent.when), end: resolveEnd(intent.when)?.toISO() });
      default: return executor.list(intent); // the only remaining executable intent
    }
  }

  const staticReply = (reply) => ({ reply, actions: [] });

  function staticIntentReply(intent) {
    switch (intent.type) {
      case 'greeting':
        return staticReply('Hi! I can add tasks and reminders to your calendar, show what is coming up, and mark things done. '
          + 'Try "remind me to call John tomorrow at 5pm".');
      case 'thanks':
        return staticReply('You are welcome! Let me know if there is anything else to schedule.');
      case 'help':
        return staticReply(`Here is what I can do:\n${EXAMPLES.map((example) => `- ${example}`).join('\n')}\n`
          + `I can schedule up to 1 month ahead (between ${formatWindow(window, nowDt)}).`);
      case 'unsupported':
        return staticReply('To be safe I change one task at a time. Tell me which task you mean, for example "delete call John".');
      default:
        return null;
    }
  }

  /**
   * @param {string} message  already sanitised user text
   * @param {{role:string, content:string}[]} history
   * @returns {Promise<{reply:string, actions:object[]}>}
   */
  async function respond(message, history) {
    let intent = parseMessage(message, ctx);
    if (intent.type === 'unknown') {
      const pending = await recoverPending(history);
      if (!pending) return staticReply(FALLBACK);
      intent = absorb(pending.intent, message, pending.state);
    }

    const immediate = staticIntentReply(intent);
    if (immediate) return immediate;

    const state = await advance(intent);
    return state.state === 'ready' ? perform(intent, state) : staticReply(state.question);
  }

  return { respond };
}
