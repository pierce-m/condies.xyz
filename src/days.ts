import type { LocationForecast } from './types';
import { localDate, localHour } from './time';

/** Local hours [start, end) that count as "morning" for the daily sendex. */
export const MORNING: [number, number] = [6, 12];

export interface Day {
  date: string;
  firstTs: number;
  hi: number;
  lo: number;
  pop: number;
  qpf: number;
  /** Daily sendex: the max sendex during MORNING hours, and when it occurs. */
  sendex: { value: number; ts: number } | null;
  icon?: string;
  short?: string;
  detailed?: string;
  /** Card comes from the NBM extended outlook rather than NWS. */
  ext?: boolean;
}

export function summarizeDays(loc: LocationForecast): Day[] {
  const tz = loc.timeZone;
  const days = new Map<string, Day>();
  for (const h of loc.hourly) {
    const ts = Date.parse(h.t);
    const date = localDate(ts, tz);
    let d = days.get(date);
    if (!d) {
      d = { date, firstTs: ts, hi: -Infinity, lo: Infinity, pop: 0, qpf: 0, sendex: null };
      days.set(date, d);
    }
    if (h.temp != null) {
      d.hi = Math.max(d.hi, h.temp);
      d.lo = Math.min(d.lo, h.temp);
    }
    d.pop = Math.max(d.pop, h.pop ?? 0);
    d.qpf += h.qpf ?? 0;
    if (h.sendex != null) {
      const hour = localHour(ts, tz);
      if (hour >= MORNING[0] && hour < MORNING[1] && (!d.sendex || h.sendex > d.sendex.value)) {
        d.sendex = { value: h.sendex, ts };
      }
    }
  }
  // Attach the NWS 12-hour period text/icon: prefer the daytime period, fall back to the night.
  for (const d of days.values()) {
    const matches = loc.periods.filter((p) => localDate(p.start, tz) === d.date);
    const p = matches.find((m) => m.isDay) ?? matches[0];
    if (p) Object.assign(d, { icon: p.icon, short: p.short, detailed: p.detailed, ext: p.ext });
  }
  return [...days.values()].slice(0, 10);
}

export const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
