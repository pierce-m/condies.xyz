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
const DAYS = 10; // forecast length shown, counting today
// Days past the NWS forecast (~7 days) come from NOAA's National Blend of Models via Open-Meteo.
const NBM_API = 'https://api.open-meteo.com/v1/forecast';

/** ms -> "2026-12-12T11:00:00-05:00" in the given zone (handles DST). */
function isoLocal(ms, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'longOffset',
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  const offset = parts.timeZoneName === 'GMT' ? '+00:00' : parts.timeZoneName.slice(3);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${offset}`;
}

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

/** Observation text that means precipitation fell. */
const WET = /rain|drizzle|shower|thunder/i;

/** Days of observed precipitation to keep before local midnight, for the days-since-rain count. */
const RAIN_HISTORY_DAYS = 3;

/**
 * Observed hours from local midnight up to (not including) `untilMs`, from the nearest
 * station, plus observed hourly precipitation for the RAIN_HISTORY_DAYS before midnight.
 * Each field is taken from the reading closest to the top of the hour that has it,
 * since stations often report some fields and not others.
 */
async function fetchObservedHours(point, midnightIso, untilMs, isDayFor) {
  const stations = await getJSON(point.observationStations);
  const station = stations.features?.[0]?.properties;
  if (!station) return { station: null, hours: [], rainHistory: null };

  const startMs = Date.parse(midnightIso);
  const historyMs = startMs - RAIN_HISTORY_DAYS * 24 * HOUR;
  const url = `${API}/stations/${station.stationIdentifier}/observations?start=${new Date(historyMs - 60 * 60_000).toISOString()}&limit=500`;
  const obs = (await getJSON(url)).features.map((f) => ({ ...f.properties, ms: Date.parse(f.properties.timestamp) }));

  // The station saw rain within half an hour of `t`, whether or not the gauge measured any (a trace).
  const wetAt = (t) => obs.some((o) => Math.abs(o.ms - t) <= 30 * 60_000 && WET.test(o.textDescription ?? ''));

  const nearest = (t) => {
    const near = obs.filter((o) => Math.abs(o.ms - t) <= 60 * 60_000).sort((a, b) => Math.abs(a.ms - t) - Math.abs(b.ms - t));
    return (fn) => {
      for (const o of near) {
        const v = fn(o);
        if (v != null) return v;
      }
      return null;
    };
  };

  // Hourly precip before midnight. Stations leave precip blank in dry hours, so only the hours with a
  // measured amount or reported rain are kept; the history counts as long as the station reported through the window.
  const rain = [];
  for (let t = historyMs; t < startMs; t += HOUR) {
    const mm = nearest(t)((o) => val(o.precipitationLastHour));
    const wet = wetAt(t);
    if (mm || wet) rain.push({ t: isoLocal(t, point.timeZone), qpf: round((mm ?? 0) / 25.4, 3), ...(wet && { wet }) });
  }
  const covered = obs.some((o) => o.ms <= historyMs + 6 * HOUR);
  const rainHistory = covered ? { since: isoLocal(historyMs, point.timeZone), hours: rain } : null;

  const hours = [];
  for (let t = startMs; t < untilMs; t += HOUR) {
    if (!obs.some((o) => Math.abs(o.ms - t) <= 60 * 60_000)) continue;
    const pick = nearest(t);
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
    hours.push({
      t: isoLocal(t, point.timeZone),
      obs: true,
      isDay: isDayFor(t),
      temp: round(temp),
      feelsLike: round(apparentC != null ? cToF(apparentC) : feelsLike(temp, rh, wind ?? 0)),
      dewpoint: round(dew),
      rh: round(rh),
      pop: null,
      sky: layers ? Math.max(...layers.map((l) => CLOUD_PCT[l.amount] ?? 0)) : null,
      wind: round(wind),
      gust: round(toMph(pick((o) => val(o.windGust)), 'km_h-1')),
      windDir: dir == null ? '' : COMPASS[Math.round(dir / 22.5) % 16],
      qpf: precipMm == null ? null : round(precipMm / 25.4, 3),
      ...(wetAt(t) && { wet: true }),
      short: pick((o) => o.textDescription || null) ?? '',
    });
  }
  return { station: { id: station.stationIdentifier, name: station.name }, hours, rainHistory };
}

// WMO weather code -> [text, NWS icon name]
const WMO = {
  0: ['Sunny', 'skc'], 1: ['Mostly Sunny', 'few'], 2: ['Partly Sunny', 'sct'], 3: ['Cloudy', 'ovc'],
  45: ['Fog', 'fog'], 48: ['Fog', 'fog'],
  51: ['Drizzle', 'rain'], 53: ['Drizzle', 'rain'], 55: ['Drizzle', 'rain'], 56: ['Freezing Drizzle', 'fzra'], 57: ['Freezing Drizzle', 'fzra'],
  61: ['Light Rain', 'rain'], 63: ['Rain', 'rain'], 65: ['Heavy Rain', 'rain'], 66: ['Freezing Rain', 'fzra'], 67: ['Freezing Rain', 'fzra'],
  71: ['Light Snow', 'snow'], 73: ['Snow', 'snow'], 75: ['Heavy Snow', 'snow'], 77: ['Snow', 'snow'],
  80: ['Rain Showers', 'rain_showers'], 81: ['Rain Showers', 'rain_showers'], 82: ['Heavy Rain Showers', 'rain_showers'],
  85: ['Snow Showers', 'snow'], 86: ['Snow Showers', 'snow'],
  95: ['Thunderstorms', 'tsra'], 96: ['Thunderstorms', 'tsra'], 99: ['Thunderstorms', 'tsra'],
};

/** NBM hours in (afterMs, endMs), plus one synthetic daytime period per local day for the cards. */
async function fetchExtended(loc, timeZone, afterMs, endMs) {
  const params = new URLSearchParams({
    latitude: loc.lat, longitude: loc.lon, models: 'ncep_nbm_conus', forecast_days: String(DAYS + 1),
    hourly: 'temperature_2m,dew_point_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code,is_day',
    temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch', timeformat: 'unixtime', timezone: 'GMT',
  });
  const h = (await getJSON(`${NBM_API}?${params}`)).hourly;
  const hours = [];
  const byDate = new Map();
  h.time.forEach((sec, i) => {
    const ms = sec * 1000;
    if (ms <= afterMs || ms >= endMs) return;
    const temp = h.temperature_2m[i];
    const dew = h.dew_point_2m[i];
    const rh = h.relative_humidity_2m[i];
    const code = h.weather_code[i];
    const t = isoLocal(ms, timeZone);
    const dir = h.wind_direction_10m[i];
    hours.push({
      t,
      ext: true,
      isDay: h.is_day[i] === 1,
      temp: round(temp),
      feelsLike: round(h.apparent_temperature[i]),
      dewpoint: round(dew),
      rh: round(rh),
      pop: h.precipitation_probability[i] ?? 0,
      sky: round(h.cloud_cover[i]),
      wind: round(h.wind_speed_10m[i]),
      gust: round(h.wind_gusts_10m[i]),
      windDir: dir == null ? '' : COMPASS[Math.round(dir / 22.5) % 16],
      qpf: round(h.precipitation[i], 3),
      short: WMO[code]?.[0] ?? '',
    });
    const hour = Number(t.slice(11, 13));
    if (hour >= 6 && hour < 18) {
      const date = t.slice(0, 10);
      const d = byDate.get(date) ?? { start: t, code: 0, pop: 0 };
      d.code = Math.max(d.code, code ?? 0);
      d.pop = Math.max(d.pop, h.precipitation_probability[i] ?? 0);
      byDate.set(date, d);
    }
  });
  const periods = [...byDate.values()].map((d) => {
    const [text, icon] = WMO[d.code] ?? ['', 'skc'];
    const precip = d.code >= 51;
    const short = precip && d.pop < 60 ? `Chance ${text}` : text;
    return {
      name: 'Extended', start: d.start, isDay: true, temp: null, pop: d.pop, short,
      detailed: `${short}. Extended outlook from NOAA's National Blend of Models.`,
      icon: `https://api.weather.gov/icons/land/day/${icon}?size=medium`,
      ext: true,
    };
  });
  return { hours, periods };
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
  let observed = { station: null, hours: [], rainHistory: null };
  try {
    observed = await fetchObservedHours(point, midnightIso, Date.parse(first), isDayFor);
  } catch (err) {
    console.warn(`  observations unavailable for ${loc.id}: ${err.message}`);
  }

  // Extend past the NWS forecast to DAYS days with NBM.
  const endIso = isoLocal(Date.parse(midnightIso) + (DAYS + 0.5) * 24 * HOUR, point.timeZone);
  const endMs = Date.parse(`${endIso.slice(0, 10)}T00:00:00${endIso.slice(19)}`); // local midnight after day DAYS
  const lastNws = Date.parse(hours[hours.length - 1].t);
  let extended = { hours: [], periods: [] };
  try {
    extended = await fetchExtended(loc, point.timeZone, lastNws, endMs);
  } catch (err) {
    console.warn(`  NBM extended forecast unavailable for ${loc.id}: ${err.message}`);
  }
  const nwsDates = new Set(daily.properties.periods.filter((p) => p.isDaytime).map((p) => p.startTime.slice(0, 10)));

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
    rainHistory: observed.rainHistory,
    hourly: [...observed.hours, ...hours, ...extended.hours],
    periods: [...periods, ...extended.periods.filter((p) => !nwsDates.has(p.start.slice(0, 10)))],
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
