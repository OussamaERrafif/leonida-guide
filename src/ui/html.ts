// Small HTML builders. Every value from data passes through esc().

import { iconUrl, mediaUrl } from '../config';
import { SPECIES_GROUPS } from '../data/build';
import type { Category, Group, Species } from '../data/types';
import { PIN_COLORS, type Pin } from '../store';
import type { Entry } from '../map/markers';

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const fmt = (n: number) => n.toLocaleString('en-US');

const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

export type Check = 'on' | 'some' | 'off';

/** Game blip on a dark round badge (the blips are white). */
export const icon = (id: string, on = true) =>
  `<span class="ic${on ? ' on' : ''}"><img src="${esc(iconUrl(id))}" alt="" loading="lazy" onerror="this.remove()"></span>`;
const check = (s: Check) => `<span class="ck ${s}" aria-hidden="true"></span>`;
const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

export function catRow(c: Category, on: boolean, collected: number | null) {
  const prog = collected == null ? '' : `<span class="prog"><i style="width:${((collected / c.count) * 100).toFixed(1)}%"></i></span>`;
  const count = collected == null ? fmt(c.count) : `${fmt(collected)} of ${fmt(c.count)}`;
  return `<button class="row cat" data-c="${esc(c.id)}" aria-pressed="${on}" title="${esc(c.desc ?? c.name)}">
    ${icon(c.icon, on)}<span class="nm"><b>${esc(c.name)}</b>${prog}</span><span class="ct">${count}</span>${check(on ? 'on' : 'off')}</button>`;
}

/** A group of several categories: one row that toggles them all, plus a button to list them. */
export function groupBlock(g: Group, cats: Category[], open: boolean, state: Check, rows: () => string) {
  const total = cats.reduce((a, c) => a + c.count, 0);
  const icons = new Map<string, number>();
  for (const c of cats) icons.set(c.icon, (icons.get(c.icon) ?? 0) + 1);
  const main = [...icons].sort((a, b) => b[1] - a[1])[0][0];
  return `<div class="grp${open ? ' open' : ''}" data-g="${esc(g.key)}">
    <div class="grp-row">
      <button class="row" data-act="group" aria-pressed="${state === 'on'}">
        ${icon(main, state !== 'off')}<span class="nm"><b>${esc(g.name)}</b><small>${plural(cats.length, 'type')}</small></span>
        <span class="ct">${fmt(total)}</span>${check(state)}</button>
      <button class="exp" data-act="expand" aria-expanded="${open}" aria-label="${open ? 'Hide' : 'Show'} types in ${esc(g.name)}">${CHEVRON}</button>
    </div>
    <div class="sub">${open ? rows() : ''}</div></div>`;
}

export const section = (title: string, extra = '') => `<div class="sec">${esc(title)}${extra}</div>`;
export const foldSection = (title: string, note: string, open: boolean) =>
  `<button class="sec" data-act="fold" aria-expanded="${open}">${esc(title)} <small>· ${esc(note)}</small>${CHEVRON}</button>`;
export const skeleton = (n = 8) => Array.from({ length: n }, () => '<div class="skel"></div>').join('');

export function resultRow(u: string, name: string, cat: Category) {
  return `<button class="row res" data-u="${esc(u)}">${icon(cat.icon)}<span class="nm"><b>${esc(name)}</b><small>${esc(cat.name)}</small></span></button>`;
}

export function card(e: Entry, collected: boolean) {
  const { m, cat } = e;
  const name = m.n ?? cat.mname;
  const desc = m.d ?? cat.mdesc;
  return `${m.shot ? `<img class="shot" src="${esc(mediaUrl(m.shot))}" alt="" onerror="this.remove()">` : ''}
    <button class="x" aria-label="Close">${X}</button>
    <div class="bd"><div class="kc">${icon(m.icon ?? cat.icon)}${esc(cat.name)}</div>
    <h2>${esc(name)}</h2>
    ${m.code ? `<div class="code">Code <b>${esc(m.code)}</b></div>` : ''}
    ${desc ? `<p>${esc(desc)}</p>` : ''}
    ${m.checks?.length ? `<ul>${m.checks.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="meta">X ${m.x.toFixed(0)} · Y ${m.y.toFixed(0)}${m.z != null ? ` · Z ${m.z.toFixed(0)}` : ''}</div>
    <div class="acts">${cat.collectible ? `<button class="btn ${collected ? 'done' : 'pri'}" data-act="found">${collected ? '✓ Collected' : 'Mark as collected'}</button>` : ''}
    <button class="btn" data-act="link">Copy link</button></div></div>`;
}

// ---------------------------------------------------------------- wildlife, grouped like places

export interface Kind { id: string; label: string; items: Species[] }
export interface WildSection { name: string; kinds: Kind[]; total: number }

const UNCOUNTABLE = new Set(['deer', 'sheep', 'bass', 'tuna', 'cattle', 'salt', 'sugarfish', 'catfish', 'dolphinfish', 'sailfish',
  'swordfish', 'lionfish', 'parrotfish', 'damselfish', 'jellyfish', 'hogfish', 'sunfish', 'spadefish', 'permit', 'cobia', 'snook', 'koi', 'carp']);
const IRREGULAR: Record<string, string> = { mouse: 'Mice', goose: 'Geese', polarbear: 'Polar bears', peafowl: 'Peafowl' };
function pluralWord(word: string) {
  if (IRREGULAR[word]) return IRREGULAR[word];
  const w = word.charAt(0).toUpperCase() + word.slice(1);
  if (UNCOUNTABLE.has(word)) return w;
  if (/(s|x|ch|sh)$/.test(word)) return `${w}es`;
  if (/[^aeiou]y$/.test(word)) return `${w.slice(0, -1)}ies`;
  return `${w}s`;
}
const kindOf = (key: string) => { const k = key.split('_')[0]; return k === 'snakes' ? 'snake' : k; };

/** Sections (Mammals, Birds…) → kinds (Sharks, Owls…) → species. Kinds with one species stay a plain row. */
export function speciesTree(species: Species[]): WildSection[] {
  return SPECIES_GROUPS.map(name => {
    const kinds = new Map<string, Species[]>();
    for (const s of species) if (s.group === name) (kinds.get(kindOf(s.key)) ?? kinds.set(kindOf(s.key), []).get(kindOf(s.key))!).push(s);
    const list = [...kinds].map(([k, items]) => ({ id: `g:${name}|${k}`, label: items.length > 1 ? pluralWord(k) : items[0].name, items }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return { name, kinds: list, total: list.reduce((a, k) => a + k.items.length, 0) };
  }).filter(s => s.total);
}

const hexCount = (n?: number) => (n ? fmt(n) : '');
const spRow = (s: Species, selected: string | null) => {
  const on = s.key === selected;
  return `<button class="row sp${on ? ' on' : ''}" data-s="${esc(s.key)}" aria-pressed="${on}">
    <span class="hx"></span><span class="nm"><b>${esc(s.name)}</b></span><span class="ct">${hexCount(s.count)}</span></button>`;
};

export function speciesList(tree: WildSection[], selected: string | null, q: string, open: Record<string, boolean>) {
  const ql = q.trim().toLowerCase();
  if (ql) {
    const html = tree.map(sec => {
      const items = sec.kinds.flatMap(k => k.items).filter(s => s.name.toLowerCase().includes(ql) || sec.name.toLowerCase().includes(ql) || kindOf(s.key).includes(ql));
      return items.length ? section(`${sec.name} · ${items.length}`) + items.sort((a, b) => a.name.localeCompare(b.name)).map(s => spRow(s, selected)).join('') : '';
    }).join('');
    return html || `<div class="empty">No animal matches “${esc(q)}”.</div>`;
  }
  return tree.map(sec => {
    const secOpen = open[`w:${sec.name}`] !== false;
    let html = `<button class="sec" data-act="wfold" data-k="${esc(sec.name)}" aria-expanded="${secOpen}">${esc(sec.name)} <small>· ${sec.total}</small>${CHEVRON}</button>`;
    if (!secOpen) return html;
    for (const k of sec.kinds) {
      if (k.items.length === 1) { html += spRow(k.items[0], selected); continue; }
      const on = selected === k.id;
      const inside = !on && k.items.some(s => s.key === selected);
      const isOpen = !!open[k.id] || inside;
      const total = k.items.reduce((a, s) => a + (s.count ?? 0), 0);
      html += `<div class="grp${isOpen ? ' open' : ''}" data-g="${esc(k.id)}">
        <div class="grp-row">
          <button class="row sp${on ? ' on' : ''}${inside ? ' some' : ''}" data-s="${esc(k.id)}" aria-pressed="${on}" title="Show every ${esc(k.label.toLowerCase())} at once">
            <span class="hx hx2"></span><span class="nm"><b>${esc(k.label)}</b><small>${plural(k.items.length, 'species', 'species')}</small></span><span class="ct">${hexCount(total)}</span></button>
          <button class="exp" data-act="wexp" aria-expanded="${isOpen}" aria-label="${isOpen ? 'Hide' : 'Show'} ${esc(k.label)}">${CHEVRON}</button>
        </div>
        <div class="sub">${isOpen ? k.items.map(s => spRow(s, selected)).join('') : ''}</div></div>`;
    }
    return html;
  }).join('');
}

// ---------------------------------------------------------------- "My map": progress, checklist, own markers

const bar = (done: number, total: number) =>
  `<span class="prog"><i style="width:${total ? ((done / total) * 100).toFixed(1) : 0}%"></i></span>`;

export function progressCard(done: number, total: number, cats: number, complete: number) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div class="stat">
    <div class="ring" style="--p:${pct}"><b>${pct}%</b></div>
    <div class="stat-t"><b>${fmt(done)} of ${fmt(total)} collected</b><small>${complete} of ${cats} sets complete</small>${bar(done, total)}</div>
  </div>`;
}

export function pinRow(p: Pin) {
  return `<button class="row pin" data-p="${esc(p.id)}">
    <span class="dot" style="--c:${esc(p.color)}"></span><span class="nm"><b>${esc(p.name)}</b>${p.note ? `<small>${esc(p.note)}</small>` : ''}</span>${CHEVRON}</button>`;
}

export function checkCatRow(c: Category, done: number, open: boolean, items: string | null) {
  const full = done >= c.count;
  return `<div class="grp${open ? ' open' : ''}" data-cc="${esc(c.id)}">
    <div class="grp-row">
      <button class="row" data-act="ccexp" aria-expanded="${open}">
        ${icon(c.icon, true)}<span class="nm"><b>${esc(c.name)}</b>${bar(done, c.count)}</span>
        <span class="ct${full ? ' full' : ''}">${full ? '✓ ' : ''}${fmt(done)}/${fmt(c.count)}</span></button>
      <button class="exp" data-act="ccexp" aria-expanded="${open}" aria-label="${open ? 'Hide' : 'Show'} items">${CHEVRON}</button>
    </div>
    <div class="sub">${open ? items ?? skeleton(2) : ''}</div></div>`;
}

export function checkItems(entries: Entry[], found: Set<string>) {
  return entries.map((e, i) => {
    const on = found.has(e.u);
    const name = e.m.n ?? `${e.cat.mname} #${i + 1}`;
    return `<div class="ci${on ? ' done' : ''}" data-u="${esc(e.u)}">
      <button class="cbx" data-act="tick" aria-pressed="${on}" aria-label="Collected"><span class="ck ${on ? 'on' : 'off'}"></span></button>
      <button class="ci-n" data-act="goto">${esc(name)}</button></div>`;
  }).join('');
}

export function pinCard(p: Pin) {
  return `<button class="x" aria-label="Close">${X}</button>
    <div class="bd">
      <div class="kc"><span class="dot" style="--c:${esc(p.color)}"></span>My marker</div>
      <input class="in-name" value="${esc(p.name)}" maxlength="60" aria-label="Name" placeholder="Name">
      <textarea class="in-note" rows="2" maxlength="400" aria-label="Note" placeholder="Add a note…">${esc(p.note)}</textarea>
      <div class="swatches" role="group" aria-label="Colour">${PIN_COLORS.map(c =>
        `<button class="sw${c === p.color ? ' on' : ''}" data-c="${c}" style="--c:${c}" aria-label="Colour ${c}" aria-pressed="${c === p.color}"></button>`).join('')}</div>
      <div class="meta">X ${p.x.toFixed(0)} · Y ${p.y.toFixed(0)}</div>
      <div class="acts"><button class="btn pri" data-act="done">Done</button><button class="btn danger" data-act="del">Delete</button></div>
    </div>`;
}
