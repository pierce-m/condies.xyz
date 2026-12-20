import { COLD, CONDENSATION_HOURS, type Day } from '../days';
import { monthDay, weekday } from '../time';
import HScroll from './HScroll';

export default function DailyStrip({ days, tz }: { days: Day[]; tz: string }) {
  return (
    <HScroll className="daily-scroll">
      <div className="daily">
        {days.map((d, i) => (
          <article className={`day${i === 0 ? ' today' : ''}${d.ext ? ' ext' : ''}`} key={d.date} title={d.detailed}>
            {d.cold ? (
              <div className={`rank-badge rank-${COLD.id}`}>
                <span className="rank-label">{COLD.label}</span>
              </div>
            ) : (
              <div className={`rank-badge rank-${d.score?.rank.id ?? 'none'}`}>
                <span className="rank-label">{d.score?.rank.label ?? '–'}</span>
              </div>
            )}
            <div className="day-name">
              {i === 0 ? 'Today' : weekday(d.firstTs, tz)} <span className="muted">{monthDay(d.firstTs, tz)}</span>
            </div>
            {d.icon && <img src={d.icon.replace('size=small', 'size=medium')} alt={d.short ?? ''} width={60} height={60} />}
            <div className="day-temps">
              <span className="hi">{d.hi}°</span>
              <span className="lo">{d.lo}°</span>
            </div>
            <div className="day-short">{d.short}</div>
            {d.condensationHours >= CONDENSATION_HOURS && (
              <div className="condensation">
                💦 condensation warning
              </div>
            )}
            {d.ext && <span className="ext-tag">extended outlook</span>}
            <div className="day-foot">
              <div className="stat">
                <span className="stat-label">rain</span>
                <span className="stat-value">{d.pop}%</span>
                <span className="stat-sub">{d.qpf >= 0.01 ? `${d.qpf.toFixed(2)}"` : '\u00a0'}</span>
              </div>
              <div className="stat">
                <span className="stat-label">rh low</span>
                <span className="stat-value">{Number.isFinite(d.rhLo) ? `${d.rhLo}%` : '–'}</span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </HScroll>
  );
}
