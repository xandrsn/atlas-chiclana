// Signs of the notable businesses (data/businesses.json, scripts/businesses.mjs: OSM, ODbL) as boards fixed flat on their street wall, over the door,
// like a real shop sign: their real name in plain lettering on the colour of their kind (no logos, no brand trade dress). Nearest MAX within VIEW m.
// shortcut: name + kind colour, not each shop's real look (that needs street photos per shop), when to upgrade: a licensed street-level imagery source.
import * as THREE from 'three';
import { t } from './i18n.js';
import { Builder, makeLowpolyMaterial } from '../lowpoly.js';

const VIEW = 170, MAX = 40, KEY = 'v2.shops', BIG = { supermarket: 1, mall: 1, hotel: 1, cinema: 1 };
export const KINDS = {
  supermarket: ['Supermercado', '#3d7bc8'], mall: ['Centro comercial', '#3d7bc8'], shop: ['Tienda', '#3d7bc8'], restaurant: ['Restaurante', '#c8553d'],
  cafe: ['Cafetería', '#a0603a'], bar: ['Bar', '#c8553d'], fast_food: ['Comida rápida', '#c8553d'], ice_cream: ['Heladería', '#d27aa0'],
  hotel: ['Hotel', '#6a4fa0'], pharmacy: ['Farmacia', '#2f9a5a'], bank: ['Banco', '#4a5a6a'], cinema: ['Cine', '#3a3456'],
};
/** pure: indices of the n nearest items within r of (x, z), nearest first */
export function nearest(items, x, z, r, n) {
  const c = []; for (let i = 0; i < items.length; i++) { const d = Math.hypot(items[i][0] - x, items[i][1] - z); if (d < r) c.push([d, i]); }
  return c.sort((a, b) => a[0] - b[0]).slice(0, n).map(e => e[1]);
}

/** pure: where the board goes: centre [x, y, z] 0.4 m out of the wall (clear of the baked sills and shop windows), its yaw, width and height (bottom >= 2.4 m so a walker passes under) */
export function boardPose(item, base) {
  const [x, z, , kind, yaw = 0, w = 4, top = 3.4] = item, big = !!BIG[kind], h = big ? 1.2 : 0.75;
  const y = base + Math.max(2.4 + h / 2, Math.min(top - h / 2 - 0.15, big ? 4.6 : 3.1));
  return { x: x + Math.sin(yaw) * 0.4, y, z: z + Math.cos(yaw) * 0.4, yaw, w: Math.min(w, big ? 9 : 4.5), h };
}

const EAT = { restaurant: 1, cafe: 1, bar: 1, ice_cream: 1, fast_food: 1 }, TOTEM = { fast_food: 1, supermarket: 1, mall: 1, cinema: 1 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** sloped slab across x0..x1 from the wall (z 0, height yi) out to z = d at height yo, t thick */
function slab(b, x0, x1, yi, d, yo, t = 0.04) { const z0 = -0.4, y0 = yi + (yi - yo) * 0.4 / d; b.hexa([V(x0, y0, z0), V(x1, y0, z0), V(x0, y0 + t, z0), V(x1, y0 + t, z0), V(x0, yo, d), V(x1, yo, d), V(x0, yo + t, d), V(x1, yo + t, d)]); }
function table(b, x, z, cloth) {   // bistro table, two chairs, a parasol
  b.style('#3a3a3a').box(x - 0.03, x + 0.03, 0, 0.72, z - 0.03, z + 0.03); b.style(cloth).box(x - 0.36, x + 0.36, 0.72, 0.76, z - 0.36, z + 0.36);
  for (const s of [-1, 1]) { const cx = x + s * 0.62; b.style('#6b4a2e').box(cx - 0.21, cx + 0.21, 0.42, 0.46, z - 0.2, z + 0.2); b.box(cx + s * 0.17, cx + s * 0.21, 0.46, 0.9, z - 0.2, z + 0.2); for (const dz of [-0.17, 0.17]) b.box(cx - 0.02, cx + 0.02, 0, 0.42, z + dz - 0.02, z + dz + 0.02); }
  b.style('#d8d2c4').box(x - 0.025, x + 0.025, 0.76, 2.25, z - 0.025, z + 0.025); b.style('#f2ead8').box(x - 1.1, x + 1.1, 2.18, 2.3, z - 1.1, z + 1.1, undefined, 0.15, 0.15);
}
/** pure: the dressing of a storefront in board space (x along the wall, z out of it, y up from the pavement), one Builder.
 *  kind decides it: striped awning + terrace (places to eat), blade cross (pharmacy), cash machine (bank), flag poles (hotel). wide: room for tables */
export function frontParts(kind, w, col, wide, top = 2.95) {   // top: height of the awning at the wall (under the name board)
  const b = new Builder(), h = w / 2, yi = Math.min(2.95, top), yo = yi - 0.35;
  if (EAT[kind]) {
    const n = Math.max(2, Math.round(w / 0.5)), sw = w / n;   // stripes about 50 cm
    for (let i = 0; i < n; i++) { b.style(i % 2 ? '#f4efe4' : col); slab(b, -h + i * sw, -h + (i + 1) * sw, yi, 1.3, yo); b.box(-h + i * sw, -h + (i + 1) * sw, yo - 0.2, yo, 1.28, 1.32); }   // canvas + valance
    b.style('#2e2e2e'); for (const x of [-h, h]) b.box(x - 0.02, x + 0.02, yo, yi, -0.4, 1.3);   // folding arms
    if (wide && kind !== 'fast_food') for (let x = -h + 1.0; x <= h - 1.0; x += 2.6) table(b, x, 2.6, kind === 'cafe' ? '#e9e2d0' : '#f4f1ea');
  }
  if (kind === 'bank') { b.style('#59616b').box(-0.45, 0.45, 0.85, 1.85, -0.4, 0.12); b.style('#151a20').box(-0.3, 0.3, 1.35, 1.7, 0.12, 0.13); b.style('#30363d').box(-0.35, 0.35, 1.0, 1.2, 0.12, 0.3); }
  if (kind === 'hotel') for (const x of [-2.2, 0, 2.2]) { b.style('#cfcfcf').box(x - 0.04, x + 0.04, 0, 7, 1.0, 1.08); b.style(['#c60b1e', '#0b7a3e', '#1f4fa0'][(x / 2.2 + 1) | 0]).box(x + 0.04, x + 1.3, 5.9, 6.8, 1.03, 1.05); }
  return b;
}
/** metres to push a board out along (sin yaw, cos yaw) so it sits on the outermost wall face crossing that line within 4 m and between
 *  y + 1 and y + 3 (the OSM point is often inside the building, behind the real facade); 0 when no wall is found. solid: camera/solid.js */
export function wallOffset(solid, x, z, yaw, y) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw); let best = -Infinity;
  solid?.near(x, z, 4, (g, k, ox, oz) => {
    if (g[k + 5] <= y + 1 || g[k + 4] >= y + 3) return false;
    const ax = g[k] + ox - x, az = g[k + 1] + oz - z, ex = g[k + 2] + ox - x - ax, ez = g[k + 3] + oz - z - az, den = dx * ez - dz * ex; if (Math.abs(den) < 1e-6) return false;
    const t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den; if (u >= 0 && u <= 1 && t > -4 && t < 4 && t > best) best = t; return false;
  });
  return Number.isFinite(best) ? best : 0;
}
const glow = c => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
let FRONT_MAT = null;

export class ShopLabels {
  constructor(scene, data, cells, solid = null) {
    this.scene = scene; this.solid = solid; this.items = data.items; this.cells = cells; this.sp = new Map(); this.T = 0;
    try { this.on = localStorage.getItem(KEY) !== 'false'; } catch { this.on = true; }
  }
  set(v) { this.on = !!v; try { localStorage.setItem(KEY, String(this.on)); } catch {} if (!this.on) for (const s of this.sp.values()) s.visible = false; }
  board(i, base) {
    const it = this.items[i], o = wallOffset(this.solid, it[0], it[1], it[4] || 0, base), P = boardPose(o ? [it[0] + Math.sin(it[4] || 0) * o, it[1] + Math.cos(it[4] || 0) * o, ...it.slice(2)] : it, base), [, , name, kind] = this.items[i], col = (KINDS[kind] || KINDS.shop)[1], c = document.createElement('canvas'), g = c.getContext('2d');
    c.height = 128; c.width = Math.min(2048, Math.round(128 * P.w / P.h)); g.fillStyle = col; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#00000033'; g.fillRect(0, c.height - 14, c.width, 14); g.strokeStyle = '#fbf6ec'; g.lineWidth = 6; g.strokeRect(9, 9, c.width - 18, c.height - 18);
    let px = 74; const font = () => `700 ${px}px Verdana, sans-serif`; g.font = font(); while (px > 22 && g.measureText(name).width > c.width - 44) { px -= 4; g.font = font(); }
    g.fillStyle = '#fbf6ec'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, c.width / 2, c.height / 2 + 2);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(P.w, P.h), new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2 }));   // unlit: reads as a lit sign at night too
    const G = new THREE.Group(); G.position.set(P.x, base, P.z); G.rotation.y = P.yaw; m.position.set(0, P.y - base, 0); G.add(m);
    const yaw = P.yaw, gy = d => this.cells.ground.terrain(P.x + Math.sin(yaw) * d, P.z + Math.cos(yaw) * d)?.y ?? -1e9;
    const wide = Math.abs(gy(3.8) - base) < 0.06 && Math.abs(gy(2.4) - base) < 0.06;   // flat pavement 3.8 m out: no kerb (road) under the tables
    const parts = frontParts(kind, P.w, col, wide, P.y - base - P.h / 2 - 0.04); if (parts.pos.length) { FRONT_MAT ??= makeLowpolyMaterial(); G.add(new THREE.Mesh(parts.geometry(), FRONT_MAT)); }
    if (kind === 'pharmacy') {   // the green cross of every Spanish pharmacy, as a blade sign: lit
      const c = new THREE.Group(), mat = glow('#19c35a'); for (const [a, b2] of [[0.9, 0.3], [0.3, 0.9]]) c.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, b2, a), mat));
      c.position.set(P.w / 2 + 0.3, P.y - base + 0.5, 0.6); G.add(c);
    }
    if (TOTEM[kind]) {   // roadside pylon with the same name board, both faces, lit
      const T = new THREE.Group(), q = Math.min(2.4, P.w * 0.5); T.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 5.2, 0.22), glow('#8a8f96'))); T.children[0].position.y = 2.6;
      for (const s of [1, -1]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(q * 2, q * 2 * P.h / P.w * 1.6), m.material); f.position.set(0, 5.2 + q * P.h / P.w * 1.6, s * 0.13); if (s < 0) f.rotation.y = Math.PI; T.add(f); }
      T.add(new THREE.Mesh(new THREE.BoxGeometry(q * 2 + 0.12, q * 2 * P.h / P.w * 1.6 + 0.12, 0.24), glow('#2a2d31'))); T.children.at(-1).position.y = T.children[1].position.y;
      T.position.set(P.w / 2 + 1.2, 0, 1.6); T.rotation.y = Math.PI / 2; G.add(T);
    }
    this.scene.add(G); return G;
  }
  update(dt, cam) {
    if (!this.on || (this.T -= dt) > 0) return; this.T = 0.5;
    const p = cam.position, want = new Set(nearest(this.items, p.x, p.z, VIEW, MAX));
    for (const [i, s] of this.sp) if (!want.has(i)) { this.scene.remove(s); s.traverse(o => { if (!o.isMesh) return; o.geometry.dispose(); if (o.material !== FRONT_MAT) { o.material.map?.dispose(); o.material.dispose(); } }); this.sp.delete(i); }
    for (const i of want) {
      if (this.sp.has(i)) { this.sp.get(i).visible = true; continue; }
      const [x, z, , , yaw = 0] = this.items[i], y = this.cells.ground.terrain(x + Math.sin(yaw) * 1.5, z + Math.cos(yaw) * 1.5)?.y; if (y == null) continue;   // pavement in front of the door
      this.sp.set(i, this.board(i, y));
    }
  }
}
