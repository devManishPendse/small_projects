import React from 'react';

const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false };
const make = (children) => function Icon({ size = 18, ...rest }) {
  return <svg {...base} width={size} height={size} {...rest}>{children}</svg>;
};

export const IconUpload = make(<><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M5 20h14" /></>);
export const IconFile = make(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h4" /></>);
export const IconTrash = make(<><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><path d="M9 7V4h6v3" /></>);
export const IconSend = make(<><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>);
export const IconStop = make(<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />);
export const IconSun = make(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>);
export const IconMoon = make(<path d="M21 13.5A8.5 8.5 0 1 1 10.5 3a7 7 0 0 0 10.5 10.5z" />);
export const IconMenu = make(<><path d="M4 7h16M4 12h16M4 17h16" /></>);
export const IconX = make(<><path d="M6 6l12 12M18 6 6 18" /></>);
export const IconCopy = make(<><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>);
export const IconCheck = make(<path d="m5 12 5 5 9-10" />);
export const IconChevronLeft = make(<path d="m15 6-6 6 6 6" />);
export const IconChevronRight = make(<path d="m9 6 6 6-6 6" />);
export const IconExternal = make(<><path d="M14 4h6v6" /><path d="M20 4 10 14" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>);
export const IconSpark = make(<><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" /></>);
export const IconRefresh = make(<><path d="M20 11a8 8 0 0 0-14.5-4M4 5v4h4" /><path d="M4 13a8 8 0 0 0 14.5 4M20 19v-4h-4" /></>);
export const IconChat = make(<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4A8 8 0 1 1 20 12z" />);
export const IconBook = make(<><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 21V5" /></>);
export const IconAlert = make(<><path d="M12 3 2.5 20h19z" /><path d="M12 10v4M12 17.5v.01" /></>);
export const IconQuote = make(<><path d="M7 7h4v5a4 4 0 0 1-4 4" /><path d="M15 7h4v5a4 4 0 0 1-4 4" /></>);
export const IconArrowRight = make(<><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>);

/** DocTalk mark: a document with a folded corner and a speech-bubble tail. */
export function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" fill="var(--accent-solid)" />
      <path d="M9.5 6.5h9l5 5v10.5a2 2 0 0 1-2 2h-7.2l-3.3 3v-3H9.5a2 2 0 0 1-2-2v-13.5a2 2 0 0 1 2-2z" fill="#fff" />
      <path d="M18.5 6.5v5h5z" fill="#fecdd3" />
      <path d="M11.5 15h9M11.5 18.5h6" stroke="var(--accent-solid)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
