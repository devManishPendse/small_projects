import { useState } from 'react';

const initials = (name, email) =>
  (name || email || '?')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

export default function Avatar({ user, size = 32 }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  if (user?.picture && !broken) {
    return <img className="avatar" style={style} src={user.picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  return (
    <span className="avatar avatar--initials" style={style} aria-hidden="true">
      {initials(user?.name, user?.email)}
    </span>
  );
}
