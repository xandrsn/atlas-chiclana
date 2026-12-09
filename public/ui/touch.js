// Phone / tablet controls, landscape only. Full screen + landscape lock on the first tap (browsers only allow it from a tap: a "Toca para
// jugar" screen asks for it at load and whenever full screen is left); held upright, a screen asks to turn the phone (iPhone has no lock).
// Left part: a floating stick (appears under the thumb) to walk, drive and fly; pushed to the rim on foot = run. The rest: drag to look.
// Right thumb: an arc of round buttons whose jobs change with what the player is in (on foot / car / helicopter / tram).
// Everything goes through input/keys.js as a virtual gamepad + look pixels + edge actions, so the sim does not know about touch.
import { touchUI, touchStick, touchButton, touchPedal, touchLook, trigger, controls } from '../input/keys.js';
import { t, onLang, translate } from './i18n.js';

const R = 56;   // stick travel, CSS px
// what each slot does, per situation (slots: a big one under the thumb, b to its left, c above it, d between, e small above c)
const ROLES = {
  jump: { label: 'Saltar', held: v => touchButton('jump', v) },
  run: { label: 'Correr', held: (v, T) => { T.runHeld = v; T.syncRun(); } },
  enter: { label: 'Entrar', act: () => trigger('enter') },
  exit: { label: 'Salir', act: () => trigger('enter') },
  gas: { label: 'Gas', held: v => touchPedal('gas', v) },
  brake: { label: 'Freno', held: v => touchPedal('brk', v) },
  hand: { label: 'Freno de mano', held: v => touchButton('jump', v) },
  flip: { label: 'Enderezar', act: () => trigger('flip') },
  up: { label: '▲ Subir', held: v => touchButton('jump', v) },
  down: { label: '▼ Bajar', held: (v, T) => { T.runHeld = v; T.syncRun(); } },
};
const LAYOUT = {
  foot: { a: 'jump', b: 'run', c: 'enter' },
  car: { a: 'gas', b: 'brake', c: 'exit', d: 'hand', e: 'flip' },
  heli: { a: 'up', b: 'down', c: 'exit' },
  tram: { c: 'exit' },
};

const de = globalThis.document?.documentElement, fsOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const goFull = then => {
  if (fsOn()) return then?.();
  const req = de.requestFullscreen ? de.requestFullscreen({ navigationUI: 'hide' }) : de.webkitRequestFullscreen?.();
  Promise.resolve(req).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}).finally(() => then?.());
};
/** from boot, before the loading: on a touch screen every tap outside full screen asks for it again (full screen + landscape lock) */
export function armFullscreen() {
  if (!touchUI || !(de.requestFullscreen || de.webkitRequestFullscreen)) return;
  const tap = () => goFull(); addEventListener('pointerup', tap, true); addEventListener('touchend', tap, true);   // only these count as a tap for the browser
}

/** play: sim/play.js · pause: ui/pause.js. Does nothing (null) without a touch screen. */
export function makeTouch({ play, pause }) {
  if (!touchUI) return null;
  document.body.classList.add('v2-touch');
  const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = new URL('./touch.css', import.meta.url); document.head.appendChild(link);
  const mk = (cls, parent = document.body, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.appendChild(e); return e; };
  const T = { runHeld: 0, tilt: 0, syncRun: () => touchButton('run', T.runHeld || (T.tilt > 0.92 && !play.inCar) ? 1 : 0) };

  // ---- the play surface: stick on the left (below the radar), look everywhere else
  const pad = mk('v2k'), base = mk('v2k-base', pad); mk('v2k-knob', base);
  const knob = base.firstChild;
  let sid = null, sx = 0, sy = 0, lid = null, lx = 0, ly = 0;
  const stick = (x, y) => { T.tilt = Math.hypot(x, y); touchStick(x, y); knob.style.transform = `translate(${x * R}px, ${y * R}px)`; T.syncRun(); };
  const at = (x, y) => { sx = x; sy = y; base.style.left = x + 'px'; base.style.top = y + 'px'; };
  pad.addEventListener('pointerdown', e => {
    e.preventDefault(); if (pause.paused) return;
    const inStick = e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.3;
    if (inStick && sid === null) { sid = e.pointerId; at(Math.max(e.clientX, R + 12), Math.min(e.clientY, innerHeight - R - 12)); base.classList.add('on'); stick(0, 0); }   // kept off the screen edge
    else if (lid === null) { lid = e.pointerId; lx = e.clientX; ly = e.clientY; }
    else return;
    pad.setPointerCapture(e.pointerId);
  });
  pad.addEventListener('pointermove', e => {
    if (e.pointerId === sid) {
      let x = (e.clientX - sx) / R, y = (e.clientY - sy) / R; const m = Math.hypot(x, y);
      if (m > 1) { x /= m; y /= m; if (m > 1.6) at(e.clientX - x * R * 1.6, e.clientY - y * R * 1.6); }   // the base follows a thumb that slid far away
      stick(x, y);
    } else if (e.pointerId === lid) { touchLook(e.clientX - lx, e.clientY - ly); lx = e.clientX; ly = e.clientY; }
  });
  const up = e => { if (e.pointerId === sid) { sid = null; stick(0, 0); base.classList.remove('on'); } else if (e.pointerId === lid) lid = null; };
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);

  // ---- right-thumb buttons: fixed slots, the role of each follows the vehicle
  const btns = mk('v2k-btns'), top = mk('v2k-top'), slots = {};
  for (const k of ['e', 'd', 'c', 'b', 'a']) {
    const b = slots[k] = mk('v2k-b v2k-s' + k, btns, 'button'); b.type = 'button'; b.role = null;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); const r = ROLES[b.role]; if (!r) return;
      b.setPointerCapture(e.pointerId); b.classList.add('held'); b.down = b.role; if (r.held) r.held(1, T); else r.act();
    });
    const off = () => { b.classList.remove('held'); if (b.down) ROLES[b.down].held?.(0, T); b.down = null; };
    b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.off = off;
    b.addEventListener('contextmenu', e => e.preventDefault());
  }
  const bPause = mk('v2k-b v2k-p', top, 'button'); bPause.type = 'button'; bPause.textContent = '❚❚'; bPause.setAttribute('aria-label', 'Pausa');
  bPause.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); pause.pause(); });

  let kind = '?';
  const label = () => {
    const k = play.inCar ? (LAYOUT[play.inKind] ? play.inKind : 'car') : 'foot'; if (k === kind) return; kind = k;
    for (const [s, b] of Object.entries(slots)) {
      const role = LAYOUT[k][s] || null; if (b.role !== role) b.off();   // a held pedal does not stay pressed under a new job
      b.role = role; b.hidden = !role; if (role) b.textContent = t(ROLES[role].label);
    }
  };
  const release = () => { sid = lid = null; stick(0, 0); base.classList.remove('on'); for (const b of Object.values(slots)) b.off(); };
  onLang(() => { kind = '?'; label(); });
  addEventListener('blur', release); document.addEventListener('visibilitychange', release);

  // ---- full screen + landscape: only a tap may ask for it, so a screen asks for the tap (at load, and after leaving full screen)
  const canFS = !!(de.requestFullscreen || de.webkitRequestFullscreen);
  const gate = mk('v2k-gate'); gate.innerHTML = '<div>⛶</div><p>Toca para jugar</p><small>Pantalla completa y en horizontal</small>'; translate(gate);
  gate.addEventListener('click', () => goFull(orient));

  // ---- held upright: the game waits under a "turn your phone" screen (also where the lock is not possible: iPhone)
  const rot = mk('v2k-rot'); rot.innerHTML = '<div>📱</div><p>Gira el móvil en horizontal</p>'; translate(rot);
  let held = false;   // paused by the rotate screen, resumed when the phone is turned back
  function orient() {
    const upright = innerHeight > innerWidth; rot.hidden = !upright; gate.hidden = !canFS || fsOn();
    const block = upright || !gate.hidden;
    if (block && !pause.paused) { pause.pause(true); held = true; }
    else if (!block && held) { held = false; if (!document.querySelector('.v2tut')) pause.resume(); }   // the tutorial resumes on its own button
  }
  addEventListener('resize', orient); screen.orientation?.addEventListener?.('change', orient);
  document.addEventListener('fullscreenchange', orient); document.addEventListener('webkitfullscreenchange', orient);

  const tick = () => { requestAnimationFrame(tick); label(); const p = pause.paused || !rot.hidden || !gate.hidden; pad.hidden = btns.hidden = top.hidden = p; if (p && (sid !== null || lid !== null)) release(); };
  requestAnimationFrame(tick); orient();

  // ---- pause menu extras: the cheats (no keyboard to type them) and the credits (hidden while playing)
  const main = pause.el.querySelector('.v2p-main'), offEl = main.querySelector('.v2p-off');
  const cheats = document.createElement('details'); cheats.className = 'v2p-ev'; cheats.innerHTML = '<summary>Trucos</summary>';
  for (const c of controls().cheats) { const b = document.createElement('button'); b.textContent = c.label; b.onclick = () => { pause.resume(); trigger('cheat:' + c.code); }; cheats.append(b); }
  main.insertBefore(translate(cheats), offEl);
  const credit = document.getElementById('credit');
  if (credit) { const c = document.createElement('p'); c.className = 'v2k-credit'; c.innerHTML = credit.innerHTML; pause.el.querySelector('.v2p-box').append(c); }
  return { pad };
}
