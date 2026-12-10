import React from 'react';

const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false };
const make = (children) => function Icon(props) { return <svg {...base} {...props}>{children}</svg>; };

export const SunIcon = make(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>);
export const MoonIcon = make(<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />);
export const HistoryIcon = make(<><path d="M3 12a9 9 0 109-9 9 9 0 00-6.4 2.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>);
export const CopyIcon = make(<><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1" /></>);
export const CheckIcon = make(<path d="M20 6L9 17l-5-5" />);
export const ReplaceIcon = make(<><path d="M4 7h13l-3-3M20 17H7l3 3" /></>);
export const TrashIcon = make(<><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6" /></>);
export const CloseIcon = make(<path d="M18 6L6 18M6 6l12 12" />);
export const EditIcon = make(<><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" /></>);
export const SparkIcon = make(<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />);
export const RefreshIcon = make(<><path d="M21 12a9 9 0 01-15.5 6.2M3 12A9 9 0 0118.5 5.8" /><path d="M21 4v5h-5M3 20v-5h5" /></>);
export const AlertIcon = make(<><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.5" /></>);
export const ArrowIcon = make(<path d="M5 12h14M13 6l6 6-6 6" />);

export function Spinner({ size = 16 }) {
  return <span className="spinner" style={{ width: size, height: size }} role="presentation" />;
}
