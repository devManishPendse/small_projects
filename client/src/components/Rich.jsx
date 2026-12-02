import React from 'react';

/** Renders `inline code` spans inside plain text (questions, options and explanations may contain them). */
export default function Rich({ text }) {
  const parts = String(text).split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) => (p.length > 2 && p.startsWith('`') && p.endsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : <React.Fragment key={i}>{p}</React.Fragment>))}
    </>
  );
}
