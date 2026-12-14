// Storefronts of the businesses (data/businesses.json, scripts/businesses.mjs: OSM, ODbL): a lit lightbox with the real name and a drawn pictogram
// on their street wall over the door, a projecting blade sign, the roller-shutter box, and the street dressing of the trade (terraces, fruit crates,
// butane bottles, barber pole, trolleys, feather flags, hotel canopy, neon). Items with no wall (w = 0) get a roadside pole sign. No logos or brand trade dress.
// Nearest MAX within VIEW m (MAX from data/quality.json "shops"). Pictogram textures are shared per kind; name textures are per shop.
// shortcut: look by trade, not each shop's real facade (needs street photos per shop), when to upgrade: a licensed street-level imagery source.
import * as THREE from 'three';
import { Builder, makeLowpolyMaterial } from '../lowpoly.js';

const VIEW = 170, KEY = 'v2.shops', BIG = { supermarket: 1, mall: 1, hotel: 1, cinema: 1 };
/** kind -> [label (i18n key), colours (one is picked per name)] */
export const KINDS = {
  supermarket: ['Supermercado', ['#3d7bc8', '#1f8a4c', '#d2402e']], mall: ['Centro comercial', ['#3d7bc8', '#2c3e50']], shop: ['Tienda', ['#3d7bc8', '#5a6b7c', '#8a4f9e']],
  restaurant: ['Restaurante', ['#c8553d', '#7a2e22', '#2f4a3a', '#1e2a38']], cafe: ['Cafetería', ['#a0603a', '#5b3a24', '#2f5a4a']], bar: ['Bar', ['#c8553d', '#8a1d24', '#1f3a5a']],
  fast_food: ['Comida rápida', ['#d2402e', '#e0a020']], ice_cream: ['Heladería', ['#d27aa0', '#5bb0c8']], hotel: ['Hotel', ['#6a4fa0', '#1e2a38', '#7a2e22']],
  pharmacy: ['Farmacia', ['#2f9a5a']], bank: ['Banco', ['#4a5a6a', '#1d4f8a', '#b0302a']], cinema: ['Cine', ['#3a3456']], nightclub: ['Discoteca', ['#1a1030', '#2a0f3a']],
  bakery: ['Panadería', ['#b07a3a', '#7a4a22', '#c89a4a']], butcher: ['Carnicería', ['#9a2222', '#7a1a1a']], fishmonger: ['Pescadería', ['#1f6fa0', '#2a8a9a']],
  greengrocer: ['Frutería', ['#3a8a3a', '#6a9a2a']], convenience: ['Alimentación', ['#2f6fb0', '#d2402e', '#3a8a3a']], clothes: ['Moda', ['#222222', '#6a4a8a', '#b04a6a', '#d8d2c8']],
  hairdresser: ['Peluquería', ['#2a2a2a', '#b05a8a', '#8a6a4a']], optician: ['Óptica', ['#1d4f8a', '#2a2a2a']], jewelry: ['Joyería', ['#1a1a1a', '#3a2a4a']],
  books: ['Librería', ['#6a3a2a', '#2a4a6a']], electronics: ['Electrónica', ['#1a5ab0', '#2a2a2a']], hardware: ['Ferretería', ['#d27a1a', '#c0392b']],
  furniture: ['Muebles', ['#6a5a4a', '#3a4a5a']], garden: ['Jardinería', ['#3a7a2a']], sports: ['Deportes', ['#1a4ab0', '#c0392b', '#1a1a1a']], cars: ['Concesionario', ['#2a2a2a', '#1d4f8a', '#b0302a']],
};
const DARK = { restaurant: 1, hotel: 1, jewelry: 1, nightclub: 1, cinema: 1 };   // gold serif on a dark board reads "established" for these trades
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
export const colourOf = (kind, name) => { const c = (KINDS[kind] || KINDS.shop)[1]; return c[hash(name) % c.length]; };

/** pure: indices of the n nearest items within r of (x, z), nearest first */
export function nearest(items, x, z, r, n) {
  const c = []; for (let i = 0; i < items.length; i++) { const d = Math.hypot(items[i][0] - x, items[i][1] - z); if (d < r) c.push([d, i]); }
  return c.sort((a, b) => a[0] - b[0]).slice(0, n).map(e => e[1]);
}

/** pure: where the board goes: centre [x, y, z] 0.4 m out of the wall (clear of the baked sills and shop windows), its yaw, width and height (bottom >= 2.4 m so a walker passes under).
 *  w = 0 (no wall): a pole sign at the point, board 4.2 m up */
export function boardPose(item, base) {
  const [x, z, , kind, yaw = 0, w = 4, top = 3.4] = item, big = !!BIG[kind];
  if (!w) return { x, y: base + 4.2, z, yaw, w: big ? 3.6 : 2.6, h: big ? 1.4 : 1.05, pole: true };
  const h = big ? 1.2 : 0.75, y = base + Math.max(2.4 + h / 2, Math.min(top - h / 2 - 0.15, big ? 4.6 : 3.1));
  return { x: x + Math.sin(yaw) * 0.4, y, z: z + Math.cos(yaw) * 0.4, yaw, w: Math.min(w, big ? 9 : 4.5), h };
}

// ---- pictograms: white vector drawings on a 128 px square (canvas 2D), one per kind
const ICON = {
  pharmacy: g => { g.fillRect(48, 18, 32, 92); g.fillRect(18, 48, 92, 32); },
  cafe: g => { g.beginPath(); g.roundRect(26, 52, 58, 50, [0, 0, 22, 22]); g.fill(); g.lineWidth = 9; g.beginPath(); g.arc(88, 72, 13, -1.4, 1.4); g.stroke(); g.fillRect(20, 106, 76, 8); g.lineWidth = 6; for (const x of [42, 58, 74]) { g.beginPath(); g.moveTo(x, 44); g.bezierCurveTo(x - 9, 34, x + 9, 26, x, 14); g.stroke(); } },
  restaurant: g => { g.fillRect(36, 14, 7, 36); g.fillRect(48, 14, 7, 36); g.fillRect(60, 14, 7, 36); g.beginPath(); g.roundRect(36, 44, 31, 14, 6); g.fill(); g.fillRect(46, 50, 11, 64); g.beginPath(); g.moveTo(84, 14); g.quadraticCurveTo(104, 40, 92, 66); g.lineTo(92, 114); g.lineTo(82, 114); g.closePath(); g.fill(); },
  bar: g => { g.beginPath(); g.moveTo(22, 22); g.lineTo(106, 22); g.lineTo(64, 66); g.closePath(); g.fill(); g.fillRect(60, 62, 8, 38); g.fillRect(40, 100, 48, 8); g.beginPath(); g.arc(92, 20, 10, 0, 7); g.fill(); },
  fast_food: g => { g.beginPath(); g.ellipse(64, 46, 46, 24, 0, Math.PI, 0); g.fill(); g.fillRect(16, 56, 96, 12); g.fillRect(20, 72, 88, 10); g.beginPath(); g.roundRect(18, 86, 92, 18, 9); g.fill(); },
  ice_cream: g => { g.beginPath(); g.moveTo(40, 58); g.lineTo(88, 58); g.lineTo(64, 120); g.closePath(); g.fill(); g.beginPath(); g.arc(64, 46, 26, 0, 7); g.fill(); },
  bakery: g => { g.beginPath(); g.ellipse(64, 70, 50, 26, -0.35, 0, 7); g.fill(); g.strokeStyle = '#00000055'; g.lineWidth = 6; for (const d of [-24, 0, 24]) { g.beginPath(); g.moveTo(54 + d, 58 + d * 0.4); g.lineTo(70 + d, 80 + d * 0.4); g.stroke(); } },
  butcher: g => { g.beginPath(); g.moveTo(20, 30); g.lineTo(84, 30); g.lineTo(84, 82); g.lineTo(20, 82); g.closePath(); g.fill(); g.fillRect(84, 46, 30, 14); g.fillStyle = '#00000055'; g.beginPath(); g.arc(34, 44, 6, 0, 7); g.fill(); },
  fishmonger: g => { g.beginPath(); g.ellipse(56, 64, 40, 22, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(90, 64); g.lineTo(118, 42); g.lineTo(118, 86); g.closePath(); g.fill(); g.fillStyle = '#00000066'; g.beginPath(); g.arc(34, 58, 5, 0, 7); g.fill(); },
  greengrocer: g => { g.beginPath(); g.arc(64, 74, 38, 0, 7); g.fill(); g.beginPath(); g.ellipse(80, 26, 20, 10, -0.6, 0, 7); g.fill(); g.fillRect(60, 22, 7, 22); },
  garden: g => { g.beginPath(); g.ellipse(46, 50, 26, 14, -0.8, 0, 7); g.fill(); g.beginPath(); g.ellipse(82, 50, 26, 14, 0.8, 0, 7); g.fill(); g.fillRect(60, 50, 8, 40); g.beginPath(); g.moveTo(36, 88); g.lineTo(92, 88); g.lineTo(84, 118); g.lineTo(44, 118); g.closePath(); g.fill(); },
  hairdresser: g => { g.lineWidth = 9; for (const y of [38, 90]) { g.beginPath(); g.arc(30, y, 16, 0, 7); g.stroke(); } g.beginPath(); g.moveTo(44, 46); g.lineTo(114, 84); g.moveTo(44, 82); g.lineTo(114, 44); g.stroke(); },
  optician: g => { g.lineWidth = 10; for (const x of [36, 92]) { g.beginPath(); g.arc(x, 66, 22, 0, 7); g.stroke(); } g.beginPath(); g.moveTo(58, 62); g.quadraticCurveTo(64, 52, 70, 62); g.stroke(); },
  jewelry: g => { g.beginPath(); g.moveTo(30, 46); g.lineTo(48, 24); g.lineTo(80, 24); g.lineTo(98, 46); g.lineTo(64, 108); g.closePath(); g.fill(); g.fillStyle = '#00000044'; g.fillRect(30, 44, 68, 5); },
  books: g => { g.beginPath(); g.moveTo(14, 30); g.quadraticCurveTo(40, 22, 62, 34); g.lineTo(62, 104); g.quadraticCurveTo(40, 92, 14, 100); g.closePath(); g.fill(); g.beginPath(); g.moveTo(114, 30); g.quadraticCurveTo(88, 22, 66, 34); g.lineTo(66, 104); g.quadraticCurveTo(88, 92, 114, 100); g.closePath(); g.fill(); },
  electronics: g => { g.beginPath(); g.moveTo(72, 10); g.lineTo(30, 72); g.lineTo(60, 72); g.lineTo(52, 118); g.lineTo(98, 52); g.lineTo(66, 52); g.closePath(); g.fill(); },
  hardware: g => { g.save(); g.translate(64, 64); g.rotate(-0.78); g.fillRect(-7, -10, 14, 62); g.fillRect(-30, -40, 60, 26); g.restore(); },
  clothes: g => { g.lineWidth = 8; g.beginPath(); g.arc(64, 30, 12, Math.PI, 2.2 * Math.PI); g.lineTo(64, 48); g.lineTo(112, 92); g.lineTo(16, 92); g.closePath(); g.stroke(); },
  sports: g => { g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 46, 0, 7); g.stroke(); g.beginPath(); for (let k = 0; k < 5; k++) { const a = k * 1.2566 - 1.57; g.lineTo(64 + Math.cos(a) * 18, 64 + Math.sin(a) * 18); } g.closePath(); g.fill(); },
  cars: g => { g.beginPath(); g.moveTo(10, 86); g.lineTo(14, 64); g.lineTo(36, 58); g.lineTo(50, 38); g.lineTo(86, 38); g.lineTo(102, 58); g.lineTo(118, 64); g.lineTo(118, 86); g.closePath(); g.fill(); g.fillStyle = '#00000088'; for (const x of [34, 94]) { g.beginPath(); g.arc(x, 88, 13, 0, 7); g.fill(); } },
  hotel: g => { g.fillRect(12, 40, 10, 70); g.fillRect(12, 78, 104, 12); g.fillRect(106, 64, 10, 46); g.beginPath(); g.arc(40, 64, 11, 0, 7); g.fill(); g.beginPath(); g.roundRect(56, 54, 60, 22, 8); g.fill(); },
  bank: g => { g.beginPath(); g.moveTo(64, 12); g.lineTo(116, 40); g.lineTo(12, 40); g.closePath(); g.fill(); for (const x of [22, 46, 74, 98]) g.fillRect(x, 48, 10, 50); g.fillRect(12, 102, 104, 12); },
  cinema: g => { g.fillRect(18, 26, 92, 76); g.fillStyle = '#00000088'; for (let x = 24; x < 106; x += 16) { g.fillRect(x, 30, 8, 8); g.fillRect(x, 90, 8, 8); } g.fillRect(28, 44, 72, 40); },
  nightclub: g => { g.lineWidth = 8; g.beginPath(); g.moveTo(44, 100); g.lineTo(44, 22); g.lineTo(96, 12); g.lineTo(96, 90); g.stroke(); for (const [x, y] of [[32, 100], [84, 90]]) { g.beginPath(); g.ellipse(x, y, 14, 10, -0.3, 0, 7); g.fill(); } },
  furniture: g => { g.fillRect(30, 14, 12, 96); g.fillRect(30, 62, 64, 12); g.fillRect(82, 62, 12, 48); g.fillRect(30, 14, 50, 12); },
  supermarket: g => { g.lineWidth = 8; g.beginPath(); g.moveTo(8, 22); g.lineTo(26, 22); g.lineTo(40, 82); g.lineTo(104, 82); g.lineTo(116, 38); g.lineTo(32, 38); g.stroke(); for (const x of [46, 96]) { g.beginPath(); g.arc(x, 102, 9, 0, 7); g.fill(); } },
  shop: g => { g.beginPath(); g.moveTo(24, 44); g.lineTo(104, 44); g.lineTo(110, 116); g.lineTo(18, 116); g.closePath(); g.fill(); g.lineWidth = 8; g.beginPath(); g.arc(64, 44, 22, Math.PI, 0); g.stroke(); },
};
ICON.mall = ICON.shop; ICON.convenience = ICON.supermarket;
const iconOf = kind => ICON[kind] || ICON.shop;
const ICONS = new Map(), SHARED = new Set();   // kind|colour -> shared blade texture (never disposed)
function iconTex(kind, col) {
  const k = kind + col; if (ICONS.has(k)) return ICONS.get(k);
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = kind === 'pharmacy' ? '#0c1a10' : col; g.fillRect(0, 0, 128, 128); g.fillStyle = g.strokeStyle = kind === 'pharmacy' ? '#29e070' : '#fbf6ec';
  g.save(); g.translate(14, 14); g.scale(100 / 128, 100 / 128); iconOf(kind)(g); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; ICONS.set(k, t); SHARED.add(t); return t;
}
/** the name board: kind colour (or dark + gold), pictogram on the left, the name in a serif (eat / stay) or a sans (shops) that shrinks to fit */
function nameTex(name, kind, col, w, h) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), dark = DARK[kind], bg = dark ? '#16130f' : col, fg = dark ? '#e6c37a' : '#fbf6ec';
  c.height = 128; c.width = Math.min(2048, Math.max(128, Math.round(128 * w / h)));
  g.fillStyle = bg; g.fillRect(0, 0, c.width, 128);
  g.fillStyle = '#ffffff18'; g.fillRect(0, 0, c.width, 40); g.fillStyle = '#00000038'; g.fillRect(0, 114, c.width, 14);   // backlit panel: brighter top, shadowed lip
  g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(10, 10, c.width - 20, 108);
  let x0 = 24; if (c.width > 300) { g.fillStyle = g.strokeStyle = fg; g.save(); g.translate(22, 18); g.scale(92 / 128, 92 / 128); iconOf(kind)(g); g.restore(); x0 = 124; }
  const serif = dark || kind === 'cafe' || kind === 'bakery', font = px => `${serif ? 'italic 700' : '800'} ${px}px ${serif ? 'Georgia, "Times New Roman", serif' : '"Arial Narrow", Arial, sans-serif'}`;
  let px = 76; g.font = font(px); while (px > 22 && g.measureText(name).width > c.width - x0 - 28) g.font = font(px -= 4);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, (x0 + c.width - 14) / 2, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

const EAT = { restaurant: 1, cafe: 1, bar: 1, ice_cream: 1, fast_food: 1 }, TOTEM = { fast_food: 1, supermarket: 1, mall: 1, cinema: 1 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const cyl = (b, x, z, r, y0, y1, n = 8) => b.loft([[y0, x, z, r, r], [y1, x, z, r, r]], n);
/** sloped slab across x0..x1 from the wall (z 0, height yi) out to z = d at height yo, t thick */
function slab(b, x0, x1, yi, d, yo, t = 0.04) { const z0 = -0.4, y0 = yi + (yi - yo) * 0.4 / d; b.hexa([V(x0, y0, z0), V(x1, y0, z0), V(x0, y0 + t, z0), V(x1, y0 + t, z0), V(x0, yo, d), V(x1, yo, d), V(x0, yo + t, d), V(x1, yo + t, d)]); }
function table(b, x, z, cloth, parasol) {   // bistro table, two chairs, a parasol
  b.style('#3a3a3a').box(x - 0.03, x + 0.03, 0, 0.72, z - 0.03, z + 0.03); b.style(cloth).box(x - 0.36, x + 0.36, 0.72, 0.76, z - 0.36, z + 0.36);
  for (const s of [-1, 1]) { const cx = x + s * 0.62; b.style('#6b4a2e').box(cx - 0.21, cx + 0.21, 0.42, 0.46, z - 0.2, z + 0.2); b.box(cx + s * 0.17, cx + s * 0.21, 0.46, 0.9, z - 0.2, z + 0.2); for (const dz of [-0.17, 0.17]) b.box(cx - 0.02, cx + 0.02, 0, 0.42, z + dz - 0.02, z + dz + 0.02); }
  b.style('#d8d2c4').box(x - 0.025, x + 0.025, 0.76, 2.25, z - 0.025, z + 0.025); b.style(parasol).loft([[2.05, x, z, 1.25, 1.25], [2.45, x, z, 0, 0]], 8);
}
function aframe(b, x, z) {   // chalkboard menu on the pavement
  b.style('#6b4a2e'); b.hexa([V(x - 0.3, 0, z + 0.22), V(x + 0.3, 0, z + 0.22), V(x - 0.3, 1.0, z + 0.02), V(x + 0.3, 1.0, z + 0.02), V(x - 0.3, 0, z + 0.26), V(x + 0.3, 0, z + 0.26), V(x - 0.3, 1.0, z + 0.06), V(x + 0.3, 1.0, z + 0.06)]);
  b.hexa([V(x - 0.3, 0, z - 0.22), V(x + 0.3, 0, z - 0.22), V(x - 0.3, 1.0, z - 0.02), V(x + 0.3, 1.0, z - 0.02), V(x - 0.3, 0, z - 0.26), V(x + 0.3, 0, z - 0.26), V(x - 0.3, 1.0, z - 0.06), V(x + 0.3, 1.0, z - 0.06)]);
  b.style('#1f2a24'); b.hexa([V(x - 0.25, 0.12, z + 0.265), V(x + 0.25, 0.12, z + 0.265), V(x - 0.25, 0.92, z + 0.07), V(x + 0.25, 0.92, z + 0.07), V(x - 0.25, 0.12, z + 0.27), V(x + 0.25, 0.12, z + 0.27), V(x - 0.25, 0.92, z + 0.075), V(x + 0.25, 0.92, z + 0.075)]);
  b.style('#e8e4da'); for (let i = 0; i < 4; i++) { const y = 0.75 - i * 0.15, zz = z + 0.07 + (0.92 - y) * 0.245 + 0.006; b.box(x - 0.17, x + 0.13 - (i % 2) * 0.1, y, y + 0.025, zz, zz + 0.004); }
}
function flagPole(b, x, z, col, h = 3.2) {   // feather flag
  b.style('#cfd2d6'); cyl(b, x, z, 0.025, 0, h, 5);
  b.style(col); b.hexa([V(x + 0.03, 0.9, z - 0.01), V(x + 0.62, 0.9, z - 0.01), V(x + 0.03, h, z - 0.01), V(x + 0.5, h - 0.25, z - 0.01), V(x + 0.03, 0.9, z + 0.01), V(x + 0.62, 0.9, z + 0.01), V(x + 0.03, h, z + 0.01), V(x + 0.5, h - 0.25, z + 0.01)]);
}

/** pure: the dressing of a storefront in board space (x along the wall, z out of it, y up from the pavement) -> { b: lit Builder, glow: unlit Builder }.
 *  kind decides it; wide: depth of flat pavement out of the front in m (room for tables / goods; true = 3.8, falsy = none); top: height of the awning at the wall (under the name board); seed: per shop */
export function frontParts(kind, w, col, wide, top = 2.95, seed = 0) {
  const b = new Builder(), glow = new Builder(), h = w / 2, yi = Math.min(2.95, top), yo = yi - 0.35, r = k => ((seed >>> (k * 3)) & 7) / 7;
  // roller-shutter box under the board, the door's grey frame: every Spanish shop has them
  b.style('#8c9095').box(-h + 0.1, h - 0.1, yi - 0.28, yi - 0.02, -0.4, -0.16);
  if (EAT[kind]) {
    const n = Math.max(2, Math.round(w / 0.5)), sw = w / n, plain = r(0) > 0.6;   // stripes about 50 cm, or a plain canvas
    for (let i = 0; i < n; i++) { b.style(plain || i % 2 ? (plain ? col : '#f4efe4') : col); slab(b, -h + i * sw, -h + (i + 1) * sw, yi, 1.3, yo); b.box(-h + i * sw, -h + (i + 1) * sw, yo - 0.2, yo, 1.28, 1.32); }   // canvas + valance
    b.style('#2e2e2e'); for (const x of [-h, h]) b.box(x - 0.02, x + 0.02, yo, yi, -0.4, 1.3);   // folding arms
    if (wide && kind !== 'fast_food') { const tz = wide === true ? 2.6 : Math.min(2.6, wide - 0.6); const par = r(1) > 0.5 ? '#f2ead8' : col; for (let x = -h + 1.0; x <= h - 1.0; x += 2.6) table(b, x, tz, kind === 'cafe' ? '#e9e2d0' : '#f4f1ea', par); }
    if (kind !== 'fast_food') aframe(b, h - 0.35, 0.5);
  }
  if (kind === 'bank') { b.style('#59616b').box(-0.45, 0.45, 0.85, 1.85, -0.4, 0.12); b.style('#151a20').box(-0.3, 0.3, 1.35, 1.7, 0.12, 0.13); b.style('#30363d').box(-0.35, 0.35, 1.0, 1.2, 0.12, 0.3); glow.style('#7ec8ff').box(-0.28, 0.28, 1.37, 1.68, 0.13, 0.135); }
  if (kind === 'hotel') {
    for (const x of [-2.2, 0, 2.2]) { b.style('#cfcfcf').box(x - 0.04, x + 0.04, 0, 7, 1.0, 1.08); b.style(['#c60b1e', '#0b7a3e', '#1f4fa0'][(x / 2.2 + 1) | 0]).box(x + 0.04, x + 1.3, 5.9, 6.8, 1.03, 1.05); }
    const cw = Math.min(1.6, h - 0.2); b.style('#22262b').box(-cw, cw, yi - 0.25, yi - 0.05, -0.4, 2.4); b.style('#b9bdc2'); for (const x of [-cw + 0.05, cw - 0.05]) cyl(b, x, 2.3, 0.04, 0, yi - 0.25, 6);   // entrance canopy
    b.style('#7a1a1a').box(-0.7, 0.7, 0, 0.02, -0.4, 2.4); glow.style('#ffe2a0'); for (const x of [-cw + 0.4, 0, cw - 0.4]) glow.box(x - 0.08, x + 0.08, yi - 0.27, yi - 0.25, 1.0, 1.16);
  }
  if ((kind === 'greengrocer' || kind === 'garden' || (kind === 'convenience' && r(2) > 0.5)) && w > 2.6) {   // crates of produce / plant pots on a trestle by the door
    const X = Math.min(h - 0.3, 1.8);
    if (kind === 'garden') for (let x = -X; x <= X; x += 0.55) { b.style('#a0522d').loft([[0, x, 0.6, 0.16, 0.16], [0.32, x, 0.6, 0.21, 0.21]], 7); b.style(['#3f7a2e', '#4f8a3a', '#2f6a2a'][Math.abs(Math.round(x * 3)) % 3]).loft([[0.3, x, 0.6, 0.18, 0.18], [0.62, x, 0.6, 0.3, 0.3], [0.95, x, 0.6, 0.0, 0.0]], 6); }
    else { b.style('#8a6a44').box(-X, X, 0, 0.7, 0.25, 0.95); const fr = ['#d8352a', '#f2a21a', '#e6d23a', '#5aa02a', '#8a2a5a', '#f07a2a'];
      for (let x = -X + 0.05, i = 0; x + 0.4 <= X; x += 0.45, i++) { b.style('#c9a472').box(x, x + 0.4, 0.7, 0.84, 0.3, 0.9, undefined, 1, 1); b.style(fr[(i + (seed & 3)) % fr.length]).box(x + 0.04, x + 0.36, 0.84, 0.9, 0.34, 0.86); } }
  }
  if (kind === 'hardware' && w > 2) for (let i = 0; i < 4; i++) { const x = -h + 0.4 + i * 0.36; b.style('#e8651a').loft([[0, x, 0.35, 0.15, 0.15], [0.5, x, 0.35, 0.15, 0.15], [0.58, x, 0.35, 0.08, 0.08]], 8); b.style('#30343a'); cyl(b, x, 0.35, 0.04, 0.58, 0.64, 5); }   // butane bottles
  if (kind === 'hairdresser') {   // barber pole: lit spiral bands in a glass tube
    const x = h + 0.25; b.style('#b9bdc2').box(x - 0.1, x + 0.1, 1.9, 1.96, -0.4, 0.2); b.box(x - 0.1, x + 0.1, 2.8, 2.86, -0.4, 0.2);
    for (let i = 0; i < 9; i++) glow.style(['#e02020', '#f4f4f4', '#2040c0'][i % 3]).loft([[1.96 + i * 0.093, x, 0.05, 0.075, 0.075], [2.05 + i * 0.093, x, 0.05, 0.075, 0.075]], 8);
  }
  if (kind === 'supermarket' && wide) { b.style('#b9bdc2'); for (let i = 0; i < 4; i++) { const x = h - 1.2 - i * 0.22; b.box(x - 0.01, x + 0.01, 0.15, 1.0, 1.4, 2.3); b.box(x - 0.01, x + 0.01, 0.5, 0.95, 1.4, 1.42); } b.style('#c0392b').box(h - 2.0, h - 0.4, 1.0, 1.05, 1.38, 1.44); }   // trolleys lined up
  if ((kind === 'cars' || kind === 'sports') && wide) for (let i = 0; i < 4; i++) flagPole(b, -h + 0.5 + i * (w - 1) / 3, 3.2, i % 2 ? col : '#f4f4f4');
  if ({ clothes: 1, jewelry: 1, optician: 1, electronics: 1, books: 1, shop: 1, furniture: 1, butcher: 1, fishmonger: 1, bakery: 1 }[kind]) b.style(col).box(-h + 0.15, h - 0.15, 1.0, 1.12, -0.4, -0.385);   // window vinyl band
  if (kind === 'nightclub') { glow.style(r(0) > 0.5 ? '#ff2bd6' : '#2bdcff'); const y = yi + 0.02; glow.box(-h, h, y, y + 0.05, 0.0, 0.05); glow.box(-h, -h + 0.05, y, y + 1.2, 0.0, 0.05); glow.box(h - 0.05, h, y, y + 1.2, 0.0, 0.05); }
  if (kind === 'ice_cream') { const x = -h - 0.45; b.style('#c89a5a').loft([[0, x, 0.4, 0.02, 0.02], [1.2, x, 0.4, 0.28, 0.28]], 8); b.style(['#f2b8d0', '#fff4e0', '#8a5a3a'][seed % 3]).loft([[1.15, x, 0.4, 0.3, 0.3], [1.38, x, 0.4, 0.32, 0.32], [1.62, x, 0.4, 0, 0]], 8); }
  return { b, glow };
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
let FRONT_MAT = null, GLOW_MAT = null;
const mesh = (geo, mat) => new THREE.Mesh(geo, mat);
const plane = (w, h, tex) => mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2 }));   // unlit: reads as a lit sign at night too

export class ShopLabels {
  /** max: signs built at once (data/quality.json "shops") */
  constructor(scene, data, cells, solid = null, max = 40) {
    this.scene = scene; this.solid = solid; this.items = data.items; this.cells = cells; this.max = max; this.sp = new Map(); this.T = 0;
    try { this.on = localStorage.getItem(KEY) !== 'false'; } catch { this.on = true; }
  }
  set(v) { this.on = !!v; try { localStorage.setItem(KEY, String(this.on)); } catch {} if (!this.on) for (const s of this.sp.values()) s.visible = false; }
  board(i, base) {
    const it = this.items[i], [, , name, kind, yaw0 = 0, w0] = it, wall = !!w0, o = wall ? wallOffset(this.solid, it[0], it[1], yaw0, base) : 0;
    const P = boardPose(o ? [it[0] + Math.sin(yaw0) * o, it[1] + Math.cos(yaw0) * o, ...it.slice(2)] : it, base), col = colourOf(kind, name), seed = hash(name);
    FRONT_MAT ??= makeLowpolyMaterial(); GLOW_MAT ??= new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const G = new THREE.Group(); G.position.set(P.x, base, P.z); G.rotation.y = P.yaw;
    const tex = nameTex(name, kind, col, P.w, P.h), by = P.y - base, frame = new Builder().style('#1d1f22');
    if (P.pole) {   // roadside pylon: two faces, steel posts, footing
      for (const s of [1, -1]) { const f = plane(P.w, P.h, tex); if (s > 0) G.add(f); else { f.material = G.children[0].material; f.rotation.y = Math.PI; G.add(f); } f.position.set(0, by, s * 0.09); }
      frame.box(-P.w / 2 - 0.06, P.w / 2 + 0.06, by - P.h / 2 - 0.06, by + P.h / 2 + 0.06, -0.08, 0.08); frame.style('#6d7278');
      for (const x of [-P.w / 2 + 0.25, P.w / 2 - 0.25]) frame.box(x - 0.07, x + 0.07, 0, by - P.h / 2, -0.07, 0.07); frame.style('#9a958a').box(-P.w / 2, P.w / 2, 0, 0.25, -0.25, 0.25);
      if (BIG[kind] || EAT[kind]) { const s = P.h * 0.8, ic = plane(s, s, iconTex(kind, col)); ic.material.polygonOffsetFactor = -2; ic.position.set(0, by + P.h / 2 + s / 2 + 0.08, 0.09); G.add(ic); frame.style('#1d1f22').box(-s / 2 - 0.04, s / 2 + 0.04, by + P.h / 2 + 0.04, by + P.h / 2 + s + 0.12, -0.08, 0.08); }
    } else {
      const f = plane(P.w, P.h, tex); f.position.set(0, by, 0.075); G.add(f);
      frame.box(-P.w / 2 - 0.04, P.w / 2 + 0.04, by - P.h / 2 - 0.04, by + P.h / 2 + 0.04, -0.4, 0.07);   // lightbox depth back to the wall
      const parts = frontParts(kind, P.w, col, this.flat(P, base), by - P.h / 2 - 0.04, seed);
      frame.pos.push(...parts.b.pos); frame.col.push(...parts.b.col); frame.paint.push(...parts.b.paint); frame.bone.push(...parts.b.bone); frame.pivot.push(...parts.b.pivot);
      if (parts.glow.pos.length) G.add(mesh(parts.glow.geometry(), GLOW_MAT));
      if (kind !== 'pharmacy' && kind !== 'nightclub' && P.w >= 2) {   // blade sign: pictogram both sides, sticking out at the edge of the front
        const bx = P.w / 2 - 0.1, s = 0.6, t = iconTex(kind, col);
        for (const sd of [1, -1]) { const p = plane(s, s, t); p.rotation.y = sd * Math.PI / 2; p.position.set(bx + sd * 0.035, by + 0.15, 0.55); G.add(p); }
        frame.style('#1d1f22').box(bx - 0.03, bx + 0.03, by + 0.15 - s / 2 - 0.04, by + 0.15 + s / 2 + 0.04, 0.2, 0.9); frame.style('#6d7278').box(bx - 0.015, bx + 0.015, by + 0.15 + s / 2 + 0.04, by + 0.15 + s / 2 + 0.08, -0.4, 0.9);
      }
    }
    G.add(mesh(frame.geometry(), FRONT_MAT));
    if (kind === 'pharmacy') {   // the green cross of every Spanish pharmacy, as a lit blade sign
      const c = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: '#19c35a', toneMapped: false }); for (const [a, b2] of [[0.9, 0.3], [0.3, 0.9]]) c.add(mesh(new THREE.BoxGeometry(0.12, b2, a), mat));
      c.position.set(P.pole ? 0 : P.w / 2 + 0.3, by + (P.pole ? P.h / 2 + 0.6 : 0.5), P.pole ? 0 : 0.6); G.add(c);
    }
    if (TOTEM[kind] && !P.pole) {   // roadside pylon with the same name board, both faces, lit
      const T = new THREE.Group(), q = Math.min(2.4, P.w * 0.5), fh = q * 2 * P.h / P.w * 1.6, m = G.children[0].material;
      const post = mesh(new THREE.BoxGeometry(0.22, 5.2, 0.22), new THREE.MeshBasicMaterial({ color: '#8a8f96' })); post.position.y = 2.6; T.add(post);
      for (const s of [1, -1]) { const f = mesh(new THREE.PlaneGeometry(q * 2, fh), m); f.position.set(0, 5.2 + fh / 2, s * 0.13); if (s < 0) f.rotation.y = Math.PI; T.add(f); }
      const bx = mesh(new THREE.BoxGeometry(q * 2 + 0.12, fh + 0.12, 0.24), new THREE.MeshBasicMaterial({ color: '#2a2d31' })); bx.position.y = 5.2 + fh / 2; T.add(bx);
      T.position.set(P.w / 2 + 1.2, 0, 1.6); T.rotation.y = Math.PI / 2; G.add(T);
    }
    this.scene.add(G); return G;
  }
  /** depth of the flat pavement out of the front (0 when under 1.9 m): tables and goods stay on the sidewalk, the kerb (sidewalks.mjs, 0.12 m) ends it */
  flat(P, base) {
    const gy = d => this.cells.ground.terrain(P.x + Math.sin(P.yaw) * d, P.z + Math.cos(P.yaw) * d)?.y ?? -1e9; let d = 0.6, y = base;
    while (d < 3.8) { const n = gy(d + 0.3); if (Math.abs(n - y) > 0.05) break; y = n; d += 0.3; }
    return d >= 1.9 ? Math.min(3.8, d) : 0;
  }
  drop(s) { this.scene.remove(s); s.traverse(o => { if (!o.isMesh) return; o.geometry.dispose(); if (o.material !== FRONT_MAT && o.material !== GLOW_MAT) { if (!SHARED.has(o.material.map)) o.material.map?.dispose(); o.material.dispose(); } }); }
  update(dt, cam) {
    if (!this.on || (this.T -= dt) > 0) return; this.T = 0.5;   // 0.1 while fronts are still being built
    const p = cam.position, want = new Set(nearest(this.items, p.x, p.z, VIEW, this.max));
    for (const [i, s] of this.sp) if (!want.has(i)) { this.drop(s); this.sp.delete(i); }
    let built = 0;
    for (const i of want) {
      if (this.sp.has(i)) { this.sp.get(i).visible = true; continue; }
      if (built >= 3) break;   // at most 3 new fronts per tick (canvas text + geometry): no hitch when a street full of shops comes into view
      const [x, z, , , yaw = 0, w] = this.items[i], y = this.cells.ground.terrain(x + (w ? Math.sin(yaw) * 1.5 : 0), z + (w ? Math.cos(yaw) * 1.5 : 0))?.y; if (y == null) continue;   // pavement in front of the door
      this.sp.set(i, this.board(i, y)); if (++built >= 3) this.T = 0.1;
    }
  }
}
