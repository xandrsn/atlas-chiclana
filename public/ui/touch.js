// Phone / tablet controls, landscape only (ui/landscape.js turns the page when the phone is upright). Full screen + landscape lock on the
// first tap where the browser allows it (Android), and a full screen button by the pause one.
// Bottom left: a fixed stick (a touch near it grabs it) to walk, drive and fly; pushed to the rim on foot = run. The rest: drag to look.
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
  // fixed place: bottom left, clear of the notch (a probe sized by the turned safe-area insets; offsetWidth ignores the page's rotation)
  // (styled inline: touch.css is still loading here, and an unstyled div is as wide as the screen, which put the stick off it)
  const ins = mk('v2k-ins'); ins.style.cssText = 'position:fixed;left:0;bottom:0;width:var(--sl,0px);height:var(--sb,0px);visibility:hidden;pointer-events:none';
  const place = () => { sx = ins.offsetWidth + 34 + R; sy = innerHeight - ins.offsetHeight - 30 - R; base.style.left = sx + 'px'; base.style.top = sy + 'px'; };
  place(); link.addEventListener('load', place); addEventListener('resize', () => requestAnimationFrame(place)); base.classList.add('on');
  pad.addEventListener('pointerdown', e => {
    e.preventDefault(); if (pause.paused) return;
    const inStick = Math.hypot(e.clientX - sx, e.clientY - sy) < R * 2.3 || (e.clientX < sx + R && e.clientY > sy - R);   // near the stick, or in the corner beyond it
    if (inStick && sid === null) { sid = e.pointerId; base.classList.add('grab'); const x = (e.clientX - sx) / R, y = (e.clientY - sy) / R, m = Math.max(1, Math.hypot(x, y)); stick(x / m, y / m); }
    else if (lid === null) { lid = e.pointerId; lx = e.clientX; ly = e.clientY; }
    else return;
    pad.setPointerCapture(e.pointerId);
  });
  pad.addEventListener('pointermove', e => {
    if (e.pointerId === sid) {
      let x = (e.clientX - sx) / R, y = (e.clientY - sy) / R; const m = Math.hypot(x, y);
      if (m > 1) { x /= m; y /= m; }
      stick(x, y);
    } else if (e.pointerId === lid) { touchLook(e.clientX - lx, e.clientY - ly); lx = e.clientX; ly = e.clientY; }
  });
  const up = e => { if (e.pointerId === sid) { sid = null; stick(0, 0); base.classList.remove('grab'); } else if (e.pointerId === lid) lid = null; };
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
  const release = () => { sid = lid = null; stick(0, 0); base.classList.remove('grab'); for (const b of Object.values(slots)) b.off(); };
  onLang(() => { kind = '?'; label(); });
  addEventListener('blur', release); document.addEventListener('visibilitychange', release);

  // ---- full screen: a button next to pause (the first tap already asks for it where the browser allows: Android). An iPhone has no
  // full screen for web pages: the button explains the home-screen app instead (no browser bars). Landscape is ui/landscape.js either way.
  const canFS = !!(de.requestFullscreen || de.webkitRequestFullscreen);
  const bFull = mk('v2k-b v2k-p', top, 'button'); bFull.type = 'button'; bFull.textContent = '⛶'; bFull.setAttribute('aria-label', t('Pantalla completa'));
  const tip = mk('v2k-tip'); tip.hidden = true; tip.addEventListener('click', () => { tip.hidden = true; });
  bFull.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
  bFull.addEventListener('click', () => {
    if (canFS) { if (fsOn()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); else goFull(); return; }
    tip.textContent = t('En iPhone la web no puede ponerse en pantalla completa: toca Compartir y «Añadir a pantalla de inicio», y abre el juego desde ese icono (sin barras).'); tip.hidden = false;
    clearTimeout(tip.t); tip.t = setTimeout(() => { tip.hidden = true; }, 9000);
  });
  const fsBtn = () => { bFull.hidden = canFS && fsOn(); };   // already full screen: nothing to ask (leaving it: the system gesture)
  document.addEventListener('fullscreenchange', fsBtn); document.addEventListener('webkitfullscreenchange', fsBtn); fsBtn();

  const tick = () => { requestAnimationFrame(tick); label(); const p = pause.paused; pad.hidden = btns.hidden = top.hidden = p; if (p && (sid !== null || lid !== null)) release(); };
  requestAnimationFrame(tick);

  // ---- pause menu extras: the cheats (no keyboard to type them) and the credits (hidden while playing)
  const main = pause.el.querySelector('.v2p-main'), offEl = main.querySelector('.v2p-off');
  const cheats = document.createElement('details'); cheats.className = 'v2p-ev'; cheats.innerHTML = '<summary>Trucos</summary>';
  for (const c of controls().cheats) { const b = document.createElement('button'); b.textContent = c.label; b.onclick = () => { pause.resume(); trigger('cheat:' + c.code); }; cheats.append(b); }
  main.insertBefore(translate(cheats), offEl);
  const credit = document.getElementById('credit');
  if (credit) { const c = document.createElement('p'); c.className = 'v2k-credit'; c.innerHTML = credit.innerHTML; pause.el.querySelector('.v2p-box').append(c); }
  return { pad };
}
