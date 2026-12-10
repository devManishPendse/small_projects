import React from 'react';

/** Keeps leading/trailing whitespace (including newlines) outside the highlight. */
function Mark({ Tag, text }) {
  const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m[2]) return <>{text}</>;
  return (
    <>
      {m[1]}
      <Tag>{m[2]}</Tag>
      {m[3]}
    </>
  );
}

/**
 * Renders one side of a word diff.
 * side="a": the original, removed words highlighted. side="b": the result, added words highlighted.
 */
export default function DiffText({ ops, side }) {
  return (
    <>
      {ops.map((op, i) => {
        if (op.type === 'equal') return <React.Fragment key={i}>{side === 'a' ? op.a : op.b}</React.Fragment>;
        if (op.type === 'del' && side === 'a') return <Mark key={i} Tag="del" text={op.a} />;
        if (op.type === 'ins' && side === 'b') return <Mark key={i} Tag="ins" text={op.b} />;
        return null;
      })}
    </>
  );
}
