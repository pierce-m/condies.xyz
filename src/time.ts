const cache = new Map<string, Intl.DateTimeFormat>();

function fmt(timeZone: string, opts: Intl.DateTimeFormatOptions) {
  const key = timeZone + JSON.stringify(opts);
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, ...opts });
    cache.set(key, f);
  }
  return f;
}

/** YYYY-MM-DD in the location's time zone. */
export const localDate = (t: number | string, tz: string) =>
  fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)).replace(/(\d+)\/(\d+)\/(\d+)/, '$3-$1-$2');

export const localHour = (t: number, tz: string) => Number(fmt(tz, { hour: 'numeric', hourCycle: 'h23' }).format(new Date(t)));

export const weekday = (t: number | string, tz: string) => fmt(tz, { weekday: 'short' }).format(new Date(t));

export const monthDay = (t: number | string, tz: string) => fmt(tz, { month: 'numeric', day: 'numeric' }).format(new Date(t));

export const fullTime = (t: number, tz: string) =>
  fmt(tz, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' }).format(new Date(t));

export function timeAgo(iso: string) {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  return hrs < 48 ? `${hrs} hr ago` : `${Math.round(hrs / 24)} days ago`;
}
