export interface Hour {
  t: string;
  /** true for hours before the forecast starts, backfilled from station observations */
  obs?: boolean;
  isDay: boolean;
  temp: number | null;
  feelsLike: number | null;
  dewpoint: number | null;
  rh: number | null;
  sendex: number | null;
  pop: number | null;
  sky: number | null;
  wind: number | null;
  gust: number | null;
  windDir: string;
  qpf: number | null;
  short: string;
}

export interface Period {
  name: string;
  start: string;
  isDay: boolean;
  temp: number;
  pop: number;
  short: string;
  detailed: string;
  icon: string;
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
  hourly: Hour[];
  periods: Period[];
}

export interface ForecastFile {
  generatedAt: string;
  locations: LocationForecast[];
}
