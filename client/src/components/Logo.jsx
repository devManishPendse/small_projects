import React from 'react';

/** QuizForge mark: a rounded tile with four answer rows, one checked. */
export default function Logo({ size = 32 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="QuizForge logo">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <circle cx="9.5" cy="9.5" r="2.6" fill="var(--on-accent)" />
      <path d="m8.4 9.5 .8.9 1.6-1.9" fill="none" stroke="var(--accent)" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="14.5" y="8" width="11" height="3" rx="1.5" fill="var(--on-accent)" />
      <circle cx="9.5" cy="16" r="2.6" fill="none" stroke="var(--on-accent)" strokeWidth="1.3" opacity=".75" />
      <rect x="14.5" y="14.5" width="9" height="3" rx="1.5" fill="var(--on-accent)" opacity=".75" />
      <circle cx="9.5" cy="22.5" r="2.6" fill="none" stroke="var(--on-accent)" strokeWidth="1.3" opacity=".75" />
      <rect x="14.5" y="21" width="10" height="3" rx="1.5" fill="var(--on-accent)" opacity=".75" />
    </svg>
  );
}
