import * as THREE from 'three';
import { ATTACHMENTS } from '@blockops/shared';
import { ATT_VISUALS, attFile, type WeaponVisual } from '../game/WeaponCatalog.ts';
import { WEAPON_MATERIAL, loadWeaponModel } from './WeaponModels.ts';
import { RETICLE_STYLE_INDEX, colorHex, type ReticleChoice, type ReticleShape } from './Reticles.ts';

/**
 * Mounted optics + the "lens" trick (cheap, no second scene render):
 *
 * 1. Each frame, right after the WORLD is rendered (before the viewmodel), the finished image is copied
 *    into a texture (`captureScene`, one GPU framebuffer copy, only while a lens is in hand).
 * 2. The optic's glass is drawn with `LensMaterial`, which samples that texture at the fragment's own
 *    screen position, zoomed around the screen centre (1× for dots/holos, 2× for magnified optics).
 *    Because the copy only contains the world, you never see the inside of the optic's tube: the glass
 *    shows what's behind it (or a magnified view), while the gun and everything around stay normal.
 * 3. The reticle is drawn by the same shader at the exact screen centre (= where bullets go), so it's
 *    always on target no matter how the gun bobs or kicks.
 */
export interface MountedOptic {
  group: THREE.Group;
  /** Centre of the rear lens / window in gun space (the eye looks through this when aiming). */
  window: THREE.Vector3;
  eyeRelief: number;
  /** The lens material (magnified optics draw their reticle in it; see setLensReticle). */
  lens: THREE.ShaderMaterial | null;
}

/** Restyle a magnified lens's reticle (shape + colour). */
export function setLensReticle(lens: THREE.ShaderMaterial, r: ReticleChoice) {
  lens.uniforms.uStyle!.value = RETICLE_STYLE_INDEX[r.shape];
  (lens.uniforms.uColor!.value as THREE.Color).setHex(colorHex(r.color));
}

// ------------------------------------------------------------------ scene capture
let sceneTex: THREE.FramebufferTexture | null = null;
const shared = {
  tScene: { value: null as THREE.Texture | null },
  uRes: { value: new THREE.Vector2(1, 1) },
  uPx: { value: 1 },
};
let lensesInUse = 0;
const tmpSize = new THREE.Vector2();

/** True while a see-through optic is mounted on the viewmodel (the game then captures the scene). */
export function lensActive() {
  return lensesInUse > 0;
}

/** Copy the world render (current framebuffer) into the lens texture. Call between world and viewmodel renders. */
export function captureScene(renderer: THREE.WebGLRenderer) {
  renderer.getDrawingBufferSize(tmpSize);
  const w = Math.max(1, Math.floor(tmpSize.x)), h = Math.max(1, Math.floor(tmpSize.y));
  if (!sceneTex || sceneTex.image.width !== w || sceneTex.image.height !== h) {
    sceneTex?.dispose();
    sceneTex = new THREE.FramebufferTexture(w, h);
    sceneTex.minFilter = sceneTex.magFilter = THREE.LinearFilter;
    shared.tScene.value = sceneTex;
  }
  shared.uRes.value.set(w, h);
  shared.uPx.value = h / 1080; // reticle sizes are in "1080p pixels"
  renderer.copyFramebufferToTexture(sceneTex);
}



/** Lens surface: shows the captured world (zoomed) + a screen-centre reticle. */
function lensMaterial(zoom: number, style: ReticleShape | 'none', glass: THREE.Box3, localRim = false): THREE.ShaderMaterial {
  const center = glass.getCenter(new THREE.Vector3());
  const half = glass.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uZoom: { value: zoom },
      uStyle: { value: RETICLE_STYLE_INDEX[style] },
      uColor: { value: new THREE.Color(0xff2a1f) },
      uCenter: { value: center },
      uHalf: { value: new THREE.Vector2(Math.max(half.x, 1e-4), Math.max(half.y, 1e-4)) },
      uLocalRim: { value: localRim ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      uniform vec3 uCenter;
      uniform vec2 uHalf;
      varying vec2 vLocal;   // -1..1 across the glass
      varying vec3 vViewN;
      varying vec3 vViewPos;
      void main() {
        vLocal = (position.xy - uCenter.xy) / uHalf;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vViewN = normalMatrix * normal;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform vec2 uRes;
      uniform float uPx, uZoom, uLocalRim;
      uniform int uStyle;
      uniform vec3 uColor;
      varying vec2 vLocal;
      varying vec3 vViewN;
      varying vec3 vViewPos;
      float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
      void main() {
        // Sniper eyepieces: the baked glass is a rectangle on the eyepiece face — keep only the octagon inside it,
        // matching the low-poly scope tube (8 sides, a corner at the top; owner: no square patch, follow the tube).
        if (uLocalRim > 0.5) {
          const float SECT = 6.2831853 / 8.0;
          float a = atan(vLocal.y, vLocal.x) - (1.5707963 + 0.5 * SECT);
          float m = mod(a + 0.5 * SECT, SECT) - 0.5 * SECT;
          if (length(vLocal) * cos(m) > cos(0.5 * SECT)) discard;
        }
        vec2 uv = gl_FragCoord.xy / uRes;
        vec3 col;
        if (uZoom > 1.01) {
          // Magnified: fisheye (stronger zoom in the middle, rolling off to the rim), a little colour fringe and a
          // rim vignette — reads as real glass and hides the upscaling. r = distance from the aim point / lens radius.
          vec2 dpx = gl_FragCoord.xy - 0.5 * uRes;
          // (sniper scopes: the rim is the lens's own edge — the lens moves across the screen while aiming in)
          float r = uLocalRim > 0.5 ? min(length(vLocal), 1.1) : length(dpx) / (0.26 * uRes.y);
          // Sniper eyepieces: a much milder fisheye (owner, 2026-12-13) — mostly a flat zoom with a hint of curve.
          float fish = uLocalRim > 0.5 ? 0.06 : 0.28;
          float bulge = 1.0 - fish * r * r;
          vec2 off = (uv - 0.5) / uZoom * bulge;
          vec2 fringe = off * (uLocalRim > 0.5 ? 0.004 : 0.012) * r * r;
          col = vec3(texture2D(tScene, 0.5 + off + fringe).r, texture2D(tScene, 0.5 + off).g, texture2D(tScene, 0.5 + off - fringe).b);
          col *= 1.0 - 0.6 * smoothstep(0.62, 1.05, r);
          col = mix(col, col * vec3(0.95, 0.98, 1.0), 0.5);
        } else {
          // 1× glass (subtle, so the sight doesn't read as a cut-out): a hair of refraction at the rim, a cool coating
          // tint, rim darkening, and a sky reflection + diagonal glint that grow when you see the glass side-on (hip,
          // walking) and nearly vanish when you look straight through it (aiming).
          float r = length(vLocal);
          vec2 refr = vLocal * 0.0035 * r * r * r * vec2(uRes.y / uRes.x, 1.0);
          col = texture2D(tScene, uv - refr).rgb;
          float fres = pow(1.0 - abs(dot(normalize(vViewN), normalize(-vViewPos))), 3.0);
          col *= vec3(0.94, 0.985, 1.0);
          col *= 1.0 - 0.3 * smoothstep(0.55, 1.08, r);
          vec3 sky = mix(vec3(0.5, 0.6, 0.72), vec3(0.95, 0.97, 1.0), smoothstep(-0.7, 0.9, vLocal.y));
          float glint = smoothstep(0.22, 0.0, abs((vLocal.x + vLocal.y) * 0.7 - 0.45));
          col += sky * (0.035 + 0.5 * fres) + glint * (0.025 + 0.3 * fres);
        }
        vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uPx;      // pixels from the aim point (1080p scale)
        float d = length(p), a = 0.0;
        // Reticle shapes (see Reticles.ts; same geometry as the HUD's SVG). Lines ~2 px wide.
        vec2 q = abs(p);
        if (uStyle == 0) a = 1.0 - smoothstep(2.0, 3.2, d);                                                   // dot
        else if (uStyle == 1) a = max(1.0 - smoothstep(1.4, 2.4, d), 1.0 - smoothstep(0.9, 1.9, abs(d - 15.0))); // circle dot
        else if (uStyle == 2) a = 1.0 - smoothstep(1.0, 2.0, seg(vec2(q.x, p.y), vec2(0.0), vec2(9.0, -9.0)));   // chevron
        else if (uStyle == 4) a = 1.0 - smoothstep(1.0, 2.0, min(seg(q, vec2(3.0, 0.0), vec2(12.0, 0.0)), seg(q, vec2(0.0, 3.0), vec2(0.0, 12.0)))); // cross
        else if (uStyle == 5) a = 1.0 - smoothstep(1.0, 2.0, seg(q, vec2(2.1), vec2(8.5)));                  // X
        else if (uStyle == 6) a = 1.0 - smoothstep(1.0, 2.0, seg(q, vec2(5.0, 0.0), vec2(14.0, 6.0)));       // > <
        else if (uStyle == 7) a = max(1.0 - smoothstep(1.4, 2.4, d), 1.0 - smoothstep(1.0, 2.0, min(seg(vec2(q.x, p.y), vec2(6.0, 0.0), vec2(15.0, 0.0)), seg(p, vec2(0.0, -6.0), vec2(0.0, -15.0))))); // T-dot
        gl_FragColor = vec4(mix(col, uColor, a), 1.0);
      }`,
    toneMapped: false,
  });
}

/**
 * Sniper scope eyepiece (owner, 2026-12-13): the same lens at the scope's own magnification, seen while aiming in;
 * once fully aimed the scope overlay takes over (ADR-0005). `rear` = the eyepiece glass bounds (gun space).
 */
export function sniperLensMaterial(zoom: number, rear: THREE.Box3): THREE.ShaderMaterial {
  return lensMaterial(zoom, 'none', rear, true);
}

export async function mountOptic(id: string, mount: [number, number, number], k: number, seeThrough: boolean, theme?: string, scale = 1): Promise<MountedOptic | null> {
  const v = ATT_VISUALS[id];
  if (!v) return null;
  const len = v.length * k * scale;
  // Native orientation: the pack's optics are authored upright with the window facing +Z (the shooter).
  const m = await loadWeaponModel(attFile(id, theme)!, len, { native: true, stripGlass: seeThrough, recolor: v.recolor });
  const group = new THREE.Group();
  const body = new THREE.Group();
  const bodyMesh = new THREE.Mesh(m.geometry, WEAPON_MATERIAL);
  bodyMesh.userData.opticBody = true; // drawn before the scene copy, so lenses show the optic's own housing
  body.add(bodyMesh);
  let lens: THREE.ShaderMaterial | null = null;
  if (seeThrough && m.glassGeometry) {
    // Magnified lenses draw their reticle in the shader; 1× sights use the HUD reticle (see Hud.setReticle).
    const zoom = v.lensZoom ?? 1;
    lens = lensMaterial(zoom, zoom > 1 ? v.reticle : 'none', m.glassRear ?? m.glass ?? m.box);
    body.add(new THREE.Mesh(m.glassGeometry, lens));
  }
  group.add(body);
  // Base on the rail: bottom of the model at the mount height.
  group.position.set(mount[0] * k, mount[1] * k - m.box.min.y, mount[2] * k);
  // Look through the rear pane (eyepiece / window), not the middle of all the glass.
  const rear = m.glassRear ?? m.glass;
  const win = rear ? rear.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, m.box.max.y * 0.4, 0);
  if (rear) win.z = rear.max.z;
  win.y += (v.aimY ?? 0) * k;
  const window = win.add(group.position);
  return { group, window, eyeRelief: v.eyeRelief, lens };
}

/** Hang a foregrip under the handguard: top of the grip at the mount point. */
export async function mountGrip(id: string, mount: [number, number, number], k: number, theme?: string): Promise<THREE.Group | null> {
  const v = ATT_VISUALS[id];
  if (!v) return null;
  const m = await loadWeaponModel(attFile(id, theme)!, v.length * k, { native: true, recolor: v.recolor });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(m.geometry, WEAPON_MATERIAL));
  group.position.set(mount[0] * k, mount[1] * k - m.box.max.y, mount[2] * k);
  return group;
}

export interface MountedRail {
  group: THREE.Group;
  /** Front of the laser / light (beam origin) in gun space. */
  emitter: THREE.Vector3;
  kind: 'laser' | 'light';
}

type RailMount = NonNullable<NonNullable<WeaponVisual['mounts']>['rail']>;

/**
 * Clamp a laser / flashlight to the gun. The pack authors lasers for a top rail (body above the clamp) and lights for
 * an under rail (hanging below), so each is turned to face the gun's side ('right') or to hang under it ('under').
 */
export async function mountRail(id: string, rail: RailMount, k: number, theme?: string): Promise<MountedRail | null> {
  const v = ATT_VISUALS[id];
  const def = ATTACHMENTS[id];
  if (!v || !def || (def.kind !== 'laser' && def.kind !== 'light')) return null;
  const m = await loadWeaponModel(attFile(id, theme)!, v.length * (rail.scale ?? 1) * k, { native: true, recolor: v.recolor });
  const inner = new THREE.Group();
  inner.add(new THREE.Mesh(m.geometry, WEAPON_MATERIAL));
  const up = def.kind === 'laser';
  inner.rotation.z = rail.side === 'right' ? (up ? -Math.PI / 2 : Math.PI / 2) : up ? Math.PI : 0;
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const at = rail.at.map((x) => x * k) as [number, number, number];
  const inset = (up ? rail.laserInset : rail.lightInset) ?? 0;
  if (inset) {
    // Sink into the gun toward the bore (side rail: inward; under rail: upward).
    if (rail.side === 'right') at[0] -= inset * k;
    else at[1] += inset * k;
  }
  const group = new THREE.Group();
  group.add(inner);
  const cx = (box.min.x + box.max.x) / 2, cy = (box.min.y + box.max.y) / 2, cz = (box.min.z + box.max.z) / 2;
  group.position.set(
    rail.side === 'right' ? at[0] - box.min.x : at[0] - cx,
    rail.side === 'right' ? at[1] - cy : at[1] - box.max.y,
    at[2] - cz,
  );
  const emitter = new THREE.Vector3(cx, cy, box.min.z - 0.002).add(group.position);
  return { group, emitter, kind: def.kind };
}

/** Viewmodel layer for optic bodies (rendered before the scene copy). */
export const OPTIC_BODY_LAYER = 1;

/** Track lenses mounted on the viewmodel (only those need the per-frame scene capture). */
export function setViewmodelLens(on: boolean) {
  lensesInUse = on ? 1 : 0;
}
