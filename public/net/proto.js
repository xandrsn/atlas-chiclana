// Multiplayer wire format (server/lobby.mjs documents it) and pose interpolation. Pure: no DOM, no THREE (scripts/net_v2_test.mjs).
const TAU = 2 * Math.PI, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const MODES = ['car', 'heli', 'walker'];

/** { mode, veh, x, y, z, h, v, pitch, roll } -> 18 bytes. shortcut: veh is 6 bits (64 road models, 64 helicopters), widen the pose if the catalogue outgrows it */
export function encodePose(p) {
  const b = new DataView(new ArrayBuffer(18)), i8 = v => clamp(Math.round((v || 0) * 40), -127, 127);
  b.setUint8(0, 1); b.setUint8(1, MODES.indexOf(p.mode) | (p.veh & 63) << 2); b.setInt32(2, Math.round(p.x * 100), true); b.setInt32(6, Math.round(p.z * 100), true);
  b.setUint16(10, clamp(Math.round((p.y + 200) * 20), 0, 65535), true); b.setUint16(12, Math.round(((p.h % TAU + TAU) % TAU) / TAU * 65536) & 65535, true);
  b.setInt16(14, clamp(Math.round((p.v || 0) * 100), -15000, 15000), true); b.setInt8(16, i8(p.pitch)); b.setInt8(17, i8(p.roll));
  return b.buffer;
}
/** rooms { id, n: players, s: start ms }: is b the one to be in? Not full (MAX_PLAYERS); more players, then the older one: everybody ends up in the same room */
export const betterRoom = (a, b) => b.id !== a.id && b.n < 32 && (b.n - a.n || a.s - b.s || (b.id < a.id ? 1 : -1)) > 0;
/** batch -> { t: server ms, p: [{ id, mode, veh, x, y, z, h, v, pitch, roll }] } */
export function decodeBatch(buf) {
  const b = new DataView(buf); if (b.byteLength < 6 || b.getUint8(0) !== 2 || b.byteLength < 6 + b.getUint8(5) * 18) return null;
  const p = [];
  for (let k = 0, o = 6; k < b.getUint8(5); k++, o += 18) {
    const m = b.getUint8(o + 1); if (!MODES[m & 3]) continue;
    p.push({ id: b.getUint8(o), mode: MODES[m & 3], veh: m >> 2, x: b.getInt32(o + 2, true) / 100, z: b.getInt32(o + 6, true) / 100, y: b.getUint16(o + 10, true) / 20 - 200, h: b.getUint16(o + 12, true) / 65536 * TAU, v: b.getInt16(o + 14, true) / 100, pitch: b.getInt8(o + 16) / 40, roll: b.getInt8(o + 17) / 40 });
  }
  return { t: b.getUint32(1, true), p };
}
/** pose at time t from samples [{ t, ...pose }] in time order (drops the ones no longer needed); a jump (teleport, change of vehicle) is not blended */
export function sampleAt(S, t) {
  while (S.length > 1 && S[1].t <= t) S.shift();
  const a = S[0], b = S[1]; if (!a) return null; if (!b || t <= a.t) return a;
  if (b.mode !== a.mode || b.veh !== a.veh || Math.hypot(b.x - a.x, b.z - a.z) > 25) return a;
  const k = (t - a.t) / (b.t - a.t), l = n => a[n] + (b[n] - a[n]) * k, d = b.h - a.h;
  return { ...b, x: l('x'), y: l('y'), z: l('z'), v: l('v'), pitch: l('pitch'), roll: l('roll'), h: a.h + Math.atan2(Math.sin(d), Math.cos(d)) * k };
}
