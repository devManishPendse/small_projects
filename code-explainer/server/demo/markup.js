// Rule-based analysis for HTML, CSS and JSON.
import { Builder, pick, tick, listify, clip, plural, uniq, lineIndexer } from './common.js';

const NO_COMPLEXITY = { applicable: false, time: '', space: '', explanation: '' };
const blankFacts = (extra = {}) => ({ functions: [], classes: [], loops: 0, conditionals: 0, tries: 0, throws: 0, awaits: 0, activities: new Set(), glossaryExtra: new Set(), hasWork: false, selfCalls: 0, closures: [], ...extra });

export function analyzeMarkup(input) {
  if (input.language === 'css') return analyzeCss(input);
  if (input.language === 'json') return analyzeJson(input);
  return analyzeHtml(input);
}

/* ============================================================== HTML */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const TAG_INFO = {
  header: ['page header', 'the top section, usually holding the logo and navigation'], nav: ['navigation menu', 'a group of links for moving around the site'], main: ['main content', 'the primary content of the page'],
  section: ['section', 'a themed group of content'], article: ['article', 'a self-contained piece of content'], aside: ['sidebar', 'side content related to the main content'], footer: ['page footer', 'closing information such as copyright and links'],
  form: ['form', 'a way for visitors to send information'], ul: ['bulleted list', 'a list of items'], ol: ['numbered list', 'an ordered list of items'], table: ['table', 'data arranged in rows and columns'],
  div: ['container', 'a generic box used to group things for layout or styling'], script: ['script', 'JavaScript that makes the page interactive'], style: ['style block', 'CSS rules for the page'], img: ['image', 'a picture'], button: ['button', 'something to click'],
  h1: ['main heading', 'the top-level title'], h2: ['heading', 'a section title'], h3: ['subheading', 'a sub-section title'], p: ['paragraph', 'a block of text'], a: ['link', 'a clickable link'],
};

function parseHtml(code) {
  const lineAt = lineIndexer(code);
  const root = { tag: '#root', children: [], attrs: {}, startLine: 0, endLine: code.split('\n').length - 1 };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^<>"'])*)>/gi; // `<` is excluded from bare attribute text so a run of unclosed tags cannot rescan the rest of the input
  let m;
  let last = 0;
  const doc = { doctype: null };
  while ((m = re.exec(code))) {
    const text = code.slice(last, m.index).trim();
    if (text) stack[stack.length - 1].text = ((stack[stack.length - 1].text ?? '') + ' ' + text).trim();
    last = re.lastIndex;
    if (m[0].startsWith('<!--')) continue;
    if (/^<!doctype/i.test(m[0])) { doc.doctype = m[0]; continue; }
    const line = lineAt(m.index);
    if (m[1]) {
      const tag = m[1].toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].tag === tag) { stack[k].endLine = lineAt(m.index); stack.length = k; break; }
      continue;
    }
    const tag = m[2].toLowerCase();
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+))?/g)) attrs[a[1].toLowerCase()] = a[3] ?? a[4] ?? a[2]?.replace(/^["']|["']$/g, '') ?? '';
    const el = { tag, attrs, children: [], startLine: line, endLine: lineAt(m.index + m[0].length - 1), parent: stack[stack.length - 1] };
    stack[stack.length - 1].children.push(el);
    const selfClose = /\/\s*$/.test(m[3]) || VOID.has(tag);
    if (!selfClose && stack.length < 200) {
      stack.push(el);
      if (tag === 'script' || tag === 'style') { // raw text content
        const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
        const rest = code.slice(re.lastIndex);
        const c = closeRe.exec(rest);
        if (c) { el.raw = rest.slice(0, c.index); re.lastIndex += c.index; last = re.lastIndex; }
      }
    }
  }
  return { root, doc };
}

function* walkEls(root) {
  // iterative (pre-order) so very deep documents cannot overflow the call stack
  const stack = [...root.children].reverse();
  while (stack.length) {
    const el = stack.pop();
    yield el;
    for (let k = el.children.length - 1; k >= 0; k--) stack.push(el.children[k]);
  }
}

function analyzeHtml({ code, lines, level }) {
  const b = new Builder(level, lines.length);
  const { root, doc } = parseHtml(code);
  const F = blankFacts();
  const all = [...walkEls(root)];
  const count = (tag) => all.filter((e) => e.tag === tag).length;
  const html = all.find((e) => e.tag === 'html');
  const head = all.find((e) => e.tag === 'head');
  const body = all.find((e) => e.tag === 'body');
  const title = all.find((e) => e.tag === 'title')?.text;
  const h1 = all.find((e) => e.tag === 'h1')?.text;

  if (doc.doctype) b.step(0, 0, 'Doctype', pick(level, { e: 'The very first line says "this is a modern web page".', b: 'The doctype tells the browser to use modern standards mode when rendering.', i: 'HTML5 doctype.', x: '<!doctype html>: standards mode.' }), 5);
  if (head) {
    const parts = [];
    if (title) parts.push(`the title “${clip(title, 40)}”`);
    const metas = all.filter((e) => e.tag === 'meta').length;
    if (metas) parts.push(plural(metas, 'meta tag'));
    const links = all.filter((e) => e.tag === 'link' && e.parent === head).length;
    if (links) parts.push(plural(links, 'linked file'));
    b.step(head.startLine, head.endLine, 'Head', pick(level, { e: `The back room of the page: it holds information about the page${parts.length ? ` (${parts.join(', ')})` : ''} that visitors do not see directly.`, b: `The <head> holds settings and information about the page rather than visible content: ${parts.join(', ') || 'nothing yet'}.`, i: `<head>: ${parts.join(', ') || 'empty'}.`, x: `<head> with ${parts.join(', ') || 'no metadata'}.` }), 2);
  }
  const container = body ?? html ?? root;
  const describe = (el) => {
    const kids = [...walkEls(el)];
    const c = (tag) => kids.filter((k) => k.tag === tag).length;
    const bits = [];
    if (c('a')) bits.push(plural(c('a'), 'link'));
    if (c('button')) bits.push(plural(c('button'), 'button'));
    if (c('input') + c('select') + c('textarea')) bits.push(plural(c('input') + c('select') + c('textarea'), 'form field'));
    if (c('img')) bits.push(plural(c('img'), 'image'));
    if (c('li')) bits.push(plural(c('li'), 'list item'));
    const heading = kids.find((k) => /^h[1-6]$/.test(k.tag))?.text;
    if (heading) bits.unshift(`a heading “${clip(heading, 30)}”`);
    if (c('p')) bits.push(plural(c('p'), 'paragraph'));
    return bits;
  };
  const interesting = [];
  const collect = (el, depth) => {
    for (const c of el.children) {
      if (['header', 'nav', 'main', 'section', 'article', 'aside', 'footer', 'form', 'table', 'ul', 'ol', 'script', 'style', 'div'].includes(c.tag) && !(c.tag === 'script' && !c.raw?.trim() && c.attrs.src)) {
        interesting.push({ el: c, depth });
        if (['main', 'section', 'div', 'body', 'article'].includes(c.tag) && depth < 2) collect(c, depth + 1);
      } else if (c.children.length && depth < 2) collect(c, depth + 1);
    }
  };
  collect(container, 0);
  for (const { el, depth } of interesting.slice(0, 14)) {
    const [name, what] = TAG_INFO[el.tag] ?? [el.tag, 'an element'];
    const bits = describe(el);
    const cls = el.attrs.class ? ` (class “${clip(el.attrs.class, 24)}”)` : el.attrs.id ? ` (id “${el.attrs.id}”)` : '';
    if (el.tag === 'script') {
      F.activities.add('dom');
      b.step(el.startLine, el.endLine, el.attrs.src ? 'Script file' : 'Inline script', pick(level, { e: 'A little program that makes the page do things when you click or type.', b: el.attrs.src ? `Loads the JavaScript file ${tick(el.attrs.src)} to make the page interactive.` : 'Inline JavaScript that makes the page interactive.', i: el.attrs.src ? `Script ${tick(el.attrs.src)}.` : `Inline script (${plural(el.endLine - el.startLine + 1, 'line')}).`, x: el.attrs.src ? `<script src=${el.attrs.src}${el.attrs.defer !== undefined ? ' defer' : ''}${el.attrs.type ? ' type=' + el.attrs.type : ''}>.` : 'Inline <script>.' }), 3);
      continue;
    }
    if (el.tag === 'style') { b.step(el.startLine, el.endLine, 'Style block', pick(level, { e: 'Instructions for how the page should look: colours, sizes and spacing.', b: 'A <style> block with CSS that controls how this page looks.', i: `Embedded CSS (${plural(el.endLine - el.startLine + 1, 'line')}).`, x: 'Embedded <style>.' }), 3); continue; }
    b.step(el.startLine, el.endLine, name[0].toUpperCase() + name.slice(1), pick(level, {
      e: `This is a ${name}${cls}: ${what}.${bits.length ? ` Inside it: ${listify(bits.map((x) => x.replace(/`/g, '')), 3).replace(/`/g, '')}.` : ''}`,
      b: `A <${el.tag}> element${cls} - ${what}.${bits.length ? ` It contains ${bits.slice(0, 4).join(', ')}.` : ''}`,
      i: `<${el.tag}>${cls}${bits.length ? `: ${bits.slice(0, 4).join(', ')}` : ''}.`,
      x: `<${el.tag}>${el.attrs.role ? ` role=${el.attrs.role}` : ''}${cls}${bits.length ? ` - ${bits.slice(0, 3).join(', ')}` : ''}.`,
    }), depth === 0 ? 2 : 3);
  }

  // ---- bugs
  const ids = {};
  const labelsFor = new Set(all.filter((e) => e.tag === 'label' && e.attrs.for).map((e) => e.attrs.for));
  let prevLevel = 0;
  for (const el of all) {
    const line = el.startLine;
    if (el.attrs.id) { if (ids[el.attrs.id]) b.bug('bug', line, `Duplicate id “${el.attrs.id}”. IDs must be unique; labels, anchors and scripts will only find one of them.`, `dup${el.attrs.id}`); ids[el.attrs.id] = true; }
    if (el.tag === 'img' && el.attrs.alt === undefined) b.bug('warning', line, 'This <img> has no alt attribute, so screen readers cannot describe it (and SEO suffers). Add alt text, or alt="" if purely decorative.', `alt${line}`);
    if (el.tag === 'a' && el.attrs.target === '_blank' && !/noopener|noreferrer/.test(el.attrs.rel ?? '')) b.bug('info', line, 'target="_blank" without rel="noopener noreferrer" lets the opened page access window.opener in older browsers. Add the rel attribute.', `blank${line}`);
    if (el.tag === 'a' && (!el.attrs.href || el.attrs.href === '#')) b.bug('info', line, 'A link with an empty or "#" href does not go anywhere. If it triggers an action use a <button>.', `href${line}`);
    if (['input', 'select', 'textarea'].includes(el.tag) && !['hidden', 'submit', 'button', 'reset', 'image'].includes(el.attrs.type ?? '') && !el.attrs['aria-label'] && !el.attrs['aria-labelledby'] && !(el.attrs.id && labelsFor.has(el.attrs.id)) && !(function hasLabelParent(e) { let p = e.parent; while (p) { if (p.tag === 'label') return true; p = p.parent; } return false; })(el)) b.bug('warning', line, `This <${el.tag}> has no associated <label> (or aria-label), so assistive technology cannot tell users what to type.`, `label${line}`);
    if (el.attrs.style !== undefined) b.bug('info', line, 'Inline style attribute: styles are hard to reuse and override. Move them into a stylesheet.', `inline${line}`);
    if (/^on\w+/.test(Object.keys(el.attrs).join(' '))) b.bug('info', line, 'Inline event handler attributes (onclick=...) mix behaviour into markup and block strict Content-Security-Policy. Use addEventListener.', `onclick${line}`);
    if (['center', 'font', 'marquee', 'blink'].includes(el.tag)) b.bug('warning', line, `<${el.tag}> is obsolete HTML. Use CSS for presentation.`, `obs${el.tag}`);
    if (el.tag === 'button' && !el.attrs.type && all.some((f) => f.tag === 'form' && f.startLine <= line && f.endLine >= line)) b.bug('info', line, 'A <button> inside a form defaults to type="submit". Set type="button" if it should not submit.', `btntype${line}`);
    if (el.tag === 'script' && head && el.parent === head && el.attrs.src && el.attrs.defer === undefined && el.attrs.async === undefined && el.attrs.type !== 'module') b.bug('info', line, 'A blocking <script src> in <head> delays rendering. Add defer (or place it at the end of <body>).', `defer${line}`);
    const hm = /^h([1-6])$/.exec(el.tag);
    if (hm) { const lv = Number(hm[1]); if (prevLevel && lv > prevLevel + 1) b.bug('info', line, `Heading level jumps from h${prevLevel} to h${lv}. Keep levels sequential so the outline makes sense to screen-reader users.`, `hlevel${line}`); prevLevel = lv; }
  }
  if (count('h1') > 1) b.bug('info', null, 'There is more than one <h1>. Most pages should have a single main heading.', 'manyh1');
  if (html && !html.attrs.lang) b.bug('warning', html.startLine, 'The <html> element has no lang attribute. Screen readers and search engines use it to pick the right language.', 'lang');
  if (head && !all.some((e) => e.tag === 'meta' && e.attrs.name === 'viewport')) b.bug('warning', head.startLine, 'There is no <meta name="viewport"> tag, so mobile browsers will render the page zoomed out. Add `width=device-width, initial-scale=1`.', 'viewport');
  if (head && !title) b.bug('warning', head.startLine, 'The page has no <title>, which is what shows in browser tabs and search results.', 'title');
  if (!doc.doctype && (html || head)) b.bug('warning', 0, 'Missing <!doctype html>: browsers fall back to quirks mode and render inconsistently.', 'doctype');

  const divs = count('div');
  const semantic = ['header', 'nav', 'main', 'section', 'article', 'aside', 'footer'].filter((t) => count(t));
  if (divs > 5 && semantic.length < 2) b.improve(null, 'Replace generic <div> wrappers with semantic elements (header, nav, main, section, footer); it improves accessibility and SEO.', 'semantic');
  if (head && !all.some((e) => e.tag === 'meta' && e.attrs.name === 'description')) b.improve(null, 'Add a <meta name="description"> for search engine snippets.', 'desc');
  if (count('img') && !all.some((e) => e.tag === 'img' && e.attrs.loading)) b.improve(null, 'Add loading="lazy" and explicit width/height to images below the fold to speed up the page and avoid layout shift.', 'imgperf');
  if (all.some((e) => e.tag === 'form')) b.improve(null, 'Add `required`, `type` and `autocomplete` attributes to form fields so the browser validates and autofills for you.', 'formattrs');

  const bits = [];
  if (h1) bits.push(`headed “${clip(h1, 40)}”`);
  const interactive = count('a') + count('button') + count('input');
  const narrative = {
    summary: `An HTML page${title ? ` titled “${clip(title, 40)}”` : ''} with ${plural(all.length, 'element')}${semantic.length ? `, including ${listify(semantic, 3).replace(/`/g, '')}` : ''}${interactive ? ` and ${plural(interactive, 'interactive control')}` : ''}.`,
    whatItDoes: pick(level, {
      e: `This is the skeleton of a web page. HTML is like the bones of a body: it says what is on the page (headings, words, pictures, buttons) but not how pretty it looks. ${h1 ? `The big title says “${clip(h1, 40)}”.` : ''}`,
      b: `HTML describes the structure of a web page using tags. This page${title ? ` is titled “${clip(title, 40)}” and` : ''} has ${plural(count('a'), 'link')}, ${plural(count('button'), 'button')}, ${plural(count('img'), 'image')} and ${plural(count('p'), 'paragraph')}. The browser reads it top to bottom and builds the page from the nested tags.`,
      i: `${plural(all.length, 'element')}${semantic.length ? `; landmarks: ${semantic.join(', ')}` : '; no semantic landmarks'}; ${plural(count('script'), 'script')}, ${plural(count('form'), 'form')}.`,
      x: `DOM of ${plural(all.length, 'element')}; landmarks: ${semantic.join(', ') || 'none'}; ${plural(count('script'), 'script')}; ${plural(Object.keys(ids).length, 'id')}.`,
    }),
  };
  return { steps: b.finalSteps(), bugs: b.bugs, improvements: b.improvements, facts: F, narrative, complexity: NO_COMPLEXITY, skipIdioms: true };
}

/* ============================================================== CSS */
const PROP = {
  display: (v) => ({ flex: 'lays its children out with flexbox', grid: 'lays its children out on a grid', none: 'is hidden completely', block: 'is a block that takes the full width', 'inline-block': 'flows inline but can be sized', inline: 'flows inline with text', 'inline-flex': 'is an inline flexbox' }[v] ?? `uses display ${v}`),
  'flex-direction': (v) => (v.startsWith('column') ? 'stacks children vertically' : 'puts children in a row'),
  gap: (v) => `leaves ${v} between children`, 'justify-content': (v) => `distributes children along the main axis (${v})`, 'align-items': (v) => `aligns children on the cross axis (${v})`,
  padding: (v) => `has ${v} of inner spacing`, margin: (v) => `has ${v} of outer spacing`, border: (v) => `draws a border (${v})`, 'border-radius': (v) => `has rounded corners (${v})`,
  background: (v) => `has the background ${v}`, 'background-color': (v) => `has the background colour ${v}`, color: (v) => `uses the text colour ${v}`, 'font-size': (v) => `sets the text size to ${v}`, 'font-weight': (v) => `uses font weight ${v}`,
  'box-shadow': () => 'casts a shadow', transition: (v) => `animates changes (${clip(v, 40)})`, transform: (v) => `is transformed (${clip(v, 40)})`, opacity: (v) => `has opacity ${v}`, width: (v) => `is ${v} wide`, height: (v) => `is ${v} tall`,
  'max-width': (v) => `is at most ${v} wide`, position: (v) => `is positioned ${v}`, overflow: (v) => `handles overflow with ${v}`, cursor: (v) => `shows the ${v} cursor`, 'z-index': (v) => `stacks at level ${v}`, 'grid-template-columns': (v) => `defines grid columns (${clip(v, 40)})`,
  'text-align': (v) => `aligns text ${v}`, 'line-height': (v) => `sets line height ${v}`, outline: (v) => `sets the focus outline to ${v}`, animation: (v) => `plays the animation ${clip(v, 30)}`, 'flex-wrap': (v) => `children ${v === 'wrap' ? 'wrap onto new lines' : v}`,
};

function describeSelector(sel) {
  const s = sel.trim().replace(/\s+/g, ' ');
  if (s === ':root') return 'the document root (where global CSS variables live)';
  if (s === '*') return 'every element';
  if (s === 'body' || s === 'html') return `the whole ${s === 'body' ? 'page body' : 'document'}`;
  const parts = s.split(/\s*,\s*/);
  const one = (p) => {
    let m;
    if ((m = /^\.([\w-]+)(:[\w-]+(?:\([^)]*\))?)?$/.exec(p))) return `elements with class “${m[1]}”${m[2] ? ` ${pseudo(m[2])}` : ''}`;
    if ((m = /^#([\w-]+)(:[\w-]+)?$/.exec(p))) return `the element with id “${m[1]}”${m[2] ? ` ${pseudo(m[2])}` : ''}`;
    if ((m = /^([a-z][\w-]*)(:[\w-]+(?:\([^)]*\))?)?$/i.exec(p))) return `every <${m[1]}>${m[2] ? ` ${pseudo(m[2])}` : ''}`;
    if (/>/.test(p)) return `direct children matching “${p}”`;
    if (/\s/.test(p)) return `“${p}” (nested inside its ancestors)`;
    return `“${p}”`;
  };
  return parts.map(one).join(', and ');
}
const pseudo = (p) => ({ ':hover': 'when hovered', ':focus': 'when focused', ':focus-visible': 'when keyboard-focused', ':active': 'while pressed', ':first-child': 'when first child', ':last-child': 'when last child', ':disabled': 'when disabled', '::before': '(generated content before)', '::after': '(generated content after)' }[p] ?? (/^:nth/.test(p) ? `when it matches ${p}` : `(${p})`));

function analyzeCss({ code, lines, level }) {
  const b = new Builder(level, lines.length);
  const F = blankFacts();
  // strip comments but keep newlines
  const clean = code.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const lineOf = lineIndexer(clean);
  const rules = [];
  const parseBlock = (from, to, parent) => {
    let i = from;
    while (i < to) {
      const open = clean.indexOf('{', i);
      const semi = clean.indexOf(';', i);
      if (open === -1 || open >= to) break;
      if (semi !== -1 && semi < open && /^\s*@/.test(clean.slice(i, semi))) { rules.push({ type: 'at', head: clean.slice(i, semi).trim(), startLine: lineOf(i + clean.slice(i).search(/\S/)), endLine: lineOf(semi), parent }); i = semi + 1; continue; }
      let depth = 1; let j = open + 1;
      while (j < to && depth) { if (clean[j] === '{') depth++; else if (clean[j] === '}') depth--; j++; }
      const head = clean.slice(i, open).trim();
      const startIdx = i + clean.slice(i).search(/\S/);
      const bodyText = clean.slice(open + 1, j - 1);
      if (head.startsWith('@') && !/^@(font-face|page|property)/.test(head)) {
        const at = { type: 'at', head, startLine: lineOf(startIdx), endLine: lineOf(j - 1), parent, children: [] };
        rules.push(at);
        if (/^@(media|supports|layer|container)/.test(head)) parseBlock(open + 1, j - 1, at);
        else if (/^@keyframes/.test(head)) at.frames = [...bodyText.matchAll(/(\d+%|from|to)\s*\{/g)].map((x) => x[1]);
      } else {
        const decls = bodyText.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const k = d.indexOf(':'); return k > 0 ? { prop: d.slice(0, k).trim().toLowerCase(), value: d.slice(k + 1).trim() } : null; }).filter(Boolean);
        rules.push({ type: 'rule', selector: head, decls, startLine: lineOf(startIdx), endLine: lineOf(j - 1), parent });
      }
      i = j;
    }
  };
  parseBlock(0, clean.length, null);
  const styleRules = rules.filter((r) => r.type === 'rule');
  F.rules = styleRules.length;

  const sel = new Map();
  for (const r of rules) {
    if (r.type === 'at') {
      if (/^@media/.test(r.head)) {
        const cond = r.head.replace(/^@media\s*/, '');
        const w = /(max|min)-width:\s*([\w.]+)/.exec(cond);
        const dark = /prefers-color-scheme:\s*dark/.test(cond);
        const reduced = /prefers-reduced-motion/.test(cond);
        const phrase = dark ? 'when the visitor prefers a dark colour scheme' : reduced ? 'when the visitor asks for reduced motion' : w ? `on screens ${w[1] === 'max' ? 'up to' : 'at least'} ${w[2]} wide` : `when ${cond}`;
        b.step(r.startLine, r.endLine, 'Media query', pick(level, { e: `A special set of rules that only applies ${phrase}, like a different outfit for rainy days.`, b: `A media query: the rules inside apply only ${phrase}. This is how pages adapt to different devices and preferences.`, i: `@media ${tick(cond)} - ${phrase}.`, x: `@media ${cond}.` }), 2);
      } else if (/^@keyframes/.test(r.head)) {
        b.step(r.startLine, r.endLine, 'Animation', pick(level, { e: 'A recipe for movement: how something changes step by step.', b: `Defines the animation ${tick(r.head.replace('@keyframes ', ''))} with ${plural((r.frames ?? []).length, 'keyframe')}.`, i: `${r.head} (${(r.frames ?? []).join(', ')}).`, x: `${r.head}.` }), 3);
      } else {
        b.step(r.startLine, r.endLine, r.head.split(/\s/)[0], pick(level, { e: `A special instruction: ${tick(clip(r.head, 40))}.`, b: `At-rule ${tick(clip(r.head, 60))}.`, i: `${tick(clip(r.head, 60))}.`, x: clip(r.head, 60) }), 3);
      }
      continue;
    }
    const phrases = r.decls.map((d) => (PROP[d.prop] ? PROP[d.prop](d.value.replace(/\s*!important/, '')) : /^--/.test(d.prop) ? `defines the variable ${d.prop} as ${clip(d.value, 24)}` : `sets ${d.prop} to ${clip(d.value, 24)}`));
    if (r.decls.some((d) => d.prop.startsWith('--'))) F.glossaryExtra.add('CSS variable');
    const target = describeSelector(r.selector);
    const shown = phrases.slice(0, 4).join(', ');
    const more = phrases.length > 4 ? `, plus ${phrases.length - 4} more` : '';
    b.step(r.startLine, r.endLine, clip(r.selector.replace(/\s+/g, ' '), 28), pick(level, {
      e: `Rules for ${target}: ${shown || 'nothing yet'}${more}.`,
      b: `Styles ${target}. They ${phrases.length ? phrases.slice(0, 4).join('; ') : 'have no declarations'}${more}.`,
      i: `${tick(clip(r.selector, 30))}: ${phrases.slice(0, 4).join('; ')}${more}.`,
      x: `${clip(r.selector, 30)} { ${r.decls.slice(0, 4).map((d) => d.prop).join(', ')}${r.decls.length > 4 ? ', …' : ''} }${r.parent ? ' (nested in at-rule)' : ''}`,
    }), r.parent ? 4 : r.selector.trim() === ':root' ? 2 : 3);
    // bugs
    const seen = new Set();
    for (const d of r.decls) {
      if (seen.has(d.prop) && !/^(background|display|width|height)$/.test(d.prop) === false) {}
      if (seen.has(d.prop)) b.bug('info', r.startLine, `${d.prop} is declared more than once in ${tick(clip(r.selector, 30))}; only the last value wins.`, `dupprop${r.startLine}${d.prop}`);
      seen.add(d.prop);
      if (/!important/.test(d.value)) b.bug('info', r.startLine, `!important on ${d.prop} overrides normal specificity and makes later overrides painful. Fix the selector order/specificity instead.`, `imp${r.startLine}${d.prop}`);
      if (d.prop === 'outline' && /^(none|0)\b/.test(d.value)) b.bug('warning', r.startLine, 'Removing the outline hides the keyboard focus indicator. Provide a visible replacement (for example with :focus-visible).', `outline${r.startLine}`);
      if (d.prop === 'transition' && /\ball\b/.test(d.value)) b.bug('info', r.startLine, '`transition: all` animates every property, including expensive ones. List only the properties you animate.', `transall${r.startLine}`);
      if (d.prop === 'font-size' && /px$/.test(d.value)) b.improve(r.startLine, 'Use rem for font sizes so text respects the user\'s browser font-size setting.', 'rem');
      if (d.prop === 'width' && /100vw/.test(d.value)) b.bug('info', r.startLine, '100vw includes the scrollbar width and can cause horizontal scrolling. Use 100% instead.', `vw${r.startLine}`);
      if (/^#[0-9a-f]+$/i.test(d.value) && ![4, 5, 7, 9].includes(d.value.length)) b.bug('bug', r.startLine, `${d.value} is not a valid hex colour (use 3, 4, 6 or 8 digits).`, `hex${r.startLine}`);
      if (d.prop === 'z-index' && Number(d.value) >= 1000) b.bug('info', r.startLine, `z-index ${d.value} suggests a stacking-order arms race. Define a small scale of layers (CSS variables) instead.`, `z${r.startLine}`);
    }
    if (!r.decls.length) b.bug('info', r.startLine, `The rule for ${tick(clip(r.selector, 30))} is empty.`, `empty${r.startLine}`);
    if (/(^|[\s,>+~])#[\w-]/.test(r.selector)) b.bug('info', r.startLine, 'ID selectors have very high specificity and are hard to override. Prefer classes.', `id${r.startLine}`);
    const key = r.selector.replace(/\s+/g, ' ');
    if (sel.has(key) && !r.parent) b.bug('info', r.startLine, `The selector ${tick(clip(key, 30))} appears more than once (first on line ${sel.get(key) + 1}). Merge the rules to keep behaviour predictable.`, `dupsel${key}`);
    if (!r.parent) sel.set(key, r.startLine);
  }
  // improvements
  const colors = {};
  for (const r of styleRules) for (const d of r.decls) for (const m of d.value.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)) colors[m[0].toLowerCase()] = (colors[m[0].toLowerCase()] ?? 0) + 1;
  const repeated = Object.entries(colors).filter(([, n]) => n >= 2).map(([c]) => c);
  if (repeated.length && !rules.some((r) => r.type === 'rule' && r.selector === ':root')) b.improve(null, `The colour${repeated.length > 1 ? 's' : ''} ${repeated.slice(0, 3).join(', ')} repeat${repeated.length > 1 ? '' : 's'}. Define them once as CSS variables (--accent: ...) in :root.`, 'vars');
  if (rules.some((r) => r.type === 'rule' && r.decls.some((d) => /^(transition|animation)/.test(d.prop))) && !rules.some((r) => r.type === 'at' && /reduced-motion/.test(r.head))) b.improve(null, 'Respect users who prefer less motion: wrap animations in `@media (prefers-reduced-motion: no-preference)` or disable them under `prefers-reduced-motion: reduce`.', 'motion');
  if (rules.some((r) => r.type === 'rule' && /:hover/.test(r.selector)) && !rules.some((r) => r.type === 'rule' && /:focus/.test(r.selector))) b.improve(null, 'Elements that react to :hover should also have a :focus-visible style so keyboard users get the same feedback.', 'focus');

  const props = uniq(styleRules.flatMap((r) => r.decls.map((d) => d.prop)));
  const usesFlex = styleRules.some((r) => r.decls.some((d) => d.prop === 'display' && /flex/.test(d.value)));
  const narrative = {
    summary: `A stylesheet with ${plural(styleRules.length, 'rule')}${rules.some((r) => r.type === 'at' && /@media/.test(r.head)) ? ' and responsive media queries' : ''} that styles ${listify(uniq(styleRules.map((r) => r.selector.split(/[\s,:>]/)[0]).filter(Boolean)), 3).replace(/`/g, '')}${usesFlex ? ' using flexbox' : ''}.`,
    whatItDoes: pick(level, {
      e: `CSS is the "make it pretty" language for web pages. HTML says what is on the page; CSS says what colour, how big, and where. This file describes ${plural(styleRules.length, 'style')} for different parts of the page.`,
      b: `CSS controls how a web page looks. Each rule picks some elements with a selector (like ${tick(styleRules[0]?.selector ?? '.card')}) and sets properties inside curly braces. This stylesheet has ${plural(styleRules.length, 'rule')} touching ${plural(props.length, 'different property', 'different properties')}${usesFlex ? ', and it uses flexbox to arrange items' : ''}.`,
      i: `${plural(styleRules.length, 'rule')}, ${plural(props.length, 'distinct property', 'distinct properties')}${usesFlex ? ', flexbox layout' : ''}${rules.some((r) => r.type === 'at' && /@media/.test(r.head)) ? ', responsive breakpoints' : ''}.`,
      x: `${plural(styleRules.length, 'rule')} / ${plural(props.length, 'property', 'properties')}; at-rules: ${uniq(rules.filter((r) => r.type === 'at').map((r) => r.head.split(/\s/)[0])).join(', ') || 'none'}.`,
    }),
  };
  return { steps: b.finalSteps(), bugs: b.bugs, improvements: b.improvements, facts: F, narrative, complexity: NO_COMPLEXITY, skipIdioms: true };
}

/* ============================================================== JSON */
function analyzeJson({ code, lines, level }) {
  const b = new Builder(level, lines.length);
  const F = blankFacts();
  let data; let error;
  try { data = JSON.parse(code); } catch (e) { error = e.message; }
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

  if (error) {
    const pos = /position (\d+)/.exec(error)?.[1];
    const line = pos ? code.slice(0, Number(pos)).split('\n').length - 1 : 0;
    b.bug('bug', line, `Invalid JSON: ${error}. Common causes are trailing commas, single quotes, unquoted keys and comments, none of which JSON allows.`, 'invalid');
    b.step(line, line, 'Where parsing fails', pick(level, { e: 'The computer got confused around here and could not read the rest.', b: 'The JSON parser stopped near this line because something does not follow the JSON rules.', i: `Parse error near line ${line + 1}.`, x: `SyntaxError: ${error}.` }), 1);
    b.improve(null, 'Validate JSON with a linter or `python -m json.tool` / `jq .` before committing it.', 'lint');
    return { steps: b.finalSteps(), bugs: b.bugs, improvements: b.improvements, facts: F, complexity: NO_COMPLEXITY, skipIdioms: true, narrative: { summary: `Text that looks like JSON but cannot be parsed (${error.slice(0, 60)}).`, whatItDoes: 'JSON is a strict data format: keys must be in double quotes, no trailing commas, no comments. The text here breaks one of those rules, so it cannot be read. The step below points at the line where the parser gave up.' } };
  }

  // locate top-level keys' line ranges
  const keyLines = [];
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    let depth = 0; let inStr = false;
    const flat = code;
    const flatLine = lineIndexer(flat);
    for (let i = 0; i < flat.length; i++) {
      const c = flat[i];
      if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
      if (c === '"') {
        if (depth === 1) {
          let j = i + 1; while (j < flat.length && flat[j] !== '"') { if (flat[j] === '\\') j++; j++; }
          if (/^\s*:/.test(flat.slice(j + 1))) keyLines.push({ key: JSON.parse(flat.slice(i, j + 1)), line: flatLine(i) });
          i = j; continue;
        }
        inStr = true; continue;
      }
      if (c === '{' || c === '[') depth++; else if (c === '}' || c === ']') depth--;
    }
  }
  const depthOf = (v) => (v && typeof v === 'object' ? 1 + Math.max(0, ...Object.values(v).map(depthOf)) : 0);
  const describeVal = (v) => {
    const t = typeOf(v);
    if (t === 'object') return `an object with ${plural(Object.keys(v).length, 'key')} (${listify(Object.keys(v), 4).replace(/`/g, '')})`;
    if (t === 'array') { const kinds = uniq(v.map(typeOf)); return `a list of ${v.length} ${kinds.length === 1 ? (kinds[0] === 'object' ? 'objects' : kinds[0] + 's') : 'mixed values'}`; }
    if (t === 'string') return `the text “${clip(v, 30)}”`;
    return `${t === 'null' ? 'null (no value)' : 'the ' + t + ' ' + v}`;
  };
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    keyLines.forEach((k, idx) => {
      const end = idx + 1 < keyLines.length ? Math.max(k.line, keyLines[idx + 1].line - 1) : Math.max(k.line, lines.length - 2);
      const v = data[k.key];
      b.step(k.line, end, k.key, pick(level, { e: `A label called “${k.key}” that holds ${describeVal(v)}.`, b: `The key “${k.key}” holds ${describeVal(v)}.`, i: `${tick(k.key)}: ${describeVal(v)}.`, x: `${k.key}: ${typeOf(v)}${Array.isArray(v) ? `[${v.length}]` : ''}.` }), 2);
    });
  } else if (Array.isArray(data)) {
    b.step(0, lines.length - 1, 'Top-level list', pick(level, { e: `A list holding ${data.length} things.`, b: `The document is a list (array) of ${data.length} item${data.length === 1 ? '' : 's'}.`, i: `Array of ${data.length}.`, x: `Root array, length ${data.length}.` }), 1);
  } else b.step(0, 0, 'Single value', `The document is a single ${typeOf(data)} value.`, 1);

  // heuristics
  const dupKeys = [];
  const walk = (v, path) => { if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (typeof x === 'string' && /^\d+(\.\d+)?$/.test(x) && /(id|count|age|price|amount|total|qty|quantity)$/i.test(k)) b.bug('info', null, `${tick(path + k)} is a string (“${x}”) but looks numeric. Mixed types make consumers fragile; use a number.`, `numstr${path}${k}`); if (typeof x === 'number' && !Number.isSafeInteger(x) && Number.isInteger(x)) b.bug('warning', null, `${tick(path + k)} is larger than 2^53 and loses precision in JavaScript. Send big IDs as strings.`, `big${path}${k}`); if (typeof x === 'string' && /(password|secret|token|api[_-]?key)/i.test(k) && x.length > 3) b.bug('bug', null, `${tick(path + k)} looks like a credential stored in plain text. Do not commit secrets in JSON files.`, `sec${path}${k}`); walk(x, `${path}${k}.`); } };
  walk(data, '');
  // duplicate keys (JSON.parse keeps the last): detect by scanning object literals textually
  const seenKeyScopes = [];
  const codeLine = lineIndexer(code);
  let inStr = false; let curKey = ''; let strStart = -1;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === '"') { inStr = false; if (/^\s*:/.test(code.slice(i + 1)) && seenKeyScopes.length && seenKeyScopes[seenKeyScopes.length - 1]) { const scope = seenKeyScopes[seenKeyScopes.length - 1]; const k = code.slice(strStart, i); if (scope.has(k)) dupKeys.push({ k, line: codeLine(i) }); scope.add(k); } } continue; }
    if (c === '"') { inStr = true; strStart = i + 1; continue; }
    if (c === '{') seenKeyScopes.push(new Set()); else if (c === '[') seenKeyScopes.push(null); else if (c === '}' || c === ']') seenKeyScopes.pop();
  }
  if (dupKeys.length) b.bug('warning', dupKeys[0].line, `Duplicate key “${dupKeys[0].k}”: JSON parsers keep only the last value, so earlier ones are silently lost.`, 'dupkey');
  const nulls = JSON.stringify(data).match(/:null/g)?.length ?? 0;
  if (nulls > 3) b.bug('info', null, `${nulls} values are null. Consider omitting absent fields instead of sending nulls.`, 'nulls');
  b.improve(null, 'Describe the shape with a JSON Schema so producers and consumers can validate the data automatically.', 'schema');
  if (depthOf(data) > 4) b.improve(null, 'The data is nested more than 4 levels deep. Flattening it (or splitting it into separate documents) makes it easier to query and diff.', 'flat');

  const rootKind = typeOf(data);
  const narrative = {
    summary: `A JSON ${rootKind === 'array' ? `list of ${data.length} item${data.length === 1 ? '' : 's'}` : rootKind === 'object' ? `object with ${plural(Object.keys(data).length, 'top-level key')} (${listify(Object.keys(data), 4).replace(/`/g, '')})` : 'value'}, nested ${depthOf(data)} level${depthOf(data) === 1 ? '' : 's'} deep.`,
    whatItDoes: pick(level, {
      e: `This is information written in a neat labelled format that computers love, like a form where every blank has a name and an answer. ${rootKind === 'object' ? `It has ${Object.keys(data).length} labelled sections.` : ''}`,
      b: `JSON is a plain-text format for sharing data between programs. Curly braces { } hold labelled values (an object), square brackets [ ] hold lists, and values can be text, numbers, true/false or null. This document is ${rootKind === 'object' ? `an object with the keys ${listify(Object.keys(data), 5).replace(/`/g, '')}` : `a ${rootKind}`}.`,
      i: `Valid JSON, root ${rootKind}${rootKind === 'object' ? `, ${Object.keys(data).length} keys` : rootKind === 'array' ? `, length ${data.length}` : ''}, depth ${depthOf(data)}.`,
      x: `Valid JSON (RFC 8259), root ${rootKind}, depth ${depthOf(data)}, ${code.length} bytes.`,
    }),
  };
  return { steps: b.finalSteps(), bugs: b.bugs, improvements: b.improvements, facts: F, narrative, complexity: NO_COMPLEXITY, skipIdioms: true };
}
