// Vehicle lights at night: headlights, tail lights, the helicopter's landing / navigation / anti-collision lights. Two parts:
// - real light on the world: up to NL spot lights as uniforms (LT), added per pixel by every lit material (LIGHT_GLSL spotLights); the first one
//   or two, the player's, cast shadows (render/shadow.js draws its depth map).
// - what the eye sees of the lamp itself: additive glares (Points) and faint beams in the air (instanced open cones).
import * as THREE from 'three';

/** what a shadow sampler reads while its map is not ready: never null. three then binds an RGBA texture and the browser drops every draw call
 *  (texture format / sampler type mismatch): only the sky is left */
export const NO_MAP = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType); NO_MAP.compareFunction = THREE.LessEqualCompare; NO_MAP.minFilter = NO_MAP.magFilter = THREE.LinearFilter; NO_MAP.needsUpdate = true;
const NL = 28, NG = 256, NB = 20, val = value => ({ value }), v4 = () => Array.from({ length: NL }, () => new THREE.Vector4());
/** position + range, direction + cos of the outer angle, colour + cos of the inner angle; uShL: depth map of the first uShLn lights */
export const LT = { uLn: val(0), uLp: val(v4()), uLd: val(v4()), uLc: val(v4()), uShL: val(NO_MAP), uShLM: val(new THREE.Matrix4()), uShLn: val(0) };

/** GLSL (fragment, after shPcf): light of the spots on a surface at w with normal n, to multiply by its colour */
export const LIGHT_GLSL = /* glsl */`
uniform float uLn, uShLn; uniform vec4 uLp[${NL}], uLd[${NL}], uLc[${NL}]; uniform sampler2DShadow uShL; uniform mat4 uShLM;
vec3 spotLights(vec3 w, vec3 n) {
  vec3 s = vec3(0.0);
  for (int i = 0; i < ${NL}; i++) {
    if (float(i) >= uLn) break;
    vec3 d = uLp[i].xyz - w; float r = length(d), a = 1.0 - r / uLp[i].w; if (a <= 0.0) continue;
    d /= max(r, 1e-3); float c = smoothstep(uLd[i].w, uLc[i].w, dot(-d, uLd[i].xyz)) * clamp(dot(n, d) * 2.5 + 0.22, 0.0, 1.0); if (c <= 0.0) continue;   // + 0.22: a beam that grazes the road still lights it
    if (float(i) < uShLn) { vec4 p = uShLM * vec4(w + n * 0.06 + d * 0.12, 1.0); if (p.w > 0.0) { p.xyz /= p.w; if (max(abs(p.x - 0.5), abs(p.y - 0.5)) < 0.499 && p.z < 1.0) c *= shPcf(uShL, p.xyz, 1.5); } }
    s += uLc[i].rgb * c * a * a;
  }
  return s;
}
`;

export class Lights {
  constructor(scene, mats) {
    const u = mats.u, at = n => { const a = new THREE.BufferAttribute(new Float32Array(NG * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', at(3)); g.setAttribute('aDir', at(4)); g.setAttribute('aCol', at(4));   // aDir.w: 1 = seen from every side; aCol.w: diameter in m
    this.glow = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uFogR: u.uFogR, uPx: val(800) }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 aDir, aCol; uniform float uPx; uniform vec2 uFogR; varying vec3 vC;
void main() { vec3 V = cameraPosition - position; float d = length(V), f = mix(max(0.0, dot(normalize(aDir.xyz + 1e-5), V / d)), 1.0, aDir.w); vec4 mv = viewMatrix * vec4(position + V / d * min(0.25, d * 0.2), 1.0);
  vC = aCol.rgb * f * (1.0 - smoothstep(uFogR.x, uFogR.y, d)); gl_Position = projectionMatrix * mv; gl_PointSize = f < 0.02 ? 0.0 : clamp(uPx * aCol.w / max(d, 0.5), 2.0, 220.0); }`,
      fragmentShader: `varying vec3 vC; void main() { float r = length(gl_PointCoord * 2.0 - 1.0); if (r > 1.0) discard; float h = pow(1.0 - r, 3.0) * 0.5 + (1.0 - smoothstep(0.05, 0.30, r)); gl_FragColor = vec4(vC * h, 1.0); }`,
    }));
    const c = new THREE.ConeGeometry(1, 1, 20, 6, true); c.translate(0, -0.5, 0); c.rotateX(-Math.PI / 2);   // apex at the lamp, opening towards +z
    this.beam = new THREE.InstancedMesh(c, new THREE.ShaderMaterial({
      uniforms: {}, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 vN, vV, vC; varying float vT; void main() { mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.0); vT = position.z; vN = mat3(m) * vec3(normal.xy, 0.0); vV = cameraPosition - w.xyz; vC = instanceColor; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `varying vec3 vN, vV, vC; varying float vT; void main() { float e = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vC * e * e * pow(1.0 - vT, 2.0) * smoothstep(0.0, 0.03, vT) * smoothstep(0.5, 3.0, length(vV)), 1.0); }`,
    }), NB);
    this.beam.setColorAt(0, new THREE.Color()); for (const m of [this.glow, this.beam]) { m.frustumCulled = false; m.renderOrder = 1e6 + 1; scene.add(m); }
    this.V = new THREE.Vector3(); this.W = new THREE.Vector3(); this.M = new THREE.Matrix4(); this.C = new THREE.Color(); this.n = this.b = 0; this.shadow = null;
  }
  /** px: screen height in pixels / (2 tan(fov / 2)) */
  begin(px) { LT.uLn.value = 0; this.n = this.b = 0; this.shadow = null; this.glow.material.uniforms.uPx.value = px; }
  /** spot light on the world; p, d: world position and unit direction; angles: cosines; rgb: colour x power */
  spot(p, d, range, cosOut, cosIn, rgb) {
    const i = LT.uLn.value; if (i >= NL) return;
    LT.uLp.value[i].set(p.x, p.y, p.z, range); LT.uLd.value[i].set(d.x, d.y, d.z, cosOut); LT.uLc.value[i].set(...rgb, cosIn); LT.uLn.value = i + 1;
  }
  /** the lamp as seen: d = facing direction, or null for a lamp visible all round */
  flare(p, d, size, rgb) {
    const i = this.n; if (i >= NG) return; this.n++; const A = this.g.attributes;
    A.position.setXYZ(i, p.x, p.y, p.z); A.aDir.setXYZW(i, d?.x ?? 0, d?.y ?? 1, d?.z ?? 0, d ? 0 : 1); A.aCol.setXYZW(i, ...rgb, size);
  }
  /** beam in the air: L m long, r m wide at its end */
  cone(p, d, L, r, rgb) {
    const i = this.b; if (i >= NB) return; this.b++;
    const z = this.V.set(d.x, d.y, d.z).multiplyScalar(L), x = this.W.set(d.z, 0, -d.x); if (x.lengthSq() < 1e-4) x.set(1, 0, 0); x.normalize();
    const yx = d.y * x.z, yy = d.z * x.x - d.x * x.z, yz = -d.y * x.x;   // y = d x x
    this.beam.setMatrixAt(i, this.M.set(x.x * r, yx * r, z.x, p.x, 0, yy * r, z.y, p.y, x.z * r, yz * r, z.z, p.z, 0, 0, 0, 1)); this.beam.setColorAt(i, this.C.setRGB(...rgb));
  }
  end() {
    this.g.setDrawRange(0, this.n); this.glow.visible = this.n > 0; for (const k in this.g.attributes) this.g.attributes[k].needsUpdate = true;
    this.beam.count = this.b; this.beam.visible = this.b > 0; this.beam.instanceMatrix.needsUpdate = this.beam.instanceColor.needsUpdate = true;
  }
}

const HEAD = [1, 0.93, 0.78], RED = [1, 0.07, 0.04], GREEN = [0.1, 1, 0.35], WHITE = [1, 1, 1], mul = (c, k) => c.map(v => v * k), P = new THREE.Vector3(), D = new THREE.Vector3(), B = new THREE.Vector3(), S = new THREE.Vector3();
const lampCache = new WeakMap(), lamps = g => { let l = lampCache.get(g); if (!l) lampCache.set(g, l = lampsOf(g)); return l; };
const LOW = -0.055, TRAFFIC = 10, GLARE = 400;   // dip of the beams; traffic cars that really light the road; m: traffic glare drawn

/** all the lamps of the frame. k: how lit (timecyc lamps 0..1); car / heli: { M (Matrix4), geo, brake } or null, the player's, occupied; heli also dims (helimesh heliDims) and t (s);
 *  traffic: [{ M, geo, brake, d (m from the player) }]; trams: [{ M, geo, front }] */
export function vehicleLights(L, px, k, { car, heli, traffic, trams }) {
  L.begin(px); if (k <= 0.02) return L.end();
  const road = (v, own, real) => {   // a car or motorbike: head lamps forward, tail lamps back
    const l = lamps(v.geo), e = v.M.elements; D.set(e[8], e[9] + LOW, e[10]).normalize(); B.set(-e[8], -e[9], -e[10]); if (!l.head.length) return;
    P.set(0, 0, 0); for (const h of l.head) { S.set(...h).applyMatrix4(v.M); P.add(S); L.flare(S, D, 1.1, mul(HEAD, 0.9 * k)); if (own) { L.spot(S, D, 85, 0.80, 0.975, mul(HEAD, 1.35 * k)); L.cone(S, D, 16, 3.2, mul(HEAD, 0.05 * k)); } }
    P.multiplyScalar(1 / l.head.length);
    if (own) L.shadow = { p: P.clone().addScaledVector(D, 0.15), d: D.clone(), n: Math.min(2, l.head.length) };
    else if (real) { L.spot(P, D, 55, 0.80, 0.97, mul(HEAD, 1.3 * k)); L.cone(P, D, 12, 2.6, mul(HEAD, 0.045 * k)); }
    P.set(0, 0, 0); for (const h of l.tail) { S.set(...h).applyMatrix4(v.M); P.add(S); L.flare(S, B, v.brake > 0.5 ? 0.95 : 0.5, mul(RED, (v.brake > 0.5 ? 1.1 : 0.55) * k)); }
    if (real && l.tail.length) L.spot(P.multiplyScalar(1 / l.tail.length), B, v.brake > 0.5 ? 12 : 7, 0.2, 0.9, mul(RED, (v.brake > 0.5 ? 0.7 : 0.3) * k));
  };
  if (car) road(car, true, true);
  if (heli) {
    const { M, dims, t } = heli, at = (x, y, z) => S.set(x, y, z).applyMatrix4(M), h = lamps(heli.geo).head[0] || [0, dims.belly, 1.6], st = dims.stab, sx = Math.max(Math.abs(st.x[0]), Math.abs(st.x[1])), sz = (st.z[0] + st.z[1]) / 2, f = dims.fin[0][2];
    at(h[0], h[1] - 0.05, h[2]); D.set(0, -0.42, 0.9).transformDirection(M); L.spot(S, D, 190, 0.90, 0.965, mul(WHITE, 3.2 * k)); L.cone(S, D, 45, 10, mul(WHITE, 0.07 * k)); L.flare(S, D, 1.6, mul(WHITE, k)); L.shadow = { p: S.clone().addScaledVector(D, 0.2), d: D.clone(), n: 1 };
    L.flare(at(sx, st.y, sz), null, 0.55, mul(RED, 0.8 * k)); L.flare(at(-sx, st.y, sz), null, 0.55, mul(GREEN, 0.8 * k)); L.flare(at(0, f[1], f[0]), null, 0.4, mul(WHITE, 0.6 * k));   // +x is the left side
    const blink = t % 1.3 < 0.14, strobe = t % 1.7 < 0.05 || (t + 1.55) % 1.7 < 0.05;
    if (blink) { L.flare(at(0, f[1] + 0.08, f[0]), null, 1.8, mul(RED, 1.2 * k)); L.spot(S, P.set(0, -1, 0), 22, 0, 0.6, mul(RED, 0.7 * k)); }
    if (strobe) { L.flare(at(0, dims.belly - 0.1, -0.4), null, 2.4, mul(WHITE, 1.3 * k)); L.spot(S, P.set(0, -1, 0), 25, 0, 0.6, mul(WHITE, 0.8 * k)); }
  }
  for (const v of trams) {
    const l = lamps(v.geo), e = v.M.elements; D.set(e[8], e[9] + LOW, e[10]).normalize(); P.set(0, 0, 0);
    for (const h of v.front ? l.head : l.tail) { P.add(S.set(...h).applyMatrix4(v.M)); L.flare(S, D, 0.9, mul(v.front ? HEAD : RED, 0.8 * k)); }
    if (v.front && l.head.length) L.spot(P.multiplyScalar(1 / l.head.length), D, 60, 0.82, 0.97, mul(HEAD, 1.2 * k));
  }
  traffic.sort((a, b) => a.d - b.d).forEach((v, i) => { if (v.d < GLARE) road(v, false, i < TRAFFIC); });
  L.end();
}

/** lamps of a vehicle geometry (aPaint LAMP codes -1 head, -2 tail) in its own frame: { head: [[x, y, z]...], tail: [...] }, left and right separate */
export function lampsOf(g) {
  const P = g.attributes.position, K = g.attributes.aPaint, find = code => {
    const s = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let i = 0; i < P.count; i++) if (Math.abs(K.getX(i) - code) < 0.5) { const o = s[P.getX(i) > 0 ? 0 : 1]; o[0] += P.getX(i); o[1] += P.getY(i); o[2] += P.getZ(i); o[3]++; }
    const c = s.filter(o => o[3]).map(o => [o[0] / o[3], o[1] / o[3], o[2] / o[3]]);
    return c.length === 2 && c[0][0] - c[1][0] < 0.35 ? [[0, (c[0][1] + c[1][1]) / 2, (c[0][2] + c[1][2]) / 2]] : c;   // a motorbike has one
  };
  return { head: find(-1), tail: find(-2) };
}
