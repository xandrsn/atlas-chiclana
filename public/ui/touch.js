// Phone / tablet controls, portrait first. Left part of the screen: a floating stick (appears under the thumb) to walk, drive and fly;
// pushed to the rim on foot = run. Anywhere else: drag to turn the camera. Buttons on the right change with what the player is in.
// Everything goes through input/keys.js as a virtual gamepad + look pixels + edge actions, so the sim does not know about touch.
import { touchUI, touchStick, touchButton, touchLook, trigger, controls } from '../input/keys.js';
import { t, onLang, translate } from './i18n.js';

const R = 58;   // stick travel, CSS px

/** play: sim/play.js · pause: ui/pause.js. Does nothing (null) without a touch screen. */
export function makeTouch({ play, pause }) {
  if (!touchUI) return null;
  document.body.classList.add('v2-touch');
  const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = new URL('./touch.css', import.meta.url); document.head.appendChild(link);
  const mk = (cls, parent = document.body, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.appendChild(e); return e; };

  // ---- the play surface: stick on the left two thirds of the lower part, look everywhere else
  const pad = mk('v2k'), base = mk('v2k-base', pad), knob = mk('v2k-knob', base);
  let sid = null, sx = 0, sy = 0, tilt = 0, lid = null, lx = 0, ly = 0, runHeld = 0;
  const syncRun = () => touchButton('run', runHeld || (tilt > 0.92 && !play.inCar) ? 1 : 0);
  const stick = (x, y) => { tilt = Math.hypot(x, y); touchStick(x, y); knob.style.transform = `translate(${x * R}px, ${y * R}px)`; syncRun(); };
  pad.addEventListener('pointerdown', e => {
    e.preventDefault(); if (pause.paused) return;
    const inStick = e.clientX < innerWidth * 0.6 && e.clientY > innerHeight * 0.4;
    if (inStick && sid === null) { sid = e.pointerId; sx = e.clientX; sy = e.clientY; base.style.left = sx + 'px'; base.style.top = sy + 'px'; base.classList.add('on'); stick(0, 0); }
    else if (lid === null) { lid = e.pointerId; lx = e.clientX; ly = e.clientY; }
    else return;
    pad.setPointerCapture(e.pointerId);
  });
  pad.addEventListener('pointermove', e => {
    if (e.pointerId === sid) {
      let x = (e.clientX - sx) / R, y = (e.clientY - sy) / R; const m = Math.hypot(x, y);
      if (m > 1) { x /= m; y /= m; if (m > 1.6) { sx = e.clientX - x * R * 1.6; sy = e.clientY - y * R * 1.6; base.style.left = sx + 'px'; base.style.top = sy + 'px'; } }   // the base follows a thumb that slid far away
      stick(x, y);
    } else if (e.pointerId === lid) { touchLook(e.clientX - lx, e.clientY - ly); lx = e.clientX; ly = e.clientY; }
  });
  const up = e => { if (e.pointerId === sid) { sid = null; stick(0, 0); base.classList.remove('on'); } else if (e.pointerId === lid) lid = null; };
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
  const release = () => { sid = lid = null; stick(0, 0); base.classList.remove('on'); runHeld = 0; touchButton('jump', 0); syncRun(); for (const b of btns.querySelectorAll('.held')) b.classList.remove('held'); };
  addEventListener('blur', release); document.addEventListener('visibilitychange', release);

  // ---- buttons: held (jump / run) feed the virtual pad, the others fire their action once
  const btns = mk('v2k-btns'), top = mk('v2k-top');
  const button = (parent, cls, held, act) => {
    const b = mk('v2k-b ' + cls, parent, 'button'); b.type = 'button';
    b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); b.setPointerCapture(e.pointerId); b.classList.add('held'); if (held) held(1); else act(); });
    const off = () => { b.classList.remove('held'); held?.(0); };
    b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
    b.addEventListener('contextmenu', e => e.preventDefault());
    return b;
  };
  const bFlip = button(btns, 'v2k-s', null, () => trigger('flip'));
  const bEnter = button(btns, 'v2k-m', null, () => trigger('enter'));
  const bRun = button(btns, 'v2k-m', v => { runHeld = v; syncRun(); });
  const bJump = button(btns, 'v2k-l', v => touchButton('jump', v));
  const bPause = button(top, 'v2k-s', null, () => pause.pause()); bPause.textContent = '❚❚';
  bPause.setAttribute('aria-label', 'Pausa');

  // labels follow the vehicle (and the language)
  let kind = '?';
  const label = () => {
    const k = play.inCar ? play.inKind || 'car' : 'foot'; if (k === kind) return; kind = k;
    bJump.textContent = t({ foot: 'Saltar', heli: '▲ Subir' }[k] || 'Freno');
    bRun.textContent = t('▼ Bajar'); bRun.hidden = k !== 'heli';   // on foot the stick runs when pushed to the rim
    bEnter.textContent = t(k === 'foot' ? 'Entrar' : 'Salir');
    bFlip.textContent = t('Enderezar'); bFlip.hidden = k === 'foot' || k === 'heli';
  };
  onLang(() => { kind = '?'; label(); });
  const tick = () => { requestAnimationFrame(tick); label(); const p = pause.paused; pad.hidden = btns.hidden = top.hidden = p; if (p && (sid !== null || lid !== null)) release(); };
  requestAnimationFrame(tick);

  // ---- pause menu extras on a phone: the cheats (no keyboard to type them), full screen, and the credits (hidden while playing)
  const main = pause.el.querySelector('.v2p-main'), off = main.querySelector('.v2p-off');
  const cheats = document.createElement('details'); cheats.className = 'v2p-ev'; cheats.innerHTML = '<summary>Trucos</summary>';
  for (const c of controls().cheats) { const b = document.createElement('button'); b.textContent = c.label; b.onclick = () => { pause.resume(); trigger('cheat:' + c.code); }; cheats.append(b); }
  main.insertBefore(translate(cheats), off);
  const de = document.documentElement;
  if (de.requestFullscreen) {
    const fs = document.createElement('button'); fs.textContent = 'Pantalla completa';
    fs.onclick = () => { const p = document.fullscreenElement ? document.exitFullscreen() : de.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('portrait')); p?.catch(() => {}); };   // the lock only works in full screen (Android)
    main.insertBefore(translate(fs), off);
  }
  const credit = document.getElementById('credit');
  if (credit) { const c = document.createElement('p'); c.className = 'v2k-credit'; c.innerHTML = credit.innerHTML; pause.el.querySelector('.v2p-box').append(c); }

  // ---- held in portrait: on a phone turned sideways, ask to turn it back (the game waits behind the pause menu)
  const rot = mk('v2k-rot'); rot.innerHTML = '<div>📱</div><p>Gira el móvil en vertical</p>'; translate(rot);
  const orient = () => { const side = innerWidth > innerHeight && innerHeight < 520; rot.hidden = !side; if (side && !pause.paused) pause.pause(); };
  addEventListener('resize', orient); orient();
  return { pad };
}
