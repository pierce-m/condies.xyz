# condies

10-day NOAA forecast with a **sendex** line: `2 × dew point (°F) + RH (%) − temp (°F)`.

- `scripts/fetch-forecast.mjs` pulls hourly + 12-hour forecasts and gridpoint data (cloud cover, precip amount, gusts) from `api.weather.gov` for each entry in `locations.json`, backfills today since midnight with the nearest station's observations, extends past the ~7-day NWS forecast to 10 days with NOAA's National Blend of Models (via Open-Meteo), and writes `public/data/forecast.json`.
- The React/Vite site reads that file and renders a daily strip plus synced hourly charts.
- `.github/workflows/deploy.yml` runs fetch → build → deploy to GitHub Pages every 4 hours, on push, and on manual dispatch.

## Local dev

```sh
npm install
npm run fetch   # writes public/data/forecast.json
npm run dev
```

## Locations

Edit `locations.json` (US locations only — NWS coverage):

```json
[{ "id": "beattyville", "name": "Red River Gorge, KY", "lat": 37.5717, "lon": -83.7068 }]
```

## Deploy

1. Repo Settings → Pages → Source: **GitHub Actions**.
2. For the `condies.xyz` domain, set it under Settings → Pages → Custom domain and point DNS at GitHub Pages.
   If you serve from `<user>.github.io/<repo>/` instead, uncomment `BASE_PATH` in the workflow.

GitHub disables scheduled workflows after 60 days without repo activity; re-enable from the Actions tab if that happens.
