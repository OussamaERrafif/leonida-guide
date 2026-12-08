// Where data comes from. All of these can be overridden with VITE_* env vars at build time.
const env = import.meta.env;

/** Upstream community dataset (jeanropke/GTAVIMap). Its data may be reused; see README. */
export const SOURCE_URL: string = env.VITE_SOURCE_URL ?? 'https://jeanropke.github.io/GTAVIMap/';
/** Pre-built data written by `npm run sync` (served next to the app). */
export const DATA_URL: string = env.VITE_DATA_URL ?? `${env.BASE_URL}data/`;
const CDN = 'https://map-tiles.b-cdn.net/';
export const MEDIA_URL: string = env.VITE_MEDIA_URL ?? CDN;

export const BASEMAPS = {
  day: { url: env.VITE_TILES_DAY ?? `${CDN}assets/gtavi/day.pmtiles`, bg: '#549cb4' },
  night: { url: env.VITE_TILES_NIGHT ?? `${CDN}assets/gtavi/night_v2.pmtiles`, bg: '#272962' }
} as const;
export type BasemapId = keyof typeof BASEMAPS;

export const TILE_BOUNDS: [number, number, number, number] = [-1.40625, 0, 0, 1.4061088354351563];
export const START = { center: [-0.6614, 0.4164] as [number, number], zoom: 9.5 };

export const iconUrl = (id: string) => `${SOURCE_URL}images/icons/${encodeURIComponent(id)}.png`;
export const mediaUrl = (p: string) => (/^https?:/.test(p) ? p : MEDIA_URL + p.replace(/^\//, ''));

/** Google AdSense (optional). Leave unset and no ad code is ever loaded. */
export const ADS = {
  client: (env.VITE_ADSENSE_CLIENT ?? '').trim(), // ca-pub-XXXXXXXXXXXXXXXX
  slot: (env.VITE_ADSENSE_SLOT ?? '').trim()
};
