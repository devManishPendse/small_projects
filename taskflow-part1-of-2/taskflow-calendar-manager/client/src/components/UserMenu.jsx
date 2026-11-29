import { useCallback, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import { useDismiss } from '../hooks/useDismiss.js';
import Avatar from './ui/Avatar.jsx';

export default function UserMenu({ user, onSignOut }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  return (
    <div className="popover-anchor" ref={ref}>
      <button
        type="button"
        className="avatar-btn"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Account menu for ${user?.name || user?.email || 'you'}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Avatar user={user} size={32} />
      </button>
      {open && (
        <div className="popover popover--right user-menu">
          <div className="user-menu__who">
            <Avatar user={user} size={40} />
            <div>
              <p className="user-menu__name">{user?.name || 'Signed in'}</p>
              {user?.email && <p className="user-menu__email">{user.email}</p>}
            </div>
          </div>
          <button type="button" className="menu-item" onClick={onSignOut}>
            <LogOut size={16} aria-hidden="true" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
