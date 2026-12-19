/**
 * Dev tool: the Zombie Lab (TRD-006 Z0). Walk real Mudline at night with a flashlight, spawn every zombie type and the
 * boss, let them hunt you, shoot them (headshots take heads off), or line them up to inspect each animation.
 * Open http://localhost:5174/zombies.html — it never touches the game or the server.
 *
 * Zombies run on the shared horde engine (flow field on the nav grid, packages/shared/src/zombies/Horde.ts) — the
 * same AI the server runs in Z1 — so they path round trenches, take the stairs and exits, climb and drop ledges.
 */
import * as THREE from 'three';
import { Horde, MUDLINE, PLAYER, PLAYER_MOVE_FILTER, PlayerBody, RAPIER, TICK_DT, ZEvent, ZState, createMapWorld, initPhysics, mapAt, navFor, zombieKindIndex } from '@blockops/shared';
import { buildMapMeshes } from '../render/MapBuilder.ts';
import { createSky } from '../render/Sky.ts';
import { Effects } from '../render/Effects.ts';
import { enableFlashlights, pointLights, setFlashlight } from '../render/Flashlights.ts';
import { ZOMBIE_KINDS, Zombie, type ZombieKind } from '../render/zombies/Zombie.ts';
import { MAJOR_ASH_COAT, MAJOR_BODIES, MAJOR_SKINS, Major, type MajorSkin } from '../render/zombies/Major.ts';
import { MenuMusic } from '../audio/MenuMusic.ts';

const map = mapAt(MUDLINE, 'night');
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
const fog = new THREE.Fog(map.fog.color, map.fog.near, map.fog.far);
scene.fog = fog;
const sky = createSky(map);
scene.add(sky);
const hemi = new THREE.HemisphereLight(map.ambient.sky, map.ambient.ground, map.ambient.intensity);
scene.add(hemi);
const sun = new THREE.DirectionalLight(map.sun.color, map.sun.intensity);
sun.position.set(...map.sun.dir).normalize().multiplyScalar(90);
scene.add(sun);
scene.add(enableFlashlights(buildMapMeshes(map, renderer.capabilities.getMaxAnisotropy())));
const actors = enableFlashlights(new THREE.Group(), { deep: true });
scene.add(actors);
const effects = new Effects();
scene.add(effects.group);

const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 400);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---- physics + you ------------------------------------------------------------------------------------------------
await initPhysics();
const world = createMapWorld(map);
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
/** Floor height under (x, z) at or below `from`, or null. */
function groundAt(x: number, z: number, from = 6): number | null {
  ray.origin.x = x; ray.origin.y = from; ray.origin.z = z;
  ray.dir.x = 0; ray.dir.y = -1; ray.dir.z = 0;
  const hit = world.castRay(ray, 30, true, undefined, PLAYER_MOVE_FILTER);
  return hit ? from - hit.timeOfImpact : null;
}
/** Map-only ray: distance to the first wall, or `max`. */
function mapRay(o: THREE.Vector3, d: THREE.Vector3, max: number): number {
  ray.origin.x = o.x; ray.origin.y = o.y; ray.origin.z = o.z;
  ray.dir.x = d.x; ray.dir.y = d.y; ray.dir.z = d.z;
  const hit = world.castRay(ray, max, true, undefined, PLAYER_MOVE_FILTER);
  return hit ? hit.timeOfImpact : max;
}

// Start in no-man's-land on the south side, facing north (where the dead come from).
const START: [number, number] = [4, 9];
const me = new PlayerBody(world);
function toStart() {
  me.teleport(START[0], (groundAt(...START) ?? 0) + 0.05, START[1]);
  yaw = 0;
  pitch = 0;
}
let yaw = 0, pitch = 0;
toStart();

const keys = new Set<string>();
let jumpQueued = false;
let flashlight = true;
let studio = false;
let paused = false;
let firing = false;
let nextShot = 0;
let hurt = 0;
let shake = 0;
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'SELECT') return;
  keys.add(e.code);
  if (e.code === 'Space') jumpQueued = true;
  if (e.code === 'KeyT') flashlight = !flashlight;
  if (e.code === 'KeyL') setStudio(!studio);
  if (e.code === 'KeyP') paused = !paused;
});
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('click', () => { if (!document.pointerLockElement) void canvas.requestPointerLock(); });
addEventListener('mousedown', (e) => { if (e.button === 0 && document.pointerLockElement === canvas) firing = true; });
addEventListener('mouseup', (e) => { if (e.button === 0) firing = false; });
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0022;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.0022));
});

/** Studio light: lift the ambient and push the fog back to inspect models (L). */
function setStudio(on: boolean) {
  studio = on;
  hemi.intensity = on ? 1.6 : map.ambient.intensity;
  hemi.color.setHex(on ? 0xc8d0dc : map.ambient.sky);
  fog.near = on ? 30 : map.fog.near;
  fog.far = on ? 160 : map.fog.far;
}

// ---- actors: driven by the horde engine (packages/shared/src/zombies/Horde.ts) — the same AI the server will run ----
const nav = navFor(map, world);
const losRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
function los(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz) || 1;
  losRay.origin.x = ax; losRay.origin.y = ay; losRay.origin.z = az;
  losRay.dir.x = dx / l; losRay.dir.y = dy / l; losRay.dir.z = dz / l;
  return !world.castRay(losRay, l, true, undefined, PLAYER_MOVE_FILTER);
}
const horde = new Horde(nav, 256, los);
const meTarget = { x: 0, y: 0, z: 0, alive: true };
horde.targets = [meTarget];

interface Actor {
  kind: ZombieKind | 'major';
  /** Horde slot. */
  id: number;
  z: Zombie | null;
  boss: Major | null;
  root: THREE.Group;
  x: number;
  y: number;
  zz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  dead: number;
  slot: number;
}
const actorsList: Actor[] = [];
const byId = new Map<number, Actor>();
const HP: Record<string, number> = { shambler: 110, sprinter: 80, lunger: 90, crawler: 70, gasser: 120, brute: 450, sapper: 110, major: 2600 };
let slotSeq = 0;
/** Lab: force these INJURY bits on new zombies (zlab.injuries(n); null = random). */
let forceInjuries: number | null = null;
/** Lab: force this skin on new zombies (zlab.skin('gasserResp'); null = the kind's random pick). */
let forceSkin: string | null = null;

function spawn(kind: ZombieKind | 'major', at?: [number, number], rise = true) {
  const f = me.feet;
  let x = 0, z = 0, y: number | null = null;
  for (let tries = 0; tries < 30; tries++) {
    if (at) { [x, z] = at; } else {
      const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 16;
      x = f.x + Math.sin(a) * r;
      z = f.z + Math.cos(a) * r;
    }
    y = groundAt(x, z);
    if (y !== null && (at || Math.abs(y - f.y) < 1.2)) break;
    y = null;
  }
  if (y === null) return;
  const id = horde.spawn(zombieKindIndex(kind), x, y, z, rise && kind !== 'major');
  if (id < 0) return;
  const a: Actor = { kind, id, z: null, boss: null, root: new THREE.Group(), x: horde.x[id]!, y: horde.y[id]!, zz: horde.z[id]!, yaw: 0, hp: HP[kind]!, maxHp: HP[kind]!, dead: -1, slot: slotSeq++ };
  if (kind === 'major') {
    a.boss = new Major();
    a.root = a.boss.root;
    a.boss.act('roar');
  } else {
    a.z = new Zombie(kind, undefined, (forceSkin ?? undefined) as never, forceInjuries ?? undefined);
    a.root = a.z.root;
    if (rise) a.z.act('rise');
  }
  horde.yaw[id] = a.yaw = Math.atan2(-(f.x - x), -(f.z - z));
  actors.add(a.root);
  actorsList.push(a);
  byId.set(id, a);
}

function remove(a: Actor) {
  actors.remove(a.root);
  horde.remove(a.id);
  byId.delete(a.id);
  actorsList.splice(actorsList.indexOf(a), 1);
}
function clearAll() {
  while (actorsList.length) remove(actorsList[0]!);
}

const spawnRow = document.getElementById('spawn')!;
for (const k of [...Object.keys(ZOMBIE_KINDS), 'major'] as (ZombieKind | 'major')[]) {
  const b = document.createElement('button');
  b.textContent = k === 'major' ? 'The Major' : ZOMBIE_KINDS[k as ZombieKind].name;
  b.onclick = () => { spawn(k); if (mode === 'parade') layoutParade(); };
  spawnRow.append(b);
}
const MIX: ZombieKind[] = ['shambler', 'shambler', 'shambler', 'sprinter', 'lunger', 'crawler', 'shambler', 'gasser', 'brute', 'sapper'];
document.getElementById('stress')!.onclick = () => { for (let i = 0; i < 32; i++) spawn(MIX[i % MIX.length]!); };
const hordeBtn = document.createElement('button');
hordeBtn.textContent = 'Horde 100';
hordeBtn.onclick = () => {
  // A wave from all over the map: they have to find their own way to you.
  for (let i = 0; i < 100; i++) {
    const n = nav.randomRoamNode();
    const p: [number, number] = [nav.px[n]!, nav.pz[n]!];
    if (Math.hypot(p[0] - me.feet.x, p[1] - me.feet.z) > 12) spawn(MIX[i % MIX.length]!, p);
  }
};
document.getElementById('stress')!.after(hordeBtn);

// The Majors' bodies side by side (owner, 2026-12-18: compare the variations): one of each, in a row 9 m ahead.
const lineupBtn = document.createElement('button');
lineupBtn.textContent = 'Major line-up';
const lineup: Major[] = [];
// Lit like a studio while it's up (so the parts read; the night hides them).
const lineupLight = new THREE.Group();
lineupLight.add(new THREE.HemisphereLight(0xdfe6ff, 0x3a3328, 1.4));
const lineupSun = new THREE.DirectionalLight(0xffffff, 1.5);
lineupSun.position.set(4, 10, 6);
lineupLight.add(lineupSun);
lineupBtn.onclick = () => {
  for (const m of lineup) actors.remove(m.root);
  lineup.length = 0;
  scene.add(lineupLight);
  const f = me.feet;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const heads = ['torn', 'helmet', 'cap', 'helmet', 'torn'] as const;
  const backs = ['flag', 'rifles', 'wire', 'flag', 'rifles'] as const;
  MAJOR_BODIES.forEach((body, k) => {
    const m = new Major(1000 + k * 7919, { body, head: heads[k], back: backs[k], weapon: 'club', coat: k });
    const off = (k - (MAJOR_BODIES.length - 1) / 2) * 3.6;
    m.root.position.set(f.x + fx * 9 + rx * off, f.y, f.z + fz * 9 + rz * off);
    m.root.rotation.y = yaw + Math.PI; // (facing you)
    m.update(0.016);
    actors.add(m.root);
    lineup.push(m);
  });
  lineupBtn.blur();
};
hordeBtn.after(lineupBtn);
// (Console: __majorSkin(name) puts the finale's Major (chains, the torn half-face, the spiked back) in that skin alone
// 5.5 m ahead; __majorSkins() all the skins side by side.)
const skinNames = Object.keys(MAJOR_SKINS) as MajorSkin[];
const showMajors = (skins: MajorSkin[], dist: number, gap: number) => {
  for (const m of lineup) actors.remove(m.root);
  lineup.length = 0;
  scene.add(lineupLight);
  const f = me.feet, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  skins.forEach((skin, k) => {
    const m = new Major(777, { body: 'chains', head: 'torn', back: 'nails', weapon: 'club', coat: skin === 'ash' ? MAJOR_ASH_COAT : 0, skin });
    const off = (k - (skins.length - 1) / 2) * gap;
    m.root.position.set(f.x + fx * dist + rx * off, f.y, f.z + fz * dist + rz * off);
    m.root.rotation.y = yaw + Math.PI + (skins.length === 1 ? 0.35 : 0);
    m.update(0.016);
    actors.add(m.root);
    lineup.push(m);
  });
};
const win = window as unknown as { __majorSkin: (s: MajorSkin) => void; __majorSkins: () => void };
win.__majorSkin = (s) => showMajors([s], 5.5, 0);
win.__majorSkins = () => showMajors(skinNames, 9, 3.6);
(window as unknown as { __majorLight: (on: boolean) => void }).__majorLight = (on) => void (on ? scene.add(lineupLight) : scene.remove(lineupLight));
(window as unknown as { __majorTurn: (a: number) => void }).__majorTurn = (a) => { for (const m of lineup) m.root.rotation.y += a; };
// (Console: __majorOne(k) puts body k alone 5.5 m ahead, for a close look.)
(window as unknown as { __majorOne: (k: number) => void }).__majorOne = (k: number) => {
  for (const m of lineup) actors.remove(m.root);
  lineup.length = 0;
  scene.add(lineupLight);
  const f = me.feet, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const heads = ['torn', 'helmet', 'cap', 'helmet', 'torn'] as const;
  const backs = ['flag', 'rifles', 'wire', 'flag', 'rifles'] as const;
  const m = new Major(1000 + k * 7919, { body: MAJOR_BODIES[k], head: heads[k], back: backs[k], weapon: 'club', coat: k });
  m.root.position.set(f.x + fx * 5.5, f.y, f.z + fz * 5.5);
  m.root.rotation.y = yaw + Math.PI + 0.35;
  m.update(0.016);
  actors.add(m.root);
  lineup.push(m);
};

// The finale's boss theme (audio/MenuMusic.ts 'boss'), and a boss fight to play it over (owner, 2026-12-18): the Major
// out in front of you and the finale's kind of horde (mostly Shamblers and crawlers) coming at you with him.
let audioCtx: AudioContext | null = null;
let musicOut: GainNode | null = null;
const bossMusic = new MenuMusic(() => {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    musicOut = audioCtx.createGain();
    musicOut.gain.value = 1;
    musicOut.connect(audioCtx.destination);
  }
  return { ctx: audioCtx, dest: musicOut! };
}, 'boss');
bossMusic.setVolume(0.6);
let musicOn = false;
const musicRow = document.createElement('div');
musicRow.className = 'row';
const musicBtn = document.createElement('button');
const fightBtn = document.createElement('button');
fightBtn.textContent = 'Boss fight';
const musicVol = document.createElement('input');
musicVol.type = 'range';
musicVol.min = '0'; musicVol.max = '1'; musicVol.step = '0.05'; musicVol.value = '0.6';
musicVol.style.width = '70px';
musicVol.title = 'Music volume';
const setMusic = (on: boolean, fromStart = false) => {
  musicOn = on;
  if (on) void audioCtx?.resume();
  if (on && fromStart) bossMusic.restart();
  bossMusic.setPlaying(on);
  if (on) void audioCtx?.resume();
  musicBtn.textContent = on ? 'Stop the music' : 'Boss theme';
};
setMusic(false);
musicBtn.onclick = () => { setMusic(!musicOn, !musicOn); musicBtn.blur(); };
musicVol.oninput = () => bossMusic.setVolume(Number(musicVol.value));
fightBtn.onclick = () => {
  // The Major 14 m ahead, his horde all round, and the theme from its opening.
  const f = me.feet;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  if (!actorsList.some((a) => a.kind === 'major' && a.dead < 0)) spawn('major', [f.x + fx * 14, f.z + fz * 14]);
  const kinds: ZombieKind[] = ['shambler', 'shambler', 'crawler', 'shambler', 'shambler', 'crawler', 'shambler', 'lunger'];
  for (let i = 0; i < 24; i++) {
    const a = Math.random() * Math.PI * 2, r = 12 + Math.random() * 16;
    spawn(kinds[i % kinds.length]!, [f.x + Math.sin(a) * r, f.z + Math.cos(a) * r]);
  }
  setMusic(true, true);
  fightBtn.blur();
};
musicRow.append(fightBtn, musicBtn, musicVol);
document.getElementById('clear')!.parentElement!.after(musicRow);
document.getElementById('clear')!.onclick = clearAll;
document.getElementById('respawn')!.onclick = toStart;
const modeSel = document.getElementById('mode') as HTMLSelectElement;
const animSel = document.getElementById('anim') as HTMLSelectElement;
const godBox = document.getElementById('god') as HTMLInputElement;
let mode = modeSel.value;
let anim = animSel.value;
modeSel.onchange = () => { mode = modeSel.value; if (mode === 'parade') layoutParade(); modeSel.blur(); };
animSel.onchange = () => { anim = animSel.value; animClock = 99; for (const a of actorsList) { a.z?.reset(); a.boss?.reset(); a.dead = -1; a.hp = a.maxHp; } animSel.blur(); };

/** Line everyone up 6 m in front of you, 2.4 m apart (the boss gets room), facing you. */
function layoutParade() {
  const f = me.feet;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const n = actorsList.length;
  let off = -((n - 1) * 2.4) / 2;
  for (const a of actorsList) {
    const w = a.kind === 'major' ? 3 : 0;
    off += w;
    const x = f.x + fx * (6 + w) + rx * off, z = f.z + fz * (6 + w) + rz * off;
    const y = groundAt(x, z) ?? f.y;
    a.x = x; a.zz = z; a.y = y;
    horde.x[a.id] = x; horde.y[a.id] = y; horde.z[a.id] = z;
    horde.node[a.id] = nav.nearest(x, y, z);
    a.yaw = Math.atan2(-(f.x - x), -(f.z - z));
    off += 2.4 + w;
  }
}
let animClock = 99;

// ---- shooting -----------------------------------------------------------------------------------------------------
const tmpO = new THREE.Vector3(), tmpD = new THREE.Vector3(), tmpL = new THREE.Vector3(), tmpP = new THREE.Vector3();
const hitEl = document.getElementById('hit')!;
const hurtEl = document.getElementById('hurt')!;
let hitFade = 0;

/** Ray (local space of a zombie) vs an AABB. */
function rayBox(o: THREE.Vector3, d: THREE.Vector3, min: [number, number, number], max: [number, number, number]): number | null {
  let t0 = 0, t1 = 1e9;
  for (let i = 0; i < 3; i++) {
    const oi = o.getComponent(i), di = d.getComponent(i);
    if (Math.abs(di) < 1e-9) { if (oi < min[i]! || oi > max[i]!) return null; continue; }
    let a = (min[i]! - oi) / di, b = (max[i]! - oi) / di;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}

/** Hitboxes per kind (local space: feet at 0, facing −Z, unscaled). Head, body. */
function hitboxes(a: Actor): [[number, number, number], [number, number, number], [number, number, number], [number, number, number]] {
  if (a.kind === 'major') return [[-0.36, 2.3, -1.35], [0.36, 3.0, -0.5], [-1.0, 0, -0.7], [1.0, 3.2, 0.65]];
  if (a.kind === 'crawler') return [[-0.25, 0.1, -1.75], [0.25, 0.6, -1.2], [-0.35, 0, -1.25], [0.35, 0.5, 0.5]];
  return [[-0.25, 1.32, -0.5], [0.25, 1.8, 0.05], [-0.32, 0, -0.35], [0.32, 1.35, 0.3]];
}

function shoot() {
  camera.getWorldPosition(tmpO);
  camera.getWorldDirection(tmpD);
  tmpD.x += (Math.random() - 0.5) * 0.012;
  tmpD.y += (Math.random() - 0.5) * 0.012;
  tmpD.normalize();
  const wall = mapRay(tmpO, tmpD, 120);
  let best: Actor | null = null, bestT = wall, head = false;
  for (const a of actorsList) {
    if (a.dead >= 0) continue;
    const s = a.root.scale.x;
    tmpL.set(tmpO.x - a.x, tmpO.y - a.y, tmpO.z - a.zz).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -a.yaw).divideScalar(s);
    tmpP.copy(tmpD).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -a.yaw);
    const [hmin, hmax, bmin, bmax] = hitboxes(a);
    const th = rayBox(tmpL, tmpP, hmin, hmax), tb = rayBox(tmpL, tmpP, bmin, bmax);
    const t = th !== null && (tb === null || th <= tb) ? th : tb;
    if (t === null) continue;
    const tw = t * s;
    if (tw < bestT) { bestT = tw; best = a; head = t === th; }
  }
  const muzzle = tmpO.clone().addScaledVector(tmpD, 0.6).add(new THREE.Vector3(Math.cos(yaw) * 0.12, -0.12, -Math.sin(yaw) * 0.12));
  const end = tmpO.clone().addScaledVector(tmpD, bestT);
  effects.tracer(muzzle, end);
  pointLights.flash(muzzle.x, muzzle.y, muzzle.z, 0xffc070, 2.4, 9, 0.06);
  if (!best) {
    if (bestT < 120) effects.impact(end, tmpD.clone().negate(), 0x3a3026);
    return;
  }
  best.hp -= head ? 72 : 36;
  effects.impact(end, tmpD.clone().negate(), 0x4a0c0c, false);
  effects.impact(end, tmpD.clone().negate(), 0x6e1010, false);
  hitEl.className = best.hp <= 0 ? 'kill' : '';
  hitFade = 0.18;
  const feet = new THREE.Vector3(best.x, best.y, best.zz);
  if (best.hp <= 0) {
    horde.kill(best.id);
    if (best.z) {
      best.z.die(head, Math.cos(best.yaw - yaw) > 0 ? 1 : -1);
      const pal = [0x4a0c0c, 0x6e1010, 0x2a0606, ...best.z.palette.slice(0, 3)];
      if (head) {
        const neck = new THREE.Vector3(best.x, best.y + 1.25 * best.root.scale.x, best.zz);
        effects.cubeBurst(neck.clone().setY(neck.y - 1.2), pal, 0.7);
        effects.cubeBurst(neck, [0x6e1010, 0x4a0c0c, 0x6e1010, 0x2a0606, 0x6e1010, 0x4a0c0c], 0.5);
      } else effects.cubeBurst(feet, pal, 0.5);
    } else if (best.boss) {
      best.boss.die();
      effects.cubeBurst(feet, [0x4a0c0c, 0x6e1010, 0x2a0606, 0x33342b, 0x3f3833, 0x6e1010], 2);
    }
    best.dead = 0;
  } else if (best.z && (head || Math.random() < 0.35)) best.z.act('stagger', Math.cos(best.yaw - yaw) > 0 ? 1 : -1);
}

// ---- the horde ----------------------------------------------------------------------------------------------------
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
function hurtMe() {
  hurt = Math.min(1, hurt + (godBox.checked ? 0.45 : 0.6));
  shake = Math.max(shake, 0.28);
}

/** One sim tick of the horde, and its events (swipes, hits, lunges) to the visuals. */
function hordeTick(dt: number) {
  meTarget.x = me.feet.x; meTarget.y = me.feet.y; meTarget.z = me.feet.z;
  if (mode !== 'chase') return;
  horde.step(dt);
  for (let e = 0; e < horde.evCount; e++) {
    const a = byId.get(horde.evId[e]!);
    if (!a || a.dead >= 0) continue;
    const type = horde.evType[e];
    if (type === ZEvent.Swipe) {
      if (a.z) a.z.act('swipe');
      else a.boss?.act(Math.random() < 0.55 ? 'slam' : 'swing');
    } else if (type === ZEvent.Hit) {
      if (!a.boss) hurtMe();
    } else if (type === ZEvent.Lunge) a.z?.act('lunge');
  }
}

function tickActor(a: Actor, dt: number) {
  const f = me.feet;
  if (a.dead >= 0) {
    a.dead += dt;
    if (a.dead > 8.5) remove(a);
    return;
  }
  const i = a.id;
  const def = a.kind === 'major' ? null : ZOMBIE_KINDS[a.kind];
  let speed = 0;
  if (mode === 'chase') {
    a.x = horde.x[i]!; a.y = horde.y[i]!; a.zz = horde.z[i]!; a.yaw = horde.yaw[i]!;
    speed = horde.speed[i]!;
    const st = horde.state[i]!;
    if (a.z) {
      a.z.airborne = st === ZState.Air;
      a.z.tearing = st === ZState.Climb; // clawing up a ledge
    }
  } else {
    const want = Math.atan2(-(f.x - a.x), -(f.z - a.zz));
    a.yaw += Math.max(-2.5 * dt, Math.min(2.5 * dt, wrap(want - a.yaw)));
    horde.yaw[i] = a.yaw;
    if (a.z) { a.z.airborne = false; a.z.tearing = mode === 'parade' && anim === 'tear'; }
    if (mode === 'parade') {
      if (animClock > (anim === 'die' || anim === 'head' || anim === 'shed' ? 4 : anim === 'rise' || anim === 'roar' || anim === 'combo' || anim === 'coil' || anim === 'dash' ? 2.6 : anim === 'vault' ? 3.4 : 2)) {
        if (a.z) {
          if (anim === 'die' || anim === 'head') { a.z.reset(); a.z.die(anim === 'head'); }
          else if (anim === 'swipe' || anim === 'lunge' || anim === 'scream' || anim === 'rise' || anim === 'stagger') a.z.act(anim);
        }
        if (a.boss) {
          if (anim === 'slam' || anim === 'swing' || anim === 'roar') a.boss.act(anim);
          // The second phase's moves (on the machete; 'shed' starts from the mace each time).
          if (anim === 'shed') { a.boss.setWeapon('club'); a.boss.act('shed'); }
          else if (anim === 'slash' || anim === 'combo' || anim === 'pant' || anim === 'coil' || anim === 'spin' || anim === 'dash' || anim === 'vault') a.boss.setWeapon('machete');
          if (anim === 'slash' || anim === 'pant' || anim === 'spin') a.boss.act(anim);
          if (anim === 'combo') { const b = a.boss; b.act('slash'); setTimeout(() => b.act('cut'), 1250); setTimeout(() => b.act('cut'), 1700); }
          if (anim === 'dash') {
            const b = a.boss;
            b.airStyle = 1;
            b.act('drag');
            setTimeout(() => (b.airborne = true), 800);
            setTimeout(() => { b.airborne = false; b.act('cut'); }, 1300);
          }
          if (anim === 'vault') {
            const b = a.boss;
            b.airStyle = 2;
            b.act('vault');
            setTimeout(() => (b.airborne = true), 1100);
            setTimeout(() => { b.airborne = false; b.act('chop'); }, 2300);
          }
          if (anim === 'coil') {
            const b = a.boss;
            b.airStyle = 0;
            b.act('coil');
            setTimeout(() => (b.airborne = true), 600);
            setTimeout(() => { b.airborne = false; b.act('chop'); }, 1350);
          }
          if (anim === 'die' || anim === 'head') { a.boss.reset(); a.boss.die(); }
        }
      }
      speed = anim === 'walk' ? (a.kind === 'major' ? 1.3 : def ? Math.min(def.speed, 1.6) : 1.3) : anim === 'run' ? (a.kind === 'major' ? 4.2 : 7) : 0;
    }
  }
  if (a.z) a.z.speed = speed;
  if (a.boss) a.boss.speed = speed;
  a.root.position.set(a.x, a.y, a.zz);
  a.root.rotation.y = a.yaw;
}

// ---- loop ---------------------------------------------------------------------------------------------------------
const statsEl = document.getElementById('stats')!;
let acc = 0, last = performance.now(), fpsT = 0, frames = 0, fps = 0, worst = 0, worstShow = 0;
const lantern = new THREE.Vector3();
const camDir = new THREE.Vector3();

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  while (acc >= TICK_DT) {
    acc -= TICK_DT;
    me.tick(
      {
        forward: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
        right: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
        jump: keys.has('Space'), crouch: keys.has('KeyC') || keys.has('ControlLeft'), sprint: keys.has('ShiftLeft'), ads: false, yaw,
      },
      jumpQueued,
      TICK_DT,
    );
    jumpQueued = false;
    if (!paused) {
      hordeTick(TICK_DT);
      for (let i = actorsList.length - 1; i >= 0; i--) tickActor(actorsList[i]!, TICK_DT);
    }
    if (mode === 'parade') animClock += TICK_DT;
  }
  if (mode === 'parade' && animClock > (anim === 'die' || anim === 'head' ? 4 : anim === 'rise' || anim === 'roar' ? 2.6 : 2)) animClock = 0;
  const f = me.feet;
  if (f.y < -20) toStart();

  if (firing && now >= nextShot) {
    shoot();
    nextShot = now + 100;
  }

  // Camera (+ shake from the boss's slam / getting hit).
  shake = Math.max(0, shake - dt);
  const sh = shake * 0.08;
  camera.position.set(f.x + (Math.random() - 0.5) * sh, f.y + me.currentHeight - (PLAYER.standHeight - PLAYER.standEye) + (Math.random() - 0.5) * sh, f.z);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  camera.getWorldDirection(camDir);
  setFlashlight(0, flashlight ? camera.position : null, camDir, 1);

  // Animate.
  for (const a of actorsList) {
    const dist = Math.hypot(a.x - f.x, a.zz - f.z);
    if (a.z) a.z.update(paused ? 0 : dt, dist, studio ? 200 : map.fog.far + 2);
    if (a.boss) {
      a.boss.update(paused ? 0 : dt);
      if (a.boss.shedThrow) a.boss.setWeapon('none');
      if (a.boss.shedDraw) a.boss.setWeapon('machete');
      a.boss.lanternWorld(lantern);
      if (!a.boss.dead) pointLights.steady(`major${a.slot}`, lantern.x, lantern.y, lantern.z, 0xffb060, 2.2, 8);
      if (a.boss.slamImpact) {
        const club = new THREE.Vector3(a.x - Math.sin(a.yaw) * 2.2 + Math.cos(a.yaw) * 1.0, a.y, a.zz - Math.cos(a.yaw) * 2.2 - Math.sin(a.yaw) * 1.0);
        effects.burst(club, 'smoke');
        effects.cubeBurst(club, [0x3a3026, 0x2c241d, 0x4a3c2f, 0x3a3026, 0x2c241d, 0x4a3c2f], 0.8);
        const d = Math.hypot(club.x - f.x, club.z - f.z);
        shake = Math.max(shake, Math.max(0, 0.6 - d * 0.04));
        if (d < 3.5) hurtMe();
      }
    }
  }
  effects.update(dt);
  pointLights.update(dt);

  hurt = Math.max(0, hurt - dt * 1.2);
  hurtEl.style.boxShadow = `inset 0 0 160px 40px rgba(160,0,0,${(hurt * 0.75).toFixed(3)})`;
  hitFade = Math.max(0, hitFade - dt);
  hitEl.style.opacity = String(Math.min(1, hitFade * 8));

  sky.position.copy(camera.position);
  renderer.render(scene, camera);

  frames++;
  fpsT += dt;
  worst = Math.max(worst, dt * 1000);
  if (fpsT >= 0.5) {
    fps = frames / fpsT;
    worstShow = worst;
    frames = 0; fpsT = 0; worst = 0;
  }
  const info = renderer.info.render;
  const alive = actorsList.filter((a) => a.dead < 0).length;
  statsEl.textContent = `${fps.toFixed(0)} fps · worst ${worstShow.toFixed(1)} ms\n${info.calls} draws · ${(info.triangles / 1000).toFixed(0)}k tris\n${alive} alive / ${actorsList.length} · AI ${horde.stepMs.toFixed(2)} ms${paused ? ' · PAUSED' : ''}${studio ? ' · studio light' : ''}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// A small welcome party.
spawn('shambler');
spawn('shambler');
spawn('crawler');

// Scripted testing: zlab.spawn('sprinter'), zlab.mode('parade'), zlab.studio(true)
Object.assign(window, {
  zlab: {
    spawn, clear: clearAll, actors: actorsList, camera, renderer,
    mode: (m: string) => { modeSel.value = m; modeSel.onchange?.(new Event('change')); },
    anim: (a: string) => { animSel.value = a; animSel.onchange?.(new Event('change')); },
    studio: setStudio,
    injuries: (m: number | null) => { forceInjuries = m; },
    skin: (s: string | null) => { forceSkin = s; },
    look: (y: number, p = 0) => { yaw = y; pitch = p; },
    frame,
  },
});
