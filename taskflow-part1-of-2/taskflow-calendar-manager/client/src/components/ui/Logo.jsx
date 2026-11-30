import { Check } from 'lucide-react';

export default function Logo({ size = 'md' }) {
  return (
    <span className={`logo logo--${size}`}>
      <span className="logo__mark" aria-hidden="true">
        <Check size={size === 'lg' ? 22 : 16} strokeWidth={3} />
      </span>
      <span className="logo__word">TaskFlow</span>
    </span>
  );
}
