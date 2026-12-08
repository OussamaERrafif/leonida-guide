import './style.css';
import { Popup, type LngLat } from 'maplibre-gl';
import { initAds } from './ads';
import type { BasemapId } from './config';
import { dataMode, loadCatalog, loadSearch, loadSpecies } from './data/source';
import type { Catalog, Category, SearchIndex } from './data/types';
import { fromLngLat, toLngLat } from './geo';
import { addDistricts, createMap, setBasemap } from './map/basemap';
import { HexLayer } from './map/hex';
import { Markers, type Entry } from './map/markers';
import { PIN_LAYER, UserPins } from './map/pins';
import { PIN_COLORS, exportData, found, foundByCat, importData, newId, save, state, type Pin, type Tab } from './store';
import * as H from './ui/html';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const $$ = <T extends HTMLElement = HTMLElement>(s: string) => [...document.querySelectorAll(s)] as T[];
const isPhone = () => innerWidth <= 640;
const DEFAULT_GROUPS = new Set(['missions', 'locations', 'points_of_interest', 'food_drink', 'activities', 'vehicles']);
const VEHICLE_SECTION = 'Vehicle spawns';
const TABS: Tab[] = ['places', 'wildlife', 'mine'];

// ---------------------------------------------------------------- the map paints before any data arrives
const map = createMap($('#map'), state.basemap);
const mapReady = new Promise<void>(r => map.once('load', () => r()));

let catalog: Catalog | null = null;
let catsById = new Map<string, Category>();
let markers: Markers | null = null;
let pins: UserPins | null = null;
let wild: HexLayer, dens: HexLayer;
let enabled = new Set<string>();
let search: SearchIndex | null = null;
let searchLC: string[] = [];
let tree: H.WildSection[] = [];
let foundCount = new Map<string, number>();
let popup: Popup | null = null;
let is3d = false;
let placing = false;

// ---------------------------------------------------------------- panel, tabs, search box
let toastT = 0;
function toast(msg: string | null, ms = 2600) {
  const el = $('#toast');
  clearTimeout(toastT);
  if (!msg) { el.classList.remove('show'); toastT = window.setTimeout(() => (el.hidden = true), 200); return; }
  el.textContent = msg;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('show'));
  if (ms) toastT = window.setTimeout(() => toast(null), ms);
}

const side = $('#side');
/** Desktop: show or hide the panel. Phone: expand the bottom sheet or leave just its top showing. */
function setSide(open: boolean) {
  side.classList.toggle('closed', !open);
  $('#openSide').hidden = open || isPhone();
  $('#handle').setAttribute('aria-label', open ? 'Collapse panel' : 'Expand panel');
}
$('#closeSide').onclick = () => setSide(false);
$('#openSide').onclick = () => setSide(true);
$('#handle').onclick = () => setSide(side.classList.contains('closed'));
setSide(!isPhone());

const q = $<HTMLInputElement>('#q');
const PLACEHOLDER: Record<Tab, string> = { places: 'Search places and items', wildlife: 'Search animals', mine: 'Search collectibles and markers' };
function setTab(tab: Tab) {
  state.tab = tab; save();
  for (const b of $$('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('.tabs').dataset.i = String(TABS.indexOf(tab));
  $('#pPlaces').hidden = tab !== 'places';
  $('#pWild').hidden = tab !== 'wildlife';
  $('#pMine').hidden = tab !== 'mine';
  q.placeholder = PLACEHOLDER[tab];
  renderActive();
}
for (const b of $$('.tabs button')) b.onclick = () => setTab(b.dataset.tab as Tab);
const renderActive = () => (state.tab === 'places' ? renderPlaces() : state.tab === 'wildlife' ? renderSpecies() : renderMine());

let qT = 0;
q.addEventListener('input', () => {
  $('#qClear').hidden = !q.value;
  clearTimeout(qT);
  qT = window.setTimeout(renderActive, 70); // a keystroke never waits on a full list render
});
q.addEventListener('focus', () => isPhone() && setSide(true));
const clearSearch = () => { q.value = ''; $('#qClear').hidden = true; renderActive(); };
$('#qClear').onclick = () => { clearSearch(); q.focus(); };

function syncSeg(sel: string, attr: string, value: string) {
  for (const b of $$(`${sel} [data-${attr}]`)) {
    b.classList.toggle('on', b.dataset[attr] === value);
    b.setAttribute('aria-pressed', String(b.dataset[attr] === value));
  }
}

// ---------------------------------------------------------------- places list
const checkOf = (cats: Category[]): H.Check => {
  const n = cats.filter(c => enabled.has(c.id)).length;
  return n === 0 ? 'off' : n === cats.length ? 'on' : 'some';
};
const collectedIn = (c: Category) => (c.collectible ? Math.min(c.count, foundCount.get(c.key) ?? 0) : null);
const row = (c: Category) => H.catRow(c, enabled.has(c.id), collectedIn(c));
const refreshFound = () => { foundCount = foundByCat(); };

/** Keep scroll position when a list is rebuilt. */
function paint(el: HTMLElement, html: string) {
  const top = el.scrollTop;
  el.innerHTML = html;
  el.scrollTop = top;
}

function renderPlaces() {
  const list = $('#list');
  if (!catalog) { list.innerHTML = H.skeleton(); return; }
  const term = q.value.trim().toLowerCase();

  if (term) {
    const cm = catalog.categories.filter(c => c.name.toLowerCase().includes(term)).slice(0, 30);
    const hits: string[] = [];
    if (search) {
      for (let i = 0; i < search.length && hits.length < 50; i++) {
        if (!searchLC[i].includes(term)) continue;
        const [u, name, catId] = search[i];
        const c = catsById.get(catId);
        if (c) hits.push(H.resultRow(u, name, c));
      }
    } else void ensureSearch().then(renderPlaces);
    list.innerHTML =
      (hits.length ? H.section('Places') + hits.join('') : '') +
      (cm.length ? H.section('Categories') + cm.map(row).join('') : '') +
      (!cm.length && !hits.length ? (search ? `<div class="empty">Nothing matches “${H.esc(q.value.trim())}”.</div>` : H.skeleton(3)) : '');
    list.scrollTop = 0;
    return;
  }

  const byGroup = new Map<string, Category[]>();
  for (const c of catalog.categories) (byGroup.get(c.group) ?? byGroup.set(c.group, []).get(c.group)!).push(c);
  let html = enabled.size ? '' : '<div class="notice">The map is empty. Tick a category below to show it.</div>';
  let sec = '';
  const vehGroups = catalog.groups.filter(g => g.section === VEHICLE_SECTION && byGroup.has(g.key));
  for (const g of catalog.groups) {
    const cats = byGroup.get(g.key);
    if (!cats?.length) continue;
    if (g.section !== sec) {
      sec = g.section;
      html += sec === VEHICLE_SECTION ? H.foldSection(sec, `${vehGroups.length} types`, !!state.open.__veh) : H.section(sec);
    }
    if (sec === VEHICLE_SECTION && !state.open.__veh) continue;
    html += cats.length === 1
      ? `<div class="grp">${row(cats[0])}</div>`
      : H.groupBlock(g, cats, !!state.open[g.key], checkOf(cats), () => cats.map(row).join(''));
  }
  paint(list, html);
}

/** Update tick boxes in place after a toggle: no list rebuild, no icon flicker. */
function patchPlaces() {
  const list = $('#list');
  if (!catalog || q.value.trim() || !!list.querySelector('.notice') === !!enabled.size) { renderPlaces(); return; }
  for (const b of list.querySelectorAll<HTMLElement>('.cat')) {
    const on = enabled.has(b.dataset.c!);
    b.setAttribute('aria-pressed', String(on));
    b.querySelector('.ic')!.classList.toggle('on', on);
    b.querySelector('.ck')!.className = `ck ${on ? 'on' : 'off'}`;
  }
  for (const g of list.querySelectorAll<HTMLElement>('.grp[data-g]')) {
    const cats = catalog.categories.filter(c => c.group === g.dataset.g);
    const s = checkOf(cats);
    const b = g.querySelector<HTMLElement>('[data-act=group]');
    if (!b) continue;
    b.setAttribute('aria-pressed', String(s === 'on'));
    b.querySelector('.ic')!.classList.toggle('on', s !== 'off');
    b.querySelector('.ck')!.className = `ck ${s}`;
  }
}

$('#list').addEventListener('click', e => {
  const t = e.target as HTMLElement;
  const res = t.closest<HTMLElement>('.res');
  if (res) { void openMarker(res.dataset.u!, true); return; }
  const cat = t.closest<HTMLElement>('.cat');
  if (cat) {
    const id = cat.dataset.c!;
    enabled.has(id) ? enabled.delete(id) : enabled.add(id);
    patchPlaces(); void apply();
    return;
  }
  const act = t.closest<HTMLElement>('[data-act]');
  if (!act || !catalog) return;
  if (act.dataset.act === 'fold') { state.open.__veh = !state.open.__veh; save(); renderPlaces(); return; }
  const key = act.closest<HTMLElement>('.grp')?.dataset.g;
  if (!key) return;
  if (act.dataset.act === 'expand') { state.open[key] = !state.open[key]; save(); renderPlaces(); return; }
  const cats = catalog.categories.filter(c => c.group === key);
  const allOn = cats.every(c => enabled.has(c.id));
  for (const c of cats) allOn ? enabled.delete(c.id) : enabled.add(c.id);
  patchPlaces(); void apply();
});

$('#allOff').onclick = () => { enabled.clear(); renderPlaces(); void apply(); };
const hide = $<HTMLInputElement>('#hideFound');
hide.checked = state.hideFound;
hide.onchange = () => { state.hideFound = hide.checked; void apply(); };
for (const b of $$('[data-view]')) b.onclick = () => { state.view = b.dataset.view as typeof state.view; syncSeg('#pPlaces', 'view', state.view); void apply(); };

async function ensureSearch() {
  if (search) return;
  try { search = await loadSearch(); } catch { search = []; }
  searchLC = search.map(s => s[1].toLowerCase());
}

// ---------------------------------------------------------------- applying the selection to the map
let applySeq = 0;
async function apply() {
  state.on = [...enabled]; save();
  if (!markers) return;
  const seq = ++applySeq;
  const bar = $('#nShown');
  if ([...enabled].some(id => !markers!.isLoaded(id))) bar.textContent = 'Loading places…';
  try { await markers.ensure(enabled); } catch { toast('Some places could not be loaded. Check your connection.'); }
  if (seq !== applySeq) return; // a newer change took over
  markers.setFound(found);
  const hidden = state.hideFound ? found : null;
  markers.setFilter(enabled, hidden, state.view === 'pins' && !is3d); // 3D columns would bury the pins
  dens.set(state.view === 'hex' ? markers.points(enabled, hidden ?? undefined) : null);
  let n = 0;
  for (const id of enabled) {
    const c = catsById.get(id);
    if (c) n += hidden ? c.count - (collectedIn(c) ?? 0) : c.count;
  }
  bar.innerHTML = n ? `<span><b>${H.fmt(n)}</b> places on the map</span>` : 'Nothing on the map';
  $<HTMLButtonElement>('#allOff').disabled = !enabled.size;
}

/** Collect / uncollect one item, from a place card or the checklist. */
function toggleFound(u: string) {
  found.has(u) ? found.delete(u) : found.add(u);
  save();
  refreshFound();
  markers?.setFound(found, [u]);
  if (state.hideFound || state.view === 'hex') void apply();
  if (state.tab === 'places') renderPlaces();
  if (state.tab === 'mine') renderMine();
}

// ---------------------------------------------------------------- wildlife
function renderSpecies() {
  if (!catalog) { $('#slist').innerHTML = H.skeleton(); return; }
  paint($('#slist'), H.speciesList(tree, state.species, q.value, state.open));
}
$('#slist').addEventListener('click', e => {
  const t = e.target as HTMLElement;
  const act = t.closest<HTMLElement>('[data-act]');
  if (act?.dataset.act === 'wfold') {
    const k = `w:${act.dataset.k}`;
    state.open[k] = state.open[k] === false; save(); renderSpecies(); return;
  }
  if (act?.dataset.act === 'wexp') {
    const k = act.closest<HTMLElement>('.grp')!.dataset.g!;
    state.open[k] = !state.open[k]; save(); renderSpecies(); return;
  }
  const b = t.closest<HTMLElement>('.sp');
  if (b) void selectSpecies(b.dataset.s === state.species ? null : b.dataset.s!);
});

const kindById = (id: string) => tree.flatMap(s => s.kinds).find(k => k.id === id);
const speciesName = (key: string | null) =>
  !key ? 'Wildlife' : key.startsWith('g:') ? `All ${kindById(key)?.label.toLowerCase() ?? 'animals'}` : catalog?.species.find(x => x.key === key)?.name ?? 'Wildlife';

let speciesSeq = 0;
async function selectSpecies(key: string | null) {
  state.species = key; save();
  renderSpecies();
  const seq = ++speciesSeq;
  if (!key) { wild.set(null); toast(null); return; }
  toast('Loading spawn points…', 0);
  try {
    let flat: number[];
    if (key.startsWith('g:')) {
      const kind = kindById(key);
      if (!kind) throw new Error('unknown group');
      const parts = await Promise.all(kind.items.map(s => loadSpecies(s.key).then(f => { s.count = f.length / 2; return f; }).catch(() => [] as number[])));
      flat = parts.flat();
    } else {
      flat = await loadSpecies(key);
      const sp = catalog?.species.find(s => s.key === key);
      if (sp) sp.count = flat.length / 2;
    }
    if (seq !== speciesSeq) return;
    wild.set(flat);
    toast(flat.length ? null : 'No spawn data for this animal yet.');
    renderSpecies();
    if (isPhone() && flat.length) setSide(false);
  } catch {
    if (seq === speciesSeq) { toast('No spawn data for this animal yet.'); wild.set(null); }
  }
}

// ---------------------------------------------------------------- "My map": progress, checklist, own markers
let resetArmed = false;
function renderMine() {
  const list = $('#mlist');
  if (!catalog) { list.innerHTML = H.skeleton(); return; }
  const term = q.value.trim().toLowerCase();
  const coll = catalog.categories.filter(c => c.collectible);
  let done = 0, total = 0, complete = 0;
  for (const c of coll) { const d = collectedIn(c) ?? 0; done += d; total += c.count; if (d >= c.count) complete++; }

  let html = term ? '' : H.progressCard(done, total, coll.length, complete);

  // own markers
  const myPins = state.pins.filter(p => !term || p.name.toLowerCase().includes(term) || p.note.toLowerCase().includes(term));
  html += H.section(`My markers · ${state.pins.length}`,
    `<label class="switch mini" title="Show on map"><input type="checkbox" data-act="showpins"${state.showPins ? ' checked' : ''}><span class="track"></span></label>`);
  html += myPins.length
    ? [...myPins].sort((a, b) => b.t - a.t).map(H.pinRow).join('')
    : term ? '' : '<div class="empty sm">Drop your own markers: press <b>Marker</b> on the map, or right-click anywhere.</div>';
  if (!term) html += `<button class="row add" data-act="addpin"><span class="plus">+</span><span class="nm"><b>Add a marker</b></span></button>`;

  // checklist, grouped like the places list
  const groups = new Map(catalog.groups.map(g => [g.key, g]));
  const byGroup = new Map<string, Category[]>();
  for (const c of coll) if (!term || c.name.toLowerCase().includes(term)) (byGroup.get(c.group) ?? byGroup.set(c.group, []).get(c.group)!).push(c);
  const loadNow: string[] = [];
  for (const g of catalog.groups) {
    const cats = byGroup.get(g.key);
    if (!cats) continue;
    const gd = cats.reduce((a, c) => a + (collectedIn(c) ?? 0), 0), gt = cats.reduce((a, c) => a + c.count, 0);
    html += H.section(groups.get(g.key)?.name ?? g.key, ` <small>· ${H.fmt(gd)}/${H.fmt(gt)}</small>`);
    for (const c of cats) {
      const open = !!state.open[`cc:${c.id}`];
      let items: string | null = null;
      if (open) {
        const entries = markers?.byCat.get(c.id);
        if (entries) items = H.checkItems(entries, found);
        else loadNow.push(c.id);
      }
      html += H.checkCatRow(c, collectedIn(c) ?? 0, open, items);
    }
  }
  if (term && !myPins.length && !byGroup.size) html += `<div class="empty">Nothing matches “${H.esc(q.value.trim())}”.</div>`;

  if (!term) html += `${H.section('Backup')}
    <p class="small">Progress and markers are saved in this browser. Export a file to move them to another device.</p>
    <div class="acts-row"><button class="btn" data-act="export">Export</button><button class="btn" data-act="import">Import</button>
    <button class="btn danger" data-act="reset">${resetArmed ? 'Tap again to reset' : 'Reset progress'}</button></div>`;
  paint(list, html);
  if (loadNow.length && markers) void markers.ensure(loadNow).then(() => state.tab === 'mine' && renderMine()).catch(() => toast('Could not load that list.'));
}

$('#mlist').addEventListener('click', e => {
  const t = e.target as HTMLElement;
  const pin = t.closest<HTMLElement>('.pin');
  if (pin) { openPin(pin.dataset.p!, true); return; }
  const act = t.closest<HTMLElement>('[data-act]');
  if (!act) return;
  const a = act.dataset.act;
  if (a !== 'reset') resetArmed = false;
  if (a === 'addpin') { setPlacing(true); return; }
  if (a === 'ccexp') {
    const id = act.closest<HTMLElement>('.grp')!.dataset.cc!;
    state.open[`cc:${id}`] = !state.open[`cc:${id}`]; save(); renderMine(); return;
  }
  const u = act.closest<HTMLElement>('.ci')?.dataset.u;
  if (a === 'tick' && u) { toggleFound(u); return; }
  if (a === 'goto' && u) { void openMarker(u, true); return; }
  if (a === 'export') {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `leonida-guide-${new Date().toISOString().slice(0, 10)}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return;
  }
  if (a === 'import') { $<HTMLInputElement>('#importFile').click(); return; }
  if (a === 'reset') {
    if (!resetArmed) { resetArmed = true; renderMine(); setTimeout(() => { if (resetArmed) { resetArmed = false; state.tab === 'mine' && renderMine(); } }, 4000); return; }
    resetArmed = false;
    const was = [...found];
    found.clear(); save(); refreshFound();
    markers?.setFound(found, was);
    void apply(); renderMine();
    toast('Progress reset. Your markers were kept.');
  }
});
$('#mlist').addEventListener('change', e => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.act === 'showpins') { state.showPins = t.checked; save(); pins?.set(state.pins, state.showPins); }
});
$<HTMLInputElement>('#importFile').onchange = async e => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const r = importData(await file.text());
    refreshFound(); markers?.setFound(found);
    pins?.set(state.pins, state.showPins);
    void apply(); renderMine();
    toast(`Imported ${H.fmt(r.found)} collected items and ${H.fmt(r.pins)} markers.`);
  } catch { toast('That file is not a Leonida Guide backup.'); }
};

// ---------------------------------------------------------------- own markers on the map
function setPlacing(on: boolean) {
  placing = on;
  $('#btnPin').setAttribute('aria-pressed', String(on));
  map.getCanvas().style.cursor = on ? 'crosshair' : '';
  document.body.classList.toggle('placing', on);
  if (on) {
    closePopup();
    if (isPhone()) setSide(false);
    toast(isPhone() ? 'Tap the map to drop your marker' : 'Click the map to drop your marker · Esc to cancel', 0);
  } else toast(null);
}
$('#btnPin').onclick = () => setPlacing(!placing);

function addPinAt(ll: LngLat) {
  const [x, y] = fromLngLat(ll.lng, ll.lat);
  const p: Pin = { id: newId(), x: Math.round(x), y: Math.round(y), name: `Marker ${state.pins.length + 1}`, note: '', color: PIN_COLORS[state.pins.length % PIN_COLORS.length], t: Date.now() };
  state.pins.push(p); save();
  if (!state.showPins) state.showPins = true;
  pins?.set(state.pins, state.showPins);
  setPlacing(false);
  openPin(p.id, false, true);
  if (state.tab === 'mine') renderMine();
}

function openPin(id: string, fly: boolean, focus = false) {
  const p = state.pins.find(x => x.id === id);
  if (!p) return;
  closePopup();
  if (isPhone()) setSide(false);
  if (!state.showPins) { state.showPins = true; save(); pins?.set(state.pins, true); }
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = H.pinCard(p);
  const name = el.querySelector<HTMLInputElement>('.in-name')!;
  const note = el.querySelector<HTMLTextAreaElement>('.in-note')!;
  let listT = 0;
  const changed = () => { save(); clearTimeout(listT); listT = window.setTimeout(() => state.tab === 'mine' && renderMine(), 250); };
  name.oninput = () => { p.name = name.value.trim() || 'Marker'; changed(); };
  note.oninput = () => { p.note = note.value; changed(); };
  name.onkeydown = ev => { if (ev.key === 'Enter') closePopup(); };
  el.querySelector<HTMLElement>('.x')!.onclick = closePopup;
  for (const sw of el.querySelectorAll<HTMLButtonElement>('.sw')) sw.onclick = () => {
    p.color = sw.dataset.c!;
    for (const o of el.querySelectorAll('.sw')) { o.classList.toggle('on', o === sw); o.setAttribute('aria-pressed', String(o === sw)); }
    el.querySelector<HTMLElement>('.kc .dot')!.style.setProperty('--c', p.color);
    pins?.set(state.pins, state.showPins); changed();
  };
  const del = el.querySelector<HTMLButtonElement>('[data-act=del]')!;
  del.onclick = () => {
    if (!del.classList.contains('armed')) { del.classList.add('armed'); del.textContent = 'Really delete?'; return; }
    state.pins = state.pins.filter(x => x.id !== id); save();
    pins?.set(state.pins, state.showPins);
    closePopup();
    if (state.tab === 'mine') renderMine();
    toast('Marker deleted');
  };
  el.querySelector<HTMLElement>('[data-act=done]')!.onclick = closePopup;
  const ll = toLngLat(p.x, p.y);
  popup = new Popup({ closeButton: false, offset: [0, -34], maxWidth: 'none', anchor: 'bottom', focusAfterOpen: false }).setLngLat(ll).setDOMContent(el).addTo(map);
  if (fly) map.flyTo({ center: ll, zoom: Math.max(map.getZoom(), 13), offset: [isPhone() ? 0 : 180, 160], duration: 800 });
  if (focus) requestAnimationFrame(() => { name.focus(); name.select(); });
}

// ---------------------------------------------------------------- legend, 3D, hexagon hover
function renderLegend() {
  const lg = $('#legend');
  const layer = wild?.active ? wild : dens?.active ? dens : null;
  const s = layer?.stats ?? null;
  $('#btn3d').hidden = !layer;
  markers?.dim(!!wild?.active);
  if (!layer && is3d) toggle3d();
  if (!layer || !s) { lg.hidden = true; return; }
  lg.hidden = false;
  lg.classList.toggle('teal', layer === dens);
  const isWild = layer === wild;
  $('#lgName').textContent = isWild ? speciesName(state.species) : 'Where places are';
  $('#lgMax').textContent = `Many · up to ${H.fmt(s.max)} per hexagon`;
  $('#lgSub').textContent = isWild ? `${H.fmt(s.total)} spawn points` : `${H.fmt(s.total)} places in the selected categories`;
}
$('#lgClose').onclick = () => {
  if (wild.active) void selectSpecies(null);
  else { state.view = 'pins'; syncSeg('#pPlaces', 'view', 'pins'); void apply(); }
};

function toggle3d() {
  is3d = !is3d;
  $('#btn3d').setAttribute('aria-pressed', String(is3d));
  wild.set3D(is3d); dens.set3D(is3d);
  document.body.classList.toggle('is3d', is3d);
  if (is3d) map.dragRotate.enable(); else map.dragRotate.disable();
  map.easeTo({ pitch: is3d ? 55 : 0, bearing: is3d ? -12 : 0, duration: 800 });
  void apply();
}
$('#btn3d').onclick = toggle3d;

const tip = $('#tip');
let tipRaf = 0;
const showTip = (text: string, ev: MouseEvent) => {
  cancelAnimationFrame(tipRaf);
  tipRaf = requestAnimationFrame(() => {
    tip.textContent = text;
    tip.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px) translate(-50%, calc(-100% - 16px))`;
    tip.hidden = false;
  });
};
const hideTip = () => { cancelAnimationFrame(tipRaf); tip.hidden = true; };
function hexHover(layerIds: string[], unit: string) {
  for (const id of layerIds) {
    map.on('mousemove', id, e => {
      const n = e.features?.[0]?.properties?.n;
      if (n != null && map.getCanvas().style.cursor === '') showTip(`${H.fmt(Number(n))} ${unit}`, e.originalEvent);
    });
    map.on('mouseleave', id, hideTip);
  }
}

// ---------------------------------------------------------------- basemap
for (const b of $$('[data-map]')) b.onclick = () => {
  const id = b.dataset.map as BasemapId;
  if (state.basemap === id) return;
  state.basemap = id; save();
  syncSeg('#mapTools', 'map', id);
  setBasemap(map, id);
};

// ---------------------------------------------------------------- place card
function closePopup() { popup?.remove(); popup = null; markers?.select(null); }

async function openMarker(u: string, fly: boolean) {
  if (!markers || !catalog) return;
  let e: Entry | undefined = markers.index.get(u);
  if (!e) {
    const key = u.slice(u.lastIndexOf('@') + 1);
    const c = catalog.categories.find(x => x.key === key);
    if (!c) return;
    await markers.ensure([c.id]);
    e = markers.index.get(u);
    if (!e) return;
  }
  closePopup();
  if (isPhone()) setSide(false);
  if (!enabled.has(e.cat.id)) { enabled.add(e.cat.id); patchPlaces(); void apply(); }
  const entry = e;
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = H.card(entry, found.has(u));
  el.querySelector<HTMLElement>('.x')!.onclick = closePopup;
  for (const b of el.querySelectorAll<HTMLButtonElement>('[data-act]')) b.onclick = async () => {
    if (b.dataset.act === 'found') {
      toggleFound(u);
      const f = found.has(u);
      b.className = `btn ${f ? 'done' : 'pri'}`;
      b.textContent = f ? '✓ Collected' : 'Mark as collected';
    } else {
      const url = `${location.href.split('#')[0]}#${encodeURIComponent(u)}`;
      try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; }
      catch { history.replaceState(null, '', `#${encodeURIComponent(u)}`); b.textContent = 'Link is in the address bar'; }
      setTimeout(() => (b.textContent = 'Copy link'), 1600);
    }
  };
  const ll = toLngLat(entry.m.ax ?? entry.m.x, entry.m.ay ?? entry.m.y);
  markers.select(entry);
  popup = new Popup({ closeButton: false, offset: 24, maxWidth: 'none', anchor: 'bottom' }).setLngLat(ll).setDOMContent(el).addTo(map);
  popup.on('close', () => markers?.select(null));
  if (fly) map.flyTo({ center: ll, zoom: Math.max(map.getZoom(), 14), offset: [isPhone() ? 0 : 180, 160], duration: 900 });
}

// ---------------------------------------------------------------- keyboard, coordinates
addEventListener('keydown', e => {
  const a = document.activeElement;
  const typing = a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement;
  if (e.key === '/' && !typing) { e.preventDefault(); setSide(true); q.focus(); }
  if (e.key === 'Escape') {
    if (placing) setPlacing(false);
    else if (a === q) { clearSearch(); q.blur(); }
    else closePopup();
  }
});
if (matchMedia('(pointer:fine)').matches) {
  $('#coords').hidden = false;
  const cx = $('#cx'), cy = $('#cy');
  let raf = 0;
  map.on('mousemove', e => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const [x, y] = fromLngLat(e.lngLat.lng, e.lngLat.lat);
      cx.textContent = x.toFixed(0);
      cy.textContent = y.toFixed(0);
    });
  });
}

// ---------------------------------------------------------------- start
syncSeg('#pPlaces', 'view', state.view);
syncSeg('#mapTools', 'map', state.basemap);
setTab(state.tab);

const catalogP = loadCatalog((d, n) => { $('#nShown').textContent = `Loading places… ${Math.round((d / n) * 100)}%`; });

await mapReady;
wild = new HexLayer(map, 'wild', ['#2b1846', '#6b2475', '#b8327a', '#f2545b', '#ff9b45', '#ffe36e']);
dens = new HexLayer(map, 'dens', ['#10323a', '#136b6b', '#1fa89a', '#2ee6c9', '#b8fff0']);
wild.onChange = dens.onChange = renderLegend;
hexHover(['wild-fill', 'wild-3d'], 'spawn points');
hexHover(['dens-fill', 'dens-3d'], 'places');

try {
  catalog = await catalogP;
} catch (err) {
  $('#nShown').textContent = 'Could not load the map data.';
  toast('Could not reach the data. Check your connection and reload.', 0);
  throw err;
}
catsById = new Map(catalog.categories.map(c => [c.id, c]));
tree = H.speciesTree(catalog.species);
refreshFound();
markers = new Markers(map, catalog.categories);
pins = new UserPins(map);
pins.set(state.pins, state.showPins);
addDistricts(map, catalog.districts);
if (dataMode() === 'live') console.info('[guide] No synced data found, reading the source live. Run `npm run sync` for faster loads.');

enabled = new Set(state.on ? state.on.filter(id => catsById.has(id)) : catalog.categories.filter(c => DEFAULT_GROUPS.has(c.group)).map(c => c.id));

// one click handler: placing a marker wins, then own markers, then places
map.on('click', e => {
  if (placing) { addPinAt(e.lngLat); return; }
  const layers = [PIN_LAYER, 'mk'].filter(l => map.getLayer(l));
  const f = map.queryRenderedFeatures(e.point, { layers })[0];
  if (!f) return;
  if (f.layer.id === PIN_LAYER) openPin(String(f.properties.id), false);
  else if (f.properties.u) void openMarker(String(f.properties.u), false);
});
map.on('contextmenu', e => { e.preventDefault(); addPinAt(e.lngLat); });
for (const layer of ['mk', PIN_LAYER]) {
  map.on('mousemove', layer, e => {
    if (placing) return;
    map.getCanvas().style.cursor = 'pointer';
    const p = e.features?.[0]?.properties;
    const text = layer === PIN_LAYER ? state.pins.find(x => x.id === String(p?.id))?.name : (en => en && (en.m.n ?? en.cat.mname))(markers!.index.get(String(p?.u)));
    if (text) showTip(text, e.originalEvent);
  });
  map.on('mouseleave', layer, () => { if (!placing) map.getCanvas().style.cursor = ''; hideTip(); });
}

renderActive();
await apply();
if (state.species) void selectSpecies(state.species);
initAds($('#ad'));
// warm the search index once things are quiet, so the first search is instant
if ('requestIdleCallback' in window) requestIdleCallback(() => void ensureSearch(), { timeout: 5000 }); else setTimeout(() => void ensureSearch(), 2000);

const fromHash = () => { const u = decodeURIComponent(location.hash.slice(1)); if (u.includes('@')) void openMarker(u, true); };
addEventListener('hashchange', fromHash);
fromHash();
