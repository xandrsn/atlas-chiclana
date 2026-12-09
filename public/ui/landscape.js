// Forced landscape on phones. Held upright (rotation lock on, or an iPhone, where no web page may lock the orientation), the whole page is
// turned 90 degrees with CSS instead of waiting for the phone to turn. The rest of the game keeps thinking in landscape: innerWidth /
// innerHeight and the clientX / clientY of mouse, pointer and wheel events are swapped to the turned frame here, once, so the renderer,
// the stick, the menus and the maps need no change (offsetX / offsetY and hit testing already follow CSS transforms).
// Turned clockwise: the top of the game is the phone's right edge, so the phone is held with its top to the left.
import { touchUI } from '../input/keys.js';

let turned = () => false;
/** true while the page is drawn turned (the phone is upright) */
export const isTurned = () => turned();

export function forceLandscape() {
  if (!touchUI || new URLSearchParams(location.search).get('turn') === '0') return;
  const de = document.documentElement;
  const own = n => { const d = Object.getOwnPropertyDescriptor(window, n) || Object.getOwnPropertyDescriptor(Window.prototype, n); return d?.get ? () => d.get.call(window) : null; };
  const rw = own('innerWidth') || (() => de.clientWidth), rh = own('innerHeight') || (() => de.clientHeight);   // the real (upright) viewport
  const on = () => rw() < rh();
  const cx = Object.getOwnPropertyDescriptor(MouseEvent.prototype, 'clientX'), cy = Object.getOwnPropertyDescriptor(MouseEvent.prototype, 'clientY');
  if (!cx?.get || !cy?.get) return;
  try {
    Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => on() ? rh() : rw() });
    Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => on() ? rw() : rh() });
  } catch { return; }
  if (on() && innerWidth !== rh()) return;   // the browser kept its own: leave the page upright rather than half turned
  // screen (sx, sy) -> turned frame: x = sy, y = real width - sx
  Object.defineProperty(MouseEvent.prototype, 'clientX', { configurable: true, get() { return on() ? cy.get.call(this) : cx.get.call(this); } });
  Object.defineProperty(MouseEvent.prototype, 'clientY', { configurable: true, get() { return on() ? rw() - cx.get.call(this) : cy.get.call(this); } });
  turned = on;

  const css = document.createElement('style');
  css.textContent = `html.v2-rot, html.v2-rot body { overflow: hidden; }
html.v2-rot body { position: fixed; left: 0; top: 0; margin: 0; transform-origin: 0 0; transform: rotate(90deg) translateY(-100%); }`;
  document.head.appendChild(css);
  const apply = () => {
    const r = on(), b = document.body.style; de.classList.toggle('v2-rot', r);
    if (r) { b.width = rh() + 'px'; b.height = rw() + 'px'; } else b.width = b.height = '';
  };
  addEventListener('resize', apply); visualViewport?.addEventListener('resize', apply); apply();   // the iPhone toolbars come and go: visualViewport
  if (on()) dispatchEvent(new Event('resize'));   // what was laid out before (the loading screen) redraws for the turned frame
}
