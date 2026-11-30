// Chat assistant entry point (contract: docs/ARCHITECTURE.md -> Chat).
// Picks the provider (Claude when ANTHROPIC_API_KEY is set, otherwise the deterministic rules parser),
// falls back to rules on any LLM failure, and reports which provider actually answered.
import { AppError } from '../errors.js';
import { resolveTimezone } from '../limits.js';
import { createExecutor } from './executor.js';
import { runLlm } from './llm.js';
import { createRulesProvider } from './rules.js';
import { MAX_MESSAGE_LENGTH, stripMarkup } from './text.js';

const HISTORY_LIMIT = 10;
const ROLES = new Set(['user', 'assistant']);

/** Last N well-formed turns, sanitised and length-capped. Drops a trailing copy of the current message. */
function normaliseHistory(history, message) {
  const turns = (Array.isArray(history) ? history : [])
    .filter((turn) => turn && ROLES.has(turn.role) && typeof turn.content === 'string')
    .map((turn) => ({ role: turn.role, content: stripMarkup(turn.content).slice(0, MAX_MESSAGE_LENGTH) }))
    .filter((turn) => turn.content)
    .slice(-HISTORY_LIMIT);
  const last = turns[turns.length - 1];
  if (last?.role === 'user' && last.content === message) turns.pop();
  return turns;
}

function calendarNameFor({ mode, env }) {
  const live = mode ? mode === 'google' : Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  return live ? 'Google Calendar' : 'local calendar';
}

/**
 * @param {object} input
 * @param {string} input.message
 * @param {{role:'user'|'assistant', content:string}[]} [input.history]
 * @param {string} input.timezone  IANA zone of the user
 * @param {object} input.tasks     TaskService bound to the user's calendar
 * @param {Date} [input.now]
 * @param {Record<string,string|undefined>} [input.env]
 * @param {'google'|'demo'} [input.mode]  optional; only changes how replies name the calendar
 * @param {{ llmClient?: object, llmTimeoutMs?: number, logger?: Pick<Console,'warn'> }} [deps]  test seams
 * @returns {Promise<{ reply: string, actions: object[], tasksChanged: boolean, provider: 'claude'|'rules' }>}
 */
export async function handleChat({ message, history = [], timezone, tasks, now = new Date(), env = process.env, mode }, deps = {}) {
  const zone = resolveTimezone(timezone);
  const text = stripMarkup(message).slice(0, MAX_MESSAGE_LENGTH);
  const turns = normaliseHistory(history, text);
  const executor = createExecutor({ tasks, timezone: zone, now, calendarName: calendarNameFor({ mode, env }) });
  const summarise = (result, provider) => ({
    reply: result.reply,
    actions: result.actions,
    tasksChanged: result.actions.some((action) => action.type !== 'listed'),
    provider,
  });

  if (text && env.ANTHROPIC_API_KEY) {
    try {
      const result = await runLlm({ message: text, history: turns, timezone: zone, now, executor, env, client: deps.llmClient, timeoutMs: deps.llmTimeoutMs });
      return summarise(result, 'claude');
    } catch (error) {
      if (error instanceof AppError) throw error;
      (deps.logger ?? console).warn(`[chat] LLM provider failed (${error?.name ?? 'Error'}${error?.status ? ` ${error.status}` : ''}); using rules provider`);
    }
  }

  const rules = createRulesProvider({ executor, timezone: zone, now });
  return summarise(await rules.respond(text, turns), 'rules');
}
