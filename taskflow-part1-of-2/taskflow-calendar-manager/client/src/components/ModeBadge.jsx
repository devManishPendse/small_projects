import { CalendarCheck, HardDrive } from 'lucide-react';

/** `mode === 'demo'` is the wire value for the persistent local calendar (no Google account). */
export default function ModeBadge({ mode, block = false }) {
  const local = mode === 'demo';
  const Icon = local ? HardDrive : CalendarCheck;
  return (
    <span className={`mode-pill mode-pill--${local ? 'demo' : 'google'}${block ? ' mode-pill--block' : ''}`}>
      <Icon size={14} aria-hidden="true" />
      <span className="mode-pill__long">{local ? 'Local calendar - not connected to Google' : 'Synced with Google Calendar'}</span>
      <span className="mode-pill__short">{local ? 'Local calendar' : 'Synced'}</span>
    </span>
  );
}
