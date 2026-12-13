# condies

10-day NOAA forecast that ranks each day for sending.

**Score** = highest `2 × dew point (°F) + RH (%) − temp (°F)` from 6am to noon, plus 2 for every degree each hour from 10am to sunset sits above 62°F, plus 2 for every % the average afternoon humidity (noon to sunset) sits above 50, plus 2 for every degree the overnight low the night before stays above 49°F, plus 5 for every 0.1" of rain the night before, minus 3 for each day since the last rain (up to 3 days). Each day gets an **AM** score (above) and a **PM** score: the same, but with the base and heat penalty taken from noon to sunset. Buckets: `< 95` spectacular · `95–105` prime · `105–115` great · `115–125` good · `125–135` okay · `135–145` meh · `145+` mank. Days after a night with the temp at or below the dew point for 2+ hours get a **condensation warning**. Tune it all in `src/days.ts`.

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
