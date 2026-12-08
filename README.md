# Leonida Guide

A fast, fan-made interactive map of Leonida (GTA VI): 16,000+ locations in 600+ categories, collectible
tracking, and hexagon heatmaps for 240+ animals.

## Quick start

```bash
npm install
npm run sync            # pull & compact the data into public/data (≈10 s)
npm run dev             # http://localhost:5173
```

`npm run sync` is optional for development: without it the app reads the source data live in the browser
(slower first load, same result).

## Features

- **Places**: 600+ categories in collapsible groups, pins or a hexagon heatmap, "hide collected".
- **Wildlife**: grouped like places (Mammals → Foxes, Sea life → Sharks…). Pick one animal or a whole
  family to see all of its spawns in one heatmap; 3D columns available.
- **My map** tab, saved in the browser (localStorage):
  - progress ring + a checklist of every collectible set; tick items off or jump to them on the map;
  - your own markers: press **Marker** (or right-click the map), then name it, add a note, pick a colour;
  - export / import a backup file to move progress between devices.

## Deploy (GitHub Pages, CI/CD)

```bash
git init && git add . && git commit -m "Leonida Guide"
git branch -M main
gh repo create leonida-guide --public --source . --push   # or add a remote and `git push -u origin main`
```

Then on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**. The workflow
(`.github/workflows/deploy.yml`) then:

- on every pull request: typechecks and builds (nothing is published);
- on every push to `main`, once a day, and on demand (Actions → Deploy → Run workflow): syncs fresh data,
  mirrors the wildlife files, builds and publishes to `https://<your-user>.github.io/<repo>/`.

If the data source is briefly down, the build still ships and the app reads the source live.

## Ads (optional)

One small, labelled ad slot sits at the foot of the side panel: never over the map, fixed height (no layout
jumps), loaded only after the map is ready and the browser is idle, hideable for the session, and it
collapses when there is no ad. Without configuration no ad code is loaded at all.

Set two repository **variables** (Settings → Secrets and variables → Actions → Variables):
`ADSENSE_CLIENT` (`ca-pub-…`) and `ADSENSE_SLOT` (a display ad unit id). The workflow also writes
`ads.txt`. Note that AdSense reads `ads.txt` from the domain root, so on a project site
(`user.github.io/repo`) use a custom domain or a `user.github.io` repo for it to be found.
Locally: copy `.env.example` to `.env.local`.

## Why it loads fast

| | First version (single HTML file) | This project |
|---|---|---|
| Before the map appears | 53 JSON files (~3.5 MB) + 94 icons | nothing: map paints immediately |
| Sidebar | after all data | one `catalog.json` (~80 KB) |
| Markers | all 17k parsed up front | one file per group, fetched when you turn it on |
| Icons | all downloaded up front | fetched the first time a pin needs one |
| Wildlife | n/a | one file per animal, on demand |

## Stack

- **Vite + TypeScript** (strict): fast dev server, small hashed production bundle.
- **MapLibre GL 6** (WebGL): all pins are one GPU symbol layer; hexagons are a native fill /
  fill-extrusion layer (3D).
- **PMTiles**: the basemap is a single cloud-optimised archive read with HTTP range requests.
- **Data pipeline** (`src/data/build.ts`): one pure function turns the upstream data into compact JSON. Node
  runs it at build time (`scripts/sync-data.ts`), and the browser runs it as a fallback when synced files
  are missing.
- **Hexbins** (`src/geo.ts`, `src/map/hex.ts`): points are binned into regular hexagons in game coordinates.
  Hexagon size follows the zoom (≈12 px on screen), and colour uses a log scale because spawn data is very
  uneven.

```
src/
  config.ts          URLs (override with VITE_* env vars)
  geo.ts             game ⇄ map coordinates, hexbin
  data/              types, build (shared), runtime source with lazy loading
  map/               basemap + districts, markers (lazy icons), hex heatmap layer
  ui/html.ts         escaped HTML builders
  map/pins.ts        your own markers
  ads.ts             the optional ad slot
  store.ts           localStorage: settings, progress, markers, backup
  main.ts            wiring
scripts/sync-data.ts
```

### Configuration

| Env var | Default |
|---|---|
| `VITE_SOURCE_URL` | `https://jeanropke.github.io/GTAVIMap/` |
| `VITE_TILES_DAY` / `VITE_TILES_NIGHT` | the source's PMTiles on its CDN |
| `VITE_DATA_URL` | `./data/` |
| `SOURCE_URL` (sync script) | same as `VITE_SOURCE_URL` |

## Credits & licensing

- Locations, names, wildlife spawns, icons and screenshots come from
  [jeanropke/GTAVIMap](https://jeanropke.github.io/GTAVIMap/). Its terms allow reusing the data, subject to
  the game owner's rights, but not reusing its source code. This project contains none of that source code.
- Basemap tiles are loaded from that project's CDN. If you expect real traffic, ask the author first or host
  your own tiles (`VITE_TILES_*`).
- Map imagery and game content © Rockstar Games. This is an unofficial fan project.
