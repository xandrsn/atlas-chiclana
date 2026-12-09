// The only place v2 reads the keyboard (and the mouse / gamepad). Bindings come from data/controls.json (setControls).
// Held actions: actions() / drive(). Edge actions (enter, camera, pause, gamepad buttons): onAction(). Mouse look: takeLook().
const on = (t, f, o) => globalThis.addEventListener?.(t, f, o);   // no-op under node (the tests import the pure mappers)
let C = null;
const down = new Set(), handlers = new Map(), look = { dx: 0, dy: 0, wheel: 0 };
let typed = '', padPrev = [], locked = () => false;

/** pure: held keys (+ gamepad snapshot) -> movement/vehicle actions. pad = { axes: [], buttons: [{pressed, value}] } | null */
export function mapActions(cfg, held, pad) {
  const k = name => (cfg.keys[name] || []).some(c => held.has(c)) ? 1 : 0, G = cfg.gamepad, dz = v => Math.abs(v) < G.deadzone ? 0 : (v - Math.sign(v) * G.deadzone) / (1 - G.deadzone);
  const b = name => { const x = pad?.buttons[G.buttons[name]]; return x ? x.value ?? +x.pressed : 0; };
  const ax = pad ? dz(pad.axes[0] || 0) : 0, ay = pad ? dz(pad.axes[1] || 0) : 0;
  const mx = clamp(k('right') - k('left') + ax), my = clamp(k('forward') - k('back') - ay);
  return {
    mx, my, run: k('run') || b('run') > 0.5 ? 1 : 0, jump: k('jump') || b('jump') > 0.5 ? 1 : 0,
    throttle: clamp(k('forward') - k('back') + b('throttle') - b('brake')), steer: clamp(k('left') - k('right') - ax),
    brake: k('jump') || b('jump') > 0.5 ? 1 : 0,
    blade: k('bladeUp') - k('bladeDown'),
    lookX: pad ? dz(pad.axes[2] || 0) : 0, lookY: pad ? dz(pad.axes[3] || 0) : 0,
  };
}
const clamp = v => Math.max(-1, Math.min(1, v));

/** pure: rolling buffer of typed letters and digits; returns [buffer, matched cheat | null] */
export function feedCheat(buf, ch, cheats) {
  buf = (buf + ch).slice(-24);
  const hit = cheats.find(c => buf.endsWith(c.code));
  return [hit ? '' : buf, hit || null];
}

export function setControls(cfg, isLocked) { C = cfg; if (isLocked) locked = isLocked; }
export const controls = () => C;
const pad = () => { const p = globalThis.navigator?.getGamepads?.(); if (p) for (const g of p) if (g && g.connected) return g; return null; };
let snap = null;
/** call once per frame: polls the gamepad (edge buttons fire onAction) and returns the held actions */
export function poll() {
  const g = pad(); snap = mapActions(C, down, g || (touchUI ? vpad : null));   // a real pad wins over the touch one
  if (g) {
    for (const [name, i] of Object.entries(C.gamepad.buttons)) { const p = !!g.buttons[i]?.pressed; if (p && !padPrev[i]) fire(name); padPrev[i] = p; }
  }
  return snap;
}
export const actions = () => snap || mapActions(C, down, null);
export const drive = () => { const a = actions(); return { throttle: a.throttle, steer: a.steer, brake: a.brake }; };
/** consumes accumulated mouse motion (pixels) + wheel; gamepad right stick is in actions().lookX/Y */
export function takeLook() { const r = { ...look }; look.dx = look.dy = look.wheel = 0; return r; }
export function onAction(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); }
const fire = name => (handlers.get(name) || []).forEach(f => f());
/** fire an edge action as if its key were pressed (touch buttons) */
export const trigger = name => fire(name);
/** kept for code that binds a raw key (F3 panel) */
export const onKey = (code, fn) => on('keydown', e => { if (e.code === code) { e.preventDefault(); fn(); } });

on('keydown', e => {
  if (!C) return;
  if (!e.repeat) {
    for (const [name, codes] of Object.entries(C.keys)) if (codes.includes(e.code) && ['enter', 'camera', 'pause', 'flip'].includes(name)) { e.preventDefault(); fire(name); }
    if (e.key.length === 1 && /[a-z0-9]/i.test(e.key)) { let hit; [typed, hit] = feedCheat(typed, e.key.toUpperCase(), C.cheats); if (hit) fire('cheat:' + hit.code); }
  }
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  down.add(e.code);
});
on('keyup', e => down.delete(e.code));
on('blur', () => down.clear());
// Chrome sends one huge movementX/Y right after the lock is taken (and some mice spike): skip 60 ms after a lock change, clamp per event.
// A lock change (Esc, pause, resume) also drops held keys and pending look, so nothing keeps turning / walking after the menu.
let lockT = -1e9; const clampPx = v => Math.max(-200, Math.min(200, v || 0));
globalThis.document?.addEventListener('pointerlockchange', () => { lockT = performance.now(); look.dx = look.dy = 0; down.clear(); });
on('mousemove', e => { if (locked() && performance.now() - lockT > 60) { look.dx += clampPx(e.movementX); look.dy += clampPx(e.movementY); } });
on('wheel', e => { if (C) look.wheel += Math.sign(e.deltaY); }, { passive: true });

// Touch (ui/touch.js): a virtual gamepad that goes through mapActions like a real one, plus finger drags as look pixels.
// On by default on phones / tablets (coarse pointer); ?touch forces it on a PC, ?touch=0 off.
const tq = new URLSearchParams(globalThis.location?.search || '').get('touch');
export const touchUI = tq !== null ? tq !== '0' : !!globalThis.matchMedia?.('(pointer: coarse)').matches && !globalThis.matchMedia?.('(pointer: fine)').matches;
const vpad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
const vset = (i, v) => { const b = vpad.buttons[i]; if (b) { b.value = v; b.pressed = v > 0.5; } };
const tp = { x: 0, y: 0, gas: 0, brk: 0 };
const vsync = () => { vpad.axes[0] = tp.x; vpad.axes[1] = tp.y; vset(C.gamepad.buttons.throttle, Math.max(0, -tp.y, tp.gas)); vset(C.gamepad.buttons.brake, Math.max(0, tp.y, tp.brk)); };
/** left stick, -1..1 (y down, as a gamepad): also throttle (up) / brake (down) in a vehicle */
export function touchStick(x, y) { tp.x = x; tp.y = y; vsync(); }
/** pedals (touch buttons in a car): 'gas' | 'brk', 0..1; added to what the stick asks */
export function touchPedal(name, v) { tp[name] = v; vsync(); }
/** held touch button: name of controls.json gamepad.buttons (jump, run), v 0..1 */
export const touchButton = (name, v) => vset(C.gamepad.buttons[name], v);
/** finger drag on the look area, CSS pixels; scaled so a swipe across a phone turns about 100 degrees with the default sensitivity */
export function touchLook(dx, dy) { look.dx += clampPx(dx * 2); look.dy += clampPx(dy * 2); }
