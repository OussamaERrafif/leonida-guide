// The user's own markers: one GeoJSON source + one symbol layer, with a teardrop pin image per colour.

import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { toLngLat } from '../geo';
import { PIN_COLORS, type Pin } from '../store';

export const PIN_LAYER = 'my-pins';

function pinImage(color: string): ImageData {
  const W = 56, H = 72;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
  g.beginPath();
  g.moveTo(W / 2, H - 4);
  g.bezierCurveTo(W / 2 - 6, H - 22, 6, 36, 6, 26);
  g.arc(W / 2, 26, W / 2 - 6, Math.PI, 0);
  g.bezierCurveTo(W - 6, 36, W / 2 + 6, H - 22, W / 2, H - 4);
  g.closePath();
  g.fillStyle = color; g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
  g.beginPath(); g.arc(W / 2, 26, 8, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  return g.getImageData(0, 0, W, H);
}

export class UserPins {
  constructor(private map: MLMap) {
    for (const col of PIN_COLORS) map.addImage(`pin${col}`, pinImage(col), { pixelRatio: 2 });
    map.addSource('my', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: PIN_LAYER, type: 'symbol', source: 'my',
      layout: {
        'icon-image': ['concat', 'pin', ['get', 'c']],
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.7, 14, 1]
      }
    });
  }

  set(pins: Pin[], visible: boolean) {
    (this.map.getSource('my') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: pins.map(p => ({
        type: 'Feature', properties: { id: p.id, c: PIN_COLORS.includes(p.color) ? p.color : PIN_COLORS[0] },
        geometry: { type: 'Point', coordinates: toLngLat(p.x, p.y) }
      }))
    });
    this.map.setLayoutProperty(PIN_LAYER, 'visibility', visible ? 'visible' : 'none');
  }
}
