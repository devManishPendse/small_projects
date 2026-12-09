// highlight.js core with only the languages CodeLens supports (keeps the bundle small).
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import java from 'highlight.js/lib/languages/java';
import csharp from 'highlight.js/lib/languages/csharp';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import sql from 'highlight.js/lib/languages/sql';
import bash from 'highlight.js/lib/languages/bash';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import json from 'highlight.js/lib/languages/json';

const LANGS = { javascript, typescript, python, java, csharp, go, rust, c, cpp, sql, bash, xml, css, json };
for (const [name, def] of Object.entries(LANGS)) hljs.registerLanguage(name, def);

const ALIAS = { html: 'xml', plaintext: null, regex: null };
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Highlights code and returns one safe HTML string per line. Spans that cross a line break
 * (block comments, template strings) are closed and re-opened so each line is self-contained.
 */
export function highlightLines(code, language) {
  const name = language in ALIAS ? ALIAS[language] : language;
  let html;
  try {
    html = name && hljs.getLanguage(name) ? hljs.highlight(code, { language: name, ignoreIllegals: true }).value : escapeHtml(code);
  } catch {
    html = escapeHtml(code);
  }
  const open = [];
  return html.split('\n').map((line) => {
    const prefix = open.join('');
    for (const m of line.matchAll(/<span[^>]*>|<\/span>/g)) {
      if (m[0] === '</span>') open.pop(); else open.push(m[0]);
    }
    return prefix + line + '</span>'.repeat(open.length);
  });
}
