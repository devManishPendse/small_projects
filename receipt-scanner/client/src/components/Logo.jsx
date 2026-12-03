/** ReceiptLens mark: a receipt with a zig-zag edge and a magnifying lens. */
export default function Logo({ size = 32 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="ReceiptLens logo">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path d="M8.5 6h12v18.5l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z" fill="var(--accent-contrast)" opacity=".95" />
      <path d="M11.5 10.5h6M11.5 14h6M11.5 17.5h3" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="21.5" cy="19.5" r="4.6" fill="var(--accent)" stroke="var(--accent-contrast)" strokeWidth="1.8" />
      <path d="m25 23 2.6 2.6" stroke="var(--accent-contrast)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
