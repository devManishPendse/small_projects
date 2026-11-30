import { useId } from 'react';

/** Radio-group styled as a segmented control (native radios keep keyboard behaviour for free). */
export default function Segmented({ label, options, value, onChange, disabled = false, size = 'md' }) {
  const name = useId();
  return (
    <div className={`segmented segmented--${size}`} role="radiogroup" aria-label={label}>
      {options.map(({ value: optionValue, label: text, icon: Icon }) => (
        <label key={optionValue} className="segmented__option">
          <input
            type="radio"
            name={name}
            value={optionValue}
            checked={value === optionValue}
            disabled={disabled}
            onChange={() => onChange(optionValue)}
          />
          <span className="segmented__label">
            {Icon && <Icon size={15} aria-hidden="true" />}
            {text}
          </span>
        </label>
      ))}
    </div>
  );
}
