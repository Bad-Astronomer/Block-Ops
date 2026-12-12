import * as THREE from 'three';
import { ATT_VISUALS } from '../game/WeaponCatalog.ts';
import { WEAPON_MATERIAL, loadWeaponModel } from './WeaponModels.ts';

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

const STYLE = { dot: 0, holo: 1, chevron: 2, none: 3 } as const;

/** Lens surface: shows the captured world (zoomed) + a screen-centre reticle. */
function lensMaterial(zoom: number, style: keyof typeof STYLE): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uZoom: { value: zoom },
      uStyle: { value: STYLE[style] },
      uColor: { value: new THREE.Color(0xff2a1f) },
    },
    vertexShader: /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform vec2 uRes;
      uniform float uPx, uZoom;
      uniform int uStyle;
      uniform vec3 uColor;
      float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
      void main() {
        vec2 uv = gl_FragCoord.xy / uRes;
        vec3 col = texture2D(tScene, 0.5 + (uv - 0.5) / uZoom).rgb;
        if (uZoom > 1.01) col *= 0.97;                       // a touch of glass on magnified optics
        vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uPx;      // pixels from the aim point (1080p scale)
        float d = length(p), a = 0.0;
        if (uStyle == 0) a = 1.0 - smoothstep(2.0, 3.2, d);                                         // dot
        else if (uStyle == 1) a = max(1.0 - smoothstep(1.4, 2.4, d), 1.0 - smoothstep(0.9, 1.9, abs(d - 15.0))); // holo ring + dot
        else if (uStyle == 2) a = 1.0 - smoothstep(1.0, 2.0, seg(vec2(abs(p.x), p.y), vec2(0.0), vec2(9.0, -9.0)));  // chevron
        gl_FragColor = vec4(mix(col, uColor, a), 1.0);
      }`,
    toneMapped: false,
  });
}

export async function mountOptic(id: string, mount: [number, number, number], k: number, seeThrough: boolean): Promise<MountedOptic | null> {
  const v = ATT_VISUALS[id];
  if (!v) return null;
  const len = v.length * k;
  // Native orientation: the pack's optics are authored upright with the window facing +Z (the shooter).
  const m = await loadWeaponModel(v.file, len, { native: true, stripGlass: seeThrough, recolor: v.recolor, stripInWindow: ['Blue', 'Red'], stripAll: v.stripAll });
  const group = new THREE.Group();
  const body = new THREE.Group(); // scaled (e.g. Tall Reflex narrowed to fit the M4)
  body.add(new THREE.Mesh(m.geometry, WEAPON_MATERIAL));
  if (seeThrough && m.glassGeometry) {
    // Magnified lenses draw their reticle in the shader; 1× sights use the HUD reticle (see Hud.setReticle).
    const zoom = v.lensZoom ?? 1;
    body.add(new THREE.Mesh(m.glassGeometry, lensMaterial(zoom, zoom > 1 ? v.reticle : 'none')));
  }
  if (v.scale) body.scale.set(...v.scale);
  group.add(body);
  // Base on the rail: bottom of the model at the mount height.
  const s = v.scale ?? [1, 1, 1];
  group.position.set(mount[0] * k, mount[1] * k - m.box.min.y * s[1], mount[2] * k);
  // Look through the rear pane (eyepiece / window), not the middle of all the glass.
  const rear = m.glassRear ?? m.glass;
  const win = rear ? rear.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, m.box.max.y * 0.4, 0);
  if (rear) win.z = rear.max.z;
  win.multiply(new THREE.Vector3(...s));
  win.y += (v.aimY ?? 0) * k;
  const window = win.add(group.position);
  return { group, window, eyeRelief: v.eyeRelief };
}

/** Track lenses mounted on the viewmodel (only those need the per-frame scene capture). */
export function setViewmodelLens(on: boolean) {
  lensesInUse = on ? 1 : 0;
}
