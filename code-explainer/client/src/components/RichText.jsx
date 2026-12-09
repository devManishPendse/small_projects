import { Fragment } from 'react';

/** Renders `inline code` spans inside plain text without using dangerouslySetInnerHTML. */
export default function RichText({ text }) {
  const parts = String(text ?? '').split(/`([^`]+)`/g);
  return (
    <>
      {parts.map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : <Fragment key={i}>{part}</Fragment>))}
    </>
  );
}
