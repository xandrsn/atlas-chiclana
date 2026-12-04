// Sun and moon shadows (data/quality.json "shadow": map size, 0 = off): four orthographic depth maps seen from the light, from centimetres by the player
// to the whole view. Two per frame at most: 0 always, and 2 or 3 when the view or the light has moved, else 1. Moving things are only in 0 and 1. The pass draws the scene's own materials, which return
// early when uPass = 1, so instancing, skinning and leaf cut-outs cast the right silhouette. At night one more map belongs to the player's headlights.
import * as THREE from 'three';
import { LT, LIGHT_GLSL, NO_MAP } from './lights.js';

const val = value => ({ value }), KEYS = [0, 1, 2, 3], RAD = [16, 55, 190, 750], EVERY = [0, 0, 5, 25];   // m: half size of each map; movement that redraws it
/** uniforms shared by every lit material (makeMaterials spreads them into its own set). uSunDir: direction to the light, the sun or (uMoon = 1) the moon */
export const SH = { ...LT, ...Object.fromEntries(KEYS.flatMap(i => [['uSh' + i, val(NO_MAP)], ['uShM' + i, val(new THREE.Matrix4())]])), uShT: val(new THREE.Vector4(0.02, 0.05, 0.2, 0.7)), uShd: val(0), uPass: val(0), uSunDir: val(new THREE.Vector3(0, 1, 0)), uNight: val(0), uMoon: val(0), uSunOn: val(1) };

/** GLSL (fragment; needs uSunDir): sunShadow(world position, normal) = 1 lit .. 0 in shadow; spotLights() of render/lights.js */
export const SHADOW_GLSL = /* glsl */`
precision highp sampler2DShadow;
uniform sampler2DShadow ${KEYS.map(i => 'uSh' + i).join(', ')}; uniform mat4 ${KEYS.map(i => 'uShM' + i).join(', ')}; uniform vec4 uShT; uniform float uShd, uPass, uMoon, uSunOn;
float shPcf(sampler2DShadow m, vec3 p, float r) {   // 12 hardware taps on a spiral, r texels wide, the outer 4 first: all lit or all dark = done; Lod: no gradients, they are not allowed inside loops in Direct3D
  vec2 t = r / vec2(textureSize(m, 0)); p.z = min(p.z, 0.9999); float s = 0.0;
  for (int i = 11; i >= 0; i--) { if (i == 7 && (s <= 0.0 || s >= 4.0)) return s * 0.25; float a = float(i) * 2.39996, q = sqrt((float(i) + 0.5) / 12.0); s += textureLod(m, p + vec3(vec2(cos(a), sin(a)) * q * t, 0.0), 0.0); }
  return s / 12.0;
}
float shTap(int c, vec3 p) {   // a cascade's map by index: GLSL ES 3.0 cannot index samplers with a variable
  if (c == 0) return textureLod(uSh0, p, 0.0); if (c == 1) return textureLod(uSh1, p, 0.0); if (c == 2) return textureLod(uSh2, p, 0.0); return textureLod(uSh3, p, 0.0);
}
float shPcfC(int c, vec3 p, float r) {   // shPcf on cascade c (all four maps have the same size)
  vec2 t = r / vec2(textureSize(uSh0, 0)); p.z = min(p.z, 0.9999); float s = 0.0;
  for (int i = 11; i >= 0; i--) { if (i == 7 && (s <= 0.0 || s >= 4.0)) return s * 0.25; float a = float(i) * 2.39996, q = sqrt((float(i) + 0.5) / 12.0); s += shTap(c, p + vec3(vec2(cos(a), sin(a)) * q * t, 0.0)); }
  return s / 12.0;
}
const float SH_R[4] = float[4](2.6, 1.9, 1.6, 1.3);
float sunShadow(vec3 w, vec3 n) {   // nearest cascade that covers w, blended into the next one at its edge; one loop, not nested calls (15 inlined PCF loops made ANGLE / D3D crawl)
  if (uShd <= 0.0) return 1.0;
  float k = 1.0 - clamp(dot(n, uSunDir), 0.0, 1.0), s = 0.0, f = 1.0; vec3 o = n * (1.1 + 2.4 * k) + uSunDir;
  for (int c = 0; c < 4; c++) {
    mat4 M = c == 0 ? uShM0 : c == 1 ? uShM1 : c == 2 ? uShM2 : uShM3; vec3 p = (M * vec4(w + o * uShT[c], 1.0)).xyz; vec2 e = abs(p.xy - 0.5);
    float a = smoothstep(0.43, 0.49, max(e.x, e.y)); if (a >= 1.0) continue;
    s += f * (1.0 - a) * shPcfC(c, p, SH_R[c]); f *= a; if (f <= 0.0) break;
  }
  return mix(1.0, s + f, uShd);
}
` + LIGHT_GLSL;

/** patch an unlit vertex-colour material (baked light = lowpoly.js shadeOf): sun of the hour + sky fill + shadows + vehicle lights. Call last inside
 *  onBeforeCompile; N: GLSL of the normal in model space (after the pose), O: the normal the light was baked with */
export function sunLit(m, s, N = 'normal', O = 'normal') {
  m.userData.caster = true; Object.assign(s.uniforms, SH);
  s.vertexShader = 'varying vec3 vWp, vNw; varying float vO;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 wp_ = vec4(transformed, 1.0); vec3 n_ = ${N}, o_ = ${O};
#ifdef USE_INSTANCING
  wp_ = instanceMatrix * wp_; n_ = mat3(instanceMatrix) * n_;
#endif
  vWp = (modelMatrix * wp_).xyz; vNw = mat3(modelMatrix) * n_; vO = 0.62 + 0.38 * max(dot(o_, vec3(0.4494, 0.7989, 0.3995)), 0.0) + 0.08 * o_.y; }`);
  s.fragmentShader = 'varying vec3 vWp, vNw; varying float vO; uniform vec3 uSunDir;\n' + (/uniform float uNight/.test(s.fragmentShader) ? '' : 'uniform float uNight;\n') + SHADOW_GLSL + s.fragmentShader
    .replace('void main() {', 'float sh_ = 1.0;\nvoid main() {\n  if (uPass > 0.5) { gl_FragColor = vec4(1.0); return; }')
    .replace('#include <color_fragment>', `#include <color_fragment>
  { vec3 nw_ = normalize(vNw + vec3(0.0, 1e-4, 0.0)), a_ = diffuseColor.rgb / max(diffuse, vec3(0.25)); sh_ = sunShadow(vWp, nw_);
    diffuseColor.rgb *= mix(((0.43 + 0.10 * nw_.y) * mix(1.4, 1.0, uSunOn) + 0.64 * max(dot(nw_, uSunDir), 0.0) * sh_ * uSunOn) / vO, mix(1.0, 0.72 + 0.28 * sh_, uMoon), uNight);
    diffuseColor.rgb += a_ * spotLights(vWp, nw_); }`);
}

const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3();
const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export class SunShadows {
  /** ground(x, z) -> height; size: map size in texels (0: off) */
  constructor(scene, mats, ground, size) {
    Object.assign(this, { scene, mats, ground, size }); this.blob = mats.blob.opacity; this.t = 0; if (!size) return;
    const target = n => {
      const d = new THREE.DepthTexture(n, n, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
      return new THREE.WebGLRenderTarget(n, n, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: d });
    };
    const layers = (c, l) => { c.layers.disableAll(); for (const k of l) c.layers.enable(k); return c; };
    this.maps = KEYS.map(i => ({ rt: target(size), cam: layers(new THREE.OrthographicCamera(), i < 2 ? [1, 2] : [1]), M: SH['uShM' + i].value, x: 1e9, z: 0, R: 0, age: 1e9, dir: new THREE.Vector3() }));
    this.lamp = { rt: target(1024), cam: layers(new THREE.PerspectiveCamera(70, 1.6, 0.35, 120), [1, 2]) };
  }
  /** layers of the casters: 1 = cells and trees, 2 = moving things (their materials are marked by sunLit once compiled) */
  mark() {
    this.scene.traverse(o => { const m = o.material; if (!m) return; if (m === this.mats.world || m === this.mats.tree) o.layers.enable(1); else if (m.userData?.caster) o.layers.enable(2); });
  }
  pass(renderer, C, cx, cy, cz, R, dir) {
    const c = C.cam, D = R * 1.2 + 260, t = 2 * R / this.size;
    c.left = c.bottom = -R; c.right = c.top = R; const m = 40 + 0.1 * R, sy = Math.max(dir.y, 0.1); c.near = Math.max(1, D - (60 + m) / sy); c.far = D + m / sy;   // only the band from m under to 60 m + m over the centre's ground casts or receives: a 16 m map does not draw every cell its sun line crosses c.position.copy(dir); c.lookAt(0, 0, 0); c.updateMatrixWorld();
    _x.setFromMatrixColumn(c.matrixWorld, 0); _y.setFromMatrixColumn(c.matrixWorld, 1); _v.set(cx, cy, cz);
    const a = _v.dot(_x), b = _v.dot(_y); _v.addScaledVector(_x, Math.round(a / t) * t - a).addScaledVector(_y, Math.round(b / t) * t - b);   // whole texels: edges do not swim while moving
    c.position.copy(_v).addScaledVector(dir, D); c.updateMatrixWorld(); c.updateProjectionMatrix();
    C.M.copy(BIAS).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    renderer.setRenderTarget(C.rt); renderer.render(this.scene, c); return t;
  }
  /** spot: the player's lamps that cast shadows ({ p, d, n }, render/lights.js) or null */
  update(renderer, cam, dt, spot = null) {
    const u = this.mats.u, dir = u.uSunDir.value, s = this.size ? THREE.MathUtils.smoothstep(dir.y, 0.015, 0.07) : 0, lamp = !!(this.size && spot);
    this.mats.blob.opacity = this.blob * (1 - 0.8 * s * (1 - 0.6 * u.uNight.value)); SH.uShd.value = s; SH.uShLn.value = lamp ? spot.n : 0; if (!s && !lamp) return;
    if ((this.t -= dt) <= 0) { this.t = 0.5; this.mark(); }
    for (const i of KEYS) SH['uSh' + i].value = NO_MAP; SH.uShL.value = NO_MAP; SH.uPass.value = 1;   // never sample a map while it is being drawn
    if (s) {
      const { x, y, z } = cam.position, g = this.ground(x, z), grow = 1.3 ** Math.ceil(Math.max(0, Math.log(Math.max(1, (y - g) / 25)) / Math.log(1.3)));   // high up: wider maps
      cam.getWorldDirection(_f); _f.y = 0; if (_f.lengthSq() > 1e-6) _f.normalize();
      const due = KEYS.filter(i => {
        const C = this.maps[i], R = Math.min(RAD[3], RAD[i] * grow), k = i < 2 ? R * 0.6 : 0; C.age += dt; C.nx = x + _f.x * k; C.nz = z + _f.z * k; C.nR = R;
        return !EVERY[i] || R !== C.R || Math.hypot(C.nx - C.x, C.nz - C.z) >= EVERY[i] || C.dir.dot(dir) <= 0.999995 || C.age >= i - 1.5;
      }), one = due.length > 2 ? due.slice(2).reduce((a, b) => this.maps[a].age >= this.maps[b].age ? a : b) : 1;
      this.odd = !this.odd;   // one map per frame (each pass draws whole 256 m cells, ~0.7 M triangles): the near map on even frames, the one most due on odd ones
      for (const i of due) {
        const C = this.maps[i], { nx: cx, nz: cz, nR: R } = C; if (C.age < 1e8 && (i ? i !== one || !this.odd : this.odd)) continue;   // never drawn: now
        C.x = cx; C.z = cz; C.R = R; C.age = 0; C.dir.copy(dir); SH.uShT.value.setComponent(i, this.pass(renderer, C, cx, this.ground(cx, cz), cz, R, dir));
      }
    }
    if (lamp) {
      const c = this.lamp.cam; c.position.copy(spot.p); c.lookAt(_v.copy(spot.p).add(spot.d)); c.updateMatrixWorld(); SH.uShLM.value.copy(BIAS).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
      renderer.setRenderTarget(this.lamp.rt); renderer.render(this.scene, c); SH.uShL.value = this.lamp.rt.depthTexture;
    }
    SH.uPass.value = 0; if (s) for (const i of KEYS) SH['uSh' + i].value = this.maps[i].rt.depthTexture; renderer.setRenderTarget(null);
  }
}
