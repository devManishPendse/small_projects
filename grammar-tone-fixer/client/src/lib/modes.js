export const MODES = [
  { id: 'formal', label: 'Formal', hint: 'Professional and polished: contractions expanded, slang replaced, courteous greeting and sign-off.' },
  { id: 'casual', label: 'Casual', hint: 'Friendly and conversational: contractions, everyday words, stiff phrasing relaxed.' },
  { id: 'short', label: 'Short', hint: 'As brief as possible: hedges, filler and pleasantries cut, facts and requests kept.' },
  { id: 'grammar', label: 'Fix grammar only', hint: 'Spelling, grammar, punctuation and capitalization only. Your tone and wording stay as they are.' },
];

export const AUDIENCES = [
  { id: 'general', label: 'General reader' },
  { id: 'executive', label: 'Executive' },
  { id: 'customer', label: 'Customer' },
  { id: 'colleague', label: 'Colleague' },
  { id: 'friend', label: 'Friend' },
];

export const INTENSITY = [
  { value: 1, label: 'Light', hint: 'smallest set of edits' },
  { value: 2, label: 'Balanced', hint: 'rewrite where it clearly helps' },
  { value: 3, label: 'Strong', hint: 'rewrite freely and thoroughly' },
];

export const TYPE_LABELS = {
  spelling: 'Spelling',
  grammar: 'Grammar',
  punctuation: 'Punctuation',
  capitalization: 'Capitalization',
  contraction: 'Contractions',
  vocabulary: 'Word choice',
  wordiness: 'Wordiness',
  tone: 'Tone',
  structure: 'Structure',
};
// hue per change type, used by the chips (see .chip in styles.css)
export const TYPE_HUES = {
  spelling: 28, grammar: 350, punctuation: 200, capitalization: 265, contraction: 170,
  vocabulary: 232, wordiness: 145, tone: 310, structure: 215,
};
