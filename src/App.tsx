import { useEffect, useMemo, useState } from 'react';
import DailyStrip from './components/DailyStrip';
import { COLD, RANKS, summarizeDays } from './days';
import ForecastChart, { type Row } from './components/ForecastChart';
import { usePalette } from './palette';
import { fullTime, localHour, timeAgo } from './time';
import type { ForecastFile, Hour, LocationForecast } from './types';

const HOUR = 3600_000;

function useForecast() {
  const [data, setData] = useState<ForecastFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/forecast.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);
  return { data, error };
}

/** Share of an hour's precip chance that falls as snow, from its forecast text (or temperature when the text names no type). */
function snowShare(h: Hour): number {
  const snow = /snow|flurr|blizzard/i.test(h.short);
  const rain = /rain|drizzle|sleet|freezing|thunder|wintry mix/i.test(h.short);
  if (snow && rain) return 0.5;
  if (snow) return 1;
  if (rain) return 0;
  return h.temp != null && h.temp <= 32 ? 1 : 0;
}

function chartData(loc: LocationForecast) {
  const rows: Row[] = loc.hourly.map((h) => {
    const popSnow = h.pop == null ? null : Math.round(h.pop * snowShare(h));
    return { ...h, ts: Date.parse(h.t), popRain: h.pop == null ? null : h.pop - popSnow!, popSnow };
  });
  const midnights = rows.filter((r) => localHour(r.ts, loc.timeZone) === 0).map((r) => r.ts);
  const nights: [number, number][] = [];
  for (const h of loc.hourly) {
    const ts = Date.parse(h.t);
    const last = nights[nights.length - 1];
    if (h.isDay) continue;
    if (last && last[1] === ts) last[1] = ts + HOUR;
    else nights.push([ts, ts + HOUR]);
  }
  return { rows, midnights, nights };
}

export default function App() {
  const { data, error } = useForecast();
  const palette = usePalette();
  const [locId, setLocId] = useState(() => location.hash.slice(1));

  useEffect(() => {
    const on = () => setLocId(location.hash.slice(1));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const loc = data?.locations.find((l) => l.id === locId) ?? data?.locations[0];
  const chart = useMemo(() => (loc ? chartData(loc) : null), [loc]);
  const days = useMemo(() => (loc ? summarizeDays(loc) : []), [loc]);

  if (error) return <main className="status">Couldn’t load forecast data ({error}).</main>;
  if (!data || !loc || !chart) return <main className="status">Loading…</main>;

  const nowTs = chart.rows.find((r) => !r.obs)?.ts;
  const extTs = chart.rows.find((r) => r.ext)?.ts;
  const common = { rows: chart.rows, tz: loc.timeZone, midnights: chart.midnights, nights: chart.nights, palette, nowTs, extTs };

  return (
    <main>
      <header>
        <div className="header-main">
          <div className="brand">
            <svg className="logo" viewBox="0 0 64 40" aria-hidden="true">
              <path d="M2 38 L22 8 L32 22 L40 12 L62 38 Z" />
              <path className="snow" d="M22 8 L27 15.5 L24 14 L20.5 16.5 L18 14.5 Z" />
            </svg>
            <div>
              <h1>condies</h1>
              <p className="tagline">send forecast · {loc.name}</p>
            </div>
          </div>
          <div className="meta muted">
            NWS {loc.office} forecast issued {fullTime(Date.parse(loc.updated), loc.timeZone)} · fetched{' '}
            {timeAgo(data.generatedAt)}
            {loc.station && chart.rows[0]?.obs && <> · since midnight: observed at {loc.station.id} ({loc.station.name})</>}
          </div>
        </div>
        <div className="header-side">
          {data.locations.length > 1 && (
            <nav>
              {data.locations.map((l) => (
                <a key={l.id} href={`#${l.id}`} className={l.id === loc.id ? 'active' : ''}>
                  {l.name}
                </a>
              ))}
            </nav>
          )}
          <ul className="rank-legend" aria-label="Ranking legend">
            {[...RANKS, COLD].map((r) => (
              <li key={r.id}>
                <span className={`rank-badge rank-${r.id}`}>
                  <span className="rank-label">{r.label}</span>
                </span>
                {r.blurb && <span>{r.blurb}</span>}
              </li>
            ))}
          </ul>
        </div>
      </header>

      <DailyStrip days={days} tz={loc.timeZone} />

      <ForecastChart
        {...common}
        title="Temps"
        height={280}
        series={[
          { key: 'temp', name: 'Temperature', color: palette.temp, kind: 'line', unit: '°F' },
          { key: 'feelsLike', name: 'Feels like', color: palette.feels, kind: 'line', unit: '°F', dashed: true },
          { key: 'dewpoint', name: 'Dew point', color: palette.dewpoint, kind: 'line', unit: '°F' },
        ]}
      />

      <ForecastChart
        {...common}
        title="Precipitation, clouds & humidity"
        yMin={0}
        yMax={100}
        yUnit="%"
        series={[
          { key: 'sky', name: 'Cloud cover', color: palette.sky, kind: 'area', unit: '%' },
          { key: 'popRain', name: 'Chance of rain', color: palette.pop, kind: 'step', unit: '%', stack: 'pop' },
          { key: 'popSnow', name: 'Chance of snow', color: palette.snow, kind: 'step', unit: '%', stack: 'pop' },
          { key: 'rh', name: 'Humidity', color: palette.humidity, kind: 'line', unit: '%' },
        ]}
      />

      <ForecastChart
        {...common}
        title="Wind"
        height={180}
        yMin={0}
        series={[
          { key: 'wind', name: 'Wind', color: palette.wind, kind: 'line', unit: ' mph' },
          { key: 'gust', name: 'Gusts', color: palette.gust, kind: 'line', unit: ' mph', dashed: true },
        ]}
      />

      <details className="table-view">
        <summary>Hourly table</summary>
        <table>
          <thead>
            <tr>
              <th>Time</th><th>Temp</th><th>Feels</th><th>Dew pt</th><th>RH</th><th>Precip</th><th>Clouds</th><th>Wind</th><th>Forecast</th>
            </tr>
          </thead>
          <tbody>
            {loc.hourly.map((h) => (
              <tr key={h.t} className={h.obs ? 'obs-row' : h.ext ? 'ext-row' : undefined}>
                <td>{fullTime(Date.parse(h.t), loc.timeZone)}</td>
                <td>{h.temp}°</td>
                <td>{h.feelsLike}°</td>
                <td>{h.dewpoint}°</td>
                <td>{h.rh}%</td>
                <td>{h.pop == null ? '–' : `${h.pop}%`}</td>
                <td>{h.sky ?? '–'}%</td>
                <td>{h.windDir} {h.wind}{h.gust ? `g${h.gust}` : ''}</td>
                <td>{h.short}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <footer className="muted">
        Data: <a href="https://www.weather.gov/documentation/services-web-api">NOAA / National Weather Service</a>; days past the NWS forecast use NOAA’s{' '}
        <a href="https://vlab.noaa.gov/web/mdl/nbm">National Blend of Models</a> via <a href="https://open-meteo.com/">Open-Meteo</a>. Updated every 2 hours.
      </footer>
    </main>
  );
}
