// Small inline-SVG icon set (stroke icons, 20px grid). Decorative by default: aria-hidden.
const base = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' };
const make = (d) => function Icon({ size, ...p }) {
  return <svg {...base} {...(size ? { width: size, height: size } : {})} {...p}>{d}</svg>;
};

export const IconUpload = make(<><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3" /></>);
export const IconCamera = make(<><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></>);
export const IconPlus = make(<><path d="M12 5v14M5 12h14" /></>);
export const IconMinus = make(<><path d="M5 12h14" /></>);
export const IconFit = make(<><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" /></>);
export const IconTrash = make(<><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12" /><path d="M9 7V4h6v3" /></>);
export const IconEdit = make(<><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z" /><path d="m14.5 7.5 3 3" /></>);
export const IconCheck = make(<><path d="m5 12.5 4.5 4.5L19 7.5" /></>);
export const IconX = make(<><path d="M6 6l12 12M18 6 6 18" /></>);
export const IconDownload = make(<><path d="M12 4v12" /><path d="m7 11 5 5 5-5" /><path d="M5 19h14" /></>);
export const IconSun = make(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>);
export const IconMoon = make(<><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" /></>);
export const IconAlert = make(<><path d="M12 3.5 2.8 19.5h18.4z" /><path d="M12 10v4.5M12 17.4v.1" /></>);
export const IconInfo = make(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.6v.1" /></>);
export const IconRefresh = make(<><path d="M20 11a8 8 0 0 0-14.3-4.5L4 8.5" /><path d="M4 4v4.5h4.5" /><path d="M4 13a8 8 0 0 0 14.3 4.5L20 15.5" /><path d="M20 20v-4.5h-4.5" /></>);
export const IconSearch = make(<><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>);
export const IconImage = make(<><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 5-4.5 3.5 3 3-2.5L20 16" /></>);
export const IconSort = make(<><path d="M8 5v14M8 19l-3-3M8 19l3-3" /><path d="M16 19V5M16 5l-3 3M16 5l3 3" /></>);
export const IconSortUp = make(<><path d="m6 14 6-6 6 6" /></>);
export const IconSortDown = make(<><path d="m6 10 6 6 6-6" /></>);
export const IconWand = make(<><path d="M5 19 15 9" /><path d="m14 6 4 4" /><path d="M18 3v3M16.5 4.5h3M6 5v2M5 6h2M20 14v2M19 15h2" /></>);
export const IconFile = make(<><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5z" /><path d="M14 3.5V8h4M9 13h6M9 16.5h4" /></>);
