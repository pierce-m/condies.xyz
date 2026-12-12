import { hourLabel, MORNING, type Day } from '../days';
import { localHour, monthDay, weekday } from '../time';
import HScroll from './HScroll';

export default function DailyStrip({ days, tz }: { days: Day[]; tz: string }) {
  const amWindow = `${hourLabel(MORNING[0])}–${hourLabel(MORNING[1])}`;

  return (
    <HScroll className="daily-scroll">
      <div className="daily">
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
    </HScroll>
  );
}
