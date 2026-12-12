#!/usr/bin/env node
// Pulls NWS/NOAA forecasts for every entry in locations.json and writes
// public/data/forecast.json for the static site. No dependencies; Node >= 20.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(root, 'public/data/forecast.json');
const API = 'https://api.weather.gov';
// NWS requires an identifying User-Agent.
const UA = `condies.xyz forecast fetcher (${process.env.GITHUB_REPOSITORY ?? 'local'})`;

const HOUR = 3600_000;

async function getJSON(url, attempts = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/geo+json' },
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return await res.json();
    } catch (err) {
      // api.weather.gov regularly throws transient 500/503s; back off and retry.
      if (i >= attempts) throw new Error(`GET ${url} failed: ${err.message}`);
      await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
}

// "2026-12-12T18:00:00+00:00/PT3H" -> { start: ms, hours: 3 }
function parseValidTime(validTime) {
  const [start, dur] = validTime.split('/');
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(dur) ?? [];
  const hours = Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0) || 1;
  return { start: Date.parse(start), hours };
}

// Expand a gridpoint layer into a Map<hourStartMs, value> (converted).
// If `spread` is true the value is an accumulation and is divided across hours.
function expandLayer(layer, convert = (v) => v, spread = false) {
  const out = new Map();
  if (!layer?.values) return out;
  for (const { validTime, value } of layer.values) {
    if (value == null) continue;
    const { start, hours } = parseValidTime(validTime);
    const v = convert(spread ? value / hours : value, layer.uom);
    for (let h = 0; h < hours; h++) out.set(start + h * HOUR, v);
  }
  return out;
}

const cToF = (c) => (c * 9) / 5 + 32;
const toF = (v, uom) => (uom?.endsWith('degC') ? cToF(v) : v);
const toMph = (v, uom) => v == null ? null : (uom?.endsWith('km_h-1') ? v * 0.621371 : uom?.endsWith('m_s-1') ? v * 2.23694 : v);
const toInches = (v, uom) => (uom?.endsWith('mm') ? v / 25.4 : v);
const round = (v, d = 0) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

// "5 to 10 mph" -> 10
function parseWind(s) {
  const nums = String(s ?? '').match(/\d+/g);
  return nums ? Math.max(...nums.map(Number)) : null;
}

// The custom index: 2 x dewpoint + relative humidity - temperature (°F, %).
export const sendex = (tempF, dewF, rh) =>
  tempF == null || dewF == null || rh == null ? null : 2 * dewF + rh - tempF;

// Fallback "feels like" when the grid has no apparentTemperature: NWS wind chill / heat index.
function feelsLike(t, rh, mph) {
  if (t == null) return null;
  if (t <= 50 && mph >= 3) {
    const v = mph ** 0.16;
    return 35.74 + 0.6215 * t - 35.75 * v + 0.4275 * t * v;
  }
  if (t >= 80 && rh != null) {
    return -42.379 + 2.04901523 * t + 10.14333127 * rh - 0.22475541 * t * rh - 0.00683783 * t * t
      - 0.05481717 * rh * rh + 0.00122874 * t * t * rh + 0.00085282 * t * rh * rh - 0.00000199 * t * t * rh * rh;
  }
  return t;
}

const CLOUD_PCT = { SKC: 0, CLR: 0, FEW: 19, SCT: 44, BKN: 75, OVC: 100, VV: 100 };
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const val = (q) => q?.value ?? null;

// RH from temp/dewpoint (°C) when the station omits it.
const rhFrom = (t, td) => 100 * Math.exp((17.625 * td) / (243.04 + td) - (17.625 * t) / (243.04 + t));

/**
 * Observed hours from local midnight up to (not including) `untilMs`, from the nearest
 * station. Each field is taken from the reading closest to the top of the hour that has it,
 * since stations often report some fields and not others.
 */
async function fetchObservedHours(point, midnightIso, untilMs, isDayFor) {
  const stations = await getJSON(point.observationStations);
  const station = stations.features?.[0]?.properties;
  if (!station) return { station: null, hours: [] };

  const startMs = Date.parse(midnightIso);
  const url = `${API}/stations/${station.stationIdentifier}/observations?start=${new Date(startMs - 60 * 60_000).toISOString()}`;
  const obs = (await getJSON(url)).features.map((f) => ({ ...f.properties, ms: Date.parse(f.properties.timestamp) }));

  const offset = midnightIso.slice(19); // "-05:00"
  const hours = [];
  for (let t = startMs; t < untilMs; t += HOUR) {
    const near = obs.filter((o) => Math.abs(o.ms - t) <= 60 * 60_000).sort((a, b) => Math.abs(a.ms - t) - Math.abs(b.ms - t));
    if (!near.length) continue;
    const pick = (fn) => {
      for (const o of near) {
        const v = fn(o);
        if (v != null) return v;
      }
      return null;
    };
    const tC = pick((o) => val(o.temperature));
    const tdC = pick((o) => val(o.dewpoint));
    if (tC == null || tdC == null) continue;
    const temp = cToF(tC);
    const dew = cToF(tdC);
    const rh = pick((o) => val(o.relativeHumidity)) ?? rhFrom(tC, tdC);
    const windKmh = pick((o) => val(o.windSpeed));
    const wind = windKmh == null ? null : toMph(windKmh, 'km_h-1');
    const apparentC = pick((o) => val(o.windChill) ?? val(o.heatIndex));
    const layers = pick((o) => (o.cloudLayers?.length ? o.cloudLayers : null));
    const dir = pick((o) => val(o.windDirection));
    const precipMm = pick((o) => val(o.precipitationLastHour));
    const local = new Date(t).toLocaleString('sv-SE', { timeZone: point.timeZone }).replace(' ', 'T');
    hours.push({
      t: `${local}${offset}`,
      obs: true,
      isDay: isDayFor(t),
      temp: round(temp),
      feelsLike: round(apparentC != null ? cToF(apparentC) : feelsLike(temp, rh, wind ?? 0)),
      dewpoint: round(dew),
      rh: round(rh),
      sendex: round(sendex(temp, dew, rh)),
      pop: null,
      sky: layers ? Math.max(...layers.map((l) => CLOUD_PCT[l.amount] ?? 0)) : null,
      wind: round(wind),
      gust: round(toMph(pick((o) => val(o.windGust)), 'km_h-1')),
      windDir: dir == null ? '' : COMPASS[Math.round(dir / 22.5) % 16],
      qpf: precipMm == null ? null : round(precipMm / 25.4, 3),
      short: pick((o) => o.textDescription || null) ?? '',
    });
  }
  return { station: { id: station.stationIdentifier, name: station.name }, hours };
}

async function fetchLocation(loc) {
  const lat = loc.lat.toFixed(4);
  const lon = loc.lon.toFixed(4);
  const point = (await getJSON(`${API}/points/${lat},${lon}`)).properties;

  const [hourly, daily, grid] = await Promise.all([
    getJSON(point.forecastHourly),
    getJSON(point.forecast),
    getJSON(point.forecastGridData).catch((err) => {
      console.warn(`  gridData unavailable for ${loc.id}: ${err.message}`);
      return null;
    }),
  ]);

  const g = grid?.properties ?? {};
  const sky = expandLayer(g.skyCover);
  const qpf = expandLayer(g.quantitativePrecipitation, toInches, true);
  const gust = expandLayer(g.windGust, toMph);
  const gridDew = expandLayer(g.dewpoint, toF);
  const gridRh = expandLayer(g.relativeHumidity);
  const apparent = expandLayer(g.apparentTemperature, toF);

  const hours = hourly.properties.periods.map((p) => {
    const t = Date.parse(p.startTime);
    const temp = p.temperatureUnit === 'C' ? cToF(p.temperature) : p.temperature;
    const dew = p.dewpoint?.value != null ? toF(p.dewpoint.value, p.dewpoint.unitCode) : gridDew.get(t);
    const rh = p.relativeHumidity?.value ?? gridRh.get(t) ?? null;
    const wind = parseWind(p.windSpeed);
    return {
      t: p.startTime,
      isDay: p.isDaytime,
      temp: round(temp),
      feelsLike: round(apparent.get(t) ?? feelsLike(temp, rh, wind ?? 0)),
      dewpoint: round(dew),
      rh: round(rh),
      sendex: round(sendex(temp, dew, rh)),
      pop: p.probabilityOfPrecipitation?.value ?? 0,
      sky: round(sky.get(t)),
      wind,
      gust: round(gust.get(t)),
      windDir: p.windDirection,
      qpf: round(qpf.get(t), 3),
      short: p.shortForecast,
    };
  });

  // Backfill today from local midnight with station observations, so the chart always starts at 00:00.
  const first = hourly.properties.periods[0].startTime; // e.g. 2026-12-12T11:00:00-05:00
  const midnightIso = `${first.slice(0, 10)}T00:00:00${first.slice(19)}`;
  const isDayFor = (ms) => {
    const sameHourTomorrow = hourly.properties.periods.find((p) => Date.parse(p.startTime) === ms + 24 * HOUR);
    return sameHourTomorrow?.isDaytime ?? false;
  };
  let observed = { station: null, hours: [] };
  try {
    observed = await fetchObservedHours(point, midnightIso, Date.parse(first), isDayFor);
  } catch (err) {
    console.warn(`  observations unavailable for ${loc.id}: ${err.message}`);
  }

  const periods = daily.properties.periods.map((p) => ({
    name: p.name,
    start: p.startTime,
    isDay: p.isDaytime,
    temp: p.temperatureUnit === 'C' ? round(cToF(p.temperature)) : p.temperature,
    pop: p.probabilityOfPrecipitation?.value ?? 0,
    short: p.shortForecast,
    detailed: p.detailedForecast,
    icon: p.icon,
  }));

  return {
    ...loc,
    timeZone: point.timeZone,
    office: point.gridId,
    updated: hourly.properties.updateTime ?? hourly.properties.updated,
    station: observed.station,
    hourly: [...observed.hours, ...hours],
    periods,
  };
}

const locations = JSON.parse(await readFile(resolve(root, 'locations.json'), 'utf8'));
const results = [];
for (const loc of locations) {
  try {
    console.log(`Fetching ${loc.name}…`);
    results.push(await fetchLocation(loc));
  } catch (err) {
    console.error(`  ${loc.id} failed: ${err.message}`);
  }
}

if (results.length === 0) {
  console.error('No locations fetched; not writing output.');
  process.exit(1);
}

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), locations: results }));
console.log(`Wrote ${results.length}/${locations.length} locations to ${OUT}`);
