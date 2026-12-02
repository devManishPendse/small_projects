// Pure export helpers (no DOM access except in download/copy/print) - also imported by the server tests.
export const LETTERS = ['A', 'B', 'C', 'D'];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function toJSON(quiz) {
  return JSON.stringify(
    {
      title: quiz.title,
      topic: quiz.topic,
      difficulty: quiz.difficulty,
      generatedAt: quiz.createdAt,
      generator: quiz.source,
      questions: quiz.questions.map(({ question, options, answerIndex, explanation, difficulty }) => ({
        question, options, answerIndex, explanation, difficulty,
      })),
    },
    null,
    2,
  );
}

export function toMarkdown(quiz, { answers = true } = {}) {
  const lines = [];
  lines.push(`# ${quiz.title}`, '');
  lines.push(`*${cap(quiz.difficulty)} difficulty - ${quiz.questions.length} questions - made with QuizForge*`, '');
  quiz.questions.forEach((q, i) => {
    lines.push(`## ${i + 1}. ${q.question}`, '');
    q.options.forEach((o, j) => lines.push(`- ${LETTERS[j]}. ${o}`));
    lines.push('');
    if (answers) {
      lines.push(`**Answer:** ${LETTERS[q.answerIndex]}. ${q.options[q.answerIndex]}`, '');
      if (q.explanation) lines.push(`> ${q.explanation}`, '');
    }
  });
  if (answers) {
    lines.push('## Answer key', '', '| # | Answer |', '|---|--------|');
    quiz.questions.forEach((q, i) => lines.push(`| ${i + 1} | ${LETTERS[q.answerIndex]} |`));
    lines.push('');
  }
  return lines.join('\n');
}

export const fileName = (quiz, ext) =>
  `${(quiz.title || 'quiz').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'quiz'}.${ext}`;

export function download(filename, text, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for non-secure contexts
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

/** Prints either the student copy or the teacher answer key (see print rules in styles.css). */
export function printSheet(kind) {
  const root = document.documentElement;
  root.setAttribute('data-print', kind);
  const clear = () => { root.removeAttribute('data-print'); window.removeEventListener('afterprint', clear); };
  window.addEventListener('afterprint', clear);
  window.print();
}
