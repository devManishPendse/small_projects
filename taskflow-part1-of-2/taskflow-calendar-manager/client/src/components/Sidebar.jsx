import { useRef } from 'react';
import { CalendarDays, CalendarRange, CheckSquare, X } from 'lucide-react';
import { formatViewWindow, formatWindow } from '../lib/dates.js';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import Logo from './ui/Logo.jsx';
import ModeBadge from './ModeBadge.jsx';

export const VIEWS = [
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
];

function PlanningWindow({ limits }) {
  const { from, to } = formatWindow(limits);
  const view = formatViewWindow(limits);
  return (
    <section className="window-card" aria-label="Planning window">
      <h2 className="window-card__title">
        <CalendarRange size={15} aria-hidden="true" /> Planning window
      </h2>
      <dl className="window-card__ranges">
        <div>
          <dt>Schedule:</dt>
          <dd><time dateTime={limits.minDate}>{from}</time> - <time dateTime={limits.maxDate}>{to}</time></dd>
        </div>
        <div>
          <dt>Browse:</dt>
          <dd><time dateTime={limits.viewMinDate}>{view.from}</time> - <time dateTime={limits.viewMaxDate}>{view.to}</time></dd>
        </div>
      </dl>
      <p className="window-card__hint">You can schedule up to 1 month ahead. Other days are view-only.</p>
    </section>
  );
}

export default function Sidebar({ view, onNavigate, limits, mode, drawer, open, onClose }) {
  const ref = useRef(null);
  const modal = drawer && open;
  useFocusTrap(ref, modal, onClose);

  return (
    <>
      {modal && <div className="scrim" onClick={onClose} aria-hidden="true" />}
      <aside
        ref={ref}
        className={`sidebar${drawer ? ' sidebar--drawer' : ''}${modal ? ' is-open' : ''}`}
        inert={drawer && !open}
        role={modal ? 'dialog' : undefined}
        aria-modal={modal ? 'true' : undefined}
        aria-label="Main navigation"
      >
        <div className="sidebar__head">
          <Logo />
          {drawer && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close navigation" data-autofocus>
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>

        <nav className="sidebar__nav" aria-label="Primary">
          {VIEWS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="nav-item"
              aria-current={view === id ? 'page' : undefined}
              onClick={() => onNavigate(id)}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>

        <div className="sidebar__foot">
          <PlanningWindow limits={limits} />
          <ModeBadge mode={mode} block />
        </div>
      </aside>
    </>
  );
}
