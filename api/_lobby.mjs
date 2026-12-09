// Zero-dependency WebSocket lobby (RFC 6455 subset): one shared room, relay of player poses. Protocol v2:
//   client -> server  text  {t:'join',name,color,mode,v:2} · {t:'meta',name,color} · {t:'ping',c} · {t:'hit',to,ix,iz}
//                     {t:'ride',to} board player `to` as passenger (max 1 per vehicle, within 14 m, driver not on foot); to:0 = get off
//                     binary pose, 18 bytes: u8 1, u8 mode(bits0-1: 0 car,1 heli,2 walker; bits2-7: vehicle model), i32 x cm, i32 z cm, u16 (y+200)*20, u16 yaw*65536/2pi, i16 speed cm/s, i8 pitch*40, i8 roll*40
//   server -> client  text  room {id,n,s} on connecting, before join: which room this is, players in it, server start (a host that runs several copies: net/net.js probe() picks one) · welcome {id,players,hz,v} · join · leave {id,why?} · meta · pong {c,s} · hit · kick {why} · ride {id,to} (id rides with `to`; to:0 = got off, also sent when the driver leaves or gets out)
//                     binary batch: u8 2, u32 server ms, u8 n, n x [u8 id + the 17 pose bytes above (mode..roll)]
// Only players whose pose changed since the last tick are in a batch (clients stop sending when they stand still), so an idle lobby costs ~nothing.
// The server validates/clamps everything, never echoes unsanitised text, never touches the disk. v1 clients (JSON poses) are still understood.
import crypto from 'node:crypto';

const MAX_PLAYERS = 32, MAX_SOCKETS = 60, MAX_PER_IP = 8, MAX_PAYLOAD = 512, TICK_HZ = 20, MAX_MSG_PER_S = 45, CHAT_R = +process.env.CHAT_RADIUS || 60;
const IDLE_MS = 30000, JOIN_MS = 6000, AFK_MS = 15 * 60000, LIM = 40000, MAX_SPEED = 130;
const MODES = ['car', 'heli', 'walker'], MODE_SET = new Set(MODES);
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const players = new Map(), perIp = new Map(), T0 = Date.now(), ROOM = crypto.randomUUID();
export const stats = { bytesOut: 0, bytesIn: 0, msgsIn: 0, kicked: 0 };

const num = (v, a, b) => { v = Number(v); return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : 0; };
const cleanName = s => String(s ?? '').normalize('NFKC').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) || 'Jugador';
const cleanColor = c => /^#[0-9a-fA-F]{6}$/.test(String(c)) ? String(c).toLowerCase() : '#e0482f';

function frame(opcode, payload) {
  const len = payload.length, head = len < 126 ? Buffer.from([0x80 | opcode, len]) : Buffer.from([0x80 | opcode, 126, len >> 8, len & 255]);
  return Buffer.concat([head, payload]);
}
const canWrite = (p, lim = 262144) => !p.sock.destroyed && p.sock.writable && p.sock.writableLength < lim;
const raw = (p, f, lim) => { if (canWrite(p, lim)) { p.sock.write(f); stats.bytesOut += f.length; } };
const send = (p, obj) => raw(p, frame(1, Buffer.from(JSON.stringify(obj))));
const broadcast = (obj, except) => { const f = frame(1, Buffer.from(JSON.stringify(obj))); for (const p of players.values()) if (p !== except && p.joined) raw(p, f); };
const pub = p => ({ id: p.id, name: p.name, color: p.color, mode: p.mode, veh: p.veh, ride: p.ride });
/** everybody riding with driver `id` gets off (driver left, switched to foot, ...) */
function release(id) {
  for (const q of players.values()) if (q.ride === id) { q.ride = 0; q.poseT = 0; q.moveT = Date.now(); broadcast({ t: 'ride', id: q.id, to: 0 }); }
}
function drop(p, why) {
  if (!players.delete(p.id)) return;
  release(p.id);
  const n = (perIp.get(p.ip) || 1) - 1; n > 0 ? perIp.set(p.ip, n) : perIp.delete(p.ip);
  if (why) { stats.kicked++; try { p.sock.write(frame(1, Buffer.from(JSON.stringify({ t: 'kick', why })))); p.sock.write(frame(8, Buffer.alloc(0))); } catch {} }
  if (p.joined) broadcast({ t: 'leave', id: p.id });
  try { why ? p.sock.end() : p.sock.destroy(); } catch {} setTimeout(() => { try { p.sock.destroy(); } catch {} }, 500).unref();
}

/** accept a pose if it is plausible: bounded speed, with a small allowance of legitimate teleports (R, "go to address", vehicle switch) */
function setPose(p, mode, x, y, z, yaw, sp, pitch, roll) {
  const now = Date.now(), dt = Math.max(0.02, (now - p.poseT) / 1000), d = Math.hypot(x - p.s[0], z - p.s[2]);
  if (p.poseT && d > MAX_SPEED * dt + 8) {            // moved further than any vehicle can
    if (now - p.tpT < 700) return;                    // teleport budget: at most one every 0.7 s, the rest are ignored
    p.tpT = now;
  }
  if (d > 0.03 || Math.abs(y - p.s[1]) > 0.03) p.moveT = now;
  if (mode === 'walker' && p.mode !== 'walker') release(p.id);   // got out: the passenger gets out too
  p.mode = mode; p.poseT = now; p.s[0] = x; p.s[1] = y; p.s[2] = z; p.s[3] = yaw; p.s[4] = sp; p.s[5] = pitch; p.s[6] = roll; p.dirty = true;
}
function onBinary(p, b) {
  if (!p.joined || p.ride || b.length !== 18 || b[0] !== 1 || (b[1] & 3) > 2) return;   // a passenger's pose is the driver's
  p.veh = b[1] >> 2;
  setPose(p, MODES[b[1] & 3], num(b.readInt32LE(2) / 100, -LIM, LIM), num(b.readUInt16LE(10) / 20 - 200, -200, 3000), num(b.readInt32LE(6) / 100, -LIM, LIM),
    b.readUInt16LE(12) / 65536 * 2 * Math.PI, num(b.readInt16LE(14) / 100, -150, 150), b.readInt8(16) / 40, b.readInt8(17) / 40);
}
function onMessage(p, text) {
  let m; try { m = JSON.parse(text); } catch { return; }
  if (!m || typeof m !== 'object') return;
  const now = Date.now();
  if (m.t === 'join') {
    if (p.joined) return;
    let n = 0; for (const q of players.values()) if (q.joined) n++;
    if (n >= MAX_PLAYERS) return drop(p, 'lobby lleno');
    p.name = cleanName(m.name); p.color = cleanColor(m.color); p.mode = MODE_SET.has(m.mode) ? m.mode : 'heli'; p.joined = true; p.v = m.v === 2 ? 2 : 1; p.moveT = now;
    send(p, { t: 'welcome', id: p.id, hz: TICK_HZ, v: 2, s: now - T0, players: [...players.values()].filter(q => q.joined).map(q => ({ ...pub(q), s: q.poseT ? q.s.map(v => Math.round(v * 100) / 100) : undefined })) });
    broadcast({ t: 'join', p: pub(p) }, p);
  } else if (!p.joined) { return;
  } else if (m.t === 'ping') { send(p, { t: 'pong', c: num(m.c, 0, 1e15), s: now - T0 });
  } else if (m.t === 'meta') {
    if (now - p.metaT < 1500) return; p.metaT = now;
    p.name = cleanName(m.name); p.color = cleanColor(m.color); broadcast({ t: 'meta', p: pub(p) });
  } else if (m.t === 'ride') {                         // board / leave a vehicle as a passenger
    if (now - p.rideT < 400) return; p.rideT = now;
    const to = Number(m.to) | 0, q = players.get(to);
    if (!to) { if (p.ride) { p.ride = 0; p.poseT = 0; p.moveT = now; broadcast({ t: 'ride', id: p.id, to: 0 }); } return; }
    const ok = q && q !== p && q.joined && q.poseT && p.poseT && q.mode !== 'walker' && !q.ride && !p.ride && Math.hypot(q.s[0] - p.s[0], q.s[2] - p.s[2]) < 14
      && ![...players.values()].some(x => x.ride === to || x.ride === p.id);   // one passenger per vehicle; a driver with a passenger cannot board someone else
    if (!ok) return send(p, { t: 'ride', id: p.id, to: 0 });
    p.ride = to; p.moveT = now; broadcast({ t: 'ride', id: p.id, to });
  } else if (m.t === 's') {                            // v1 JSON pose
    if (p.ride) return;
    setPose(p, MODE_SET.has(m.m) ? m.m : p.mode, num(m.x, -LIM, LIM), num(m.y, -200, 3000), num(m.z, -LIM, LIM), num(m.yaw, -7, 7), num(m.sp, -150, 150), num(m.p, -3.2, 3.2), num(m.r, -3.2, 3.2));
  } else if (m.t === 'chat') {                         // proximity chat: relayed to joined players within CHAT_R metres, never stored
    const txt = String(m.x ?? '').normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}<>]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!txt || txt === p.chatLast && now - p.chatT < 8000) return;
    p.chatW = (p.chatW || []).filter(t => now - t < 10000); if (p.chatW.length >= 4 || now - p.chatT < 700) return;   // 4 per 10 s, 0.7 s apart
    p.chatW.push(now); p.chatT = now; p.chatLast = txt;
    const at = x => x.ride && players.get(x.ride) || x, a = at(p), out = { t: 'chat', id: p.id, x: txt };
    send(p, out); for (const q of players.values()) if (q !== p && q.joined) { const b = at(q); if (Math.hypot(a.s[0] - b.s[0], a.s[2] - b.s[2]) <= CHAT_R && Math.abs(a.s[1] - b.s[1]) < 3000) send(q, out); }
  } else if (m.t === 'hit') {                          // collision impulse for another player: relay only to the target, clamped, at most 6 per second
    if (now - p.hitW > 1000) { p.hitW = now; p.hitN = 0; } if (++p.hitN > 6) return;
    const q = players.get(Number(m.to)); if (q && q !== p && q.joined && Math.hypot(q.s[0] - p.s[0], q.s[2] - p.s[2]) < 12) send(q, { t: 'hit', from: p.id, ix: num(m.ix, -30, 30), iz: num(m.iz, -30, 30) });
  }
}

function parse(p) {
  for (;;) {
    const b = p.buf; if (b.length < 2) return;
    const op = b[0] & 15, fin = b[0] & 0x80, masked = b[1] & 0x80; let len = b[1] & 127, off = 2;
    if (!masked || !fin || (b[0] & 0x70) || (op !== 1 && op !== 2 && op !== 8 && op !== 9 && op !== 10)) return drop(p);   // browsers always mask; no fragmentation / extensions
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; } else if (len === 127) return drop(p);
    if (len > MAX_PAYLOAD) return drop(p);
    if (b.length < off + 4 + len) return;
    const mask = b.subarray(off, off + 4), data = Buffer.from(b.subarray(off + 4, off + 4 + len)); for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
    p.buf = b.subarray(off + 4 + len);
    if (op === 8) { try { p.sock.write(frame(8, Buffer.alloc(0))); } catch {} return drop(p); }
    if (op === 9) { raw(p, frame(10, data.subarray(0, 125))); continue; }
    p.last = Date.now(); if (op === 10) continue;
    const now = p.last; if (now - p.win > 1000) { p.win = now; p.cnt = 0; }
    if (++p.cnt > MAX_MSG_PER_S) { if (p.cnt > MAX_MSG_PER_S * 3) return drop(p, 'demasiados mensajes'); continue; }
    stats.msgsIn++; stats.bytesIn += len + off + 4;
    if (op === 2) onBinary(p, data); else onMessage(p, data.toString('utf8'));
    if (!players.has(p.id)) return;
  }
}
function freeId() { for (let i = 1; i < 255; i++) if (!players.has(i)) return i; return 0; }

export function attachLobby(server) {
  const refuse = (sock, code) => sock.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`);
  server.on('upgrade', (req, sock, head) => {
    let url; try { url = new URL(req.url, 'http://x'); } catch { return refuse(sock, '400 Bad Request'); }
    const key = req.headers['sec-websocket-key'], ip = String(process.env.VERCEL && req.headers['x-real-ip'] || req.headers['cf-connecting-ip'] || sock.remoteAddress || '').slice(0, 64);   // on Vercel the socket is the proxy's
    if (url.pathname !== '/ws' && url.pathname !== '/api/ws' || !key || String(req.headers.upgrade).toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13') return refuse(sock, '400 Bad Request');
    const origin = req.headers.origin, host = req.headers.host;
    if (origin) { try { if (new URL(origin).host !== host) return refuse(sock, '403 Forbidden'); } catch { return refuse(sock, '403 Forbidden'); } }   // same-origin only
    const id = freeId();
    if (!id || players.size >= MAX_SOCKETS || (perIp.get(ip) || 0) >= MAX_PER_IP) return refuse(sock, '503 Service Unavailable');   // slots / per-address cap (one client cannot fill the room)
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sock.setNoDelay(true);
    const now = Date.now();
    const p = { id, ip, sock, buf: head ?? Buffer.alloc(0), joined: false, v: 1, name: '', color: '#e0482f', mode: 'heli', veh: 0, s: [0, 0, 0, 0, 0, 0, 0], dirty: false, last: now, born: now, win: 0, cnt: 0, poseT: 0, tpT: 0, pingT: now, moveT: now, metaT: 0, hitW: 0, hitN: 0, ride: 0, rideT: 0 };
    players.set(id, p); perIp.set(ip, (perIp.get(ip) || 0) + 1);
    sock.on('data', d => { p.buf = p.buf.length ? Buffer.concat([p.buf, d]) : d; if (p.buf.length > 8 * MAX_PAYLOAD) return drop(p); parse(p); });
    send(p, { t: 'room', id: ROOM, n: lobbySize(), s: T0 });
    if (head?.length) parse(p);
    sock.on('close', () => drop(p)); sock.on('error', () => drop(p));
    sock.on('end', () => drop(p));   // http sockets are half-open by default: without this a client that just closes its tab lingered as a ghost until the 30 s idle timeout
  });
  // ---- state tick: one binary batch with every pose that changed (v2) / the old JSON message for v1 clients
  const TICK = 1000 / TICK_HZ; let nextTick = Date.now() + TICK;
  const tick = () => {
    nextTick += TICK; const lag = Date.now() - nextTick; if (lag > 0) nextTick += Math.ceil(lag / TICK) * TICK;   // drift-free: coarse OS timers (15.6 ms on Windows) still average TICK_HZ
    setTimeout(tick, Math.max(1, nextTick - Date.now())).unref();
    const ch = []; for (const p of players.values()) if (p.joined && p.dirty) { p.dirty = false; ch.push(p); }
    if (!ch.length) return;
    const b = Buffer.alloc(6 + ch.length * 18); b[0] = 2; b.writeUInt32LE((Date.now() - T0) >>> 0, 1); b[5] = ch.length; let o = 6;
    for (const p of ch) { const s = p.s;
      b[o] = p.id; b[o + 1] = MODES.indexOf(p.mode) | (p.veh << 2); b.writeInt32LE(Math.round(s[0] * 100), o + 2); b.writeInt32LE(Math.round(s[2] * 100), o + 6); b.writeUInt16LE(Math.round((s[1] + 200) * 20), o + 10);
      b.writeUInt16LE(Math.round((((s[3] % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 65536) & 65535, o + 12); b.writeInt16LE(Math.round(s[4] * 100), o + 14);
      b.writeInt8(Math.max(-127, Math.min(127, Math.round(s[5] * 40))), o + 16); b.writeInt8(Math.max(-127, Math.min(127, Math.round(s[6] * 40))), o + 17); o += 18; }
    const f2 = frame(2, b); let f1 = null;
    for (const p of players.values()) {
      if (!p.joined) continue;
      if (p.v === 2) raw(p, f2, 65536);                 // a slow receiver just skips batches (poses are absolute), it never queues megabytes
      else raw(p, f1 || (f1 = frame(1, Buffer.from(JSON.stringify({ t: 'state', p: ch.map(q => [q.id, q.mode, ...q.s.map(v => Math.round(v * 100) / 100)]) })))), 65536);
    }
  };
  setTimeout(tick, TICK).unref();
  // ---- housekeeping: silent sockets, sockets that never joined, players away from the keyboard
  setInterval(() => {
    const now = Date.now();
    for (const p of [...players.values()]) {
      if (now - p.last > IDLE_MS) drop(p);
      else if (!p.joined && now - p.born > JOIN_MS) drop(p);
      else if (p.joined && !p.ride && now - p.moveT > AFK_MS) drop(p, 'inactividad');
      else if (p.sock.writableLength > 1048576) drop(p);
      else if (p.joined && now - p.pingT > 9000) { p.pingT = now; try { p.sock.write(frame(9, Buffer.alloc(0))); } catch {} }
    }
  }, 2000).unref();
}
export const lobbySize = () => { let n = 0; for (const p of players.values()) if (p.joined) n++; return n; };
