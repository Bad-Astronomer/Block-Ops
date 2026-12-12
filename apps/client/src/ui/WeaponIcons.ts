import * as THREE from 'three';
import { visualFor } from '../game/WeaponCatalog.ts';
import { WEAPON_MATERIAL, loadWeaponModel } from '../render/WeaponModels.ts';

const cache = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

/**
 * Side-view thumbnail (PNG data URL) of a weapon, rendered once from its real 3D model with a
 * throwaway renderer and cached. Renders are queued so only one WebGL context exists at a time.
 */
export function weaponIcon(id: string): Promise<string> {
  let p = cache.get(id);
  if (!p) {
    p = queue.then(() => render(id));
    queue = p.catch(() => {});
    cache.set(id, p);
  }
  return p;
}

let renderer: THREE.WebGLRenderer | null = null;
let disposeTimer = 0;

async function render(id: string): Promise<string> {
  const W = 200, H = 100;
  clearTimeout(disposeTimer);
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(W, H, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  const scene = new THREE.Scene();
  // Bright, even lighting + a rim light so dark gun parts keep their edges on any background.
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a99, 2.8));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(2, 3, 1);
  const rim = new THREE.DirectionalLight(0xffffff, 1.2);
  rim.position.set(-1, 1.5, -2);
  scene.add(key, rim);
  const v = visualFor(id);
  const wm = await loadWeaponModel(v.file, v.length);
  const mesh = new THREE.Mesh(wm.geometry, WEAPON_MATERIAL);
  mesh.rotation.x = -0.12;
  scene.add(mesh);
  // Look from the gun's right side (+X): barrel (−Z) points to the right of the icon.
  // Frame the model's real bounding box (pistols are tall for their length) in the 2:1 icon, with a margin.
  mesh.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(mesh);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const halfW = Math.max(size.z / 2, size.y) * 1.08; // icon is 2:1 → height half = halfW / 2 must cover size.y / 2
  const cam = new THREE.OrthographicCamera(-halfW, halfW, halfW / 2, -halfW / 2, 0.01, 10);
  cam.position.set(center.x + 3, center.y, center.z);
  cam.lookAt(center);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL('image/png');
  // Free the context shortly after the last icon.
  disposeTimer = window.setTimeout(() => {
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = null;
  }, 2000);
  return url;
}
