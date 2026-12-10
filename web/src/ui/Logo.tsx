export default function Logo({ size = 22 }: { size?: number }) {
  return (
    <span className="logo">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
        <circle cx="12" cy="12" r="5.2" fill="currentColor" />
        <ellipse cx="12" cy="12" rx="10.6" ry="4.2" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.3" transform="rotate(-28 12 12)" />
        <circle cx="20.6" cy="7.6" r="1.5" fill="var(--accent)" />
      </svg>
      Orbital
    </span>
  );
}
