import { useEffect, useState } from 'react';

/**
 * Decimal input that keeps what the user is typing ("12.", "-", "") while still reporting a clean number upward.
 * Props: value (number), onChange(number), decimals (how many to show when not focused), plus normal input props.
 */
export default function NumInput({ value, onChange, decimals = 2, min, className = '', ...rest }) {
  const show = (v) => (Number.isFinite(v) ? String(Number(v.toFixed(decimals === 3 ? 3 : 2))) : '');
  const [text, setText] = useState(() => show(value));
  const [focused, setFocused] = useState(false);

  // Re-sync from outside (e.g. auto-recalculated line totals) whenever the user is not typing in this field.
  useEffect(() => { if (!focused) setText(show(value)); }, [value, focused]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <input
      {...rest}
      className={`num ${className}`}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onFocus={(e) => { setFocused(true); e.target.select(); }}
      onBlur={() => { setFocused(false); setText(show(value)); }}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d.\-]/g, '');
        setText(raw);
        const n = parseFloat(raw);
        if (Number.isFinite(n)) onChange(min !== undefined ? Math.max(min, n) : n);
        else if (raw === '' || raw === '-' || raw === '.') onChange(0);
      }}
    />
  );
}
