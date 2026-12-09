// Street race (data/race.json, made by scripts/race_route.mjs): a fenced course over the real roads, start / finish gantries, a
// checkpoint arch every 400 m and a timer. Switch in the pause menu (Eventos). Built in chunks of CH points near the player only; each
// chunk is one merged mesh plus its fence pieces in Solid.extra (both faces: the car and the walker meet them like a wall) and traffic
// closures along it (no traffic, parked cars or passers-by inside), and spectators stand behind the fences. Off or far: nothing exists.
import * as THREE from 'three';
import { kit, makeMat } from './events.js';
import { buckets } from '../camera/solid.js';
import { CAR } from '../sim/ground.js';
import { Crowd } from '../peds/crowd.js';
import { t } from '../ui/i18n.js';

const CH = 50, NEAR = 650, BEST = 'v2.race.best', TOP = 'v2.race.top', START = 10, OFF = 25, STILE = 25, LIGHTS = 3, BOARD = 15;   // points per chunk, m built around the player, start line index, m off the course = out, s of countdown, s the leaderboard stays
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
const GAP = 4, SIDE = 2.6, FERRARIS = 6, SLOTS = FERRARIS + 1;   // grid: m between slots, m off the centre line; 6 parked Ferraris, then the player's own car
/** pure: grid slot i (0 = pole) -> [s (m along the course), lateral offset (m, + = left)]; the start line is at sLine */
export const slot = (i, sLine) => [sLine - GAP * (i + 1), i & 1 ? -SIDE : SIDE];
/** pure: point on the course (P every step m): s m along, lat m to the left -> [x, z, heading, k] */
export function along(P, step, s, lat) {
  const n = P.length / 2, k = Math.max(0, Math.min(n - 2, Math.floor(s / step))), f = Math.max(0, s / step - k);
  const dx = P[2 * k + 2] - P[2 * k], dz = P[2 * k + 3] - P[2 * k + 1], l = Math.hypot(dx, dz) || 1, tx = dx / l, tz = dz / l;
  return [P[2 * k] + dx * f + tz * lat, P[2 * k + 1] + dz * f - tx * lat, Math.atan2(-tx, -tz), k];
}
/** pure: a finishing time into the best-times list (fastest first, 10 kept) -> [list, place of this time or 0] */
export function addTime(L, T) { const M = [...L, T].sort((a, b) => a - b).slice(0, 10); return [M, M.indexOf(T) + 1]; }
export const fmt = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** pure: nearest course point to (x, z) searched from i - 5 to i + 40 -> [index, distance] */
export function progress(P, i, x, z) {
  let best = i, bd = Infinity; const n = P.length / 2;
  for (let k = Math.max(0, i - 5); k < Math.min(n, i + 41); k++) { const d = Math.hypot(P[2 * k] - x, P[2 * k + 1] - z); if (d < bd) { bd = d; best = k; } }
  return [best, bd];
}
/** pure: the two fence lines (offset +-hw) of points a..b -> [[x, z] per point] x 2; a fence point that ends up within hw - 1 of
 *  another course point near it (the inside of a tight bend folds back over the road) is null: no fence there */
/** pure: course heights for points a..b, each the surface under the previous one (a bridge deck stays a deck); a blocked step (a drop
 *  the car would not take) falls back to the top surface, or the terrain if that is overhead (a bridge over the course) */
export function courseY(G, P, a, b, y = Infinity) {
  const Y = [];
  for (let k = a; k <= b; k++) {
    const x = P[2 * k], z = P[2 * k + 1]; if (!G.terrain(x, z)) { Y.push(NaN); y = Infinity; continue; }   // cell not in: start over past it
    let g = G.at(x, z, Number.isFinite(y) ? y + 0.6 : y, CAR);
    if (g?.blocked) { g = G.at(x, z, Infinity, CAR); if (Number.isFinite(y) && g.y > y + 3) g = G.terrain(x, z); }
    y = g?.y ?? g; Y.push(y);
  }
  return Y;
}
export function fenceLines(P, HW, a, b) {
  const n = P.length / 2, L = [[], []];
  for (let k = a; k <= b; k++) {
    const p = Math.max(0, k - 1), q = Math.min(n - 1, k + 1), dx = P[2 * q] - P[2 * p], dz = P[2 * q + 1] - P[2 * p + 1], l = Math.hypot(dx, dz) || 1;
    for (const s of [0, 1]) {
      const o = (s ? -1 : 1) * HW[k], x = P[2 * k] + dz / l * o, z = P[2 * k + 1] - dx / l * o; let ok = true;
      for (let m = Math.max(0, k - 15); m < Math.min(n, k + 16) && ok; m++) ok = Math.hypot(P[2 * m] - x, P[2 * m + 1] - z) > HW[m] - 1;
      L[s].push(ok ? [x, z] : null);
    }
  }
  return L;
}

export class Race {
  /** o: scene, data (race.json), cells, solid (camera/solid.js), closed (lists of closures [x, z, r]: traffic, pedestrians), peds { db, walk, Q }, teleport(x, z, h, then), play */
  constructor(o) {
    Object.assign(this, o); const P = this.P = o.data.pts; this.n = P.length / 2; this.name = o.data.name; this.on = false;   // off until switched on in the pause menu, every session
    this.step = o.data.step; this.sLine = START * this.step; this.ferraris = null; this.clearT = 0; this.todo = [];
    this.chunks = []; for (let a = 0; a < this.n - 1; a += CH) this.chunks.push({ a, b: Math.min(this.n - 1, a + CH), mesh: null, seg: null, shut: [], y: null });
    this.st = 'idle'; this.i = 0; this.T = 0; this.out = 0; this.msgT = 0; this.scanT = 0;
    this.el = document.body.appendChild(document.createElement('div')); this.el.id = 'race'; this.el.setAttribute('role', 'status'); this.el.hidden = true;
    this.el.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:5;padding:4px 14px;background:#22223b;color:#fbf6ec;font:700 20px/1.4 Verdana,sans-serif;box-shadow:4px 4px 0 #f2c14e;pointer-events:none;text-align:center';
    this.board = document.body.appendChild(this.el.cloneNode()); this.board.id = 'race-board'; this.board.hidden = true; this.boardT = 0;
    this.board.style.top = '112px'; this.board.style.font = '700 16px/1.6 Verdana,sans-serif'; this.board.style.textAlign = 'left'; this.board.style.minWidth = '260px';
  }
  set(v) {
    this.on = !!v; if (this.on) return;
    for (const c of this.chunks) this.drop(c); this.stop(); this.board.hidden = true; this.todo.length = 0;
    const A = this.play.ambient, R = this.ferraris; this.ferraris = null;   // the grid Ferraris nobody took go with the race
    if (R) { A.extra = A.extra.filter(e => !R.includes(e)); A.at = null; }
    const F = this.fans; this.fans = null; if (F) { for (const L of F.L) for (const { im } of L.m) { this.scene.remove(im); im.geometry.dispose(); im.dispose(); } F.tex?.dispose?.(); F.mat.dispose(); F.smat.dispose(); }
  }
  /** spectators: a standing crowd on lines 2.5 m behind both fences, each facing the nearest point of the course */
  crowd() {
    const P = this.P, ways = [], HW = this.data.hw.map(h => h + 2.5);
    for (const side of fenceLines(P, HW, 0, this.n - 1)) {
      let w = []; const end = () => { if (w.length > 3) ways.push(w); w = []; };
      for (let k = 0; k < side.length; k++) { const p = side[k], q = side[k + 1]; if (!p) { end(); continue; } w.push(+p[0].toFixed(1), +p[1].toFixed(1)); if (q) w.push(+((p[0] + q[0]) / 2).toFixed(1), +((p[1] + q[1]) / 2).toFixed(1)); }
      end();
    }
    const face = (x, z) => { let b = 0, bd = Infinity; for (let k = 0; k < this.n; k++) { const d = (P[2 * k] - x) ** 2 + (P[2 * k + 1] - z) ** 2; if (d < bd) { bd = d; b = k; } } return Math.atan2(-(P[2 * b] - x), -(P[2 * b + 1] - z)); };
    const { db, walk, Q } = this.peds;
    return new Crowd({ scene: this.scene, db, data: { ways }, walk, Q: { peds: Math.round(Math.min(120, (Q.peds || 28) * 2.5)), treeDist: Q.treeDist }, seed: 41, spacing: 1.2, stand: face });
  }
  /** car pose on the grid: a few metres in, facing along the course */
  pose(k = 2) { const P = this.P; return [P[2 * k], P[2 * k + 1], Math.atan2(-(P[2 * k + 2] - P[2 * k]), -(P[2 * k + 3] - P[2 * k + 1]))]; }
  /** 6 Ferraris parked on the grid, one per palette colour: F to take any of them (the ambient parked cars, kept inside the closures) */
  parkFerraris(Y) {
    const spec = this.play.roads.find(s => s.id === 'ferrari-360-modena'), A = this.play.ambient; if (!spec) return;
    this.ferraris = [];
    for (let i = 0; i < FERRARIS; i++) {
      const [x, z, h, k] = along(this.P, this.step, ...slot(i, this.sLine)); const n = A.extra.length; A.park(spec.id, spec.palette[i % spec.palette.length], x, Y[k], z, h); if (A.extra.length > n) this.ferraris.push(A.extra[n]);
    }
  }
  /** «Ir a la salida»: the player's car (or the one they are in) to the back of the grid, behind the loading screen */
  goStart() {
    // on foot on the start line; the player's own car waits on its grid slot (the last one) behind, to walk to and get in
    const p = this.play, [cx, cz, ch] = along(this.P, this.step, ...slot(SLOTS - 1, this.sLine)), [x, z, h] = along(this.P, this.step, this.sLine, 0);
    if (p.inCar && p.inKind !== 'car') return;   // helicopter / tram: land or get off first
    if (p.inKind === 'car') p.current.place(cx, cz, ch);   // the streaming follows the car while it is driven
    const onLine = () => { p.player.place(x, z, h); p.cam.reset(h); };
    this.teleport(cx, cz, ch, () => { const c = p.vehicles[0].sim; c.place(cx, cz, ch); c.v = 0; p.exit(onLine); });
  }
  say(s, secs = 0) { this.msgT = secs; if (s === this.txt) return; this.txt = s; this.el.textContent = s; this.el.hidden = !s; }
  stop(why) { this.st = 'idle'; this.say(why || '', why ? 4 : 0); }
  /** per frame: f focus {x, z}, light rgb of the hour, night 0..1 */
  update(dt, f, light, night) {
    if (!this.on) return;
    if ((this.clearT -= dt) <= 0) {   // a reloaded cell brings its trees, lamps and low walls back: one built chunk re-cleared every 0.5 s, in turn (trees and lamps only)
      this.clearT = 0.5; const B = this.chunks.filter(c => c.mesh); if (B.length && !this.todo.length) this.queue(B[(this.clearI = ((this.clearI || 0) + 1) % B.length)], false);
    }
    if ((this.scanT -= dt) <= 0) {   // build one near chunk at a time, drop far ones
      this.scanT = 0.4; let built = false;
      for (const c of this.chunks) {
        let d = Infinity; for (let k = c.a; k <= c.b; k += 10) d = Math.min(d, Math.hypot(this.P[2 * k] - f.x, this.P[2 * k + 1] - f.z));
        if (d > NEAR + 150) this.drop(c); else if (d < NEAR && !c.mesh && !built) built = this.build(c);
      }
    }
    for (const c of this.chunks) if (c.mesh && light) { const m = c.mesh.material, u = m.userData.u; m.color.setRGB(...light); u.uGlow.value = night; u.uInv.value.set(1 / Math.max(0.12, light[0]), 1 / Math.max(0.12, light[1]), 1 / Math.max(0.12, light[2])); }
    if (this.peds && (this.fans ||= this.crowd())) { if (light) this.fans.light(light); this.fans.update(dt, { x: f.x, y: f.y, z: f.z }, []); }
    this.race(dt); if (this.todo.length) this.clearSome(1);   // a chunk (25 points) in under half a second, 650 m ahead
    if (this.boardT > 0 && (this.boardT -= dt) <= 0) this.board.hidden = true;
  }
  /** race mode: the course is cleared of trees, lamps and furniture (roundabout islands too) and, once per build, of low walls across it.
   *  Queued and done a few points per frame: debris.cut and tearWalls each scan the whole cell mesh (all at once stuttered every few seconds) */
  queue(c, walls) { for (let k = c.a; k <= c.b; k += 2) this.todo.push([k, walls ? c.y?.[k - c.a] : NaN]); }
  clearSome(n) {
    const P = this.P, HW = this.data.hw, d = this.play.debris; if (!d) { this.todo.length = 0; return; }   // race_ground_check stub
    for (const [k, y] of this.todo.splice(0, n)) {
      const x = P[2 * k], z = P[2 * k + 1], q = Math.min(this.n - 1, k + 1), p = q - 1;
      d.clear(x, z, HW[k]);
      if (Number.isFinite(y)) d.tearWalls(this.solid, x, z, Math.atan2(-(P[2 * q] - P[2 * p]), -(P[2 * q + 1] - P[2 * p + 1])), HW[k] - 1, 4, y);   // shortcut: a reloaded cell's walls stay up until that chunk is rebuilt
    }
  }
  /** the best times (this browser), this run highlighted -> its place (0: not in the 10 best) */
  leaderboard(T) {
    let L = []; try { L = JSON.parse(store(TOP) || '[]').filter(Number.isFinite); } catch { /* bad entry: start over */ }
    const [M, pl] = addTime(L, T); store(TOP, JSON.stringify(M));
    this.board.replaceChildren(); const row = (txt, me) => { const e = this.board.appendChild(document.createElement('div')); e.textContent = txt; if (me) e.style.color = '#f2c14e'; };
    row(t('Mejores tiempos')); M.forEach((v, i) => row(`${i + 1}. ${fmt(v)}${i ? '  +' + (v - M[0]).toFixed(1) : ''}`, i + 1 === pl));
    this.board.hidden = false; this.boardT = BOARD; return pl;
  }
  race(dt) {
    const p = this.play, inCar = p.inKind === 'car', o = p.current;
    if (this.msgT > 0 && (this.msgT -= dt) <= 0 && this.st !== 'running') this.say('');
    if (this.st === 'idle') {
      const [k0, d0] = progress(this.P, 0, o?.x ?? 0, o?.z ?? 0);
      if (inCar && d0 < 25 && k0 < START && this.msgT <= 0) { this.st = 'grid'; this.i = 0; this.cd = -1; this.board.hidden = true; this.say(t('Carrera: para en la parrilla para la salida')); }
      return;
    }
    if (!inCar) return this.stop(t('Carrera cancelada'));
    const [k, d] = progress(this.P, this.i, o.x, o.z); this.i = k;
    const go = () => { this.st = 'running'; this.T = 0; this.cp = 0; this.out = 0; };
    if (this.st === 'grid') {
      if (d > 30) return this.stop();
      if (this.cd < 0 && Math.abs(o.v) < 1) this.cd = LIGHTS;   // stopped on the grid: the lights
      if (this.cd >= 0) { this.cd -= dt; this.say(this.cd > 0 ? String(Math.ceil(this.cd)) : t('¡Ya!'), 1.5); if (this.cd <= 0) go(); }
      else if (k >= START) go();   // rolling start: the clock goes when the player crosses the line
      return;
    }
    this.T += dt; const hw = this.data.hw[k];
    if (d > hw + OFF) { if ((this.out += dt) > 4) return this.stop(t('Carrera cancelada: fuera del circuito')); } else this.out = 0;
    const cps = this.data.cps; let lap = '';
    if (this.cp < cps.length && k >= cps[this.cp]) { this.cp++; this.split = this.T; }
    if (this.split !== undefined && this.T - this.split < 3) lap = ' · ' + t('Control {0}/{1}', this.cp, cps.length);
    if (k >= this.n - 3) {
      const best = +store(BEST) || 0, rec = !best || this.T < best; if (rec) store(BEST, this.T.toFixed(2));
      this.leaderboard(this.T);
      this.split = undefined; this.st = 'idle'; return this.say(t('¡Meta! {0}', fmt(this.T)) + (rec ? ' · ' + t('¡Récord!') : ' · ' + t('Récord {0}', fmt(best))), 10);
    }
    this.say(fmt(this.T) + ' · ' + Math.round((this.n - 1 - k) * this.step / 100) / 10 + ' km' + lap);
  }
  /** one chunk: heights along the course (bridges: the surface under the previous point), mesh, fence pieces, closures. false = ground not in yet */
  build(c) {
    const P = this.P, G = this.cells.ground, HW = this.data.hw;
    for (let k = c.a; k <= c.b; k++) if (!G.terrain(P[2 * k], P[2 * k + 1])) return false;
    const prev = this.chunks[this.chunks.indexOf(c) - 1];
    const Y = courseY(G, P, c.a, c.b, prev?.y ? prev.y[prev.y.length - 1] : Infinity); c.y = Y;
    let gy = 0; const K = kit(() => gy, c.a + 11), S = [], L = fenceLines(P, HW, c.a, c.b);
    for (let s = 0; s < 2; s++) for (let k = 0; k < Y.length - 1; k++) {
      const p = L[s][k], q = L[s][k + 1]; if (!p || !q) continue;
      const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const a = Math.atan2(-(q[1] - p[1]), q[0] - p[0]);   // kit local x = (cos a, -sin a): along the fence
      gy = (Y[k] + Y[k + 1]) / 2;
      K.ob(mx, mz, len + 0.05, 0.6, 0.9, a, (c.a + k) & 1 ? '#c8402e' : '#f2eee6');   // concrete block
      K.ob(mx, mz, len + 0.05, 0.06, 1.2, a, '#7d848c', 0.9);   // fence panel on top
      S.push(p[0], p[1], q[0], q[1], gy - 0.6, gy + 2.1, q[0], q[1], p[0], p[1], gy - 0.6, gy + 2.1);   // 2.7 m tall: debris.tearWalls leaves it alone
    }
    for (const k of [0, this.n - 1]) if (k >= c.a && k <= c.b) {   // both ends closed across: a circuit, no way out
      const p = L[0][k - c.a], q = L[1][k - c.a]; if (!p || !q) continue; gy = Y[k - c.a]; const a = Math.atan2(-(q[1] - p[1]), q[0] - p[0]), len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      K.ob((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, len, 0.6, 0.9, a, '#c8402e'); K.ob((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, len, 0.06, 1.2, a, '#7d848c', 0.9);
      S.push(p[0], p[1], q[0], q[1], gy - 0.6, gy + 2.1, q[0], q[1], p[0], p[1], gy - 0.6, gy + 2.1);
    }
    // stairs outside the fence up to a landing over it (foot-only level rects), every STILE points on both sides: a way back in on foot (jump down off
    // the landing); nothing inside, the road stays clear
    c.lv = [];
    for (let k = c.a; k < c.b; k++) if (k % STILE === 12 && k > START + 8 && k < this.n - 12) for (let s = 0; s < 2; s++) {
      const p = L[s][k - c.a], q = L[s][k + 1 - c.a]; if (!p || !q) continue;
      const fx = (p[0] + q[0]) / 2, fz = (p[1] + q[1]) / 2, cx = (P[2 * k] + P[2 * k + 2]) / 2, cz = (P[2 * k + 1] + P[2 * k + 3]) / 2, l = Math.hypot(fx - cx, fz - cz) || 1;
      const nx = (fx - cx) / l, nz = (fz - cz) / l, y = Y[k - c.a], top = y + 2.3, out = G.terrain(fx + nx * 3.7, fz + nz * 3.7)?.y ?? y, a = Math.atan2(nx, nz);   // kit local z = (sin a, cos a) = the normal
      if (out > top - 0.6) continue;   // the ground outside is up at the fence top already (a bank): no stairs needed
      const rect = (d, hl, y0, y1, ux, uz) => { const r = { c: [fx + nx * d, fz + nz * d], u: [ux, uz], hl, hw: 0.65, y0, y1, foot: true, thick: 0.3 }; G.put('surfaces', r); c.lv.push(r); };
      rect(0, 0.55, top, top, nx, nz); rect(2.15, 1.6, out, top, -nx, -nz);   // landing, flight outside
      for (const [sd, y0] of [[1, out]]) for (let i = 0; i < 7; i++) {   // 7 steps, 0.46 m deep
        const d = sd * (3.7 - 0.46 * (i + 0.5)), h = (top - y0) * (i + 1) / 7; gy = y0; K.ob(fx + nx * d, fz + nz * d, 1.3, 0.47, h, a, '#9aa0a6');
      }
      gy = y; K.ob(fx, fz, 1.3, 1.1, 0.15, a, '#f2c14e', 2.15);   // landing
      for (const sx of [-1, 1]) K.ob(fx + nz * sx * 0.62, fz - nx * sx * 0.62, 0.06, 1.1, 1, a, '#3a3456', 2.3);   // handrails
    }
    const arch = (k, h, cols) => {   // posts at the fences and a beam across, at point k
      const [x, z, a] = this.pose(Math.min(k, this.n - 2)), w = HW[k] * 2 + 1, cs = Math.cos(a), sn = Math.sin(a); gy = Y[k - c.a];
      for (const sx of [-1, 1]) K.ob(x + cs * sx * w / 2, z - sn * sx * w / 2, 0.5, 0.5, h, a, '#3a3456');
      const nb = Math.max(4, Math.round(w / 1.2)); for (let b = 0; b < nb; b++) { const u = -w / 2 + w * (b + 0.5) / nb; K.ob(x + cs * u, z - sn * u, w / nb + 0.02, 0.4, 0.9, a, cols[b % cols.length], h - 0.9, { glow: 1 }); }
    };
    for (let k = c.a; k <= c.b; k++) {
      if (k === START || k === this.n - 3) arch(k, 6, ['#111111', '#f2eee6']);
      else if (this.data.cps.includes(k)) arch(k, 5.2, ['#f2c14e', '#3a3456']);
    }
    for (let i = 0; i < SLOTS; i++) {   // grid boxes: a white bar ahead of each slot, staggered two by two
      const [s, lat] = slot(i, this.sLine), [x, z, a, k] = along(P, this.step, s + 2.6, lat); if (!(k >= c.a && k <= c.b)) continue;
      gy = Y[k - c.a]; K.ob(x, z, 2.2, 0.25, 0.02, a, '#f2eee6', 0.03);
    }
    const mesh = c.mesh = new THREE.Mesh(K.B.geometry({ rigged: true }), makeMat()); mesh.frustumCulled = false; mesh.name = 'race:' + c.a; this.scene.add(mesh);
    if (S.length) { const s = new Float32Array(S); c.seg = { s, ...buckets(s.length / 6, k => { const o = k * 6; return [Math.min(s[o], s[o + 2]), Math.min(s[o + 1], s[o + 3]), Math.max(s[o], s[o + 2]), Math.max(s[o + 1], s[o + 3])]; }) }; this.solid.extra.add(c.seg); }
    for (let k = c.a; k <= c.b; k += 5) { const z = [P[2 * k], P[2 * k + 1], HW[k] + 4]; c.shut.push(z); for (const l of this.closed) l.push(z); }
    this.queue(c, true); if (!this.ferraris && c.a === 0) this.parkFerraris(Y);   // once per race mode: taken ones stay where the player leaves them
    this.play.ambient.at = null; return true;   // re-select the parked cars without the closed ones
  }
  drop(c) {
    if (!c.mesh) return; this.scene.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh.material.dispose(); c.mesh = null;
    if (c.seg) this.solid.extra.delete(c.seg); c.seg = null; for (const r of c.lv || []) this.cells.ground.put('surfaces', r, true); c.lv = [];
    for (const z of c.shut) for (const l of this.closed) { const i = l.indexOf(z); if (i >= 0) l.splice(i, 1); } c.shut = []; this.play.ambient.at = null;
  }
}
