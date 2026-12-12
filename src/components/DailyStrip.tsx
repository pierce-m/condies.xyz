import { useCallback, useEffect, useRef, useState } from 'react';
import { hourLabel, MORNING, type Day } from '../days';
import { localHour, monthDay, weekday } from '../time';

/** Tracks whether a horizontal scroller has hidden content to either side. */
function useOverflow() {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, [update]);
  const scrollBy = (dir: -1 | 1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };
  return { ref, edges, scrollBy };
}

export default function DailyStrip({ days, tz }: { days: Day[]; tz: string }) {
  const amWindow = `${hourLabel(MORNING[0])}–${hourLabel(MORNING[1])}`;
  const { ref, edges, scrollBy } = useOverflow();

  return (
    <div className="daily-wrap">
      {edges.left && (
        <button className="caret caret-left" onClick={() => scrollBy(-1)} aria-label="Earlier days">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="M15 5 L8 12 L15 19" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
      <div className="daily" ref={ref}>
        {days.map((d, i) => (
          <article className={`day${i === 0 ? ' today' : ''}${d.ext ? ' ext' : ''}`} key={d.date} title={d.detailed}>
            <div className="sendex-badge" title={`Max sendex ${amWindow}`}>
              <span className="sendex-label">sendex</span>
              <span className="sendex-value">{d.sendex?.value ?? '–'}</span>
              <span className="sendex-when">{d.sendex ? `@ ${hourLabel(localHour(d.sendex.ts, tz))}` : 'no AM data'}</span>
            </div>
            <div className="day-name">
              {i === 0 ? 'Today' : weekday(d.firstTs, tz)} <span className="muted">{monthDay(d.firstTs, tz)}</span>
            </div>
            {d.icon && <img src={d.icon.replace('size=small', 'size=medium')} alt={d.short ?? ''} width={60} height={60} />}
            <div className="day-temps">
              <span className="hi">{d.hi}°</span>
              <span className="lo">{d.lo}°</span>
            </div>
            <div className="day-short">{d.short}</div>
            <div className="day-foot">
              <span>💧 {d.pop}%{d.qpf >= 0.01 ? ` · ${d.qpf.toFixed(2)}"` : ''}</span>
              {d.ext && <span className="ext-tag">extended outlook</span>}
            </div>
          </article>
        ))}
      </div>
      {edges.right && (
        <button className="caret caret-right" onClick={() => scrollBy(1)} aria-label="Later days">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="M9 5 L16 12 L9 19" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
    </div>
  );
}
