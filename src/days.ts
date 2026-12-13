import type { Hour, LocationForecast } from './types';
import { localDate, localHour } from './time';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** Local hours [start, end) whose highest base value becomes the morning (AM) base score. */
export const MORNING: [number, number] = [6, 12];

/** Local hour from which temps count toward the temperature penalty (runs until sunset). */
export const PENALTY_START = 10;

/** Points added per degree-hour above TEMP_MAX. */
export const PENALTY_PER_DEGREE_HOUR = 2;

/** Daytime temps above this (°F) add to the score. */
export const TEMP_MAX = 62;

/** Points added per % that the average afternoon humidity (AFTERNOON_START to sunset) sits above HUMIDITY_MAX. */
export const HUMIDITY_PENALTY = 2;
/** Local hour the afternoon (PM) session starts; it runs to sunset. */
export const AFTERNOON_START = 12;
export const HUMIDITY_MAX = 50;

/** Points added per degree the overnight low stays above NIGHT_TEMP_MAX (°F). */
export const WARM_NIGHT_PENALTY = 2;
export const NIGHT_TEMP_MAX = 49;

/** Points subtracted per dry day since the last rain, up to DRY_DAYS_MAX days. */
export const DRY_DAY_BONUS = 3;
export const DRY_DAYS_MAX = 3;
/** An hour with at least this much precip (inches), or an observed hour the station reported rain in, counts as rain. */
export const RAIN_MIN = 0.01;

/** Points added per RAIN_STEP inches of rain during the night before. */
export const RAIN_PENALTY = 5;
export const RAIN_STEP = 0.1;

/** Hours at or below the dew point overnight that trigger a condensation warning. */
export const CONDENSATION_HOURS = 2;

/** Ranking buckets, best first. A score below `max` (and at or above the previous bucket's max) lands in the bucket. */
export const RANKS = [
  { id: 'spectacular', label: 'spectacular', max: 95, blurb: 'Call out of work, all rigs are downgraded.' },
  { id: 'prime', label: 'prime', max: 105, blurb: 'Perfect condies. The rock will grab you back.' },
  { id: 'great', label: 'great', max: 115, blurb: 'Yes, you can still send. But you’ll have to do it yourself.' },
  { id: 'good', label: 'good', max: 125, blurb: 'Worth getting out.' },
  { id: 'okay', label: 'okay', max: 135, blurb: 'Climbing for “fun”' },
  { id: 'meh', label: 'meh', max: 145, blurb: 'You might wish you’d just trained.' },
  { id: 'mank', label: 'mank', max: Infinity, blurb: 'Rec Center' },
] as const;

export type Rank = (typeof RANKS)[number];

export const rankFor = (score: number): Rank => RANKS.find((r) => score < r.max)!;

/** Base value for one hour: 2 × dew point + humidity − temp (°F, %). */
export const baseValue = (h: Hour) =>
  h.temp == null || h.dewpoint == null || h.rh == null ? null : 2 * h.dewpoint + h.rh - h.temp;

export interface Score {
  /** Final score: base + heat + humidity + warm-night + rain penalties − dry-day bonus. */
  value: number;
  rank: Rank;
  /** Highest base value in the session (AM: MORNING hours; PM: AFTERNOON_START to sunset), and when it occurs. */
  base: number;
  baseTs: number;
  /** Points added for degree-hours above TEMP_MAX (AM: PENALTY_START to sunset; PM: AFTERNOON_START to sunset). */
  heatPenalty: number;
  /** Points added for average afternoon humidity above HUMIDITY_MAX. */
  humidityPenalty: number;
  /** Points added for an overnight low above NIGHT_TEMP_MAX the night before. */
  warmNightPenalty: number;
  /** Points added for rain during the night before. */
  rainPenalty: number;
  /** Points subtracted for dry days since the last rain. */
  dryBonus: number;
  /** Whole days from the last rain to this day's MORNING start, capped at DRY_DAYS_MAX. */
  dryDays: number;
}

export interface Day {
  date: string;
  firstTs: number;
  hi: number;
  lo: number;
  pop: number;
  qpf: number;
  /** Morning session score. */
  am: Score | null;
  /** Afternoon session score: same penalties, with base and heat taken from AFTERNOON_START to sunset. */
  pm: Score | null;
  /** Hours the temp sat at or below the dew point during the night before this day. */
  condensationHours: number;
  icon?: string;
  short?: string;
  detailed?: string;
  /** Card comes from the NBM extended outlook rather than NWS. */
  ext?: boolean;
}

export function summarizeDays(loc: LocationForecast): Day[] {
  const tz = loc.timeZone;
  const byDate = new Map<string, { day: Day; hours: { h: Hour; ts: number; hour: number }[] }>();
  for (const h of loc.hourly) {
    const ts = Date.parse(h.t);
    const date = localDate(ts, tz);
    let entry = byDate.get(date);
    if (!entry) {
      const day: Day = { date, firstTs: ts, hi: -Infinity, lo: Infinity, pop: 0, qpf: 0, am: null, pm: null, condensationHours: 0 };
      entry = { day, hours: [] };
      byDate.set(date, entry);
    }
    const d = entry.day;
    if (h.temp != null) {
      d.hi = Math.max(d.hi, h.temp);
      d.lo = Math.min(d.lo, h.temp);
    }
    d.pop = Math.max(d.pop, h.pop ?? 0);
    d.qpf += h.qpf ?? 0;
    entry.hours.push({ h, ts, hour: localHour(ts, tz) });
  }

  const entries = [...byDate.values()];
  const history = loc.rainHistory;
  const precip = [
    ...(history?.hours ?? []).map((x) => ({ ts: Date.parse(x.t), qpf: x.qpf, wet: !!x.wet })),
    ...entries.flatMap((e) => e.hours).map((x) => ({ ts: x.ts, qpf: x.h.qpf ?? 0, wet: !!x.h.wet })),
  ];
  const recordStart = history ? Date.parse(history.since) : precip[0]?.ts;
  entries.forEach(({ day, hours }, i) => {
    // Base: the highest value in a session's hours.
    const baseIn = (from: number, to: number, daylightOnly: boolean) => {
      let base: { value: number; ts: number } | null = null;
      for (const { h, ts, hour } of hours) {
        const v = baseValue(h);
        if (v == null || hour < from || hour >= to || (daylightOnly && !h.isDay)) continue;
        if (!base || v > base.value) base = { value: v, ts };
      }
      return base;
    };

    // Heat penalty: degree-hours above TEMP_MAX from `from` until sunset (the last daylight hour).
    const heatFrom = (from: number) => {
      let heat = 0;
      for (const { h, hour } of hours) {
        if (hour < from || !h.isDay || h.temp == null || h.temp <= TEMP_MAX) continue;
        heat += PENALTY_PER_DEGREE_HOUR * (h.temp - TEMP_MAX);
      }
      return Math.round(heat);
    };

    // Humidity penalty: HUMIDITY_PENALTY per % the average humidity from AFTERNOON_START to sunset sits above HUMIDITY_MAX.
    const dayRh = hours.filter(({ h, hour }) => hour >= AFTERNOON_START && h.isDay && h.rh != null).map(({ h }) => h.rh!);
    const avgRh = dayRh.length ? dayRh.reduce((a, b) => a + b, 0) / dayRh.length : 0;
    const humidityPenalty = HUMIDITY_PENALTY * Math.max(0, Math.round(avgRh - HUMIDITY_MAX));

    // The night before this day = last evening's dark hours + this morning's dark hours.
    const prevEvening = (entries[i - 1]?.hours ?? []).filter((x) => x.hour >= 12);
    const thisMorning = hours.filter((x) => x.hour < 12);
    const night = [...prevEvening, ...thisMorning].filter(({ h }) => !h.isDay);

    // Night penalty: WARM_NIGHT_PENALTY per degree the overnight low sits above NIGHT_TEMP_MAX.
    const nightTemps = night.flatMap(({ h }) => (h.temp == null ? [] : [h.temp]));
    const nightLow = nightTemps.length ? Math.min(...nightTemps) : -Infinity;
    const warmNightPenalty = WARM_NIGHT_PENALTY * Math.max(0, nightLow - NIGHT_TEMP_MAX);

    // Rain penalty: RAIN_PENALTY for every full RAIN_STEP inches that fell overnight.
    const nightRain = night.reduce((sum, { h }) => sum + (h.qpf ?? 0), 0);
    const rainPenalty = RAIN_PENALTY * Math.floor(nightRain / RAIN_STEP + 1e-6);

    // Dry-day bonus: whole days between the last rain and this morning. With no rain found, count from where
    // the precip record starts (the observed history, or midnight today without one): no credit we can't verify.
    const morningStart = hours.find((x) => x.hour >= MORNING[0])?.ts ?? day.firstTs;
    let lastRainTs = recordStart ?? morningStart;
    for (const { qpf, wet, ts } of precip) {
      if (ts >= morningStart) break;
      if (qpf >= RAIN_MIN || wet) lastRainTs = ts + HOUR;
    }
    const dryDays = Math.min(DRY_DAYS_MAX, Math.floor((morningStart - lastRainTs) / DAY));
    const dryBonus = DRY_DAY_BONUS * dryDays;

    const score = (base: { value: number; ts: number } | null, heatPenalty: number): Score | null => {
      if (!base) return null;
      const value = Math.round(base.value + heatPenalty + humidityPenalty + warmNightPenalty + rainPenalty - dryBonus);
      return { value, rank: rankFor(value), base: Math.round(base.value), baseTs: base.ts, heatPenalty, humidityPenalty, warmNightPenalty, rainPenalty, dryBonus, dryDays };
    };
    day.am = score(baseIn(MORNING[0], MORNING[1], false), heatFrom(PENALTY_START));
    day.pm = score(baseIn(AFTERNOON_START, 24, true), heatFrom(AFTERNOON_START));

    // Condensation: hours at or below the dew point overnight.
    day.condensationHours = night.filter(({ h }) => h.temp != null && h.dewpoint != null && h.temp <= h.dewpoint).length;
  });

  // Attach the NWS 12-hour period text/icon: prefer the daytime period, fall back to the night.
  for (const { day: d } of entries) {
    const matches = loc.periods.filter((p) => localDate(p.start, tz) === d.date);
    const p = matches.find((m) => m.isDay) ?? matches[0];
    if (p) Object.assign(d, { icon: p.icon, short: p.short, detailed: p.detailed, ext: p.ext });
  }
  return entries.map((e) => e.day).slice(0, 10);
}

export const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
