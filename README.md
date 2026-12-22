# Basic 365

A lightweight, local-first activity tracker. It works offline and needs no account.
The full specification is in [docs/SPEC.md](docs/SPEC.md).

## Layout

| Path | What it is |
|---|---|
| `web/` | Svelte 5 + Tailwind PWA. Data lives in IndexedDB. |
| `server/` | Go API. Health check only until accounts and sync are built. |
| `deploy/nginx.conf` | Serves `web/dist` and proxies `/api` to the Go server. |

## Develop

```bash
cd web
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests
npm run check    # types
npm run build    # production build in web/dist, including the service worker
```

The service worker only runs in production builds: use `npm run build && npm run preview` to try offline mode.

```bash
cd server
go test ./...
go run .         # 127.0.0.1:8080, or set BASIC365_ADDR
```

## Data rules worth knowing

- **Completed** is never stored. It means a record exists for that day. Only *missed* and *skipped* are saved.
- Changing a schedule closes the old one and starts a new one today, so past days don't change.
- Deleting sets `deletedAt`, so deletions can be synchronised later.
- Each value keeps the unit it was recorded with.
- The heatmap counts scheduled activities only. Days with nothing scheduled are neutral, not 0%.
- Hijri dates come from JAKIM's e-Solat service, stored in `web/src/lib/hijri-months.json`. Later dates are estimated and labelled so. When JAKIM publishes or corrects a year, run `node scripts/update-hijri.mjs 2028` in `web/` and rebuild.
- Carrying a wishlist item forward adds a year to it, never a copy. Spending counts in the year of purchase.
- Reminders run in the browser, so they need the app open, at least in the background. Reaching a closed app needs push from the server (Phase 5). Notification settings are per device and aren't exported.
- Goal progress is never stored. It's calculated from records, so one record can count towards several goals.
- Weekly targets count records in a Monday–Sunday week and don't affect the daily completion percentage.
