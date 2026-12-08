// Turns the upstream community dataset into the compact shapes in types.ts.
// Pure (no DOM, no fs): used by `npm run sync` in Node and as the live fallback in the browser.

import type { BuildResult, Catalog, Category, Chunk, District, Group, RawMarker, SearchIndex, Species } from './types';
import { uid } from './types';

export type FetchJSON = (path: string) => Promise<unknown>;
type Dict = Record<string, string>;
type AnyObj = Record<string, any>;

const SECTIONS: [string, string[]][] = [
  ['Story & places', ['missions', 'locations', 'points_of_interest', 'food_drink', 'style', 'waink_locations', 'activities', 'sports']],
  ['Driving', ['vehicles', 'racing', 'stunts']],
  ['Collect & explore', ['collectibles', 'collectible_cards', 'exploration', 'easter_eggs']],
  ['Crime', ['robberies', 'illegal_operations', 'random_encounters']]
];
export const SECTION_ORDER = [...SECTIONS.map(s => s[0]), 'More', 'Vehicle spawns'];

const sectionOf = (group: string) =>
  SECTIONS.find(([, gs]) => gs.includes(group))?.[0] ?? (group.startsWith('native_vehicle_') ? 'Vehicle spawns' : 'More');
const groupRank = (group: string) => {
  for (const [, gs] of SECTIONS) { const i = gs.indexOf(group); if (i >= 0) return i; }
  return 99;
};

export const pretty = (k: string) =>
  k.replace(/^native_/, '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const chunkName = (group: string) => group.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r1 = (v: number) => Math.round(v * 10) / 10;

// ---------- wildlife ----------

const NOT_SPECIES = new Set(['title', 'loading', 'none', 'search', 'pending', 'popup_note', 'hours', 'species',
  'hours_unknown', 'error', 'reported', 'scripted', 'reported_region', 'hunt_area', 'fishing_area', 'inferred',
  'reported_event', 'area']);
const SEA = new Set(('barracuda bass bluegill carp catfish chubsucker cobia damselfish dolphinfish drum eel gar grouper grunt ' +
  'herring hogfish jack lionfish mackerel parrotfish permit pickerel porgy ray salt sailfish shark snapper snook spadefish ' +
  'stingray sugarfish sunfish swordfish tarpon tuna jellyfish crab dolphin whale orca manatee').split(' '));
const REPTILES = new Set('alligator caiman crocodile iguana monitor snake snakes turtle tortoise toad frog'.split(' '));
const BIRDS = new Set(('anhinga cardinal caracara chickadee chicken cockatoo cormorant crane crow duck eagle egret falcon finch ' +
  'flamingo frigatebird gallinule gannet goose hawk heron ibis jay killdeer loon mockingbird oriole osprey owl parakeet ' +
  'parrot peafowl pelican pigeon robin sanderling sandpiper seagull sparrow spoonbill stork swan tern turkey vulture woodpecker').split(' '));
export const SPECIES_GROUPS = ['Mammals', 'Birds', 'Reptiles & amphibians', 'Sea life', 'Cats & dogs', 'Rare & mutated', 'Legendary'];

export function speciesGroup(key: string): string {
  if (key.includes('_legendary')) return 'Legendary';
  if (key.includes('_rare_') || key.includes('_mutated')) return 'Rare & mutated';
  const p = key.split('_')[0];
  if (p === 'cat' || p === 'dog') return 'Cats & dogs';
  if (SEA.has(p)) return 'Sea life';
  if (REPTILES.has(p)) return 'Reptiles & amphibians';
  if (BIRDS.has(p)) return 'Birds';
  return 'Mammals';
}

export function speciesFromLocale(en: Dict): Species[] {
  return Object.keys(en)
    .filter(k => /^ui\.wildlife\.[a-z0-9_]+$/.test(k))
    .map(k => k.slice('ui.wildlife.'.length))
    .filter(k => !NOT_SPECIES.has(k))
    .map(key => ({ key, name: String(en[`ui.wildlife.${key}`]).trim() || pretty(key), group: speciesGroup(key) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Upstream wildlife file -> flat [x0,y0,x1,y1,…] rounded to whole game units. */
export function flattenWildlife(json: unknown): number[] {
  const pos = (json as AnyObj)?.positions;
  if (!Array.isArray(pos)) return [];
  const out: number[] = [];
  for (const p of pos) if (Array.isArray(p) && num(p[0]) && num(p[1])) out.push(Math.round(p[0]), Math.round(p[1]));
  return out;
}

// ---------- markers ----------

export async function buildCatalog(fetchJSON: FetchJSON, onProgress?: (done: number, total: number) => void): Promise<BuildResult> {
  const [manifest, en, regions] = (await Promise.all([
    fetchJSON('data/datasets.json'),
    fetchJSON('locales/en.json'),
    fetchJSON('data/gtavi/regions.json').catch(() => [])
  ])) as [AnyObj, Dict, AnyObj[]];

  const t = (k: string | undefined, fb = '') => {
    const v = k ? en[k] : undefined;
    return typeof v === 'string' && v.trim() ? v.trim() : fb;
  };

  const datasets: AnyObj[] = Array.isArray(manifest?.datasets) ? manifest.datasets : [];
  let done = 0;
  const files = await Promise.all(datasets.map(d =>
    fetchJSON(d.path).catch(() => []).then(j => { onProgress?.(++done, datasets.length); return [d, j] as const; })));

  const categories: Category[] = [];
  const groups = new Map<string, Group>();
  const chunks: Record<string, Chunk> = {};
  const search: SearchIndex = [];
  const seen = new Set<string>();
  const byName = new Map<string, Category>();

  for (const [d, json] of files) {
    if (!Array.isArray(json)) continue;
    const defDescKey: string | undefined = d.defaultDescriptionI18nKey;
    const defDesc = defDescKey ? t(`base.${defDescKey}.desc`, t(defDescKey)) : '';

    for (const c of json as AnyObj[]) {
      if (!c?.key || !Array.isArray(c.markers)) continue;
      if (c.mapRegion && c.mapRegion !== 'main') continue;
      const group: string = c.group || 'other';
      const name = t(`base.${c.key}.name`, pretty(c.key));
      const desc = t(`base.${c.key}.desc`) || undefined;
      const cat: Category = {
        id: `${d.id}:${c.key}`, key: c.key, group, name, desc,
        icon: c.icon || 'radar_poi',
        scale: num(c.scale) ? c.scale : 0.46875,
        collectible: !!c.collectible,
        count: 0,
        chunk: chunkName(group),
        mname: t(`base.${c.key}.marker_name`, name),
        mdesc: t(`base.${c.key}.marker_desc`, defDesc || desc || '') || undefined
      };

      const list: RawMarker[] = [];
      for (const m of c.markers as AnyObj[]) {
        if (!m || m.hidden || !num(m.x) || !num(m.y) || !m.key) continue;
        const u = uid(cat.key, m.key);
        if (seen.has(u)) continue;
        seen.add(u);
        const rm: RawMarker = { k: m.key, x: r1(m.x), y: r1(m.y) };
        if (num(m.z)) rm.z = r1(m.z);
        const a = m.mapAnchor;
        if (a && num(a.x) && num(a.y) && (Math.abs(a.x - m.x) > 0.5 || Math.abs(a.y - m.y) > 0.5)) { rm.ax = r1(a.x); rm.ay = r1(a.y); }
        const n = t(`base.${m.key}.name`);
        if (n && n !== cat.mname) rm.n = n;
        const dk: string | undefined = m.descriptionI18nKey;
        const dsc = t(`base.${m.key}.desc`) || (dk ? t(`base.${dk}.desc`, t(dk)) : '');
        if (dsc && dsc !== cat.mdesc) rm.d = dsc;
        if (m.doorCode != null && m.doorCode !== '') rm.code = String(m.doorCode);
        const shot = Array.isArray(m.screenshot) ? m.screenshot[0] : m.screenshot;
        if (typeof shot === 'string' && shot) rm.shot = shot;
        if (Array.isArray(m.checklist)) {
          const items = m.checklist.flatMap((g: AnyObj) => (Array.isArray(g?.items) ? g.items : []))
            .map((i: AnyObj) => t(i?.labelI18nKey, i?.label ?? '')).filter(Boolean);
          if (items.length) rm.checks = items;
        }
        if (typeof m.icon === 'string' && m.icon !== cat.icon) rm.icon = m.icon;
        list.push(rm);
      }
      if (!list.length) continue;
      // Several source files can describe the same thing ("Hair & beauty" twice): merge them into one
      // category so the list never shows duplicates, and drop pins that sit on the same spot.
      const same = byName.get(`${group}\u0000${name.toLowerCase()}`);
      if (same) {
        const into = chunks[same.chunk][same.id];
        const spots = new Set(into.map(m => `${Math.round(m.x)},${Math.round(m.y)}`));
        for (const m of list) if (!spots.has(`${Math.round(m.x)},${Math.round(m.y)}`)) into.push(m);
        same.count = into.length;
        continue;
      }
      byName.set(`${group}\u0000${name.toLowerCase()}`, cat);
      cat.count = list.length;
      categories.push(cat);
      (chunks[cat.chunk] ??= {})[cat.id] = list;
      if (!groups.has(group)) groups.set(group, { key: group, name: t(`base.${group}.name`, pretty(group)), section: sectionOf(group) });
    }
  }

  const sortedGroups = [...groups.values()].sort((a, b) =>
    SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section) || groupRank(a.key) - groupRank(b.key) || a.name.localeCompare(b.name));
  categories.sort((a, b) => a.name.localeCompare(b.name));
  for (const c of categories) for (const m of chunks[c.chunk][c.id]) if (m.n) search.push([uid(c.key, m.k), m.n, c.id]);

  const districtList = (Array.isArray(regions) ? regions : []).find(r => r?.key === 'districts')?.markers ?? [];
  const districts: District[] = (districtList as AnyObj[])
    .filter(m => m?.title && num(m.x) && num(m.y))
    .map(m => ({ t: String(m.title), x: r1(m.x), y: r1(m.y), min: num(m.minZoom) ? m.minZoom : undefined, max: num(m.maxZoom) ? m.maxZoom : undefined, major: m.importance === 'major' || undefined }));

  const catalog: Catalog = {
    version: 2,
    generatedAt: new Date().toISOString(),
    source: 'jeanropke/GTAVIMap',
    groups: sortedGroups,
    categories,
    species: speciesFromLocale(en),
    districts
  };
  return { catalog, chunks, search };
}
