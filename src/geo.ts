// Game-world <-> map coordinates, and hexagonal binning in game space.
//
// The basemap tiles place the game world inside a tiny Web-Mercator window (same calibration as
// the upstream map): game units are mapped linearly onto zoom-8 tile pixels around tile (127,127).

const N = 256; // 2 ** baseZoom (8)
const ORIGIN = 127;
const LEFT = -15872;
const TOP = 13312;
const SIZE = 24576; // game units per zoom-8 tile

export type LngLat = [number, number];

export function toLngLat(x: number, y: number): LngLat {
  const mx = (ORIGIN + (x - LEFT) / SIZE) / N;
  const my = (ORIGIN + (TOP - y) / SIZE) / N;
  return [mx * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI];
}

export function fromLngLat(lng: number, lat: number): [number, number] {
  const my = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  return [LEFT + (((lng + 180) / 360) * N - ORIGIN) * SIZE, TOP - (my * N - ORIGIN) * SIZE];
}

/** Game units covered by one screen pixel at a map zoom. */
export const unitsPerPixel = (zoom: number) => SIZE / 256 / 2 ** (zoom - 8);

// ---------- hexagons (pointy-top, axial coordinates, in game units) ----------

const SQRT3 = Math.sqrt(3);

export interface HexCell {
  q: number;
  r: number;
  n: number;
}

/** Bin a flat [x0, y0, x1, y1, …] array into hexagons of circumradius R. */
export function hexbin(flat: ArrayLike<number>, R: number): HexCell[] {
  const cells = new Map<number, HexCell>();
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const x = flat[i], y = flat[i + 1];
    const fq = ((SQRT3 / 3) * x - y / 3) / R;
    const fr = ((2 / 3) * y) / R;
    // cube rounding
    const fs = -fq - fr;
    let q = Math.round(fq), r = Math.round(fr);
    const s = Math.round(fs);
    const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
    if (dq > dr && dq > ds) q = -r - s;
    else if (dr > ds) r = -q - s;
    const key = (q + 32768) * 65536 + (r + 32768);
    const c = cells.get(key);
    if (c) c.n++;
    else cells.set(key, { q, r, n: 1 });
  }
  return [...cells.values()];
}

/** Closed ring of a hexagon cell, in map lng/lat. `shrink` < 1 leaves a hairline gap between cells. */
export function hexRing(q: number, r: number, R: number, shrink = 0.94): LngLat[] {
  const cx = R * SQRT3 * (q + r / 2);
  const cy = R * 1.5 * r;
  const ring: LngLat[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    ring.push(toLngLat(cx + R * shrink * Math.cos(a), cy + R * shrink * Math.sin(a)));
  }
  ring.push(ring[0]);
  return ring;
}
