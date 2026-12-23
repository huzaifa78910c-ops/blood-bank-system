/**
 * Small motion helpers with no extra dependencies:
 *  - Reveal: fades and lifts its content in when it scrolls into view.
 *  - CountUp: counts a number up from 0 when it first appears.
 * Both show the final state at once when the user prefers reduced motion,
 * or when the browser has no IntersectionObserver (tests, old browsers).
 */
import { useEffect, useRef, useState, type ElementType, type ReactNode } from 'react';

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : true;
}

function canObserve() {
  return typeof window !== 'undefined' && 'IntersectionObserver' in window && !prefersReducedMotion();
}

export function Reveal({
  children,
  delay = 0,
  as: Tag = 'div',
  className,
}: {
  children: ReactNode;
  delay?: number;
  as?: ElementType;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const [state, setState] = useState<'hidden' | 'shown'>(() => (canObserve() ? 'hidden' : 'shown'));

  useEffect(() => {
    const el = ref.current;
    if (!el || state === 'shown') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState('shown');
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    );
    io.observe(el);
    // Safety net: never leave content hidden (e.g. printing, full-page capture).
    const timer = window.setTimeout(() => setState('shown'), 2500);
    return () => {
      io.disconnect();
      window.clearTimeout(timer);
    };
  }, [state]);

  return (
    <Tag ref={ref} data-reveal={state} className={className} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </Tag>
  );
}

export function CountUp({ value, duration = 1200, className }: { value: number; duration?: number; className?: string }) {
  const [shown, setShown] = useState(() => (canObserve() ? 0 : value));
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!canObserve()) {
      setShown(value);
      return;
    }
    let frame = 0;
    const el = ref.current;
    const run = () => {
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        setShown(Math.round(value * eased));
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        run();
        io.disconnect();
      }
    });
    if (el) io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value, duration]);

  return (
    <span ref={ref} className={className}>
      {/* Screen readers get the real number, not every animation frame. */}
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{value}</span>
    </span>
  );
}

/**
 * Thin crimson bar that sweeps across the top of the page each time the
 * route changes, so a click always gives instant feedback.
 * Keyed on the path: a new key restarts the CSS animation.
 */
export function RouteProgress({ path }: { path: string }) {
  return <div key={path} className="route-progress" aria-hidden="true" />;
}

/**
 * Soft light that follows the pointer over any element with the
 * `spotlight` class (cards, stat tiles). One listener for the whole page.
 * Does nothing for touch-only devices or reduced-motion users.
 */
export function useSpotlight() {
  useEffect(() => {
    if (prefersReducedMotion() || typeof window === 'undefined') return;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = (e.target as Element | null)?.closest?.('.spotlight') as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);
}
