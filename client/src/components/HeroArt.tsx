/**
 * Decorative brand art used on the home page hero and the sign-in pages:
 * drifting colour blobs, a beating blood drop and a heart-rate line.
 * Purely visual: hidden from screen readers, and still when the user
 * prefers reduced motion (index.css).
 */
const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

export function GlowBlobs({ className }: { className?: string }) {
  return (
    <div className={cx('pointer-events-none absolute inset-0 overflow-hidden', className)} aria-hidden="true">
      <div className="absolute -left-24 -top-24 h-96 w-96 animate-blob rounded-full bg-brand-500/40 blur-3xl" />
      <div className="absolute -right-20 top-1/3 h-80 w-80 animate-blob rounded-full bg-orange-400/25 blur-3xl [animation-delay:-6s]" />
      <div className="absolute -bottom-32 left-1/3 h-96 w-96 animate-blob rounded-full bg-rose-400/25 blur-3xl [animation-delay:-12s]" />
    </div>
  );
}

export function EcgLine({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 60" className={className} fill="none" aria-hidden="true" preserveAspectRatio="none">
      <path
        d="M0 30 H80 L92 30 L100 12 L110 50 L120 4 L130 56 L140 30 H190 L198 22 L206 30 H300"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={600}
        strokeDasharray="600"
        className="animate-ecg"
      />
    </svg>
  );
}

export function BeatingDrop({ className }: { className?: string }) {
  return (
    <div className={cx('relative flex items-center justify-center', className)} aria-hidden="true">
      <span className="absolute h-40 w-40 animate-ping-slow rounded-full bg-brand-400/30" />
      <span className="absolute h-40 w-40 animate-ping-slow rounded-full bg-brand-400/20 [animation-delay:1.2s]" />
      <svg viewBox="0 0 32 32" className="relative h-36 w-36 animate-heartbeat drop-shadow-[0_20px_40px_rgb(225_29_72/0.55)]">
        <defs>
          <linearGradient id="drop-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fb7185" />
            <stop offset="0.55" stopColor="#e11d48" />
            <stop offset="1" stopColor="#881337" />
          </linearGradient>
        </defs>
        <path fill="url(#drop-grad)" d="M16 2C16 2 6 13.5 6 20a10 10 0 0 0 20 0C26 13.5 16 2 16 2z" />
        <path fill="#fff" fillOpacity="0.95" d="M14.5 15h3v3.5H21v3h-3.5V25h-3v-3.5H11v-3h3.5z" />
        <ellipse cx="11.5" cy="17" rx="1.6" ry="3" fill="#fff" fillOpacity="0.35" transform="rotate(20 11.5 17)" />
      </svg>
    </div>
  );
}
