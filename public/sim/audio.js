// Procedural audio for v2 (WebAudio, no files; after v1 public/js/audio.js). One AudioContext on the first user gesture. play.js calls
// update(dt, S) every frame and thud(mag) on crashes; control values are ramped at ~20 Hz with setTargetAtTime.
// Sources: engine (car / motorbike by archetype), skateboard wheels + joint clacks, bicycle freewheel + tyre hiss, helicopter, wind with speed,
// footsteps (pavement / water), town ambience with birds and a far horn. K mutes (play.js).
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export class GameAudio {
  constructor() {
    this.ctx = null; this.t = 0; this.stepK = 0; this.mute = false; this.clack = 0; this.tick = 0;
    const go = () => this.start();
    for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, go, { passive: true });   // a non-activation first event leaves it suspended; the next gesture resumes
  }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC({ latencyHint: 'interactive' }), o = this.out = {};
    o.master = c.createGain(); o.master.gain.value = 0; const comp = c.createDynamicsCompressor(); o.master.connect(comp); comp.connect(c.destination);
    const nb = this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0); let b = 0;
    for (let i = 0; i < d.length; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = (Math.random() * 2 - 1) * 0.6 + b * 6; }   // white + brown
    const noise = (type, f, q = 0.7) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; s.start(0, Math.random()); const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(o.master); return { fl, g }; };
    const osc = (type, f) => { const s = c.createOscillator(); s.type = type; s.frequency.value = f; s.start(); return s; };
    const eg = c.createGain(); eg.gain.value = 0; eg.connect(o.master); const ef = c.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 600; ef.connect(eg);
    const e1 = osc('sawtooth', 50), e2 = osc('square', 25), m1 = c.createGain(), m2 = c.createGain(); m1.gain.value = 0.5; m2.gain.value = 0.35; e1.connect(m1); e2.connect(m2); m1.connect(ef); m2.connect(ef);
    o.eng = { g: eg, f: ef, a: e1, b: e2 };
    const hg = c.createGain(); hg.gain.value = 0; hg.connect(o.master); const chop = c.createGain(); chop.gain.value = 0.5; chop.connect(hg);
    const hn = c.createBufferSource(); hn.buffer = nb; hn.loop = true; hn.start(0, Math.random()); const hf = c.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 220; hf.Q.value = 1.2; hn.connect(hf); hf.connect(chop);
    const lfo = osc('sine', 12), lfoG = c.createGain(); lfoG.gain.value = 0.5; lfo.connect(lfoG); lfoG.connect(chop.gain);
    const thr = osc('sine', 40), tg = c.createGain(); tg.gain.value = 0.5; thr.connect(tg); tg.connect(hg);
    o.heli = { g: hg, lfo, thr };
    o.wind = noise('bandpass', 500, 0.5); o.city = noise('lowpass', 160); o.roll = noise('lowpass', 500, 0.9); o.hiss = noise('bandpass', 2400, 0.8);
    document.addEventListener('visibilitychange', () => { if (document.hidden) c.suspend(); else c.resume(); });
    c.resume();
  }
  burst(type, f, q, dur, vol, at = 0) {
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(); s.buffer = this.noiseBuf; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); s.connect(fl); fl.connect(g); g.connect(this.out.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  tone(f0, f1, dur, vol, type = 'sine', at = 0) {
    const c = this.ctx, t = c.currentTime + at, s = c.createOscillator(); s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); s.connect(g); g.connect(this.out.master); s.start(t); s.stop(t + dur + 0.05);
  }
  /** crash / hard landing, mag 0..1 */
  thud(mag) { if (this.ctx?.state !== 'running') return; mag = clamp(mag, 0, 1); this.burst('lowpass', 180 + mag * 200, 0.7, 0.25 + mag * 0.3, 0.5 + mag * 0.5); this.tone(110, 40, 0.3, 0.5 * (0.4 + mag)); if (mag > 0.25) this.burst('bandpass', 2200, 1.2, 0.18 + mag * 0.2, 0.25 * mag, 0.02); }
  /** S: { mode 'foot' | 'car' | 'heli' | 'tram', v (m/s), spec (vehicle spec), thr (0..1 throttle), rotor (0..1), ph (gait phase), air, wet } */
  update(dt, S) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const o = this.out, now = c.currentTime;
    o.master.gain.setTargetAtTime(this.mute ? 0 : 0.6, now, 0.08);
    const sp = Math.abs(S.v || 0), ride = S.mode === 'car' ? S.spec?.archetype : null, human = ride === 'skate' || ride === 'bici';
    if (S.mode === 'foot' && !S.air && sp > 0.4) { const k = Math.floor(S.ph / Math.PI); if (k !== this.stepK) { this.stepK = k; const r = 0.85 + Math.random() * 0.3, v = sp > 4.5 ? 1.25 : 1;
      if (S.wet) this.burst('lowpass', 700 * r, 0.6, 0.28, 0.14 * v); else { this.burst('bandpass', 1300 * r, 1.6, 0.05, 0.14 * v); this.burst('lowpass', 400, 0.7, 0.06, 0.1 * v); } } }
    else if (S.mode === 'foot') this.stepK = Math.floor((S.ph || 0) / Math.PI);
    if (ride === 'skate' && sp > 1 && (this.clack -= dt * sp) <= 0) { this.clack = 3 + Math.random() * 4; this.burst('bandpass', 900, 3, 0.06, 0.18); this.tone(140, 90, 0.06, 0.12); }   // pavement joints
    if (ride === 'bici' && sp > 1 && (S.thr || 0) < 0.1 && (this.tick -= dt * sp * 2.5) <= 0) { this.tick = 1; this.tone(3200, 3000, 0.015, 0.03, 'square'); }   // freewheel ratchet while coasting
    this.t += dt; if (this.t < 0.05) return; this.t = 0; const T = 0.1;
    if (S.mode === 'car' && !human) {
      const s = S.spec || {}, H = s.handling || {}, max = (H.maxSpeedKmh || 150) / 3.6, gears = H.gears || 5, g = clamp(sp / max, 0, 1) * gears, rpm = sp < 0.5 ? 0.1 : 0.25 + 0.75 * (g % 1);
      const bike = s.kind === 'bike', typ = bike ? 1.9 : /deportivo|cabrio/.test(s.archetype) ? 1.35 : /furgoneta|camion|autobus|basura|todoterreno|suv|topadora/.test(s.archetype) ? 0.75 : 1, thr = S.thr || 0;
      const f = (32 + 55 * rpm + Math.floor(g) * 7) * typ;
      o.eng.a.frequency.setTargetAtTime(f, now, T); o.eng.b.frequency.setTargetAtTime(f * 0.5, now, T);
      o.eng.f.frequency.setTargetAtTime((350 + 1400 * rpm + 900 * thr) * (bike ? 1.4 : 1), now, T);
      o.eng.g.gain.setTargetAtTime((0.1 + 0.2 * thr + 0.08 * rpm) * (bike ? 0.8 : 1), now, T);
    } else o.eng.g.gain.setTargetAtTime(0, now, 0.15);
    o.roll.g.gain.setTargetAtTime(ride === 'skate' ? clamp(sp / 8, 0, 1) * 0.35 : 0, now, T); o.roll.fl.frequency.setTargetAtTime(250 + sp * 70, now, T);
    o.hiss.g.gain.setTargetAtTime(ride === 'bici' ? clamp(sp / 10, 0, 1) * 0.05 : 0, now, T);
    const rot = S.mode === 'heli' ? clamp(S.rotor || 0, 0, 1) : 0;
    o.heli.lfo.frequency.setTargetAtTime(4 + 9 * rot, now, T); o.heli.thr.frequency.setTargetAtTime(30 + 25 * rot, now, T); o.heli.g.gain.setTargetAtTime(rot * 0.4, now, 0.2);
    const vk = sp * 3.6; o.wind.g.gain.setTargetAtTime(S.mode === 'foot' ? (S.air ? 0.06 : 0.02) : clamp(vk / 400, 0, 0.35) ** 1.3, now, 0.2); o.wind.fl.frequency.setTargetAtTime(300 + clamp(vk, 0, 400) * 3, now, 0.2);
    o.city.g.gain.setTargetAtTime(S.mode === 'foot' ? 0.1 : 0.05, now, 0.5);
    if (S.mode === 'foot' && Math.random() < 0.02) { const f = 2600 + Math.random() * 1600; this.tone(f, f * 1.25, 0.08, 0.025); this.tone(f * 1.1, f * 0.9, 0.07, 0.02, 'sine', 0.11); }   // birds
    if (S.mode === 'foot' && Math.random() < 0.003) this.tone(420, 400, 0.35, 0.03, 'square');   // far-off horn
  }
}
