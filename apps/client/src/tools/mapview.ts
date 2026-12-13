/**
 * Dev tool: look at a map on its own, without touching the game.
 * Open http://localhost:5174/mapview.html (?map=mudline, ?time=night)
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MUDLINE_AREAS, PLAYER, PlayerBody, SAFFRON_AREAS, mapAt, mapById, TICK_DT, createMapWorld, initPhysics, type MapDef } from '@blockops/shared';
import { buildMapMeshes } from '../render/MapBuilder.ts';
import { createSky } from '../render/Sky.ts';

// ?map=mudline picks the map, ?time=night the time of day (where the map has one)
const params = new URLSearchParams(location.search);
const picked = mapById(params.get('map') ?? 'saffron');
const map: MapDef = mapAt(picked.def, params.get('time'));
const AREAS: Record<string, { name: string; p: [number, number] }[]> = { saffron: SAFFRON_AREAS, mudline: MUDLINE_AREAS };
const areas = AREAS[picked.id] ?? [];
/** Blocks whose underside is above this are treated as roofs (hidden with R). */
const ROOF_Y = 4.7;

document.getElementById('name')!.textContent = `${map.name} · ${map.blocks.length} blocks`;

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(map.fog.color, map.fog.near, map.fog.far);
const sky = createSky(map);
scene.add(sky);
scene.add(new THREE.HemisphereLight(map.ambient.sky, map.ambient.ground, map.ambient.intensity));
const sun = new THREE.DirectionalLight(map.sun.color, map.sun.intensity);
sun.position.set(...map.sun.dir).normalize().multiplyScalar(90);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
const half = Math.max(map.size[0], map.size[1]) * 0.75;
Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 220 });
sun.shadow.bias = -0.0004;
scene.add(sun);

const aniso = renderer.capabilities.getMaxAnisotropy();
const isRoof = (b: MapDef['blocks'][number]) => b.p[1] - b.s[1] / 2 >= ROOF_Y;
const body = buildMapMeshes(map, aniso, { only: (b) => !isRoof(b) });
const roofs = buildMapMeshes(map, aniso, { only: isRoof, props: false });
scene.add(body, roofs);

// Spawn markers
for (const s of map.spawns) {
  const m = new THREE.Mesh(
    new THREE.ConeGeometry(0.35, 1.1, 4),
    new THREE.MeshBasicMaterial({ color: s.p[2] < 0 ? 0x2f9a93 : 0xe8842c }),
  );
  m.position.set(s.p[0], s.p[1] + 2.4, s.p[2]);
  m.rotation.x = Math.PI;
  m.name = 'spawn-marker';
  scene.add(m);
}

// Area labels
const labels = new THREE.Group();
for (const a of areas) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 44px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(0,0,0,.8)';
  ctx.strokeText(a.name.toUpperCase(), 256, 48);
  ctx.fillStyle = '#fff';
  ctx.fillText(a.name.toUpperCase(), 256, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.set(8, 1.5, 1);
  s.position.set(a.p[0], 9, a.p[1]);
  s.renderOrder = 10;
  labels.add(s);
}
scene.add(labels);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;

function view(pos: [number, number, number], target: [number, number, number]) {
  camera.position.set(...pos);
  controls.target.set(...target);
  controls.update();
}
const VIEWS: Record<string, () => void> = {
  KeyT: () => view([0, 95, 0.01], [0, 0, 0]),
  Digit1: () => view([0, 1.6, -30], [0, 1.6, 0]), // north yard → mid
  Digit2: () => view([-34, -0.8, -21], [-34, -0.8, 21]), // down the canal
  Digit3: () => view([0, 1.6, -11], [0, 1.6, 12]), // through the bazaar
  Digit4: () => view([32, 1.6, -26], [32, 1.6, 26]), // down the alley
  Digit5: () => view([12.5, 1.6, -9], [22, 3, -16]), // workshop hall
  Digit6: () => view([29.5, 4.8, -14], [33, 1, 6]), // from the balcony
};
view([-48, 52, 62], [0, 0, 0]);

addEventListener('keydown', (e) => {
  VIEWS[e.code]?.();
  if (e.code === 'KeyR') roofs.visible = !roofs.visible;
  if (e.code === 'KeyL') labels.visible = !labels.visible;
});

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ── Walk mode: F drops you in at a spawn with the game's real movement and collision ──
const keys = new Set<string>();
let walker: PlayerBody | null = null;
let walking = false;
let yaw = Math.PI;
let pitch = 0;
let jumpQueued = false;
let acc = 0;
let last = performance.now();
let spawnIdx = 0;

async function startWalk() {
  if (!walker) {
    await initPhysics();
    walker = new PlayerBody(createMapWorld(map));
  }
  const sp = map.spawns[spawnIdx++ % map.spawns.length]!;
  walker.teleport(...sp.p);
  yaw = (sp.yaw * Math.PI) / 180;
  pitch = 0;
  walking = true;
  controls.enabled = false;
  labels.visible = false;
  roofs.visible = true;
  camera.fov = 75;
  camera.updateProjectionMatrix();
  void canvas.requestPointerLock();
}
function stopWalk() {
  walking = false;
  controls.enabled = true;
  camera.fov = 55;
  camera.updateProjectionMatrix();
  if (document.pointerLockElement) document.exitPointerLock();
  view([-48, 52, 62], [0, 0, 0]);
}
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyF') void startWalk();
  if (e.code === 'KeyG' && walking) stopWalk();
  if (e.code === 'Space' && walking) jumpQueued = true;
});
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('click', () => walking && !document.pointerLockElement && void canvas.requestPointerLock());
addEventListener('mousemove', (e) => {
  if (!walking || document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0022;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.0022));
});

function walkFrame(now: number) {
  acc = Math.min(acc + (now - last) / 1000, 0.1);
  while (acc >= TICK_DT) {
    acc -= TICK_DT;
    walker!.tick(
      {
        forward: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
        right: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
        jump: keys.has('Space'),
        crouch: keys.has('KeyC') || keys.has('ControlLeft'),
        sprint: keys.has('ShiftLeft'),
        ads: false,
        yaw,
      },
      jumpQueued,
      TICK_DT,
    );
    jumpQueued = false;
  }
  const f = walker!.feet;
  if (f.y < -20) walker!.teleport(...map.spawns[0]!.p);
  camera.position.set(f.x, f.y + walker!.currentHeight - (PLAYER.standHeight - 1.62), f.z);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
}

function frame(now: number) {
  if (walking && walker) walkFrame(now);
  else controls.update();
  last = now;
  sky.position.copy(camera.position);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Scripted screenshots: mapview.view('Digit2'); mapview.shot()
Object.assign(window, {
  mapview: {
    view: (k: string) => VIEWS[k]?.(),
    /** Inspect a dark map: fog off and the exposure turned up (`debug(false)` restores the real look). */
    debug: (on: boolean, exposure = 6, keepFog = false) => {
      scene.fog = on && !keepFog ? null : new THREE.Fog(map.fog.color, map.fog.near, map.fog.far);
      renderer.toneMapping = on ? THREE.LinearToneMapping : THREE.NoToneMapping;
      renderer.toneMappingExposure = exposure;
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m) m.needsUpdate = true;
      });
    },
    /** Camera at `pos` looking at `target`. */
    at: (pos: [number, number, number], target: [number, number, number]) => view(pos, target),
    roofs: (on: boolean) => (roofs.visible = on),
    /** Show / hide the spawn markers (hidden for map-picker thumbnails). */
    markers: (on: boolean) => scene.traverse((o) => o.name === 'spawn-marker' && (o.visible = on)),
    labels: (on: boolean) => (labels.visible = on),
    shot: (w?: number, h?: number) => {
      controls.update();
      sky.position.copy(camera.position);
      renderer.render(scene, camera);
      if (!w || !h) return canvas.toDataURL('image/jpeg', 0.85);
      // Scaled + centre-cropped to w × h (map-picker thumbnails)
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const k = Math.max(w / canvas.width, h / canvas.height);
      const sw = w / k, sh = h / k;
      c.getContext('2d')!.drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) / 2, sw, sh, 0, 0, w, h);
      return c.toDataURL('image/jpeg', 0.86);
    },
  },
});
