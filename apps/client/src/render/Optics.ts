import * as THREE from 'three';
import { ATT_VISUALS } from '../game/WeaponCatalog.ts';
import { WEAPON_MATERIAL, loadWeaponModel } from './WeaponModels.ts';

/**
 * Builds a mounted optic: the attachment model (glass stripped so you can see through it when
 * `seeThrough`) sitting on a gun's rail, plus a glowing reticle at the centre of the sight window.
 * Positions are in gun model space, scaled by `k` (gun shown at a different length than its catalog length).
 */
export interface MountedOptic {
  group: THREE.Group;
  /** Centre of the sight window in gun space (eye looks through this when aiming). */
  window: THREE.Vector3;
  eyeRelief: number;
}

const RED = new THREE.MeshBasicMaterial({ color: 0xff3b2f, fog: false });
const BLACK = new THREE.MeshBasicMaterial({ color: 0x101010, fog: false });

function reticle(style: string, size: number): THREE.Object3D {
  const g = new THREE.Group();
  if (style === 'dot') g.add(new THREE.Mesh(new THREE.CircleGeometry(size, 12), RED));
  else if (style === 'holo') {
    g.add(new THREE.Mesh(new THREE.CircleGeometry(size * 0.7, 10), RED));
    g.add(new THREE.Mesh(new THREE.RingGeometry(size * 3.2, size * 3.9, 24), RED));
  } else if (style === 'chevron') {
    const bar = (rz: number, x: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size * 3, size * 0.8), RED);
      m.rotation.z = rz;
      m.position.set(x, -size * 0.9, 0);
      return m;
    };
    g.add(bar(0.9, -size * 0.95), bar(-0.9, size * 0.95));
  } else {
    // Scope: thin black crosshair with a thicker outer post.
    const line = (w: number, h: number, x = 0, y = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), BLACK);
      m.position.set(x, y, 0);
      return m;
    };
    g.add(line(size * 14, size * 0.35), line(size * 0.35, size * 14));
  }
  return g;
}

export async function mountOptic(id: string, mount: [number, number, number], k: number, seeThrough: boolean): Promise<MountedOptic | null> {
  const v = ATT_VISUALS[id];
  if (!v) return null;
  const len = v.length * k;
  const m = await loadWeaponModel(v.file, len, seeThrough);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(m.geometry, WEAPON_MATERIAL);
  if (v.flip) mesh.rotation.y = Math.PI;
  group.add(mesh);
  // Base on the rail: bottom of the model at the mount height.
  group.position.set(mount[0] * k, mount[1] * k - m.box.min.y, mount[2] * k);
  const win = m.glass ? m.glass.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, m.box.max.y * 0.4, 0);
  if (v.flip) win.set(-win.x, win.y, -win.z);
  if (seeThrough) {
    const r = reticle(v.reticle, 0.0009 * Math.max(1, k));
    // Front edge of the window, facing the eye.
    const front = m.glass ? (v.flip ? -m.glass.max.z : m.glass.min.z) : win.z;
    r.position.set(win.x, win.y, front);
    group.add(r);
  }
  const window = win.clone().add(group.position);
  return { group, window, eyeRelief: v.eyeRelief };
}
