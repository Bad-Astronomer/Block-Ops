import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lightmapLayout, type Block, type LightmapMeta, type LmRect, type MapDef, type PropDef, type Surface } from '@blockops/shared';
import { buildBackdrop } from './Backdrop.ts';
import { PROP_FLASH, patchStormLightmap, stormUniforms } from './Storm.ts';
import { MINIMAL_SCALE, SURFACE_SCALE, minimalTexture, surfaceTexture } from './textures.ts';
import { fetchJson } from '../assets/Cache.ts';

/**
 * Turns a MapDef's block list into ONE mesh per surface type (≈5 draw calls for the
 * whole map, no matter how many blocks). Each block gets:
 *  - world-space tiling UVs (textures line up across neighbouring blocks)
 *  - vertex colours = block tint × cheap fake ambient occlusion (darker at the bottom of side faces)
 */

// Face definitions: normal axis, sign, and the two in-plane axes used for UVs.
const FACES: { n: [number, number, number]; u: 0 | 1 | 2; v: 0 | 1 | 2 }[] = [
  { n: [1, 0, 0], u: 2, v: 1 },
  { n: [-1, 0, 0], u: 2, v: 1 },
  { n: [0, 1, 0], u: 0, v: 2 },
  { n: [0, -1, 0], u: 0, v: 2 },
  { n: [0, 0, 1], u: 0, v: 1 },
  { n: [0, 0, -1], u: 0, v: 1 },
];

interface Buffers {
  pos: number[];
  nrm: number[];
  uv: number[];
  /** Lightmap UVs (baked maps only). */
  uv1: number[];
  col: number[];
  idx: number[];
}

const tmpV = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpColor = new THREE.Color();

export function blockMatrix(b: Block, out = new THREE.Matrix4()): THREE.Matrix4 {
  const q = new THREE.Quaternion();
  if (b.r) q.setFromEuler(new THREE.Euler(...b.r.map(THREE.MathUtils.degToRad) as [number, number, number]));
  return out.compose(new THREE.Vector3(...b.p), q, new THREE.Vector3(1, 1, 1));
}

/** `lm` = this block's six lightmap rects + atlas size: UVs then address the lightmap and the fake AO is left out. */
function addBlock(buf: Buffers, b: Block, toon: boolean, lm?: { rects: LmRect[]; at: number; w: number; h: number }) {
  const half = [b.s[0] / 2, b.s[1] / 2, b.s[2] / 2];
  const m = blockMatrix(b);
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const scale = toon ? MINIMAL_SCALE[b.surface] : SURFACE_SCALE[b.surface];
  tmpColor.setHex(b.color, THREE.SRGBColorSpace);

  for (let fi = 0; fi < FACES.length; fi++) {
    if (b.buried && (b.buried >> fi) & 1) continue; // never seen
    const f = FACES[fi]!;
    const rect = lm?.rects[lm.at + fi];
    const na = f.n.findIndex((x) => x !== 0);
    const sgn = f.n[na]!;
    const base = buf.pos.length / 3;
    // 4 corners in (u, v) ∈ {-1, 1}²
    const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [cu, cv] of corners) {
      const local = [0, 0, 0];
      local[na] = sgn * half[na]!;
      local[f.u] = cu * half[f.u]!;
      local[f.v] = cv * half[f.v]!;
      tmpV.set(local[0]!, local[1]!, local[2]!).applyMatrix4(m);
      buf.pos.push(tmpV.x, tmpV.y, tmpV.z);
      tmpN.set(...f.n).applyMatrix3(nm).normalize();
      buf.nrm.push(tmpN.x, tmpN.y, tmpN.z);

      if (rect) buf.uv1.push((rect.x + ((cu + 1) / 2) * rect.w) / lm!.w, 1 - (rect.y + ((cv + 1) / 2) * rect.h) / lm!.h);
      if (scale === 'face') {
        buf.uv.push((cu + 1) / 2, (cv + 1) / 2);
      } else {
        // World-aligned tiling for unrotated blocks; local tiling for rotated ones.
        const wu = (b.r ? 0 : b.p[f.u]) + local[f.u]!;
        const wv = (b.r ? 0 : b.p[f.v]) + local[f.v]!;
        buf.uv.push(wu / scale, wv / scale);
      }

      // Fake AO: side faces darken toward their bottom edge; bottom faces dark.
      let ao = 1;
      if (rect) ao = 1;
      else if (f.n[1] === 0) ao = cv < 0 ? 0.74 : 1.0;
      else if (f.n[1] < 0) ao = 0.6;
      buf.col.push(tmpColor.r * ao, tmpColor.g * ao, tmpColor.b * ao);
    }
    // Winding: ensure CCW when viewed from outside.
    const flip = (sgn > 0) !== (((f.u + 1) % 3) === f.v);
    if (flip) buf.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

let toonRamp: THREE.DataTexture | null = null;
/** Soft light ramp shared by every toon material: shadow sides stay bright, and it blends smoothly (no hard bands). */
function toonGradient(): THREE.DataTexture {
  if (toonRamp) return toonRamp;
  toonRamp = new THREE.DataTexture(new Uint8Array([150, 200, 235, 255]), 4, 1, THREE.RedFormat);
  toonRamp.minFilter = toonRamp.magFilter = THREE.LinearFilter;
  toonRamp.needsUpdate = true;
  return toonRamp;
}

const propLoader = new GLTFLoader();
const propCache = new Map<string, Promise<{ geometry: THREE.BufferGeometry; map: THREE.Texture | null }>>();

/** One model flattened to a single non-indexed geometry in its own space (cached per file). */
function loadProp(model: string) {
  const hit = loadPropOnce(model);
  hit.catch(() => propCache.delete(model)); // a failed download can be retried next time
  return hit;
}
function loadPropOnce(model: string) {
  let hit = propCache.get(model);
  if (!hit) {
    hit = propLoader.loadAsync(`/models/props/${model}.glb`).then((gltf) => {
      const parts: THREE.BufferGeometry[] = [];
      let map: THREE.Texture | null = null;
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const src = o.geometry as THREE.BufferGeometry;
        const g = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, src.getAttribute(name).clone());
        if (src.index) g.setIndex(src.index.clone());
        parts.push((g.index ? g.toNonIndexed() : g).applyMatrix4(o.matrixWorld));
        map ??= (o.material as THREE.MeshStandardMaterial).map;
      });
      return { geometry: mergeGeometries(parts)!, map };
    });
    propCache.set(model, hit);
  }
  return hit;
}

/**
 * One of the map's prop models as a mesh of its own, lit by the scene's lights (not baked): for pieces the game places
 * itself (Zombies: the lanterns on the generators and the exit posts). Resolves once it has loaded.
 */
const propMats = new Map<string, THREE.MeshLambertMaterial>();
export function propMesh(model: string, scale = 1): Promise<THREE.Mesh> {
  return loadProp(model).then(({ geometry, map }) => {
    let mat = propMats.get(model);
    if (!mat) propMats.set(model, (mat = new THREE.MeshLambertMaterial({ map })));
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.scale.setScalar(scale);
    return mesh;
  });
}

/**
 * Unlit material for baked props: model colour × the per-vertex baked light (`aLight`).
 * The light is applied at the very end rather than folded into the colour, so anything added before it in the
 * shader (the flashlight term) still sees the model's true colour and can light a prop that sits in the dark.
 */
function bakedPropMaterial(map: THREE.Texture | null): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ map });
  mat.onBeforeCompile = (shader) => {
    // Lightning (storms) adds to the baked light by how open to the sky the prop is; 0 the rest of the time.
    Object.assign(shader.uniforms, stormUniforms);
    shader.vertexShader = 'attribute vec3 aLight;\nvarying vec3 vBakedLight;\n' + PROP_FLASH.vertDecl + shader.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>\n  vBakedLight = aLight${PROP_FLASH.vertTerm};`);
    shader.fragmentShader = 'varying vec3 vBakedLight;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight *= vBakedLight;\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'baked-prop';
  return mat;
}

/** All of a map's props as one mesh per kit (kit = the folder, which shares one colour texture). */
async function addProps(group: THREE.Group, props: PropDef[], bakedMeta?: Promise<LightmapMeta | null>, tint?: number) {
  const loaded = await Promise.all(props.map((p) => loadProp(p.model)));
  const baked = (await bakedMeta) ?? null;
  const byKit = new Map<string, { parts: THREE.BufferGeometry[]; map: THREE.Texture | null }>();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  props.forEach((p, i) => {
    const kit = p.model.split('/')[0]!;
    let k = byKit.get(kit);
    if (!k) byKit.set(kit, (k = { parts: [], map: loaded[i]!.map }));
    const s = p.scale ?? 1;
    m.compose(new THREE.Vector3(...p.p), q.setFromAxisAngle(up, THREE.MathUtils.degToRad(p.yaw ?? 0)), new THREE.Vector3(s, s, s));
    const g = loaded[i]!.geometry.clone().applyMatrix4(m);
    if (baked) {
      // Baked maps: light the prop per vertex from the same sun + sky the lightmap used. No shadow map, so no acne.
      const [vis = 1, open = 1, lr = 0, lg = 0, lb = 0] = baked.props[i] ?? [];
      const lamp = [lr, lg, lb];
      const amb = baked.aoFloor + (1 - baked.aoFloor) * open;
      const nrm = g.getAttribute('normal');
      const col = new Float32Array(nrm.count * 3);
      for (let v = 0; v < nrm.count; v++) {
        const nl = Math.hypot(nrm.getX(v), nrm.getY(v), nrm.getZ(v)) || 1;
        const nx = nrm.getX(v) / nl, ny = nrm.getY(v) / nl, nz = nrm.getZ(v) / nl;
        // Wrapped a little, so faces turned away from the sun still show some shape.
        const s = Math.max(0, (nx * baked.sunDir[0] + ny * baked.sunDir[1] + nz * baked.sunDir[2]) * 0.85 + 0.15) * vis;
        const h = 0.5 + 0.5 * ny;
        for (let c = 0; c < 3; c++) col[v * 3 + c] = baked.sun[c]! * s + (baked.ground[c]! + (baked.sky[c]! - baked.ground[c]!) * h) * amb + lamp[c]!;
      }
      g.setAttribute('aLight', new THREE.BufferAttribute(col, 3));
      g.setAttribute('aSky', new THREE.BufferAttribute(new Float32Array(nrm.count).fill(open), 1));
    }
    k.parts.push(g);
  });
  for (const [kit, k] of byKit) {
    const mat = baked ? bakedPropMaterial(k.map) : new THREE.MeshToonMaterial({ map: k.map, gradientMap: toonGradient() });
    if (tint !== undefined) mat.color.setHex(tint);
    const mesh = new THREE.Mesh(mergeGeometries(k.parts)!, mat);
    for (const g of k.parts) g.dispose();
    mesh.name = `map:props:${kit}`;
    mesh.castShadow = !baked;
    mesh.receiveShadow = !baked;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
}

let glowTex: THREE.Texture | null = null;
/** A soft additive halo at every lit lamp: one draw call for all of them. */
function lampGlows(map: MapDef): THREE.Points {
  if (!glowTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    glowTex = new THREE.CanvasTexture(c);
  }
  const lights = map.lights!.filter((l) => !l.bakedOnly);
  const pos = new Float32Array(lights.length * 3);
  const col = new Float32Array(lights.length * 3);
  const tmp = new THREE.Color();
  lights.forEach((l, i) => {
    pos.set(l.p, i * 3);
    tmp.setHex(l.color, THREE.SRGBColorSpace);
    col.set([tmp.r, tmp.g, tmp.b], i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTex, size: 1.5, sizeAttenuation: true, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  pts.name = 'map:lamp-glows';
  pts.frustumCulled = false;
  return pts;
}

/** `only` draws a subset of the blocks (the map viewer splits roofs off); `props: false` leaves the models out. */
export function buildMapMeshes(
  map: MapDef,
  anisotropy: number,
  opts: { only?: (b: Block) => boolean; props?: boolean } = {},
): MapGroup {
  const group = new THREE.Group() as MapGroup;
  group.name = 'map';
  const toon = map.look === 'toon';
  // Baked lighting: one unlit mesh × lightmap. If the baked files are missing or older than the map, fall back to live lighting.
  const layout = map.lightmap ? lightmapLayout(map, map.lightmap.density) : null;
  const baked = layout ? bakedFiles(map, layout.signature) : null;
  const meta = baked?.meta;
  const waits: Promise<unknown>[] = [];
  if (map.props?.length && opts.props !== false)
    waits.push(addProps(group, map.props, meta, map.propTint).catch((e) => console.error('map props failed to load', e)));
  const lightTex = baked?.light;
  // Storms: open-sky map for the lightning (written by the bake next to the lightmap)
  const skyTex = baked?.sky;
  if (map.lampsOn && map.lights?.length && opts.props !== false) group.add(lampGlows(map));
  const backdrop = opts.props !== false ? buildBackdrop(map) : null;
  if (backdrop) group.add(backdrop);
  let drawnIndex = 0;
  const bySurface = new Map<Surface, Buffers>();
  for (const b of map.blocks) {
    if (b.hidden) continue;
    if (opts.only && !opts.only(b)) {
      drawnIndex++;
      continue;
    }
    let buf = bySurface.get(b.surface);
    if (!buf) bySurface.set(b.surface, (buf = { pos: [], nrm: [], uv: [], uv1: [], col: [], idx: [] }));
    addBlock(buf, b, toon, layout ? { rects: layout.rects, at: drawnIndex * 6, w: layout.width, h: layout.height } : undefined);
    drawnIndex++;
  }
  for (const [surface, buf] of bySurface) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
    if (buf.uv1.length) g.setAttribute('uv1', new THREE.Float32BufferAttribute(buf.uv1, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
    g.setIndex(buf.idx);
    g.computeBoundingSphere();
    const mat = toon
      ? new THREE.MeshToonMaterial({ map: minimalTexture(surface, anisotropy), vertexColors: true, gradientMap: toonGradient() })
      : new THREE.MeshLambertMaterial({ map: surfaceTexture(surface, anisotropy), vertexColors: true });
    const mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(g, mat);
    mesh.name = `map:${surface}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    if (lightTex) {
      waits.push(lightTex.then(async (l) => {
        if (!l) return;
        // Unlit: block colour × minimal texture × baked light. (three scales a basic material's lightmap by 1/π.)
        const lit = new THREE.MeshBasicMaterial({ map: minimalTexture(surface, anisotropy), lightMap: l.tex, lightMapIntensity: l.range * Math.PI, vertexColors: true });
        mesh.material.dispose();
        mesh.material = lit;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        const sky = await skyTex;
        if (sky) patchStormLightmap(lit, sky);
      }));
    }
  }
  group.ready = Promise.all(waits).then(() => {});
  return group;
}

/** A built map: `ready` resolves once its baked light, storm map and props are in (never rejects). */
export type MapGroup = THREE.Group & { ready: Promise<void> };

interface BakedFiles {
  meta: Promise<LightmapMeta | null>;
  light: Promise<{ tex: THREE.Texture; range: number } | null>;
  sky: Promise<THREE.Texture | null> | null;
}
const bakedCache = new Map<string, BakedFiles>();
const texLoader = new THREE.TextureLoader();

/**
 * A map's baked files (`<file>.light.json` / `.light.webp`, plus `.sky.webp` for storms), loaded once per page and
 * shared by every build of that map. Missing or stale bakes resolve null (live lighting).
 */
function bakedFiles(map: MapDef, signature: string): BakedFiles {
  const file = map.lightmap!.file;
  const storm = map.weather === 'rain' && !!map.storm;
  const key = `${file}|${signature}|${storm}`;
  let hit = bakedCache.get(key);
  if (hit) return hit;
  const meta = fetchJson<LightmapMeta>(`/maps/${file}.light.json`).then((m) => {
    if (m && m.signature === signature) return m;
    console.warn(`${map.name}: baked lighting is missing or stale; run "npm run bake:maps". Using live lighting.`);
    return null;
  });
  // One lightmap texture shared by every surface mesh (uses the second UV set).
  const light = meta.then((m) =>
    m
      ? texLoader.loadAsync(`/maps/${file}.light.webp`).then((tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.generateMipmaps = false;
          tex.minFilter = tex.magFilter = THREE.LinearFilter;
          tex.channel = 1;
          tex.needsUpdate = true;
          return { tex, range: m.range };
        })
      : null,
  ).catch(() => null);
  const sky = storm
    ? light.then((l) =>
        l
          ? texLoader.loadAsync(`/maps/${file}.sky.webp`).then((t) => {
              t.colorSpace = THREE.NoColorSpace;
              t.generateMipmaps = false;
              t.minFilter = t.magFilter = THREE.LinearFilter;
              return t;
            })
          : null,
      ).catch(() => null)
    : null;
  hit = { meta, light, sky };
  // A failed download shouldn't stick for the rest of the page: forget it so the next build tries again.
  void light.then((l) => l || bakedCache.get(key) !== hit || bakedCache.delete(key));
  bakedCache.set(key, hit);
  return hit;
}

/**
 * Downloads and decodes everything a map needs (baked light, storm map, props) without building it, so the build
 * later is instant (the loading tablet / idle warm-up, docs/design/LOADING.md). Never rejects.
 */
export function preloadMapAssets(map: MapDef): Promise<void> {
  const jobs: Promise<unknown>[] = (map.props ?? []).map((p) => loadProp(p.model).catch(() => null));
  if (map.lightmap) {
    const b = bakedFiles(map, lightmapLayout(map, map.lightmap.density).signature);
    jobs.push(b.light);
    if (b.sky) jobs.push(b.sky);
  }
  return Promise.all(jobs).then(() => {});
}
