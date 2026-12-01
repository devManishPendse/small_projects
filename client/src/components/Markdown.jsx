import React from 'react';

// A tiny Markdown subset for answers: paragraphs, bullet/numbered lists, **bold**, *italic*/_italic_, `code`
// and [n] citation markers, which become clickable chips.

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|(?<![\w*])\*[^*\s][^*]*\*(?![\w*])|(?<![\w_])_[^_]+_(?![\w_])|\[\d{1,2}\])/g;

function inline(text, ctx, keyPrefix) {
  return text.split(INLINE).filter(Boolean).map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(part)) return <code key={key}>{part.slice(1, -1)}</code>;
    if (/^\*[^*]+\*$/.test(part) || /^_[^_]+_$/.test(part)) return <em key={key}>{part.slice(1, -1)}</em>;
    const cite = /^\[(\d{1,2})\]$/.exec(part);
    if (cite) {
      const n = Number(cite[1]);
      const c = ctx.citations?.find((x) => x.n === n);
      if (c) {
        return (
          <button
            key={key}
            type="button"
            className="cite"
            aria-label={`Citation ${n}, page ${c.page}`}
            aria-haspopup="dialog"
            onClick={(e) => ctx.onCite(c, e.currentTarget)}
          >
            {n}
          </button>
        );
      }
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

export default function Markdown({ text, citations, onCite }) {
  const ctx = { citations, onCite };
  const lines = String(text ?? '').replace(/\r/g, '').split('\n');
  const blocks = [];
  let para = [];
  let list = null;
  const flushPara = () => { if (para.length) blocks.push({ type: 'p', text: para.join(' ') }); para = []; };
  const flushList = () => { if (list) blocks.push(list); list = null; };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d{1,2}[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flushPara();
      const kind = bullet ? 'ul' : 'ol';
      if (!list || list.type !== kind) { flushList(); list = { type: kind, items: [] }; }
      list.items.push((bullet || numbered)[1]);
    } else if (!line.trim()) {
      flushPara();
      flushList();
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();

  return (
    <div className="md">
      {blocks.map((b, i) => {
        if (b.type === 'p') {
          const note = /^_Demo mode:/.test(b.text);
          return <p key={i} className={note ? 'md-note' : undefined}>{inline(b.text, ctx, `p${i}`)}</p>;
        }
        const Tag = b.type;
        return (
          <Tag key={i}>
            {b.items.map((it, j) => <li key={j}>{inline(it, ctx, `l${i}-${j}`)}</li>)}
          </Tag>
        );
      })}
    </div>
  );
}
