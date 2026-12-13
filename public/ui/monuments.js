// Small monuments with no hand-made zone (data/monuments.json, scripts/monuments.mjs: OSM, ODbL): fountains with water and a jet, statues and
// busts on plinths, old cannons, water towers, wayside crosses, and a bell gable with its bell and cross on chapels that have no model.
// Each is one merged low-poly mesh; the nearest MAX within VIEW m are built, at most 2 per tick.
// shortcut: generic shape per kind, not each monument's real form (needs photos or scans), when to upgrade: per-monument models for the famous ones.
import * as THREE from 'three';
import { Builder, makeLowpolyMaterial } from '../lowpoly.js';
import { nearest } from './shops.js';

const VIEW = 320, STONE = '#cfc6b4', DARK = '#8f877a', BRONZE = '#5b4a33', VERDI = '#4f7466', WATER = '#3f86a8', LIME = '#f1ece0';
const cyl = (b, x, z, r, y0, y1, n = 10) => b.loft([[y0, x, z, r, r], [y1, x, z, r, r]], n);

/** figure on a plinth: standing figure, or a bust when the name says so */
function statue(b, name, s) {
  const bust = /busto|cabeza/i.test(name), ph = bust ? 1.5 : 1.2;
  b.style(DARK).box(-0.75, 0.75, 0, 0.18, -0.75, 0.75); b.style(STONE).box(-0.55, 0.55, 0.18, ph, -0.55, 0.55); b.style(DARK).box(-0.62, 0.62, ph, ph + 0.1, -0.62, 0.62);
  const y = ph + 0.1, col = s & 1 ? BRONZE : VERDI;
  if (bust) { b.style(col).loft([[y, 0, 0, 0.32, 0.2], [y + 0.35, 0, 0, 0.3, 0.18], [y + 0.45, 0, 0, 0.1, 0.1], [y + 0.55, 0, 0, 0.12, 0.12], [y + 0.85, 0, 0.02, 0.13, 0.14], [y + 0.95, 0, 0, 0, 0]], 8); return; }
  b.style(col);
  for (const x of [-0.12, 0.12]) b.loft([[y, x, 0.04, 0.09, 0.13], [y + 0.85, x, 0, 0.1, 0.1]], 6);   // legs
  b.loft([[y + 0.8, 0, 0, 0.24, 0.15], [y + 1.4, 0, 0, 0.27, 0.16], [y + 1.5, 0, 0, 0.08, 0.08], [y + 1.55, 0, 0, 0.09, 0.09], [y + 1.8, 0, 0.01, 0.11, 0.12], [y + 1.88, 0, 0, 0, 0]], 8);   // body and head
  const up = s & 2;   // one arm raised (a gesture), the other down
  b.loft([[y + 1.38, -0.3, 0, 0.06, 0.06], [y + 0.85, -0.33, 0.04, 0.05, 0.05]], 5);
  b.loft([[y + 1.38, 0.3, 0, 0.06, 0.06], up ? [y + 1.95, 0.42, 0.1, 0.05, 0.05] : [y + 0.85, 0.33, 0.04, 0.05, 0.05]], 5);
}

/** round or octagonal basin, water, a stone column and a jet */
function fountain(b, size, glow, s) {
  const r = Math.max(1.4, size), n = s & 1 ? 8 : 16;
  b.style(STONE).loft([[0, 0, 0, r, r], [0.55, 0, 0, r, r], [0.55, 0, 0, r - 0.22, r - 0.22], [0.15, 0, 0, r - 0.22, r - 0.22]], n, [], [false, true]);
  b.style(STONE).loft([[0.1, 0, 0, 0.32, 0.32], [1.1, 0, 0, 0.2, 0.2], [1.25, 0, 0, 0.75, 0.75], [1.4, 0, 0, 0.75, 0.75], [1.4, 0, 0, 0.62, 0.62], [1.3, 0, 0, 0.62, 0.62]], 10, [], [true, false]);
  b.style(STONE).loft([[1.4, 0, 0, 0.12, 0.12], [1.85, 0, 0, 0.1, 0.1], [1.95, 0, 0, 0.18, 0.18], [2.05, 0, 0, 0, 0]], 8);
  glow.style(WATER).loft([[0.45, 0, 0, r - 0.22, r - 0.22], [0.45, 0, 0, 0, 0]], n, [], [false, false]);   // basin surface
  glow.style('#9fd3e8').loft([[1.32, 0, 0, 0.6, 0.6], [1.32, 0, 0, 0, 0]], 10, [], [false, false]);
  glow.style('#cfeaf5').loft([[2.0, 0, 0, 0.05, 0.05], [2.7, 0, 0, 0.03, 0.03], [2.85, 0, 0, 0, 0]], 6);   // the jet
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4, x = Math.sin(a), z = Math.cos(a); glow.style('#bfe3f1').loft([[1.25, x * 0.7, z * 0.7, 0.03, 0.03], [0.6, x * 1.0, z * 1.0, 0.04, 0.04], [0.45, x * 1.05, z * 1.05, 0, 0]], 5); }   // spouts falling into the basin
}

function cannon(b) {
  b.style(STONE).box(-1.1, 1.1, 0, 0.35, -0.6, 0.6);
  b.style('#5a4632').box(-0.7, 0.5, 0.35, 0.75, -0.3, 0.3);
  b.style('#2e3034').cylX(-0.1, 0.95, 0, 0.17, 1.9, 10); b.style('#2e3034').cylX(-0.95, 0.95, 0, 0.22, 0.25, 10);
  for (const z of [-0.36, 0.36]) b.style('#3d2f22').box(-0.15, 0.15, 0.35, 0.95, z - 0.05, z + 0.05);
}

function waterTower(b, s) {
  const h = 18 + (s % 5), c = '#d9d4c8';
  b.style(c).loft([[0, 0, 0, 2.2, 2.2], [h, 0, 0, 1.6, 1.6]], 12);
  b.style(LIME).loft([[h, 0, 0, 1.6, 1.6], [h + 1.2, 0, 0, 4.6, 4.6], [h + 5, 0, 0, 4.8, 4.8], [h + 5.6, 0, 0, 4.2, 4.2], [h + 6.2, 0, 0, 0.4, 0.4]], 14);
  b.style('#8d8a84').box(-0.4, 0.4, 0, 2.1, 2.05, 2.3);   // door
  b.style('#b9b2a4').loft([[h + 5.2, 0, 0, 4.85, 4.85], [h + 5.4, 0, 0, 4.85, 4.85]], 14);
}

function cross(b) {
  b.style(DARK).box(-1, 1, 0, 0.25, -1, 1); b.style(STONE).box(-0.7, 0.7, 0.25, 0.5, -0.7, 0.7); b.style(STONE).box(-0.4, 0.4, 0.5, 0.75, -0.4, 0.4);
  b.style(LIME).box(-0.12, 0.12, 0.75, 4.2, -0.12, 0.12); b.style(LIME).box(-0.85, 0.85, 3.1, 3.35, -0.12, 0.12);
}

function tower(b, size) {
  const w = Math.max(2.5, size);
  b.style(STONE).box(-w, w, 0, 14, -w, w); b.style(DARK).box(-w - 0.2, w + 0.2, 14, 14.5, -w - 0.2, w + 0.2);
  for (const x of [-w + 0.3, w - 0.7]) for (const z of [-w + 0.3, w - 0.7]) b.style(STONE).box(x, x + 0.4, 14.5, 15.3, z, z + 0.4);
}

/** bell gable (espadaña) set into the top of the street wall: two piers, a lintel with a stepped crown, a bronze bell, an iron cross */
function belfry(b, top) {
  const y = top, w = 1.5, z0 = -0.55, z1 = -0.1;
  b.style(LIME).box(-w, -0.95, y, y + 2.6, z0, z1); b.style(LIME).box(0.95, w, y, y + 2.6, z0, z1);
  b.style(LIME).box(-w, w, y + 2.6, y + 3.0, z0, z1); for (const [k, h] of [[1.1, 3.3], [0.7, 3.6], [0.32, 3.85]]) b.style(LIME).box(-k, k, y + 3.0, y + h, z0, z1);   // stepped crown
  b.style('#b8862f').box(-w - 0.08, w + 0.08, y - 0.05, y + 0.08, z0 - 0.05, z1 + 0.05);   // ochre band, Andalusian whitewash
  b.style(BRONZE).loft([[y + 0.9, 0, (z0 + z1) / 2, 0.42, 0.42], [y + 1.25, 0, (z0 + z1) / 2, 0.36, 0.36], [y + 2.05, 0, (z0 + z1) / 2, 0.2, 0.2], [y + 2.15, 0, (z0 + z1) / 2, 0, 0]], 10);
  b.style('#6a5a44').box(-0.95, 0.95, y + 2.12, y + 2.22, z0 + 0.1, z1 - 0.1);
  b.style('#2b2b2b').box(-0.04, 0.04, y + 3.8, y + 4.7, -0.36, -0.28); b.style('#2b2b2b').box(-0.25, 0.25, y + 4.35, y + 4.43, -0.36, -0.28);
}

const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** -> { b, glow } Builders for one item, in its local frame (yaw 0 = facing +z) */
export function parts([x, z, kind, name, , size = 1, top = 0]) {
  const b = new Builder(), glow = new Builder(), s = hash(name + x.toFixed(0) + z.toFixed(0));
  if (kind === 'fountain') fountain(b, size, glow, s); else if (kind === 'statue') statue(b, name, s); else if (kind === 'cannon') cannon(b);
  else if (kind === 'water_tower') waterTower(b, s); else if (kind === 'cross') cross(b); else if (kind === 'tower') tower(b, size); else if (kind === 'belfry') belfry(b, top);
  return { b, glow };
}

let MAT = null, WMAT = null;
export class Monuments {
  constructor(scene, data, cells, max = 24) { this.scene = scene; this.items = data.items; this.cells = cells; this.max = max; this.sp = new Map(); this.T = 0; }
  build(i, y) {
    const it = this.items[i], { b, glow } = parts(it), G = new THREE.Group();
    MAT ??= makeLowpolyMaterial(); WMAT ??= new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.85 });
    if (b.pos.length) G.add(new THREE.Mesh(b.geometry(), MAT)); if (glow.pos.length) G.add(new THREE.Mesh(glow.geometry(), WMAT));
    G.position.set(it[0], y, it[1]); G.rotation.y = it[4] || 0; this.scene.add(G); return G;
  }
  drop(g) { this.scene.remove(g); g.traverse(o => o.isMesh && o.geometry.dispose()); }
  update(dt, cam) {
    if ((this.T -= dt) > 0) return; this.T = 0.6;
    const p = cam.position, want = new Set(nearest(this.items, p.x, p.z, VIEW, this.max));
    for (const [i, g] of this.sp) if (!want.has(i)) { this.drop(g); this.sp.delete(i); }
    let built = 0;
    for (const i of want) {
      if (this.sp.has(i)) continue; if (built >= 2) { this.T = 0.1; break; }
      const [x, z, kind, , yaw = 0] = this.items[i], o = kind === 'belfry' ? 1.5 : 0, y = this.cells.ground.terrain(x + Math.sin(yaw) * o, z + Math.cos(yaw) * o)?.y; if (y == null) continue;   // belfry: the pavement in front of the wall
      this.sp.set(i, this.build(i, y)); built++;
    }
  }
}
