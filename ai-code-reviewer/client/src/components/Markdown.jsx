import React from 'react';
import ReactMarkdown from 'react-markdown';

// Review text can come from a model, so only simple formatting is rendered (no links, images or raw HTML).
const ALLOWED = ['p', 'strong', 'em', 'code', 'pre', 'ul', 'ol', 'li', 'br', 'blockquote', 'h3', 'h4', 'details', 'summary'];

export default function Markdown({ children, className = '' }) {
  return (
    <div className={`md ${className}`}>
      <ReactMarkdown allowedElements={ALLOWED} unwrapDisallowed>
        {children || ''}
      </ReactMarkdown>
    </div>
  );
}
