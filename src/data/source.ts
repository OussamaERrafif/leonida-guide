// Runtime data access. Prefers the pre-built files from `npm run sync` (small, lazy, cacheable);
// falls back to building everything live from the upstream source when they are missing.

import { DATA_URL, SOURCE_URL } from '../config';
import { buildCatalog, flattenWildlife } from './build';
import type { Catalog, Chunk, SearchIndex } from './types';

let mode: 'static' | 'live' = 'static';
let live: { chunks: Record<string, Chunk>; search: SearchIndex } | null = null;
const cache = new Map<string, Promise<unknown>>();

async function getJSON(url: string): Promise<unknown> {
  const r = await fetch(url);
  // dev servers answer missing files with index.html, so check the type too
  if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`${r.status} ${url}`);
  return r.json();
}
const once = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
  if (!cache.has(key)) cache.set(key, fn().catch(e => { cache.delete(key); throw e; }));
  return cache.get(key) as Promise<T>;
};

export const dataMode = () => mode;

export async function loadCatalog(onProgress?: (done: number, total: number) => void): Promise<Catalog> {
  try {
    const c = (await getJSON(`${DATA_URL}catalog.json`)) as Catalog;
    if (c?.version === 2) return c;
  } catch { /* not synced: go live */ }
  mode = 'live';
  const res = await buildCatalog(p => getJSON(SOURCE_URL + p), onProgress);
  live = { chunks: res.chunks, search: res.search };
  return res.catalog;
}

export const loadChunk = (name: string): Promise<Chunk> =>
  mode === 'live' ? Promise.resolve(live?.chunks[name] ?? {}) : once(`m/${name}`, () => getJSON(`${DATA_URL}m/${name}.json`) as Promise<Chunk>);

export const loadSearch = (): Promise<SearchIndex> =>
  mode === 'live' ? Promise.resolve(live?.search ?? []) : once('search', () => getJSON(`${DATA_URL}search.json`) as Promise<SearchIndex>);

/** Flat [x0,y0,x1,y1,…] spawn points for a species, mirrored copy first, then upstream. */
export const loadSpecies = (key: string): Promise<number[]> =>
  once(`w/${key}`, async () => {
    if (mode === 'static') {
      try { return (await getJSON(`${DATA_URL}w/${key}.json`)) as number[]; } catch { /* not mirrored */ }
    }
    return flattenWildlife(await getJSON(`${SOURCE_URL}data/gtavi/wildlife/${key}.json`));
  });
