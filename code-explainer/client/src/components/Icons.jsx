const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' };
const make = (children) => (props) => <svg {...base} {...props}>{children}</svg>;

export const SunIcon = make(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>);
export const MoonIcon = make(<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />);
export const CopyIcon = make(<><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></>);
export const DownloadIcon = make(<><path d="M12 3v12M7 10l5 5 5-5" /><path d="M5 21h14" /></>);
export const CheckIcon = make(<path d="M4 12.5l5 5L20 6.5" />);
export const PlayIcon = make(<path d="M7 4.5v15l12-7.5z" fill="currentColor" />);
export const CloseIcon = make(<path d="M6 6l12 12M18 6L6 18" />);
export const HelpIcon = make(<><circle cx="12" cy="12" r="9.5" /><path d="M9.2 9.2a2.9 2.9 0 1 1 4.1 2.6c-.8.4-1.3 1-1.3 1.9M12 17.2v.1" /></>);
export const EditIcon = make(<><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></>);
export const ChevronLeftIcon = make(<path d="M15 5l-7 7 7 7" />);
export const ChevronRightIcon = make(<path d="M9 5l7 7-7 7" />);
export const AlertIcon = make(<><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.1" /></>);
export const SparkIcon = make(<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />);
export const ClockIcon = make(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
export const TrashIcon = make(<><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>);
export const RetryIcon = make(<><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></>);

/** CodeLens logo mark: a lens (magnifier) framing code brackets. */
export function Logo({ size = 32 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="CodeLens logo">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <circle cx="14" cy="14" r="6.5" fill="none" stroke="#fff" strokeWidth="2.4" />
      <path d="M19 19l6 6" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M12 11.5l-2.2 2.5 2.2 2.5M16 11.5l2.2 2.5-2.2 2.5" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
