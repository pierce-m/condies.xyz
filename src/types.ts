export interface Hour {
  t: string;
  /** true for hours before the forecast starts, backfilled from station observations */
  obs?: boolean;
  /** true for hours past the NWS forecast, from NOAA's National Blend of Models */
  ext?: boolean;
  isDay: boolean;
  temp: number | null;
  feelsLike: number | null;
  dewpoint: number | null;
  rh: number | null;
  pop: number | null;
  sky: number | null;
  wind: number | null;
  gust: number | null;
  windDir: string;
  qpf: number | null;
  /** Observed hours only: the station reported rain, even if the gauge measured none (a trace). */
  wet?: boolean;
  short: string;
}

export interface Period {
  name: string;
  start: string;
  isDay: boolean;
  temp: number | null;
  pop: number;
  short: string;
  detailed: string;
  icon: string;
  ext?: boolean;
}

export interface LocationForecast {
  id: string;
  name: string;
  lat: number;
  lon: number;
  timeZone: string;
  office: string;
  updated: string;
  station: { id: string; name: string } | null;
  /** Observed hours with measured or reported rain in the days before midnight; null when the station has no history. */
  rainHistory?: { since: string; hours: { t: string; qpf: number; wet?: boolean }[] } | null;
  hourly: Hour[];
  periods: Period[];
}

export interface ForecastFile {
  generatedAt: string;
  locations: LocationForecast[];
}
