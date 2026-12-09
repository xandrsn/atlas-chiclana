// Multiplayer: every connected player is in the same room (server/lobby.mjs). Sends this player's pose and draws the others: their vehicles in the
// traffic and helicopter fleets (traffic/ambient.js remote, traffic/helipads.js remote), people on foot as an Avatar each, and a name over each one.
// The host may run several copies of the server, each with its own room: probe() looks at another one now and then and moves to the fullest.
// The others are drawn; their cars are solid for the player's car (traffic/ambient.js bump) and their helicopters for a flying helicopter (sim/heli.js hit). No server (or none reachable): single player, it keeps trying in the background.
import * as THREE from 'three';
import { encodePose, decodeBatch, sampleAt, betterRoom } from './proto.js';
import { Avatar } from '../sim/avatar.js';
import { Player } from '../sim/player.js';
import { resolvePed } from '../peds/pedmesh.js';
import { t } from '../ui/i18n.js';

const DELAY = 150, SEND = 66, VIEW = 900, LABEL = 180, RENEW = 265e3;   // the host cuts every connection at 300 s (vercel.json): a new one before that. ms shown behind the server; ms between poses; m: others drawn, names shown
export const playerName = () => { try { return localStorage.getItem('v2.name') || ''; } catch { return ''; } };

export class Net {
  constructor({ scene, play, peds, walker }) {
    Object.assign(this, { scene, play, peds, walker }); this.others = new Map(); this.id = 0; this.retry = 0; this.sent = ''; this.sentT = 0; this.off = null; this.meta = ''; this.metaT = 0; this.afk = false;
    this.helis = play.pads?.helis ?? []; this.seen = [];
    this.el = document.body.appendChild(document.createElement('div')); this.el.id = 'net'; this.el.setAttribute('role', 'status'); this.connect();
  }
  setName(n) { try { localStorage.setItem('v2.name', n.trim().slice(0, 16)); } catch {} }
  connect() {
    const ws = this.open(); if (ws) this.use(ws, true);
  }
  open() { try { const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`); ws.binaryType = 'arraybuffer'; return ws; } catch { return null; } }
  /** a second connection only to see which room it lands in: left at once, or the one to stay in if its room is better (renew: or the same) */
  probe(renew) {
    const ws = this.open(); if (!ws) return;
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t !== 'room') return;
      const old = this.ws; if (!this.id || !this.room || !(renew && m.id === this.room.id) && !betterRoom({ ...this.room, n: this.others.size + 1 }, m)) return ws.close();
      old.onclose = old.onmessage = null; old.close(); this.id = 0; this.room = m; this.use(ws, false);
    };
  }
  use(ws, fresh) {
    this.ws = ws;
    ws.onopen = () => { this.meta = this.metaNow(); this.metaT = performance.now(); ws.send(JSON.stringify({ t: 'join', v: 2, mode: 'walker', ...JSON.parse(this.meta) })); };
    if (!fresh) ws.onopen();
    ws.onmessage = e => { if (typeof e.data !== 'string') return this.batch(e.data); let m; try { m = JSON.parse(e.data); } catch { return; } this.text(m); };
    ws.onclose = () => {
      const wait = this.full ? 30000 : this.retry ? Math.min(30000, 1000 * 2 ** this.retry) : 200; this.retry++; this.id = 0; this.full = false;   // the host closes long connections: come back at once
      this.lostT ||= performance.now(); if (!this.afk) setTimeout(() => this.connect(), wait * (0.8 + Math.random() * 0.4));
    };
  }
  metaNow() { const p = this.play, c = p.inKind === 'heli' ? '#' + p.pads.rec[0].col.getHexString() : new THREE.Color(p.carColor).getHexString(); return JSON.stringify({ name: playerName(), color: c[0] === '#' ? c : '#' + c }); }
  text(m) {
    if (m.t === 'room') this.room = m;
    else if (m.t === 'welcome') {
      this.joinT = performance.now(); this.probeT = this.joinT + 1500;
      for (const id of [...this.others.keys()]) this.drop(id);
      this.id = m.id; this.retry = 0; this.lostT = 0; this.off = m.s - performance.now(); this.sent = '';
      for (const q of m.players) if (q.id !== m.id) { const o = this.add(q); if (q.s) { const [x, y, z, h, v, pitch, roll] = q.s; o.S.push({ t: m.s, mode: q.mode, veh: q.veh || 0, x, y, z, h, v, pitch, roll }); } }
    } else if ((m.t === 'join' || m.t === 'meta') && m.p?.id !== this.id) this.add(m.p);
    else if (m.t === 'leave') this.drop(m.id);
    else if (m.t === 'kick') { this.afk = m.why === 'inactividad'; this.full = m.why === 'lobby lleno'; }   // away: back when they move again
  }
  add(q) {
    let o = this.others.get(q.id); if (!o) this.others.set(q.id, o = { id: q.id, S: [], M: new THREE.Matrix4(), R: new THREE.Matrix4(), col: new THREE.Color() });
    o.col.set(q.color); if (o.name !== q.name) { o.name = q.name; this.unlabel(o); }
    return o;
  }
  drop(id) { const o = this.others.get(id); if (!o) return; this.others.delete(id); this.unlabel(o); if (o.av) { this.scene.remove(o.av.mesh); o.av.mesh.geometry.dispose(); o.av.mat.dispose(); o.av.mesh.skeleton.dispose(); } }
  unlabel(o) { if (!o.tag) return; this.scene.remove(o.tag); o.tag.material.map.dispose(); o.tag.material.dispose(); o.tag = null; }
  label(o) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), font = '700 34px Verdana, sans-serif'; g.font = font; c.width = Math.ceil(g.measureText(o.name).width) + 24; c.height = 48;
    g.font = font; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 8; g.strokeStyle = '#22223b'; g.strokeText(o.name, 12, 25); g.fillStyle = '#fbf6ec'; g.fillText(o.name, 12, 25);
    const s = o.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false, transparent: true })); s.scale.set(0.028 * c.width / c.height, 0.028, 1); s.renderOrder = 9; this.scene.add(s);
  }
  batch(buf) {
    const b = decodeBatch(buf); if (!b) return;
    const off = b.t - performance.now(); this.off = this.off === null || off > this.off || off < this.off - 2000 ? off : this.off + (off - this.off) * 0.002;   // the fastest message tells the clock best
    for (const p of b.p) { if (p.id === this.id) continue; const o = this.others.get(p.id); if (!o) continue; p.t = b.t; const l = o.S[o.S.length - 1]; if (l && p.t - l.t > 400) o.S.push({ ...l, t: p.t - 60 }); o.S.push(p); if (o.S.length > 60) o.S.shift(); }   // stood still: blend over the last step only
  }
  send(now) {
    const P = this.play, k = P.inKind === 'car' || P.inKind === 'heli' ? P.inKind : 'walker', s = P.current, q = s.pose ? s.pose(1) : s;
    const b = encodePose({ mode: k, veh: k === 'car' ? P.model : k === 'heli' ? Math.max(0, this.helis.indexOf(P.vehicles[1].spec)) : 0, x: q.x ?? s.x, y: q.y ?? s.y, z: q.z ?? s.z, h: q.h ?? s.h, v: s.v || 0, pitch: k === 'walker' ? 0 : q.pitch, roll: k === 'walker' ? 0 : q.roll });
    const key = String(new Uint8Array(b)); if (key === this.sent) return; this.sentT = now;
    if (this.afk) { if (this.sent) { this.afk = false; this.connect(); } return; }
    this.sent = key; if (this.id && this.ws.readyState === 1) this.ws.send(b);
  }
  /** per rendered frame, after play.frame(): dt real seconds (0 while paused), cam, light rgb of the hour */
  update(now, dt, cam, light) {
    const P = this.play, cars = P.ambient.remote, helis = P.pads ? P.pads.remote : []; cars.length = helis.length = 0;
    if (now - this.sentT > SEND) this.send(now);
    if (this.id && now - this.metaT > 2000) { this.metaT = now; const m = this.metaNow(); if (m !== this.meta) { this.meta = m; this.ws.send(JSON.stringify({ t: 'meta', ...JSON.parse(m) })); } }
    if (this.id && now > this.probeT && location.protocol === 'https:') { const age = now - this.joinT; this.probeT = now + Math.min((age < 60000 ? 2500 : age < RENEW ? 20000 : 4000) * (0.7 + Math.random() * 0.6), age < RENEW ? RENEW - age : 9e9); this.probe(age >= RENEW); }
    if (this.lostT && now - this.lostT > 4000 && this.others.size) for (const id of [...this.others.keys()]) this.drop(id);   // short reconnects keep the others where they were
    const T = now + (this.off ?? 0) - DELAY; this.seen = [];
    for (const o of this.others.values()) {
      const s = sampleAt(o.S, T), d = s ? Math.hypot(s.x - cam.position.x, s.z - cam.position.z) : 1e9, on = d < VIEW, foot = on && s.mode === 'walker'; let top = 2.1;
      if (s) this.seen.push([s.x, s.z, o.name]);
      if (foot) this.walk(o, s, dt, light); if (o.av) o.av.mesh.visible = foot;
      if (on && !foot) {
        o.M.compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(s.pitch, s.h + Math.PI, s.roll, 'YXZ')), new THREE.Vector3(1, 1, 1)); o.x = s.x; o.y = s.y; o.z = s.z; o.h = s.h; o.v = s.v;
        if (s.mode === 'heli') { const m = Math.min(s.veh, this.helis.length - 1); if (m >= 0) { o.m = m; o.R.makeRotationY(now * 0.03 % (2 * Math.PI)).premultiply(o.M); helis.push(o); top = this.helis[m].dims.height + 0.8; } }
        else if (P.roads[s.veh]) { o.m = s.veh; cars.push(o); top = P.roads[s.veh].dims.height + 0.7; }
      }
      const tag = on && d < LABEL; if (tag && !o.tag) this.label(o); if (o.tag && (o.tag.visible = !!tag)) o.tag.position.set(s.x, s.y + top, s.z);
    }
    const txt = this.id ? t('En línea: {0}', this.others.size + 1) : t('Sin conexión'); if (txt !== this.txt) this.el.textContent = this.txt = txt;
  }
  /** someone on foot: their own outfit (from their id), the player's walk cycle at their speed */
  walk(o, s, dt, light) {
    if (!o.av) {
      const st = this.peds.styles; o.av = new Avatar(resolvePed(this.peds, st[o.id % st.length].id, 300 + o.id * 37)); this.scene.add(o.av.mesh);
      o.pl = Object.assign(Object.create(Player.prototype), { w: this.walker, v: 0, vy: 0, ph: 0, spin: 0, cr: 0, slope: 0, fall: 0, air: false, act: null });
    }
    const p = o.pl, m = o.av.mesh; p.v += (Math.abs(s.v) - p.v) * Math.min(1, dt * 10);
    const A = p.stride; if (A > 0) p.ph += 2 * Math.PI * (0.6 - 0.2 * Math.max(0, p.gait - 1)) / (2 * A) * p.v * dt;
    m.position.set(s.x, s.y, s.z); m.rotation.set(0, s.h + Math.PI, 0, 'YXZ'); if (light) o.av.mat.color.setRGB(...light);
    o.av.update(dt, o.av.walker(p, s.y < 0.3 && (this.play.ambient.ground.terrain(s.x, s.z)?.y ?? 1) < 0.3));
  }
}
