// Supported languages + a small, dependency-free language detector.
// `id` is the value used by the API and by highlight.js on the client.

export const LANGUAGES = [
  { id: 'javascript', label: 'JavaScript / JSX', family: 'clike' },
  { id: 'typescript', label: 'TypeScript / TSX', family: 'clike' },
  { id: 'python', label: 'Python', family: 'python' },
  { id: 'java', label: 'Java', family: 'clike' },
  { id: 'csharp', label: 'C#', family: 'clike' },
  { id: 'go', label: 'Go', family: 'clike' },
  { id: 'rust', label: 'Rust', family: 'clike' },
  { id: 'c', label: 'C', family: 'clike' },
  { id: 'cpp', label: 'C++', family: 'clike' },
  { id: 'sql', label: 'SQL', family: 'sql' },
  { id: 'bash', label: 'Bash / Shell', family: 'bash' },
  { id: 'html', label: 'HTML', family: 'markup' },
  { id: 'css', label: 'CSS', family: 'css' },
  { id: 'json', label: 'JSON', family: 'json' },
  { id: 'regex', label: 'Regular expression', family: 'regex' },
  { id: 'plaintext', label: 'Other / plain text', family: 'generic' },
];

export const LEVELS = [
  { id: 'eli5', label: 'ELI5', hint: 'Explain like I am five: analogies, no jargon' },
  { id: 'beginner', label: 'Beginner', hint: 'New to programming: defines every term' },
  { id: 'intermediate', label: 'Intermediate', hint: 'Comfortable developer: concise and practical' },
  { id: 'expert', label: 'Expert', hint: 'Senior engineer: precise, terse, trade-offs' },
];

const byId = new Map(LANGUAGES.map((l) => [l.id, l]));
export const isLanguage = (id) => byId.has(id);
export const isLevel = (id) => LEVELS.some((l) => l.id === id);
export const getLanguage = (id) => byId.get(id) ?? byId.get('plaintext');

// Each signal adds its weight to a language when the regex matches the code.
const SIGNALS = {
  javascript: [
    [/\b(const|let)\s+[\w$]+\s*=/, 2], [/=>/, 2], [/\bfunction\b\s*[\w$]*\s*\(/, 3], [/\bconsole\.\w+\(/, 3],
    [/\bdocument\.|\bwindow\.|\brequire\(|\bmodule\.exports|\bexport\s+(default|const|function)|\bimport\s.+from\s+['"]/, 3],
    [/\buse(State|Effect|Ref|Memo|Callback)\(/, 3], [/===|!==/, 2], [/\bawait\s|\basync\s/, 1], [/\bsetTimeout\(|\bPromise\b/, 1],
  ],
  typescript: [
    [/:\s*(string|number|boolean|void|unknown|any|never)\b/, 4], [/\binterface\s+\w+\s*\{/, 4], [/\btype\s+\w+\s*=/, 4],
    [/<[A-Z]\w*(\[\])?(,\s*[\w\[\]]+)*>\s*\(/, 1], [/\bas\s+(const|unknown|string|number|any)\b/, 3], [/\benum\s+\w+/, 1], [/\breadonly\s/, 2],
  ],
  python: [
    [/^\s*(async\s+)?def\s+\w+\s*\([^\n]*\)\s*(->\s*[^:\n]+)?:(\s*$|[ \t]+\S)/m, 5], [/^\s*class\s+\w+(\([^\n]*\))?:(\s*$|[ \t]+\S)/m, 4], [/^\s*@\w+/m, 1],
    [/^\s*(from\s+[\w.]+\s+)?import\s+[\w.*, ]+\s*$/m, 2], [/\bprint\(/, 1], [/\bself\b/, 2], [/^\s*(elif|except\b.*:|with\s+.+:)/m, 3],
    [/\b(None|True|False)\b/, 2], [/\bin\s+range\(/, 2], [/f["'].*\{.+\}.*["']/, 1], [/:\s*$/m, 0.2],
  ],
  java: [
    [/\bpublic\s+(static\s+)?(final\s+)?(class|interface|enum|void|[A-Z]\w*)/, 4], [/\bSystem\.out\.print/, 5], [/\bString\[\]\s+args/, 5],
    [/\b(private|protected)\s+(static\s+)?(final\s+)?\w+/, 2], [/\bnew\s+[A-Z]\w*(<.*>)?\(/, 1], [/\bimport\s+java\./, 5], [/@Override|@Autowired/, 3], [/\bList<|\bMap<|\bArrayList</, 2],
  ],
  csharp: [
    [/\busing\s+System/, 5], [/\bnamespace\s+[\w.]+/, 4], [/\bConsole\.Write/, 5], [/\b(public|private|internal)\s+(static\s+)?(async\s+)?(Task|void|string|int|bool)\b/, 2],
    [/\bvar\s+\w+\s*=\s*new\b/, 2], [/\bTask<|\bIEnumerable<|\bList<\w+>/, 2], [/\bget;\s*(set;|private set;)/, 4], [/=>\s*[^{]/, 0.5], [/\.Where\(|\.Select\(|\.FirstOrDefault\(/, 3], [/\[HttpGet|\[Fact\]|\[Test\]/, 3],
  ],
  go: [
    [/^package\s+\w+/m, 5], [/\bfunc\s+(\([^)]*\)\s*)?\w+\s*\(/, 5], [/:=/, 3], [/\bfmt\.\w+\(/, 4], [/\bgo\s+func\b|\bchan\b|\bdefer\b/, 3], [/\bif err != nil\b/, 4], [/\bimport\s+\(/, 3], [/\bmake\(/, 1],
  ],
  rust: [
    [/\bfn\s+\w+\s*(<.*>)?\(/, 5], [/\blet\s+mut\b/, 5], [/\bimpl(\s*<.*>)?\s+\w+/, 3], [/\bprintln!\(|\bvec!\[|\bformat!\(/, 5], [/\buse\s+std::/, 5], [/->\s*(Result|Option|Self|&|u\d+|i\d+|String)/, 2], [/\bpub\s+(fn|struct|enum)/, 3], [/::new\(/, 1],
  ],
  c: [
    [/#include\s*<\w+\.h>/, 5], [/\bint\s+main\s*\(/, 4], [/\bprintf\s*\(/, 4], [/\b(malloc|free|sizeof|scanf)\s*\(/, 3], [/\bstruct\s+\w+\s*\{/, 1], [/\b(unsigned|size_t|char\s*\*)/, 2],
  ],
  cpp: [
    [/#include\s*<(iostream|vector|string|map|memory|algorithm)>/, 6], [/\bstd::/, 5], [/\bcout\s*<</, 5], [/\btemplate\s*<.*>/, 4], [/\bnamespace\s+\w+/, 1], [/\bclass\s+\w+\s*(:\s*public\s+\w+)?\s*\{/, 2], [/\bauto\s+\w+\s*=/, 1], [/::\s*\w+\(/, 1],
  ],
  sql: [
    [/^\s*(with\s+[\w"]+\s+as\s*\(|select\b)/im, 5], [/\bfrom\s+[\w."`\[\]]+/i, 2], [/\b(inner|left|right|full|cross)\s+(outer\s+)?join\b/i, 4], [/\bgroup\s+by\b|\border\s+by\b/i, 3],
    [/^\s*(insert\s+into|update\s+\w+\s+set|delete\s+from|create\s+(table|index|view)|alter\s+table|drop\s+table)\b/im, 5], [/\bwhere\b[\s\S]*(=|<|>|\blike\b|\bin\b)/i, 1], [/\bcount\(|\bsum\(|\bavg\(|\bcoalesce\(/i, 2], [/\bover\s*\(\s*partition\s+by\b/i, 3],
  ],
  bash: [
    [/^#!\/(usr\/)?bin\/(env\s+)?(ba|z|da)?sh/m, 8], [/\$\{?\w+\}?/, 2], [/^\s*(if|while)\s+\[\[?\s/m, 3], [/\bfi\b|\bdone\b|\besac\b|\bthen\b/, 2], [/\|\s*(grep|awk|sed|sort|uniq|xargs|head|tail|wc|cut)\b/, 4],
    [/^\s*(echo|export|cd|mkdir|chmod|sudo|apt|npm|git|curl|wget|rm|cp|mv)\s/m, 2], [/\bset\s+-[euxo]+/, 4], [/\bfor\s+\w+\s+in\b.*;\s*do|\bdo$/m, 3], [/\$\(.+\)/, 2],
  ],
  html: [
    [/<!doctype html>/i, 8], [/<(html|head|body|div|span|section|nav|header|footer|main|ul|li|a|p|h[1-6]|form|input|button|img)\b[^>]*>/i, 4], [/<\/\w+>/, 2], [/\bclass="[^"]*"/, 2],
  ],
  css: [
    [/\{\s*[\w-]+\s*:[^{};]+[;}]/, 4], [/^\s*[\w-]+\s*:\s*[^;{}]+;\s*$/m, 2], [/@media\b|@keyframes\b|@import\b/, 4], [/\b(display|margin|padding|color|background|font-size|flex|grid)\s*:/, 3], [/:root\s*\{|--[\w-]+\s*:/, 3],
  ],
  json: [
    [/^\s*[\[{][\s\S]*[\]}]\s*$/, 2], [/"[^"\n]+"\s*:\s*("|\d|true|false|null|\[|\{)/, 4],
  ],
};

const DETECT_SAMPLE = 8000;

/** @returns {{language: string, confidence: number}} */
export function detectLanguage(code) {
  const text = String(code ?? '');
  if (!text.trim()) return { language: 'plaintext', confidence: 0 };

  // A lone regex literal or an obvious pattern like ^...$ on a single line.
  const single = text.trim();
  if (!single.includes('\n') && (/^\/(?:[^/\\\n]|\\.)+\/[dgimsuyv]*$/.test(single) || (/^\^.*\$$/.test(single) && !/\s{2,}/.test(single)))) {
    return { language: 'regex', confidence: 0.8 };
  }

  // JSON is strict: if it parses, it is JSON.
  if (/^[\[{]/.test(single)) {
    try {
      JSON.parse(single);
      return { language: 'json', confidence: 0.95 };
    } catch { /* not JSON */ }
  }

  // Scoring only needs a sample; this also bounds regex work on huge pasted blobs.
  const sample = text.length > DETECT_SAMPLE ? text.slice(0, DETECT_SAMPLE) : text;
  const scores = {};
  for (const [lang, signals] of Object.entries(SIGNALS)) {
    scores[lang] = signals.reduce((sum, [re, w]) => sum + (re.test(sample) ? w : 0), 0);
  }
  // TypeScript is JavaScript plus types; keep the plain JS signal as a baseline for it.
  if (scores.typescript > 0) scores.typescript += scores.javascript * 0.8;
  // C-family tie-breaks.
  if (scores.cpp > 0) scores.cpp += scores.c * 0.5;
  // Many SQL keywords also appear in prose; require a clear signal.
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [best, bestScore] = ranked[0];
  const second = ranked[1]?.[1] ?? 0;
  if (bestScore < 3) return { language: 'plaintext', confidence: 0.1 };
  const confidence = Math.min(0.98, 0.45 + (bestScore - second) / Math.max(bestScore, 1) * 0.5);
  return { language: best, confidence: Number(confidence.toFixed(2)) };
}
