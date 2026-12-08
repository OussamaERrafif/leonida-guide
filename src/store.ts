// Per-browser preferences and progress, persisted to localStorage (silently in-memory if unavailable).

import type { BasemapId } from './config';

/** A marker the user dropped on the map. Game-world coordinates. */
export interface Pin {
  id: string;
  x: number;
  y: number;
  name: string;
  note: string;
  color: string;
  /** created at (ms) */
  t: number;
}

export type Tab = 'places' | 'wildlife' | 'mine';

export interface State {
  on: string[] | null;
  found: string[];
  hideFound: boolean;
  basemap: BasemapId;
  open: Record<string, boolean>;
  view: 'pins' | 'hex';
  species: string | null;
  tab: Tab;
  pins: Pin[];
  showPins: boolean;
}

const KEY = 'leonida-guide';
const defaults = (): State => ({
  on: null, found: [], hideFound: false, basemap: 'day', open: {}, view: 'pins', species: null, tab: 'places', pins: [], showPins: true
});

function read(): State {
  try {
    // carry over progress saved under the earlier names
    const v2 = JSON.parse(localStorage.getItem('leonida-atlas-v2') ?? 'null');
    const old = JSON.parse(localStorage.getItem('leonida-atlas-v1') ?? 'null');
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? v2;
    const base: State = { ...defaults(), ...(s ?? {}) };
    if (!s && old) Object.assign(base, { on: old.on ?? null, found: old.found ?? [], hideFound: !!old.hideFound, basemap: old.style ?? 'day', open: old.open ?? {} });
    if (!Array.isArray(base.pins)) base.pins = [];
    if (!['places', 'wildlife', 'mine'].includes(base.tab)) base.tab = 'places';
    return base;
  } catch { return defaults(); }
}

export const state: State = read();
export const found = new Set(state.found);

function flush() {
  clearTimeout(t);
  try { state.found = [...found]; localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode / full */ }
}
let t = 0;
export function save() {
  clearTimeout(t);
  t = window.setTimeout(flush, 150);
}
// never lose the last change when the tab closes
addEventListener('pagehide', flush);
addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());

/** Number of collected items per category key, without loading any marker file. */
export function foundByCat(): Map<string, number> {
  const m = new Map<string, number>();
  for (const u of found) {
    const k = u.slice(u.lastIndexOf('@') + 1);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---------------------------------------------------------------- backup

export function exportData(): string {
  flush();
  return JSON.stringify({ app: 'leonida-guide', v: 1, exportedAt: new Date().toISOString(), found: [...found], pins: state.pins, on: state.on }, null, 1);
}

/** Merge a backup into the current progress. Returns what was added. */
export function importData(text: string): { found: number; pins: number } {
  const d = JSON.parse(text);
  if (!d || typeof d !== 'object') throw new Error('Not a backup file');
  let nf = 0, np = 0;
  for (const u of Array.isArray(d.found) ? d.found : []) if (typeof u === 'string' && !found.has(u)) { found.add(u); nf++; }
  const have = new Set(state.pins.map(p => p.id));
  for (const p of Array.isArray(d.pins) ? d.pins : []) {
    if (!p || typeof p.x !== 'number' || typeof p.y !== 'number' || have.has(p.id)) continue;
    state.pins.push({ id: String(p.id ?? newId()), x: p.x, y: p.y, name: String(p.name ?? 'Marker'), note: String(p.note ?? ''), color: String(p.color ?? PIN_COLORS[0]), t: Number(p.t) || Date.now() });
    np++;
  }
  flush();
  return { found: nf, pins: np };
}

export const PIN_COLORS = ['#ff3d7f', '#ff9b45', '#ffd23f', '#2ee6a6', '#38bdf8', '#8b5cf6'];
