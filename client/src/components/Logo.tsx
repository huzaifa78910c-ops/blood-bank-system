/** Brand mark: a blood drop with a heartbeat line running through it. */
export function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path fill="currentColor" d="M16 1.5S5 13.6 5 20.6A11 11 0 0 0 27 20.6C27 13.6 16 1.5 16 1.5z" />
      <path
        d="M7.5 21h4.2l1.8-4.2 2.6 7.4 2.3-5.2 1.2 2h4.9"
        fill="none"
        stroke="#fff"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
