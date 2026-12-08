// One small, quiet ad slot at the foot of the panel.
// - Nothing is loaded unless VITE_ADSENSE_CLIENT and VITE_ADSENSE_SLOT are set at build time.
// - The ad script loads only after the map is up and the browser is idle, so it never slows the first paint.
// - The slot has a fixed height (no layout jumps), is clearly labelled, can be hidden for the session,
//   and disappears by itself when there is no ad to show. It is never shown over the map.

import { ADS } from './config';

const HIDE_KEY = 'leonida-guide-ad-hidden';

export function initAds(slot: HTMLElement) {
  let hidden = false;
  try { hidden = sessionStorage.getItem(HIDE_KEY) === '1'; } catch { /* ignore */ }
  if (hidden) return;

  if (!ADS.client || !ADS.slot) {
    // In development, show where the slot sits so the layout can be checked.
    if (import.meta.env.DEV) { slot.hidden = false; slot.querySelector('.ad-body')!.innerHTML = '<div class="ad-ph">Ad slot · set VITE_ADSENSE_CLIENT / VITE_ADSENSE_SLOT</div>'; }
    return;
  }

  slot.querySelector<HTMLButtonElement>('.ad-x')!.onclick = () => {
    slot.hidden = true;
    try { sessionStorage.setItem(HIDE_KEY, '1'); } catch { /* ignore */ }
  };

  const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 6000 }) : setTimeout(fn, 2500));
  setTimeout(() => idle(() => {
    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.style.cssText = 'display:block;width:100%;height:100px';
    ins.dataset.adClient = ADS.client;
    ins.dataset.adSlot = ADS.slot;
    slot.querySelector('.ad-body')!.append(ins);
    slot.hidden = false;

    const s = document.createElement('script');
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ADS.client)}`;
    s.onerror = () => (slot.hidden = true); // blocked: leave no empty box behind
    document.head.append(s);
    try { ((window as any).adsbygoogle = (window as any).adsbygoogle || []).push({}); } catch { slot.hidden = true; }

    // no fill: collapse the slot
    new MutationObserver(() => { if (ins.dataset.adStatus === 'unfilled') slot.hidden = true; })
      .observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
  }), 3000);
}
