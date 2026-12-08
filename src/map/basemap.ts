import { Map as MLMap, Marker, NavigationControl, addProtocol, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import { BASEMAPS, START, TILE_BOUNDS, type BasemapId } from '../config';
import type { District } from '../data/types';
import { toLngLat } from '../geo';

setWorkerUrl(workerUrl);
const pmtiles = new Protocol();
addProtocol('pmtiles', pmtiles.tile);

/** First layer that sits above the basemap; the raster is always inserted below it. */
export const ABOVE_BASE = 'wild-fill';

const rasterSource = (id: BasemapId) => ({
  type: 'raster' as const,
  url: `pmtiles://${BASEMAPS[id].url}`,
  tileSize: 256,
  minzoom: 8,
  maxzoom: 17,
  bounds: TILE_BOUNDS,
  attribution: 'Map imagery © Rockstar Games'
});

export function createMap(container: HTMLElement, basemap: BasemapId): MLMap {
  const map = new MLMap({
    container,
    style: {
      version: 8,
      sources: { base: rasterSource(basemap) },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': BASEMAPS[basemap].bg } },
        { id: 'base', type: 'raster', source: 'base', paint: { 'raster-fade-duration': 200 } }
      ]
    },
    center: START.center,
    zoom: START.zoom,
    minZoom: 8,
    maxZoom: 18.5,
    maxPitch: 60,
    maxBounds: [[-1.9, -0.45], [0.45, 1.85]],
    renderWorldCopies: false,
    dragRotate: false,
    attributionControl: { compact: true }
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
  container.style.background = BASEMAPS[basemap].bg;
  return map;
}

/** Swap only the raster source, so every overlay layer, image and feature-state stays put. */
export function setBasemap(map: MLMap, id: BasemapId) {
  if (map.getLayer('base')) map.removeLayer('base');
  if (map.getSource('base')) map.removeSource('base');
  map.addSource('base', rasterSource(id));
  map.addLayer({ id: 'base', type: 'raster', source: 'base', paint: { 'raster-fade-duration': 200 } }, map.getLayer(ABOVE_BASE) ? ABOVE_BASE : undefined);
  map.setPaintProperty('bg', 'background-color', BASEMAPS[id].bg);
  map.getContainer().style.background = BASEMAPS[id].bg;
}

/** District names as HTML labels (no glyph server needed), shown within their zoom range. */
export function addDistricts(map: MLMap, list: District[]) {
  const items = list.map(d => {
    const wrap = document.createElement('div');
    const el = wrap.appendChild(document.createElement('span'));
    el.className = `district${d.major ? ' major' : ''}`;
    el.textContent = d.t;
    new Marker({ element: wrap }).setLngLat(toLngLat(d.x, d.y)).addTo(map);
    return { d, el };
  });
  const update = () => {
    const z = map.getZoom();
    for (const { d, el } of items) {
      const lo = Math.max(d.min ?? 10, d.major ? 0 : 11);
      const hi = d.max ?? (d.major ? 12.5 : 14.5);
      el.classList.toggle('off', !(z >= lo - 0.01 && z < hi));
    }
  };
  map.on('zoom', update);
  update();
}
