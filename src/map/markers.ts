import type { FilterSpecification, GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { iconUrl } from '../config';
import { loadChunk } from '../data/source';
import { uid, type Category, type RawMarker } from '../data/types';
import { toLngLat } from '../geo';

export interface Entry {
  u: string;
  cat: Category;
  m: RawMarker;
  fid: number;
}

type PointFeature = GeoJSON.Feature<GeoJSON.Point, { c: string; u: string; i: string; s: number }>;

/** Draws a game blip onto a dark round badge with a sunset ring, so it reads on any tile. */
function badge(img: HTMLImageElement | null): ImageData {
  const S = 72;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
  g.beginPath(); g.arc(S / 2, S / 2, 28, 0, Math.PI * 2); g.fillStyle = '#1d1529'; g.fill();
  g.shadowColor = 'transparent';
  const ring = g.createLinearGradient(0, 0, S, S);
  ring.addColorStop(0, '#ff3d7f'); ring.addColorStop(1, '#ffb547');
  g.lineWidth = 3.5; g.strokeStyle = ring; g.stroke();
  if (img?.width) {
    const k = 38 / Math.max(img.width, img.height);
    g.drawImage(img, (S - img.width * k) / 2, (S - img.height * k) / 2, img.width * k, img.height * k);
  } else {
    g.beginPath(); g.arc(S / 2, S / 2, 8, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  }
  return g.getImageData(0, 0, S, S);
}
const loadImg = (src: string) => new Promise<HTMLImageElement | null>(res => {
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.onload = () => res(im);
  im.onerror = () => res(null);
  im.src = src;
});

export class Markers {
  readonly index = new Map<string, Entry>();
  readonly byCat = new Map<string, Entry[]>();
  private feats: PointFeature[] = [];
  private loaded = new Set<string>();
  private cats: Map<string, Category>;
  private badges = new Map<string, Promise<ImageData>>();

  constructor(private map: MLMap, categories: Category[]) {
    this.cats = new Map(categories.map(c => [c.id, c]));
    // icons are fetched only when a visible marker first needs them
    map.setMissingStyleImageResolver(async id => {
      if (!this.badges.has(id)) this.badges.set(id, loadImg(iconUrl(id)).then(badge));
      const data = await this.badges.get(id)!;
      if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio: 2 });
    });
    map.addSource('m', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addSource('sel', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: 'sel-ring', type: 'circle', source: 'sel',
      paint: { 'circle-radius': 22, 'circle-color': 'rgba(255,61,127,.22)', 'circle-stroke-color': '#ff3d7f', 'circle-stroke-width': 2.5 }
    });
    map.addLayer({
      id: 'mk', type: 'symbol', source: 'm',
      layout: {
        'icon-image': ['get', 'i'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 8, ['*', ['get', 's'], 0.5], 12, ['*', ['get', 's'], 0.72], 16, ['*', ['get', 's'], 1]]
      },
      paint: { 'icon-opacity': ['case', ['boolean', ['feature-state', 'found'], false], 0.3, 1] }
    });
  }

  /** Make sure the marker files holding these categories are loaded. Resolves when they are on the map. */
  async ensure(catIds: Iterable<string>) {
    const need = new Set<string>();
    for (const id of catIds) { const c = this.cats.get(id); if (c && !this.loaded.has(c.chunk)) need.add(c.chunk); }
    if (!need.size) return;
    const chunks = await Promise.all([...need].map(async n => [n, await loadChunk(n)] as const));
    for (const [name, chunk] of chunks) {
      if (this.loaded.has(name)) continue;
      this.loaded.add(name);
      for (const [catId, list] of Object.entries(chunk)) {
        const cat = this.cats.get(catId);
        if (!cat) continue;
        const entries: Entry[] = [];
        for (const m of list) {
          const u = uid(cat.key, m.k);
          const fid = this.feats.length;
          const e: Entry = { u, cat, m, fid };
          entries.push(e);
          this.index.set(u, e);
          this.feats.push({
            type: 'Feature', id: fid,
            geometry: { type: 'Point', coordinates: toLngLat(m.ax ?? m.x, m.ay ?? m.y) },
            properties: { c: catId, u, i: m.icon ?? cat.icon, s: Math.min(1.3, Math.max(0.75, cat.scale / 0.46875)) }
          });
        }
        this.byCat.set(catId, entries);
      }
    }
    (this.map.getSource('m') as GeoJSONSource).setData({ type: 'FeatureCollection', features: this.feats });
  }

  isLoaded = (catId: string) => this.byCat.has(catId);

  setFilter(enabled: Set<string>, hidden: Set<string> | null, visible: boolean) {
    const f: FilterSpecification = ['all', ['in', ['get', 'c'], ['literal', [...enabled]]]];
    if (hidden?.size) f.push(['!', ['in', ['get', 'u'], ['literal', [...hidden]]]]);
    this.map.setFilter('mk', f);
    this.map.setLayoutProperty('mk', 'visibility', visible ? 'visible' : 'none');
  }

  /** Fade pins while a heatmap is the focus. */
  dim(on: boolean) {
    this.map.setPaintProperty('mk', 'icon-opacity', ['case', ['boolean', ['feature-state', 'found'], false], on ? 0.1 : 0.3, on ? 0.22 : 1]);
  }

  /** Mark collected pins. Only touches pins that are collected, plus `changed` (to clear them). */
  setFound(found: Set<string>, changed?: Iterable<string>) {
    for (const u of found) { const e = this.index.get(u); if (e) this.map.setFeatureState({ source: 'm', id: e.fid }, { found: true }); }
    for (const u of changed ?? []) { const e = this.index.get(u); if (e) this.map.setFeatureState({ source: 'm', id: e.fid }, { found: found.has(u) }); }
  }

  /** Flat game coordinates of every loaded marker in these categories (for hex density). */
  points(catIds: Iterable<string>, skip?: Set<string>): number[] {
    const out: number[] = [];
    for (const id of catIds) for (const e of this.byCat.get(id) ?? []) {
      if (skip?.has(e.u)) continue;
      out.push(e.m.ax ?? e.m.x, e.m.ay ?? e.m.y);
    }
    return out;
  }

  select(e: Entry | null) {
    (this.map.getSource('sel') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: e ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: toLngLat(e.m.ax ?? e.m.x, e.m.ay ?? e.m.y) } }] : []
    });
  }
}
