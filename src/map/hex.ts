// Hexagon heatmap: points are binned in game space into regular hexagons whose size follows the zoom,
// drawn as a flat MapLibre fill (or a fill-extrusion in 3D). No extra rendering library needed.

import type { ExpressionSpecification, GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { hexbin, hexRing, unitsPerPixel } from '../geo';

export interface HexStats {
  cells: number;
  max: number;
  total: number;
  radius: number;
}

const METRES_PER_UNIT = 6.37; // one game unit in the basemap's (fake) Mercator metres

export class HexLayer {
  private flat: ArrayLike<number> | null = null;
  private bucket = -1;
  private is3d = false;
  stats: HexStats | null = null;
  onChange?: (s: HexStats | null) => void;

  constructor(private map: MLMap, readonly id: string, ramp: string[], before?: string) {
    const color: ExpressionSpecification = ['interpolate', ['linear'], ['get', 't'], ...ramp.flatMap((c, i) => [i / (ramp.length - 1), c])];
    map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: `${id}-fill`, type: 'fill', source: id, paint: { 'fill-color': color, 'fill-opacity': ['interpolate', ['linear'], ['get', 't'], 0, 0.55, 1, 0.85] } }, before);
    map.addLayer({
      id: `${id}-3d`, type: 'fill-extrusion', source: id, layout: { visibility: 'none' },
      paint: { 'fill-extrusion-color': color, 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0.88, 'fill-extrusion-vertical-gradient': true }
    }, before);
    map.on('zoomend', () => this.flat && this.bucketOf() !== this.bucket && this.render());
  }

  private bucketOf = () => Math.floor(this.map.getZoom() * 2) / 2;

  set(flat: ArrayLike<number> | null) {
    this.flat = flat && flat.length ? flat : null;
    this.render();
  }

  set3D(on: boolean) {
    this.is3d = on;
    this.map.setLayoutProperty(`${this.id}-3d`, 'visibility', on && this.flat ? 'visible' : 'none');
    this.map.setLayoutProperty(`${this.id}-fill`, 'visibility', !on && this.flat ? 'visible' : 'none');
  }

  get active() { return !!this.flat; }

  private render() {
    const src = this.map.getSource(this.id) as GeoJSONSource;
    if (!this.flat) {
      src.setData({ type: 'FeatureCollection', features: [] });
      this.stats = null;
      this.set3D(this.is3d);
      this.onChange?.(null);
      return;
    }
    this.bucket = this.bucketOf();
    // ~12 px hexagons on screen (in game units), never finer than 10 units
    const R = Math.max(10, unitsPerPixel(this.bucket) * 12);
    const cells = hexbin(this.flat, R);
    let max = 1;
    for (const c of cells) if (c.n > max) max = c.n;
    const lmax = Math.log1p(max);
    const H = R * METRES_PER_UNIT * 3.5;
    src.setData({
      type: 'FeatureCollection',
      features: cells.map(c => {
        const t = max === 1 ? 0.6 : Math.log1p(c.n) / lmax; // log scale: spawn data is very heavy-tailed
        return { type: 'Feature', properties: { n: c.n, t, h: Math.max(t * H, R * 0.4) }, geometry: { type: 'Polygon', coordinates: [hexRing(c.q, c.r, R)] } };
      })
    });
    this.stats = { cells: cells.length, max, total: this.flat.length / 2, radius: R };
    this.set3D(this.is3d);
    this.onChange?.(this.stats);
  }
}
