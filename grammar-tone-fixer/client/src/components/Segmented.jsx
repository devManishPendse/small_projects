import React, { useRef } from 'react';

/** Accessible segmented control (radio group with roving tabindex + arrow keys). */
export default function Segmented({ label, options, value, onChange, size = 'md', className = '' }) {
  const refs = useRef([]);
  const onKeyDown = (e) => {
    const i = options.findIndex((o) => o.id === value);
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % options.length;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + options.length) % options.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = options.length - 1;
    if (next === null) return;
    e.preventDefault();
    onChange(options[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div className={`seg seg-${size} ${className}`} role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o, idx) => (
        <button
          key={o.id}
          ref={(el) => { refs.current[idx] = el; }}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          tabIndex={value === o.id ? 0 : -1}
          className="seg-btn"
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
