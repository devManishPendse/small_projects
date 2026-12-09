// Orchestrates one explanation request: language resolution -> (Claude | demo engine) -> validation.
import { detectLanguage, getLanguage } from './languages.js';
import { explainWithClaude, hasApiKey, MODEL } from './llm.js';
import { explainDemo } from './demo/index.js';
import { normalizeExplanation } from './schema.js';

export const lineCountOf = (code) => code.replace(/\r\n/g, '\n').split('\n').length;

export async function explain({ code, language, level }, signal) {
  const started = Date.now();
  let resolved = language;
  let confidence = 1;
  const detected = language === 'auto';
  if (detected) {
    const d = detectLanguage(code);
    resolved = d.language;
    confidence = d.confidence;
  }

  const live = hasApiKey();
  const raw = live ? await explainWithClaude({ code, language: resolved, level }, signal) : explainDemo({ code, language: resolved, level });
  const explanation = normalizeExplanation(raw, { lineCount: lineCountOf(code) });

  return {
    explanation,
    meta: {
      mode: live ? 'claude' : 'demo',
      model: live ? MODEL : null,
      language: resolved,
      languageLabel: getLanguage(resolved).label,
      detected,
      confidence,
      level,
      lineCount: lineCountOf(code),
      ms: Date.now() - started,
    },
  };
}
