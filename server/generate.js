// Orchestrates quiz creation: live Claude (validate -> repair/regenerate once) or the offline demo engine.
import { generateDemoQuiz } from './demo/engine.js';
import { callClaude, buildUserPrompt, hasApiKey, getModel } from './llm.js';
import { validateQuizPayload, finalizeQuiz } from './validate.js';
import { QuizError } from './errors.js';

/**
 * @param {{topic:string, sourceText:string, difficulty:string, count:number, seed?:number}} req  (already validated)
 * @param {{signal?:AbortSignal, live?:boolean, callClaude?:Function}} deps  injectable for tests
 */
export async function generateQuiz(req, { signal, live = hasApiKey(), callClaude: call = callClaude } = {}) {
  if (!live) {
    const demo = await generateDemoQuiz(req);
    return finalizeQuiz({ ...req, ...demo, model: null });
  }

  const notes = [];
  const attempt = async (prompt) => {
    const { json, stopReason } = await call(prompt, { signal });
    if (!json) {
      const why = stopReason === 'max_tokens' ? 'the reply was cut off before the JSON was complete' : 'the reply was not valid JSON';
      return { title: '', questions: [], problems: [why] };
    }
    return validateQuizPayload(json, { difficulty: req.difficulty });
  };

  let { title, questions, problems } = await attempt(buildUserPrompt(req));

  if (questions.length < req.count) {
    // One repair pass: ask only for what is missing and tell the model what went wrong.
    // A failure here (network blip, refusal) must not throw away the valid questions we already have.
    const need = req.count - questions.length;
    try {
      const second = await attempt(buildUserPrompt(req, { need, problems, have: questions.map((q) => q.question) }));
      const seen = new Set(questions.map((q) => q.question.toLowerCase()));
      for (const q of second.questions) {
        if (!seen.has(q.question.toLowerCase())) { seen.add(q.question.toLowerCase()); questions.push(q); }
      }
      title ||= second.title;
      if (second.problems.length) problems = [...problems, ...second.problems];
    } catch (err) {
      if (signal?.aborted || !questions.length) throw err;
      console.warn('[quiz] repair call failed, keeping the questions that were already valid:', err?.name, err?.message);
    }
  }

  if (!questions.length) {
    const why = problems.length ? ` (${problems[0]})` : '';
    throw new QuizError(502, 'invalid_model_output', `Claude did not return any valid questions${why}. Please try again, or ask for fewer questions.`);
  }
  if (questions.length > req.count) questions = questions.slice(0, req.count);
  if (questions.length < req.count) {
    notes.push(`Claude produced ${questions.length} valid question${questions.length === 1 ? '' : 's'} (asked for ${req.count}).`);
  }
  return finalizeQuiz({ ...req, title, questions, source: 'claude', model: getModel(), notes });
}
