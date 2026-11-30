import React from 'react';

const base = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false };
const make = (children, extra = {}) =>
  function Icon({ size = 16, ...props }) {
    return (
      <svg {...base} {...extra} width={size} height={size} {...props}>
        {children}
      </svg>
    );
  };

export const IconSun = make(<><circle cx="8" cy="8" r="3" /><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" /></>);
export const IconMoon = make(<path d="M13.5 9.6A5.7 5.7 0 0 1 6.4 2.5a5.7 5.7 0 1 0 7.1 7.1z" />);
export const IconChevron = make(<path d="m6 3.5 4.5 4.5L6 12.5" />);
export const IconFile = make(<><path d="M4 1.8h5l3 3v9.4H4z" /><path d="M9 1.8v3h3" /></>);
export const IconFolder = make(<path d="M1.8 4.2h4l1.5 1.6h6.9v7H1.8z" />);
export const IconCheck = make(<path d="m3 8.5 3.2 3.2L13 4.8" />);
export const IconX = make(<path d="m3.5 3.5 9 9m0-9-9 9" />);
export const IconCopy = make(<><rect x="5.5" y="5.5" width="8" height="8" rx="1.6" /><path d="M10.5 5.5V3.4c0-.9-.7-1.6-1.6-1.6H3.4c-.9 0-1.6.7-1.6 1.6v5.5c0 .9.7 1.6 1.6 1.6h2.1" /></>);
export const IconAlert = make(<><path d="M8 2 1.6 13.2h12.8z" /><path d="M8 6.4v3.2M8 11.4v.1" /></>);
export const IconInfo = make(<><circle cx="8" cy="8" r="6.2" /><path d="M8 7.4v3.6M8 5v.1" /></>);
export const IconExternal = make(<path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" />);
export const IconRefresh = make(<><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" /><path d="M13.5 2.2v2.6h-2.6" /></>);
export const IconSend = make(<path d="M14 2 7 9M14 2l-4.6 12-2.4-5-5-2.4z" />);
export const IconShield = make(<><path d="M8 1.8 2.6 3.8v4c0 3 2.2 5.3 5.4 6.4 3.2-1.1 5.4-3.4 5.4-6.4v-4z" /><path d="m5.8 8 1.6 1.6L10.4 6.6" /></>);
export const IconBranch = make(<><circle cx="4.5" cy="3.5" r="1.5" /><circle cx="4.5" cy="12.5" r="1.5" /><circle cx="11.5" cy="5.5" r="1.5" /><path d="M4.5 5v6M11.5 7c0 2.5-3 2.5-6.2 4.6" /></>);
export const IconFilter = make(<path d="M2 3h12l-4.5 5.5V13l-3-1.5V8.5z" />);
export const IconLock = make(<><rect x="3" y="7" width="10" height="6.5" rx="1.6" /><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" /></>);
export const IconEye = make(<><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" /></>);
export const IconBolt = make(<path d="M9 1.5 3 9h4l-1 5.5L13 7H8.8z" />);
export const IconGithub = make(
  <path d="M8 1.5a6.5 6.5 0 0 0-2.05 12.67c.33.06.45-.14.45-.31v-1.1c-1.82.4-2.2-.88-2.2-.88-.3-.76-.73-.96-.73-.96-.6-.4.04-.4.04-.4.66.05 1 .68 1 .68.58 1 1.52.7 1.9.55.06-.43.23-.7.42-.87-1.45-.17-2.98-.73-2.98-3.23 0-.71.25-1.3.67-1.75-.07-.17-.29-.83.06-1.73 0 0 .55-.18 1.8.67a6.2 6.2 0 0 1 3.28 0c1.25-.85 1.8-.67 1.8-.67.35.9.13 1.56.06 1.73.42.45.67 1.04.67 1.75 0 2.5-1.53 3.05-2.99 3.22.24.2.45.6.45 1.2v1.79c0 .17.12.38.45.31A6.5 6.5 0 0 0 8 1.5z" fill="currentColor" stroke="none" />,
);

export function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="PRPilot logo">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path d="M7 15.2 24.5 7.5c.7-.3 1.4.4 1.1 1.1L18 25.6c-.4.9-1.7.8-2-.1l-1.8-5.3-5.3-1.8c-.9-.3-1-1.6-.1-2z" fill="var(--accent-contrast)" />
      <path d="m14.4 20.2 4.6-4.6" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" fill="none" />
    </svg>
  );
}
