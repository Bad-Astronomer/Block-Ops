import * as THREE from 'three';
import { SUPPRESSOR, WEAPONS, type AttSlot, type AttachmentSet } from '@blockops/shared';
import { ATT_VISUALS, attFile, visualFor } from '../game/WeaponCatalog.ts';
import { WEAPON_MATERIAL, loadWeaponModel, preloadWeaponFiles } from '../render/WeaponModels.ts';
import { idle } from '../assets/Preload.ts';
import { mountGrip, mountOptic, mountRail } from '../render/Optics.ts';

/**
 * Thumbnails rendered once from the real 3D models with a throwaway renderer and cached:
 *   weaponIcon(id)        side view of a gun (loadout cards)
 *   attachmentIcon(id)    side view of an attachment (customization options)
 *   weaponPreview(id,att) a gun with its attachments mounted, plus where each slot sits in the
 *                         image (0..1) so the tablet can put slot markers on it (Bodycam-style)
 * Renders are queued so only one WebGL context exists at a time.
 */
const cache = new Map<string, Promise<unknown>>();
/** Finished renders by promise, so a card can paint a ready icon in the same frame (showIcon). */
const resolved = new WeakMap<Promise<unknown>, unknown>();
let queue: Promise<unknown> = Promise.resolve();

/**
 * Renders run one at a time (one WebGL context), but the model files they need start downloading as soon as the
 * render is asked for (`files`), so a queue of icons never waits on the network one file at a time.
 */
function queued<T>(key: string, job: () => Promise<T>, files: string[] = []): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) {
    void preloadWeaponFiles(files);
    p = queue.then(job);
    queue = p.catch(() => {});
    const q = p;
    q.then((v) => resolved.set(q, v)).catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/**
 * Puts an icon on an <img>: at once if it's already rendered (no flash of an empty card), otherwise it fades in
 * when ready. `isCurrent`: still wanted when it arrives (a reused card may show another gun by then).
 */
export function showIcon(img: HTMLImageElement, p: Promise<string>, isCurrent: () => boolean = () => true) {
  const now = resolved.get(p) as string | undefined;
  if (now !== undefined) {
    img.classList.remove('icon-wait');
    if (img.src !== now) img.src = now;
    return;
  }
  img.classList.add('icon-wait');
  void p.then((url) => {
    if (!isCurrent()) return;
    img.src = url;
    img.classList.remove('icon-wait');
    img.classList.add('icon-in');
  });
}

/** The value if this render is already done (for markup built as strings). */
export function iconNow<T>(p: Promise<T>): T | undefined {
  return resolved.get(p) as T | undefined;
}

/**
 * Snapshot of the canvas as a blob URL: the PNG is encoded off the main thread (toDataURL blocks for the big
 * previews). The snapshot is taken at the call, so the renderer can move on at once.
 */
function snap(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((res) => canvas.toBlob((b) => res(b ? URL.createObjectURL(b) : canvas.toDataURL('image/png')), 'image/png'));
}

let renderer: THREE.WebGLRenderer | null = null;
let disposeTimer = 0;

function getRenderer(w: number, h: number) {
  clearTimeout(disposeTimer);
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  renderer.setSize(w, h, false);
  return renderer;
}

function releaseSoon() {
  // Free the context shortly after the last render.
  disposeTimer = window.setTimeout(() => {
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = null;
  }, 2000);
}

function lit(): THREE.Scene {
  // Bright, even lighting + a rim light so dark gun parts keep their edges on any background.
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a99, 2.8));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(2, 3, 1);
  const rim = new THREE.DirectionalLight(0xffffff, 1.2);
  rim.position.set(-1, 1.5, -2);
  scene.add(key, rim);
  return scene;
}

/** Side view (from +X) framing `obj`'s bounding box in a w×h image with a margin. */
function frame(obj: THREE.Object3D, w: number, h: number, margin = 1.08, minHalfW = 0): THREE.OrthographicCamera {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const aspect = w / h;
  const halfW = Math.max(size.z / 2, (size.y / 2) * aspect, minHalfW) * margin;
  const cam = new THREE.OrthographicCamera(-halfW, halfW, halfW / aspect, -halfW / aspect, 0.01, 10);
  cam.position.set(center.x + 3, center.y, center.z);
  cam.lookAt(center);
  cam.updateMatrixWorld(true);
  return cam;
}

/** Customize stage: frame at least this half-width (m), so a pistol stays pistol-sized next to the rifles. */
const PREVIEW_MIN_HALF_W = 0.24;

export function weaponIcon(id: string): Promise<string> {
  return queued(`w:${id}`, async () => {
    const W = 200, H = 100;
    const r = getRenderer(W, H);
    const scene = lit();
    const v = visualFor(id);
    const wm = await loadWeaponModel(v.file, v.length);
    const mesh = new THREE.Mesh(wm.geometry, WEAPON_MATERIAL);
    mesh.rotation.x = -0.12;
    const obj = new THREE.Group();
    obj.add(mesh);
    if (WEAPONS[id]?.kind === 'gun' && (WEAPONS[id] as { dual?: unknown }).dual) {
      // The Twins (owner, 2026-12-16): two pistols, the second behind, up and ahead of the first.
      const back = new THREE.Mesh(wm.geometry, WEAPON_MATERIAL);
      back.position.set(-0.06, v.length * 0.22, -v.length * 0.28);
      back.rotation.x = -0.02;
      obj.add(back);
    }
    scene.add(obj);
    r.render(scene, frame(obj, W, H));
    const url = snap(r.domElement);
    releaseSoon();
    return url;
  }, [visualFor(id).file]);
}

/** A grenade standing up, framed tight in a portrait image (loadout grenade cards: taller than wide, never cropped). */
export function grenadeIcon(id: string): Promise<string> {
  return queued(`g:${id}`, async () => {
    const W = 120, H = 170;
    const r = getRenderer(W, H);
    const scene = lit();
    const v = visualFor(id);
    const wm = await loadWeaponModel(v.file, v.length);
    const mesh = new THREE.Mesh(wm.geometry, WEAPON_MATERIAL);
    mesh.rotation.x = -0.12;
    scene.add(mesh);
    r.render(scene, frame(mesh, W, H, 1.12));
    // Flashbang / smoke: their model's own light ring takes the colour. Frag / molotov have none: a painted band.
    const url = MODEL_RING.has(id) ? tintRing(r.domElement, id) : withBand(r.domElement, id);
    releaseSoon();
    return url;
  }, [visualFor(id).file]);
}

/**
 * Grenade colours (owner): a painted band around the body, like a real grenade's stripe, so the types read at a
 * glance (HUD tiles, loadout cards). Frag red, flashbang pale yellow, smoke pale blue, molotov orange.
 */
export const NADE_BAND: Record<string, string> = { frag: '#e2453c', flash: '#efe3a0', smoke: '#9cc8ec', molotov: '#f08a2c' };

/** Grenades whose model already has a light ring around it (owner: reuse it rather than painting a new one). */
const MODEL_RING = new Set(['flash', 'smoke']);

const toCanvas = (src: HTMLCanvasElement) => {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, 0, 0);
  return { c, g };
};
/** A light, unsaturated pixel: the model's ring (pale band) rather than its dark body. */
const isRing = (r: number, g: number, b: number) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return mx > 150 && (mx - mn) / mx < 0.3;
};

/** Rows [top, bottom] of the model's light ring in a lit render (the longest run of mostly-light rows), or null. */
function findRing(px: Uint8ClampedArray, w: number, h: number): [number, number] | null {
  let best: [number, number] | null = null, start = -1, gap = 0;
  for (let y = 0; y <= h; y++) {
    let solid = 0, light = 0;
    if (y < h) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (px[i + 3]! < 40) continue;
        solid++;
        if (isRing(px[i]!, px[i + 1]!, px[i + 2]!)) light++;
      }
    }
    const ring = solid > 0 && light >= 2 && light / solid > 0.35;
    if (ring) {
      if (start < 0) start = y;
      gap = 0;
    } else if (start >= 0 && ++gap > 1) {
      const end = y - gap;
      if (!best || end - start > best[1] - best[0]) best = [start, end];
      start = -1;
      gap = 0;
    }
  }
  return best;
}

/** Colour the model's own ring: its light pixels in the ring rows become the grenade's colour, keeping their shading. */
function tintRing(src: HTMLCanvasElement, id: string): string {
  const { c, g } = toCanvas(src);
  const img = g.getImageData(0, 0, c.width, c.height);
  const px = img.data;
  const rows = findRing(px, c.width, c.height);
  const col = new THREE.Color(NADE_BAND[id] ?? '#ffffff');
  if (!rows) return withBand(src, id);
  for (let y = Math.max(0, rows[0] - 1); y <= Math.min(c.height - 1, rows[1] + 1); y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (px[i + 3]! < 40 || !isRing(px[i]!, px[i + 1]!, px[i + 2]!)) continue;
      const shade = Math.min(1.1, Math.max(px[i]!, px[i + 1]!, px[i + 2]!) / 175);
      px[i] = Math.min(255, col.r * 255 * shade);
      px[i + 1] = Math.min(255, col.g * 255 * shade);
      px[i + 2] = Math.min(255, col.b * 255 * shade);
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/**
 * The rendered image as a PNG data URL, with the grenade's band painted across its body (only where the grenade
 * is: source-atop). `rows`: exactly where (the model's ring, for the HUD silhouette); otherwise a stripe at
 * ~52-68 % of the grenade's height, under the lever and cap.
 */
function withBand(src: HTMLCanvasElement, id: string, rows: [number, number] | null = null): string {
  const color = NADE_BAND[id];
  if (!color) return src.toDataURL('image/png');
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d')!;
  g.drawImage(src, 0, 0);
  // The grenade's vertical extent: first / last rows with any opaque pixel.
  const px = g.getImageData(0, 0, c.width, c.height).data;
  let top = -1, bottom = -1;
  for (let y = 0; y < c.height && top < 0; y++) for (let x = 0; x < c.width; x++) if (px[(y * c.width + x) * 4 + 3]! > 40) { top = y; break; }
  for (let y = c.height - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < c.width; x++) if (px[(y * c.width + x) * 4 + 3]! > 40) { bottom = y; break; }
  if (top < 0 || bottom <= top) return c.toDataURL('image/png');
  const h = bottom - top;
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = color;
  if (rows) {
    // At HUD size the model's ring is only a pixel or two: widen it around its middle so it reads.
    const mid = (rows[0] + rows[1]) / 2, bh = Math.max(rows[1] - rows[0] + 1, Math.round(h * 0.14), 3);
    g.fillRect(0, Math.round(mid - bh / 2), c.width, bh);
  }
  else g.fillRect(0, Math.round(top + h * 0.52), c.width, Math.max(2, Math.round(h * 0.16)));
  return c.toDataURL('image/png');
}

/**
 * HUD / kill-feed silhouette (docs/design/HUD.md): the real model in flat white, side view, barrel to the right,
 * no tilt. Same cache and renderer queue as the icons.
 */
export function weaponSilhouette(id: string, tight = false): Promise<string> {
  // tight: fill the image (grenade tiles) instead of sharing the guns' scale.
  return queued(`s:${id}:${tight ? 1 : 0}`, async () => {
    const W = 240, H = 80;
    const r = getRenderer(W, H);
    const scene = new THREE.Scene();
    const v = visualFor(id);
    // The knife model is oversized for first person; on the HUD it's drawn at a real karambit's length.
    const wm = await loadWeaponModel(v.file, v.kind === 'knife' ? SIL_KNIFE_LENGTH : v.length);
    const mesh = new THREE.Mesh(wm.geometry, SILHOUETTE);
    scene.add(mesh);
    const cam = frame(mesh, W, H, 1.02, tight ? 0 : SIL_MIN_SPAN / 2);
    // HUD grenade tiles: the band goes where the model's own ring is (flashbang / smoke), found in a lit render
    // with the same framing; the others get the painted band.
    let rows: [number, number] | null = null;
    if (tight && MODEL_RING.has(id)) {
      const lscene = lit();
      lscene.add(new THREE.Mesh(wm.geometry, WEAPON_MATERIAL));
      r.render(lscene, cam);
      const { c, g } = toCanvas(r.domElement);
      rows = findRing(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    }
    r.render(scene, cam);
    const url = tight ? withBand(r.domElement, id, rows) : snap(r.domElement);
    releaseSoon();
    return url;
  }, [visualFor(id).file]);
}
const SILHOUETTE = new THREE.MeshBasicMaterial({ color: 0xffffff });
/**
 * Silhouettes of anything shorter than this (m) are drawn at this span, so knives, pistols and grenades keep their size
 * relative to the guns instead of filling the box (owner: the karambit looked bigger than the rifles).
 */
const SIL_MIN_SPAN = 0.6;
const SIL_KNIFE_LENGTH = 0.2;

/** Option card image. The suppressor is per gun (its own model), so pass the gun for barrel attachments. */
export function attachmentIcon(id: string, gunId = ''): Promise<string> {
  const sup = id === SUPPRESSOR ? visualFor(gunId).suppressor : undefined;
  const theme = gunId ? visualFor(gunId).attTheme : undefined;
  return queued(`a:${id}:${sup?.file ?? ''}:${theme ?? ''}`, async () => {
    const W = 160, H = 100;
    const r = getRenderer(W, H);
    const scene = lit();
    const v = ATT_VISUALS[id];
    // Optics: authored upright (native). Suppressors: longest side → barrel, like on the gun.
    const m = sup ? await loadWeaponModel(sup.file, sup.length) : await loadWeaponModel(attFile(id, theme)!, v!.length, { native: true, recolor: v!.recolor });
    const mesh = new THREE.Mesh(m.geometry, WEAPON_MATERIAL);
    scene.add(mesh);
    r.render(scene, frame(mesh, W, H, 1.6));
    const url = snap(r.domElement);
    releaseSoon();
    return url;
  }, [sup ? sup.file : attFile(id, theme)!]);
}

export interface WeaponPreview {
  url: string;
  /** Slot marker positions in the image, 0..1 (x right, y down). */
  markers: Partial<Record<AttSlot, [number, number]>>;
}

export function weaponPreview(id: string, att: AttachmentSet): Promise<WeaponPreview> {
  return queued(`p:${id}:${att.optic ?? ''}:${att.barrel ?? ''}:${att.underbarrel ?? ''}:${att.rail ?? ''}`, async () => {
    const W = 640, H = 270;
    const r = getRenderer(W, H);
    const scene = lit();
    const v = visualFor(id);
    const wm = await loadWeaponModel(v.file, v.length);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(wm.geometry, WEAPON_MATERIAL));
    const mount = v.mounts?.optic;
    let opticAt: THREE.Vector3 | null = mount ? new THREE.Vector3(mount[0], mount[1] + 0.03, mount[2]) : null;
    if (mount && att.optic) {
      const o = await mountOptic(att.optic, mount, 1, false, v.attTheme, v.opticScale);
      if (o) {
        group.add(o.group);
        opticAt = o.window.clone();
      }
    }
    // Barrel: suppressor on the muzzle (same placement as the viewmodel); marker at the muzzle / suppressor middle.
    const sup = v.suppressor;
    let barrelAt: THREE.Vector3 | null = sup ? wm.muzzle.clone() : null;
    if (sup && att.barrel === SUPPRESSOR) {
      const sm = await loadWeaponModel(sup.file, sup.length);
      const mesh = new THREE.Mesh(sm.geometry, WEAPON_MATERIAL);
      mesh.position.set(wm.muzzle.x, wm.muzzle.y, wm.muzzle.z - sup.length / 2 + 0.008);
      group.add(mesh);
      barrelAt = mesh.position.clone();
    }
    // Underbarrel: foregrip hanging under the handguard; marker at the mount (or the grip's middle).
    const um = v.mounts?.underbarrel;
    let underAt: THREE.Vector3 | null = um ? new THREE.Vector3(um[0], um[1] - 0.02, um[2]) : null;
    if (um && att.underbarrel) {
      const g = await mountGrip(att.underbarrel, um, 1, v.attTheme);
      if (g) {
        group.add(g);
        const b = new THREE.Box3().setFromObject(g);
        underAt = b.getCenter(new THREE.Vector3());
      }
    }
    // Rail: laser / light on the side (rifles) or under the barrel (pistols); marker on it (or the clamp point).
    const rm = v.mounts?.rail;
    let railAt: THREE.Vector3 | null = rm ? new THREE.Vector3(rm.at[0], rm.at[1] - (rm.side === 'under' ? 0.015 : 0), rm.at[2]) : null;
    if (rm && att.rail) {
      const r = await mountRail(att.rail, rm, 1, v.attTheme);
      if (r) {
        group.add(r.group);
        railAt = new THREE.Box3().setFromObject(r.group).getCenter(new THREE.Vector3());
      }
    }
    scene.add(group);
    const cam = frame(group, W, H, 1.08, PREVIEW_MIN_HALF_W);
    r.render(scene, cam);
    const url = await snap(r.domElement);
    releaseSoon();
    const markers: WeaponPreview['markers'] = {};
    if (opticAt) {
      const p = opticAt.project(cam);
      markers.optic = [(p.x + 1) / 2, (1 - p.y) / 2];
    }
    if (barrelAt) {
      const p = barrelAt.project(cam);
      markers.barrel = [(p.x + 1) / 2, (1 - p.y) / 2];
    }
    if (underAt) {
      const p = underAt.project(cam);
      markers.underbarrel = [(p.x + 1) / 2, (1 - p.y) / 2];
    }
    if (railAt) {
      const p = railAt.project(cam);
      markers.rail = [(p.x + 1) / 2, (1 - p.y) / 2];
    }
    return { url, markers };
  }, previewFiles(id, att));
}

function previewFiles(id: string, att: AttachmentSet): string[] {
  const v = visualFor(id);
  const out = [v.file];
  if (att.barrel === SUPPRESSOR && v.suppressor) out.push(v.suppressor.file);
  for (const a of [att.optic, att.underbarrel, att.rail]) if (a && ATT_VISUALS[a]) out.push(attFile(a, v.attTheme)!);
  return out;
}

export interface WarmList {
  /** Loadout cards (side views). */
  guns: string[];
  nades: string[];
  /** HUD / kill feed silhouettes: [id, tight]. */
  silhouettes: [string, boolean][];
  /** Customize option cards: [attachment id, gun id]. */
  attachments: [string, string][];
  /** Customize previews of the guns you carry, as fitted. */
  previews: [string, AttachmentSet][];
}

/**
 * Renders every icon ahead of time, one per idle moment so the menu stays smooth (docs/design/LOADING.md).
 * `pause` is checked between renders: nothing is drawn while it says so (in a match, every frame matters).
 */
export async function warmIcons(list: WarmList, pause: () => boolean = () => false): Promise<void> {
  const jobs: (() => Promise<unknown>)[] = [
    ...list.guns.map((id) => () => weaponIcon(id)),
    ...list.nades.map((id) => () => grenadeIcon(id)),
    ...list.previews.map(([id, att]) => () => weaponPreview(id, att)),
    ...list.silhouettes.map(([id, tight]) => () => weaponSilhouette(id, tight)),
    ...list.attachments.map(([a, g]) => () => attachmentIcon(a, g)),
  ];
  for (const job of jobs) {
    while (pause()) await new Promise((r) => setTimeout(r, 1000));
    await idle(300);
    await job().catch(() => null);
  }
}
