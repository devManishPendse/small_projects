const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
export const WORDS_PER_MINUTE = 230;

export const countWords = (text) => (text.match(WORD) || []).length;
export const countChars = (text) => text.length;

export const readingSeconds = (words) => (words === 0 ? 0 : Math.max(1, Math.round((words / WORDS_PER_MINUTE) * 60)));

export function formatReading(seconds) {
  if (seconds <= 0) return '0 sec';
  if (seconds < 60) return `${seconds} sec`;
  const min = seconds / 60;
  return `${min < 10 ? min.toFixed(1).replace(/\.0$/, '') : Math.round(min)} min`;
}

/** Signed percent change, e.g. -25 for 100 -> 75. Returns 0 when there is no baseline. */
export function pctChange(before, after) {
  if (!before) return 0;
  return Math.round(((after - before) / before) * 100);
}

export function textStats(text) {
  const words = countWords(text);
  return { words, chars: countChars(text), seconds: readingSeconds(words) };
}
