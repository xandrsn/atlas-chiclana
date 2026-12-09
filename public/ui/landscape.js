// Forced landscape on phones. Held upright (rotation lock on, or an iPhone, where no web page may lock the orientation), the whole page is
// turned 90 degrees with CSS instead of waiting for the phone to turn. The rest of the game keeps thinking in landscape: innerWidth /
// innerHeight and the clientX / clientY of mouse, pointer and wheel events are swapped to the turned frame here, once, so the renderer,
// the stick, the menus and the maps need no change (offsetX / offsetY and hit testing already follow CSS transforms).
// Turned clockwise: the top of the game is the phone's right edge, so the phone is held with its top to the left.
// Size: a fixed inset:0 probe outside the body measures exactly the box position:fixed fills (iPhone Chrome's innerHeight does not always
// match it, which left a strip). Safe areas: --st/--sr/--sb/--sl are the insets of the game's own top/right/bottom/left.
import { touchUI } from '../input/keys.js';

let turned = () => false;
/** true while the page is drawn turned (the phone is upright) */
export const isTurned = () => turned();

export function forceLandscape() {
  if (!touchUI) return;
  const de = document.documentElement, css = document.createElement('style');
  css.textContent = `html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; background: #22223b;
  --st: env(safe-area-inset-top); --sr: env(safe-area-inset-right); --sb: env(safe-area-inset-bottom); --sl: env(safe-area-inset-left); }
html.v2-rot { --st: env(safe-area-inset-right); --sr: env(safe-area-inset-bottom); --sb: env(safe-area-inset-left); --sl: env(safe-area-inset-top); }
html.v2-rot, html.v2-rot body { overflow: hidden; }
html.v2-rot body { position: fixed; margin: 0; transform-origin: 0 0; transform: rotate(90deg) translateY(-100%); }
.v2-probe { position: fixed; inset: 0; visibility: hidden; pointer-events: none; }`;
  document.head.appendChild(css);
  if (new URLSearchParams(location.search).get('turn') === '0') return;

  const own = n => { const d = Object.getOwnPropertyDescriptor(window, n) || Object.getOwnPropertyDescriptor(Window.prototype, n); return d?.get ? () => d.get.call(window) : null; };
  const iw = own('innerWidth'), ih = own('innerHeight');
  const probe = document.createElement('div'); probe.className = 'v2-probe'; de.appendChild(probe);   // outside the body: never turned
  let R = { x: 0, y: 0, w: 1, h: 1 };
  const measure = () => { const r = probe.getBoundingClientRect(); R = { x: r.left, y: r.top, w: r.width || iw?.() || de.clientWidth, h: r.height || ih?.() || de.clientHeight }; };
  measure();
  const on = () => R.w < R.h;
  const cx = Object.getOwnPropertyDescriptor(MouseEvent.prototype, 'clientX'), cy = Object.getOwnPropertyDescriptor(MouseEvent.prototype, 'clientY');
  if (!cx?.get || !cy?.get || !iw || !ih) return;
  try {
    Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => on() ? R.h : iw() });
    Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => on() ? R.w : ih() });
  } catch { return; }
  if (on() && innerWidth !== R.h) return;   // the browser kept its own: leave the page upright rather than half turned
  // screen (sx, sy) -> turned frame: x = sy - top, y = right edge - sx
  Object.defineProperty(MouseEvent.prototype, 'clientX', { configurable: true, get() { return on() ? cy.get.call(this) - R.y : cx.get.call(this); } });
  Object.defineProperty(MouseEvent.prototype, 'clientY', { configurable: true, get() { return on() ? R.x + R.w - cx.get.call(this) : cy.get.call(this); } });
  turned = on;

  let last = '';
  const apply = () => {
    measure(); const r = on(), b = document.body.style, key = `${r} ${R.x} ${R.y} ${R.w} ${R.h}`; de.classList.toggle('v2-rot', r);
    if (r) Object.assign(b, { left: R.x + 'px', top: R.y + 'px', width: R.h + 'px', height: R.w + 'px' }); else b.left = b.top = b.width = b.height = '';
    if (key !== last) { const first = !last; last = key; if (!first || r) dispatchEvent(new Event('resize')); }   // toolbars moved (visualViewport only) or first turn: redraw for the new box
  };
  addEventListener('resize', apply, true);   // capture: measured before anyone reads innerWidth (its own re-sent resize finds nothing new)
  visualViewport?.addEventListener('resize', apply); screen.orientation?.addEventListener?.('change', apply);
  apply();
}
