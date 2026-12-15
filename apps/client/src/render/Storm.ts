import * as THREE from 'three';
import type { MapDef, StormDef, StrikeMsg } from '@blockops/shared';
import { flashlightUniforms, MAX_LIGHTS } from './Flashlights.ts';

/**
 * Thunderstorms (docs/design/WEATHER.md): lightning that lights the open-sky side of everything for a moment, and
 * rain around the player that stays off anything under a roof.
 *
 * Cost: nothing while there's no flash (one uniform at 0); the rain is ONE LineSegments draw moved entirely on the
 * GPU; the roof map is rendered once per map load. Materials get the flash term through `patch*` (onBeforeCompile,
 * chained, like the flashlights), all reading one shared uniform block.
 */

export const stormUniforms = {
  uStormFlash: { value: 0 },
  uStormColor: { value: new THREE.Color(1, 1, 1) },
};

const FLASH_DECL = 'uniform float uStormFlash;\nuniform vec3 uStormColor;\n';

/** Baked map surfaces: the flash × how much open sky the texel sees (`<map>.sky.webp`, same layout as the lightmap). */
export function patchStormLightmap(mat: THREE.MeshBasicMaterial, skyMap: THREE.Texture) {
  if (mat.userData.stormPatched) return; // materials can be shared between meshes
  mat.userData.stormPatched = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, stormUniforms, { uSkyMap: { value: skyMap } });
    shader.fragmentShader = FLASH_DECL + 'uniform sampler2D uSkyMap;\n' + shader.fragmentShader.replace(
      '#include <aomap_fragment>',
      '#ifdef USE_LIGHTMAP\n  reflectedLight.indirectDiffuse += uStormColor * uStormFlash * texture2D(uSkyMap, vLightMapUv).r;\n#endif\n#include <aomap_fragment>',
    );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + '|storm';
  mat.needsUpdate = true;
}

/** GLSL for the baked props: their sky openness comes in per vertex (`aSky`). */
export const PROP_FLASH = {
  vertDecl: 'attribute float aSky;\n' + FLASH_DECL,
  /** Added to the prop's baked light. */
  vertTerm: ' + uStormColor * uStormFlash * aSky * 0.45', // Kenney's palette is far brighter than the mud: a smaller share
};

/** Things out in the open with no bake (the forest, the wire): a flat share of the flash. */
export function patchStormOpen(mat: THREE.MeshBasicMaterial, share = 0.6) {
  if (mat.userData.stormPatched) return; // materials can be shared between meshes
  mat.userData.stormPatched = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, stormUniforms);
    shader.fragmentShader = FLASH_DECL + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `outgoingLight += diffuseColor.rgb * uStormColor * uStormFlash * ${share.toFixed(2)};\n#include <opaque_fragment>`,
    );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + `|storm${share}`;
  mat.needsUpdate = true;
}

// ───────────────────────────── Roof map ─────────────────────────────
// The height of the highest surface over every point, rendered once from above. Rain below it is under cover.

const ROOF_LO = -12, ROOF_HI = 28; // encodable heights (m)
const ROOF_TEXEL = 0.5; // m

export class RoofMap {
  readonly texture: THREE.Texture;
  /** World rect covered: x0, z0, size x, size z. */
  readonly box = new THREE.Vector4();
  private data: Uint8Array;
  private w: number;
  private h: number;
  private rt: THREE.WebGLRenderTarget;

  constructor(renderer: THREE.WebGLRenderer, map: MapDef, mapRoot: THREE.Object3D) {
    const sx = map.size[0] + 8, sz = map.size[1] + 8;
    this.w = Math.ceil(sx / ROOF_TEXEL);
    this.h = Math.ceil(sz / ROOF_TEXEL);
    this.box.set(-sx / 2, -sz / 2, sx, sz);
    this.rt = new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: true, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
    const cam = new THREE.OrthographicCamera(-sx / 2, sx / 2, sz / 2, -sz / 2, 0.1, 200);
    cam.position.set(0, 100, 0);
    cam.up.set(0, 0, -1); // image rows run along +Z
    cam.lookAt(0, 0, 0);
    // World height packed into two 8-bit channels (16 bits over ROOF_LO…ROOF_HI)
    const mat = new THREE.ShaderMaterial({
      vertexShader: 'varying float vY; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying float vY; void main(){ float v = clamp((vY - ${ROOF_LO.toFixed(1)}) / ${(ROOF_HI - ROOF_LO).toFixed(1)}, 0.0, 1.0) * 255.0; gl_FragColor = vec4(floor(v) / 255.0, fract(v), 0.0, 1.0); }`,
      side: THREE.DoubleSide,
    });
    const scene = new THREE.Scene();
    // Only the map's own geometry (not the scenery forest, wire or glows), drawn in place
    const parts: THREE.Mesh[] = [];
    mapRoot.updateMatrixWorld(true);
    mapRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && o.name.startsWith('map:') && !o.name.startsWith('map:forest') && o.name !== 'map:wire') parts.push(m);
    });
    for (const m of parts) {
      const c = new THREE.Mesh(m.geometry, mat);
      c.matrixAutoUpdate = false;
      c.matrix.copy(m.matrixWorld);
      c.matrixWorld.copy(m.matrixWorld);
      scene.add(c);
    }
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 1); // nothing overhead = ROOF_LO = open sky
    renderer.clear();
    renderer.render(scene, cam);
    this.data = new Uint8Array(this.w * this.h * 4);
    renderer.readRenderTargetPixels(this.rt, 0, 0, this.w, this.h, this.data);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    mat.dispose();
    this.texture = this.rt.texture;
  }

  /** Height of the highest surface over (x, z). */
  at(x: number, z: number): number {
    const i = Math.floor(((x - this.box.x) / this.box.z) * this.w);
    // Render-target rows start at the bottom of the image = +Z (camera up is −Z)
    const j = Math.floor((1 - (z - this.box.y) / this.box.w) * this.h);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return ROOF_LO;
    const k = (j * this.w + i) * 4;
    return ROOF_LO + ((this.data[k]! + this.data[k + 1]! / 255) / 255) * (ROOF_HI - ROOF_LO);
  }

  dispose() {
    this.rt.dispose();
  }
}

// ───────────────────────────── Rain ─────────────────────────────

const RAIN_R = 16; // drops within this distance (m)
const RAIN_H = 16; // height of the rain column
const RAIN_SPEED = 15; // m/s
const RAIN_LEN = 0.55; // streak length

function rainMesh(drops: number, roof: RoofMap): THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const seed = new Float32Array(drops * 2 * 3);
  const end = new Float32Array(drops * 2);
  for (let i = 0; i < drops; i++) {
    const a = Math.random(), b = Math.random(), c = Math.random();
    seed.set([a, b, c, a, b, c], i * 6);
    end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(drops * 2 * 3), 3)); // unused; drops are placed in the shader
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uRoof: { value: roof.texture },
      uRoofBox: { value: roof.box },
      uBase: { value: 0.05 },
      ...stormUniforms,
      ...flashlightUniforms,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      attribute float aEnd;
      uniform float uTime;
      uniform vec3 uCam;
      uniform sampler2D uRoof;
      uniform vec4 uRoofBox;
      uniform vec3 uFlPos[${MAX_LIGHTS}];
      uniform vec3 uFlDir[${MAX_LIGHTS}];
      uniform float uFlPower[${MAX_LIGHTS}];
      varying float vA;
      varying float vLit;
      const float R = ${RAIN_R.toFixed(1)};
      const float H = ${RAIN_H.toFixed(1)};
      void main() {
        // Drops are anchored to the world on a 2R tile that wraps round the camera: moving doesn't drag them along.
        vec2 xz = uCam.xz + mod(aSeed.xy * 2.0 * R - uCam.xz + R, 2.0 * R) - R;
        float y = uCam.y - H * 0.4 + mod(aSeed.z * H - uTime * ${RAIN_SPEED.toFixed(1)}, H);
        vec3 p = vec3(xz.x + aEnd * 0.06, y - aEnd * ${RAIN_LEN.toFixed(2)}, xz.y + aEnd * 0.03);
        // Under a roof (a tunnel, a covered trench, a dugout): no rain.
        vec2 ruv = (xz - uRoofBox.xy) / uRoofBox.zw;
        vec4 rt = texture2D(uRoof, vec2(ruv.x, 1.0 - ruv.y));
        float roof = ${ROOF_LO.toFixed(1)} + (rt.r * 255.0 + rt.g) / 255.0 * ${(ROOF_HI - ROOF_LO).toFixed(1)};
        float d = distance(p, uCam);
        vA = (1.0 - smoothstep(R * 0.55, R, d)) * smoothstep(0.6, 2.2, d);
        if (p.y < roof - 0.05) vA = 0.0;
        // Caught in a flashlight beam: rain shows up as bright streaks (the classic look)
        vLit = 0.0;
        for (int i = 0; i < ${MAX_LIGHTS}; i++) {
          vec3 L = p - uFlPos[i];
          float dl = length(L);
          float cone = smoothstep(0.88, 0.97, dot(L / max(dl, 0.001), uFlDir[i]));
          vLit += cone * uFlPower[i] / (1.0 + 0.05 * dl * dl);
        }
        gl_Position = vA > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uBase;
      uniform float uStormFlash;
      uniform vec3 uStormColor;
      varying float vA;
      varying float vLit;
      void main() {
        vec3 c = vec3(0.62, 0.68, 0.78) * (uBase + vLit * 0.55) + uStormColor * uStormFlash * 0.35;
        gl_FragColor = vec4(c * vA, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const lines = new THREE.LineSegments(g, mat);
  lines.name = 'storm:rain';
  lines.frustumCulled = false;
  lines.renderOrder = 2;
  return lines;
}

// ───────────────────────────── Lightning ─────────────────────────────

/** Brightness over time of one strike: a bright flash, a gap, a second flicker, sometimes a third. */
function flashCurve(t: number, seed: number): number {
  const pulse = (t0: number, peak: number, decay: number) => (t < t0 ? 0 : peak * Math.exp(-(t - t0) / decay));
  const third = seed % 3 === 0;
  return pulse(0, 1, 0.05) + pulse(0.13 + (seed % 7) * 0.01, 0.75, 0.09) + (third ? pulse(0.42, 0.45, 0.12) : 0);
}

const RINGS: [number, number][] = [[1.5, 1], [3, 0.7], [5, 0.4]];
const DIRS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)] as const);

export interface StormHooks {
  /** Thunder after a strike: `dist` 0 (overhead) … 1 (far off). */
  thunder: (dist: number, delay: number) => void;
  /** Rain sound on/off and how exposed the listener is: 1 = in the open … 0 = deep under cover. */
  rain: (on: boolean, exposure: number) => void;
}

/**
 * One map's storm. `update` once per frame; `strike` when the server says so (online) — practice schedules its own.
 * Owns the rain mesh (add `object` to the scene) and drives the shared flash uniform, the fog and the sky.
 */
export class StormFx {
  readonly object = new THREE.Group();
  /** 0…~1: how lit things are right now (for the avatars' and the gun's lights). */
  flash = 0;
  private def: StormDef;
  private roof: RoofMap;
  private rain: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private strikes: { t: number; seed: number; power: number }[] = [];
  private time = 0;
  private nextLocal: number;
  private fogBase = new THREE.Color();
  private fogFlash = new THREE.Color();
  /** Smoothed listener exposure (rain sound), and the last value sent. */
  private exposure = 1;
  private sentExposure = -1;

  constructor(
    renderer: THREE.WebGLRenderer,
    map: MapDef,
    mapRoot: THREE.Object3D,
    private readonly fog: THREE.Fog,
    private readonly skyMat: THREE.ShaderMaterial,
    private readonly hooks: StormHooks,
    /** Practice: no server, so strikes are scheduled here. Online sessions set this false. */
    public local: boolean,
  ) {
    this.def = map.storm!;
    stormUniforms.uStormColor.value.setHex(this.def.color);
    this.fogBase.copy(fog.color);
    this.fogFlash.setHex(this.def.color).multiplyScalar(0.55);
    this.roof = new RoofMap(renderer, map, mapRoot);
    this.rain = rainMesh(this.def.drops, this.roof);
    this.object.add(this.rain);
    this.nextLocal = 4 + Math.random() * 6; // first one soon, so practice shows it off
    this.hooks.rain(true, 1);
  }

  /** A strike from the server (or the local schedule). */
  strike([, dist, seed]: StrikeMsg) {
    // Overhead strikes are brighter and the thunder comes almost at once; far ones flicker dimmer and rumble later.
    this.strikes.push({ t: this.time, seed, power: 0.45 + 0.55 * (1 - dist) });
    this.hooks.thunder(dist, 0.35 + dist * 2.8);
  }

  update(dt: number, cam: THREE.Vector3) {
    this.time += dt;
    if (this.local && this.time >= this.nextLocal) {
      const [lo, hi] = this.def.every;
      this.nextLocal = this.time + lo + Math.random() * (hi - lo);
      this.strike([Math.random() * 360, Math.random(), Math.floor(Math.random() * 1e6)]);
    }
    let f = 0;
    this.strikes = this.strikes.filter((s) => this.time - s.t < 1.5);
    for (const s of this.strikes) f += flashCurve(this.time - s.t, s.seed) * s.power;
    this.flash = Math.min(1.4, f);
    stormUniforms.uStormFlash.value = this.flash * this.def.flash;
    // Fog and sky light up with it: the dead forest shows in silhouette
    this.fog.color.copy(this.fogBase).lerp(this.fogFlash, Math.min(1, this.flash));
    const sf = this.skyMat.uniforms.flash;
    if (sf) sf.value = this.flash;
    const u = this.rain.material.uniforms;
    u.uTime!.value = this.time;
    (u.uCam!.value as THREE.Vector3).copy(cam);
    // Rain sound: how much open sky is around the listener (eased, so walking through a doorway is a smooth swap)
    this.exposure += (this.listenerExposure(cam) - this.exposure) * Math.min(1, dt * 4);
    if (Math.abs(this.exposure - this.sentExposure) > 0.02) {
      this.sentExposure = this.exposure;
      this.hooks.rain(true, this.exposure);
    }
  }

  /**
   * 1 out in the open. Under cover: the share of open sky in rings 1.5 / 3 / 5 m around you (nearer counts more), so
   * near a tunnel mouth or a stairwell you still hear a fair bit of the rain outside, and it fades as you go deeper.
   */
  private listenerExposure(cam: THREE.Vector3): number {
    const open = (x: number, z: number) => this.roof.at(x, z) <= cam.y + 0.2;
    if (open(cam.x, cam.z)) return 1;
    let s = 0, w = 0;
    for (const [r, wt] of RINGS)
      for (let k = 0; k < 8; k++) {
        w += wt;
        if (open(cam.x + DIRS[k]![0] * r, cam.z + DIRS[k]![1] * r)) s += wt;
      }
    return Math.min(0.65, (s / w) * 1.6);
  }

  dispose() {
    this.hooks.rain(false, 0);
    stormUniforms.uStormFlash.value = 0;
    this.fog.color.copy(this.fogBase);
    this.rain.geometry.dispose();
    this.rain.material.dispose();
    this.roof.dispose();
  }
}
