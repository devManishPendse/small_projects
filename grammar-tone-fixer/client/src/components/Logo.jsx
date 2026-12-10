import React from 'react';

/** PolishPen mark: a pen nib with a small sparkle on an indigo tile. */
export default function Logo({ size = 32 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="PolishPen logo">
      <defs>
        <linearGradient id="pp-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#pp-g)" />
      <path d="M9 23l2.2-6.4 8.4-8.4a2.2 2.2 0 013.1 0l1.1 1.1a2.2 2.2 0 010 3.1l-8.4 8.4L9 23z" fill="#fff" />
      <circle cx="12.6" cy="19.4" r="1.2" fill="#4f46e5" />
      <path d="M24.5 19.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6.6-1.6z" fill="#c7d2fe" />
    </svg>
  );
}
