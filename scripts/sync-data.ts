// npm run sync            -> public/data/{catalog,search}.json + public/data/m/<group>.json
// npm run sync:wildlife   -> also mirrors every wildlife species to public/data/w/<species>.json
//
// Run it before `vite build` (the GitHub Action does). The app works without it too: it then reads
// the upstream source directly in the browser, which is slower on first load.

import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { buildCatalog, flattenWildlife } from '../src/data/build';

const SOURCE = (process.env.SOURCE_URL ?? 'https://jeanropke.github.io/GTAVIMap/').replace(/\/?$/, '/');
const OUT = join(import.meta.dirname, '..', 'public', 'data');
const withWildlife = process.argv.includes('--wildlife');

async function fetchJSON(path: string, tries = 3): Promise<unknown> {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(SOURCE + path);
      if (r.status === 404) throw Object.assign(new Error(`404 ${path}`), { notFound: true });
      if (!r.ok) throw new Error(`${r.status} ${path}`);
      return await r.json();
    } catch (e) {
      if ((e as { notFound?: boolean }).notFound || i >= tries) throw e;
      await new Promise(res => setTimeout(res, 500 * i));
    }
  }
}

const write = (file: string, data: unknown) => writeFile(join(OUT, file), JSON.stringify(data));

async function pool<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) await fn(items[i++]); }));
}

const started = Date.now();
console.log(`Syncing from ${SOURCE}`);
const { catalog, chunks, search } = await buildCatalog(fetchJSON, (d, n) => process.stdout.write(`\r  datasets ${d}/${n}`));
process.stdout.write('\n');

await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, 'm'), { recursive: true });
for (const [name, chunk] of Object.entries(chunks)) await write(`m/${name}.json`, chunk);
await write('search.json', search);

if (withWildlife) {
  await mkdir(join(OUT, 'w'), { recursive: true });
  let n = 0;
  await pool(catalog.species, 8, async sp => {
    try {
      const flat = flattenWildlife(await fetchJSON(`data/gtavi/wildlife/${sp.key}.json`));
      if (flat.length) { sp.count = flat.length / 2; await write(`w/${sp.key}.json`, flat); }
    } catch { /* species announced in the locale but without data yet */ }
    process.stdout.write(`\r  wildlife ${++n}/${catalog.species.length}`);
  });
  process.stdout.write('\n');
  catalog.species = catalog.species.filter(s => s.count);
}
await write('catalog.json', catalog);

const markers = catalog.categories.reduce((a, c) => a + c.count, 0);
console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)}s: ${catalog.categories.length} categories, ` +
  `${markers} markers in ${Object.keys(chunks).length} files, ${catalog.species.length} species` +
  (withWildlife ? ' (mirrored)' : ' (loaded from source on demand)'));
