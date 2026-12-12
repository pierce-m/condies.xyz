import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/** Width of one forecast day, shared by the day cards and the charts so they line up. */
export const DAY_PX = 148;

// Every HScroll on the page scrolls together. Day cards and charts share DAY_PX per day,
// so copying the pixel offset keeps the same days in view everywhere.
const group = new Set<HTMLDivElement>();
const following = new WeakSet<HTMLDivElement>();

function syncFrom(src: HTMLDivElement) {
  for (const el of group) {
    if (el === src) continue;
    const target = Math.min(src.scrollLeft, el.scrollWidth - el.clientWidth);
    if (Math.abs(el.scrollLeft - target) < 1) continue;
    const before = el.scrollLeft;
    following.add(el);
    el.scrollLeft = target;
    if (el.scrollLeft === before) following.delete(el); // no scroll event will fire
  }
}

const Chevron = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Horizontal scroller with caret buttons that appear when content is hidden to either side. */
export default function HScroll({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (el) setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    group.add(el);
    const onScroll = () => {
      update();
      if (following.has(el)) following.delete(el);
      else syncFrom(el);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    update();
    return () => {
      group.delete(el);
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, [update]);

  const scrollBy = (dir: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    const step = Math.max(DAY_PX, Math.floor((el.clientWidth * 0.8) / DAY_PX) * DAY_PX);
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <div className={`hscroll ${className}`}>
      {edges.left && (
        <button className="caret caret-left" onClick={() => scrollBy(-1)} aria-label="Earlier">
          <Chevron d="M15 5 L8 12 L15 19" />
        </button>
      )}
      <div className="hscroll-track" ref={ref}>
        {children}
      </div>
      {edges.right && (
        <button className="caret caret-right" onClick={() => scrollBy(1)} aria-label="Later">
          <Chevron d="M9 5 L16 12 L9 19" />
        </button>
      )}
    </div>
  );
}
