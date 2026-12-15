import type { LoadoutIds } from '../weapons/defs.ts';
import type { MoveInput } from '../movement.ts';
import type { WeaponInput } from '../weapons/WeaponState.ts';
import { MAP_GROUPS, RAPIER, WIRE_GROUPS, createMapWorld } from '../physics/world.ts';
import { NAV_DROP, NavGrid } from '../nav/NavGrid.ts';
import type { MapDef } from '../map.ts';

/**
 * Zombies on Mudline: the interactive layout (ZOMBIES.md → The map; TRD-006 §4.2) shared by the server (rules,
 * colliders) and the client (visuals, prompts, prediction). Positions are metres, the south half (players start in
 * the south spawn trench, the "Home Trench", y = −2).
 *
 * Every way out of an area has something you pay to get through, so each buy opens one area (owner, after Z1 play:
 * one gate used to open the whole line, because the comm trenches all join the front line):
 *   Home Trench → comm trench (gate, 750) → front line (gate at the comm trench's far end, 1000) → saps (sandbag wall)
 *   and the tunnel (barricade) → cross tunnel (barricade at each end). Every way over the top is wired shut (cut, 1000).
 * `npx tsx scripts/zombie-areas.ts` floods the nav grid to check nothing leaks.
 */

export type GateKind = 'gate' | 'wire' | 'sandbags' | 'barricade';

export interface GateDef {
  id: string;
  kind: GateKind;
  /** The E prompt ("Open the west trench"). */
  prompt: string;
  /** The notice after someone's name ("opened the west trench"). */
  done: string;
  cost: number;
  /** The blocker's box: [x0, y0, z0, x1, y1, z1] (fills the passage: floor to ground, wall to wall). */
  box: [number, number, number, number, number, number];
}

export interface WallBuyDef {
  weapon: string;
  /** Price of the gun; ammo for it costs half. */
  cost: number;
  /** The board's centre on the trench wall, and the way it faces (into the trench). */
  p: [number, number, number];
  yaw: number;
}

/**
 * A breach (owner, round 4; ZOMBIES.md): a 2 m stretch of trench lip where the dead come in, boarded with planks they
 * tear off and you nail back. Everywhere else they can't drop in. The lip runs along x at `z`; `ground` = which side
 * of it is the surface (−1 = smaller z).
 */
export interface BreachDef {
  x: number;
  z: number;
  /** Height of the lip (ground level there). */
  y: number;
  ground: -1 | 1;
}
/** Planks on a full breach; seconds to nail one back; points per plank (at most PAID_PLANKS paid per wave each). */
/** reach: how close (m, past the ends) you stand below the lip to nail planks. */
/**
 * tearGap: at most one plank torn off a breach this often (s), however many are at it (owner: repairing has to win).
 * Repairing: stand anywhere across the trench in front of a breach (up to `reach` m out from the lip, along it no
 * further than its ends + `side`), below the lip, and hold E.
 */
export const BREACH = { planks: 5, repair: 0.7, tearGap: 1.1, points: 10, paidPlanks: 20, width: 2, reach: 2.6, side: 0.3 } as const;

/** The breach someone at `feet` can repair (in the trench in front of it, below its lip, not full), or −1. Server and client. */
export function breachToRepair(breaches: readonly BreachDef[], planks: ArrayLike<number>, feet: { x: number; y: number; z: number }): number {
  let best = -1, bestD = Infinity;
  breaches.forEach((br, b) => {
    if ((planks[b] ?? 0) >= BREACH.planks || feet.y > br.y - 0.6) return;
    const out = (br.z - feet.z) * br.ground; // metres from the lip into the trench (the trench is opposite the ground)
    if (out < -0.2 || out > BREACH.reach || Math.abs(feet.x - br.x) > BREACH.width / 2 + BREACH.side) return;
    if (out < bestD) { bestD = out; best = b; }
  });
  return best;
}

export interface ZombiesLayout {
  gates: GateDef[];
  wallBuys: WallBuyDef[];
  breaches: BreachDef[];
  /** Ammo crates: where it stands on the trench floor (against the wall), and which way its front faces. */
  ammoCrates: { p: [number, number, number]; yaw: number }[];
}

/**
 * Ammo crates on the front line (owner, after the 5-player playtest): refills the gun in your hands. Each player gets
 * one free refill a wave (from any crate), after that it costs what the wall charges for that gun's ammo.
 */
export const CRATE = { otherCost: 500 } as const;
export function crateCost(layout: ZombiesLayout, weapon: string): number {
  const w = layout.wallBuys.find((b) => b.weapon === weapon);
  return w ? Math.round(w.cost / 2) : CRATE.otherCost;
}

/**
 * Fire steps along the Home Trench's enemy-side wall (owner, round 4: fight from the trenches): a 0.9 m ledge 0.8 m up,
 * so standing on it your eyes clear the lip and you can shoot over with cover. Gaps at the comm trench mouths and under
 * the two bridges. Both halves (the north side opens later). Boxes [x0, y0, z0, x1, y1, z1].
 */
export const FIRE_STEPS: readonly (readonly [number, number, number, number, number, number])[] = (() => {
  const spans = [[-15.8, -14.2], [-11.8, -7.8], [-6.2, -1.2], [1.2, 6.2], [7.8, 11.8], [14.2, 15.8]];
  const out: [number, number, number, number, number, number][] = [];
  for (const [a, b] of spans) {
    out.push([a!, -2, 36, b!, -1.2, 36.9]);
    out.push([a!, -2, -36.9, b!, -1.2, -36]);
  }
  return out;
})();

/** Zombies-only solid map pieces (the fire steps) added to a physics world: the server's, the client's, the nav's. */
export function addZombieMapPieces(world: RAPIER.World): RAPIER.RigidBody {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  for (const [x0, y0, z0, x1, y1, z1] of FIRE_STEPS) {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setFriction(0).setCollisionGroups(MAP_GROUPS),
      body,
    );
  }
  return body;
}

const zombieNavs = new Map<MapDef, NavGrid>();
/**
 * The nav grid for Zombies on a map: its own world with the Zombies pieces (fire steps) in it, plus a drop link at
 * every breach (the scan leaves no node right against a revetted wall, so a lip has no drop edge of its own).
 * Built once.
 */
export function zombieNavFor(map: MapDef, breaches: readonly BreachDef[] = MUDLINE_ZOMBIES.breaches): NavGrid {
  let nav = zombieNavs.get(map);
  if (!nav) {
    const world = createMapWorld(map);
    addZombieMapPieces(world);
    world.step(); // new colliders only show up in queries after a step
    nav = new NavGrid(world, map);
    nav.addEdges(breachLinks(nav, breaches));
    zombieNavs.set(map, nav);
    console.log(`[zombies] nav grid for ${map.name}: ${nav.count} nodes, ${nav.buildMs.toFixed(0)} ms`);
  }
  return nav;
}

/** Drop links over each breach's lip: from the ground nodes along it to the first floor below on the trench side. */
function breachLinks(nav: NavGrid, breaches: readonly BreachDef[]) {
  const links: { a: number; b: number; how: number; cost: number }[] = [];
  for (const br of breaches) {
    for (let x = br.x - BREACH.width / 2 + 0.25; x < br.x + BREACH.width / 2; x += 0.5) {
      let a = -1;
      for (let d = 0.25; d <= 1.25 && a < 0; d += 0.5) a = nav.nodeAt(x, br.z + br.ground * d, br.y, 0.3, 0.3);
      let b = -1;
      for (let d = 0.25; d <= 1.75 && b < 0; d += 0.5) {
        const k = nav.nodeAt(x, br.z - br.ground * d, br.y - 1.6, 0.6, 0.6);
        if (k >= 0 && nav.py[k]! < br.y - 1.0) b = k;
      }
      if (a >= 0 && b >= 0) links.push({ a, b, how: NAV_DROP, cost: 1.5 + (br.y - nav.py[b]!) * 0.3 });
    }
  }
  return links;
}

/** Collision groups for a blocker: wire stops players only (shots go through); the rest are solid like the map. */
export const gateGroups = (g: GateDef) => (g.kind === 'wire' ? WIRE_GROUPS : MAP_GROUPS);

/**
 * The lip wire (MUDLINE_LIP_WIRE boxes) as colliders on one fixed body: players can't get over it, everything else
 * ignores it. Same on the server and in the client's prediction physics.
 */
export function addLipWire(world: RAPIER.World, boxes: readonly number[]): RAPIER.RigidBody {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  for (let i = 0; i + 6 <= boxes.length; i += 6) {
    const x0 = boxes[i]!, y0 = boxes[i + 1]!, z0 = boxes[i + 2]!, x1 = boxes[i + 3]!, y1 = boxes[i + 4]!, z1 = boxes[i + 5]!;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setCollisionGroups(WIRE_GROUPS),
      body,
    );
  }
  return body;
}

/** How far (m) someone standing at `feet` is from a blocker, for E: either side works. */
export function gateReach(g: GateDef, feet: { x: number; y: number; z: number }): number {
  const [x0, y0, z0, x1, y1, z1] = g.box;
  const dx = Math.max(x0 - feet.x, 0, feet.x - x1);
  const dz = Math.max(z0 - feet.z, 0, feet.z - z1);
  const dy = Math.max(y0 - 0.4 - feet.y, 0, feet.y - y1);
  return Math.hypot(dx, dz, dy) + 0.6; // + 0.6: about where the prompt used to start (a step back from the gate)
}

const SIDES = [['west', -14], ['middle', -1], ['east', 12]] as const;
// Comm trenches: west edges at x = −14, −1, 12 (2 m wide), from the Home Trench (z 36) north to the front line (z 26).
const commGates: GateDef[] = SIDES.flatMap(([name, x0]) => [
  { id: name, kind: 'gate', prompt: `Open the ${name} trench`, done: `opened the ${name} trench`, cost: 750, box: [x0, -2, 35.35, x0 + 2, 0, 35.65] },
  { id: name + '-front', kind: 'gate', prompt: 'Open the gate to the front line', done: `opened the ${name} trench to the front line`, cost: 1000, box: [x0, -2, 27.35, x0 + 2, 0, 27.65] },
] satisfies GateDef[]);
// Ways over the top from the front line: 2 m stairs at x, climbing north from the bay's fire-step row.
const exitWire = (x: number, row: number, n: number): GateDef => ({
  id: 'exit-' + n, kind: 'wire', prompt: 'Cut the wire', done: 'cut a way over the top', cost: 1000,
  box: [x, -1.4, row - 2.6, x + 2, 0.6, row - 1.4],
});

/** The same blocker on the north side (the map is mirrored in z). */
const mirrorNorth = (g: GateDef): GateDef => ({ ...g, id: g.id + '-north', done: g.done + ' on the north side', box: [g.box[0], g.box[1], -g.box[5], g.box[3], g.box[4], -g.box[2]] });

export const MUDLINE_ZOMBIES: ZombiesLayout = {
  gates: [
    ...commGates,
    exitWire(-22, 23, 1), exitWire(-9, 23, 2), exitWire(8, 25, 3), exitWire(21, 25, 4),
    // Saps from the ends of the front line out to the MG nests, and the nests' own ways out.
    { id: 'sap-west', kind: 'sandbags', prompt: 'Clear the sandbags', done: 'opened the west sap', cost: 1000, box: [-28, -2, 22.35, -26, 0, 22.65] },
    { id: 'sap-east', kind: 'sandbags', prompt: 'Clear the sandbags', done: 'opened the east sap', cost: 1000, box: [26, -2, 20.35, 28, 0, 20.65] },
    { id: 'nest-west', kind: 'wire', prompt: 'Cut the wire', done: 'cut a way out of the west MG nest', cost: 1000, box: [-22.6, -1.4, 11, -21.4, 0.6, 13] },
    { id: 'nest-east', kind: 'wire', prompt: 'Cut the wire', done: 'cut a way out of the east MG nest', cost: 1000, box: [21.4, -1.4, 11, 22.6, 0.6, 13] },
    // The tunnel down from behind the middle of the front line, and the cross tunnel's ends beside the saps.
    { id: 'tunnel', kind: 'barricade', prompt: 'Break the barricade', done: 'opened the tunnel', cost: 1000, box: [-1, -2.8, 21.35, 1, 0, 21.65] },
    { id: 'cross-west', kind: 'barricade', prompt: 'Break the barricade', done: 'opened the cross tunnel', cost: 1000, box: [-21.7, -4, 14, -21.4, -1.6, 16] },
    { id: 'cross-east', kind: 'barricade', prompt: 'Break the barricade', done: 'opened the cross tunnel', cost: 1000, box: [21.4, -4, 14, 21.7, -1.6, 16] },
    // The bunker under the central crater: its door at the tunnel mouth (the collapse in its roof opens onto no-man's-land).
    { id: 'bunker', kind: 'gate', prompt: 'Open the bunker door', done: 'opened the bunker', cost: 1250, box: [-1, -4, 6.35, 1, -1.6, 6.65] },
    // The north tunnel's mouth into the bunker: the north side opens later (Z3), so this stays shut for now.
    { id: 'bunker-north', kind: 'gate', prompt: 'Open the north tunnel', done: 'opened the north tunnel', cost: 1500, box: [-1, -4, -6.65, 1, -1.6, -6.35] },
    // The north side (Z3) is the mirror of the south: its ways over the top are wired shut too, so nobody walks in
    // from no-man's-land early.
    ...[exitWire(-22, 23, 1), exitWire(-9, 23, 2), exitWire(8, 25, 3), exitWire(21, 25, 4)].map(mirrorNorth),
    mirrorNorth({ id: 'nest-west', kind: 'wire', prompt: 'Cut the wire', done: 'cut a way out of the west MG nest', cost: 1000, box: [-22.6, -1.4, 11, -21.4, 0.6, 13] }),
    mirrorNorth({ id: 'nest-east', kind: 'wire', prompt: 'Cut the wire', done: 'cut a way out of the east MG nest', cost: 1000, box: [21.4, -1.4, 11, 22.6, 0.6, 13] }),
  ],
  breaches: [
    // Home Trench: two over the fire steps on the front wall, two on the back wall between the dugouts.
    { x: -10, z: 36, y: 0, ground: -1 },
    { x: 3.5, z: 36, y: 0, ground: -1 },
    { x: -5, z: 41, y: 0, ground: 1 },
    { x: 5, z: 41, y: 0, ground: 1 },
    // Front line: six along the fire-step lips facing no-man's-land.
    { x: -25.5, z: 24, y: 0, ground: -1 },
    { x: -10.25, z: 22, y: 0, ground: -1 },
    { x: -2.75, z: 24, y: 0, ground: -1 },
    { x: 10.5, z: 24, y: 0, ground: -1 },
    { x: 13.25, z: 22, y: 0, ground: -1 },
    { x: 20, z: 24, y: 0, ground: -1 },
  ],
  // Front line, against the back wall beside each comm trench's mouth.
  ammoCrates: [
    { p: [-16.9, -2, 26.42], yaw: 0 },
    { p: [-2.6, -2, 26.42], yaw: 0 },
    { p: [9.8, -2, 26.42], yaw: 0 },
  ],
  wallBuys: [
    // Home Trench, on the back wall between the dugouts.
    { weapon: 'service', cost: 500, p: [-7, -0.9, 40.98], yaw: 0 },
    { weapon: 'buzz5', cost: 1000, p: [7, -0.9, 40.98], yaw: 0 },
    // One in each comm trench, on its east wall under the roof.
    { weapon: 'breacher', cost: 1000, p: [-12.02, -0.9, 31.5], yaw: Math.PI / 2 },
    { weapon: 'kv47', cost: 1200, p: [0.98, -0.9, 31.5], yaw: Math.PI / 2 },
    // An automatic shotgun in the east trench (owner: the Sparrow sniper was useless against a horde).
    { weapon: 'auto12', cost: 1500, p: [13.98, -0.9, 31.5], yaw: Math.PI / 2 },
  ],
};

/**
 * Zombies hands out its own guns, set up the same for everyone (owner, round 6: your loadout's attachments don't carry
 * over): a flashlight on every gun (pistols the compact one), a vertical grip and the Holo Hood sight where they fit.
 */
export function zombieKit(slots: Partial<Record<string, string[]>> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!slots) return out;
  const first = (slot: string, prefs: string[]) => {
    const id = prefs.find((p) => slots[slot]?.includes(p));
    if (id) out[slot] = id;
  };
  first('rail', ['flashlight-a', 'flashlight-b']);
  first('underbarrel', ['foregrip-a']);
  first('optic', ['holo-b', 'holo-a', 'reflex-a']);
  return out;
}

/** Everyone starts with the knife in slot 1 (until they buy a gun) and a Service pistol in slot 2. */
export const ZOMBIES_START_LOADOUT: LoadoutIds = ['karambit', 'service'];
/**
 * Spare magazines (owner, after the 5-player playtest: 3x the zombies means more misses and panic spraying, so roughly
 * double). Pistols never run dry in Zombies: the fallback when you're out of ammo and points.
 */
/** Seconds a shell is heard (and seen arcing in) before it lands (owner, after the playtest: a longer whistle and a visible shell). */
export const SHELL_WHISTLE = 2.2;

export const ZOMBIES_SPARE_MAGS = { other: 7 } as const;
/** Playing alone (owner, round 5: solo needs a hand): extra spare magazines per gun, and points × this. */
export const ZOMBIES_SOLO = { extraMags: 2, points: 1.5 } as const;
/**
 * Damage to zombies by gun class (owner, round 5): SMGs hit softer, shotguns chew through a crowd. Shotgun pellets go
 * on through up to `pierce` zombies, each one after the first taking `pierceFalloff` less.
 */
export const ZOMBIE_GUN_MUL: Record<string, number> = { smg: 0.7, shotgun: 1.6, rifle: 1, sniper: 1, pistol: 1 };
export const SHOTGUN_PIERCE = { pierce: 4, falloff: 0.75 } as const;

/** Going down (ZOMBIES.md → the loop): crawl at this share of normal speed, pistol only, 30 s to be picked up. */
export const DOWNED = { speedMul: 0.35, slot: 1, bleedOut: 30, reviveTime: 3, selfRevive: 4 } as const;
/** How close (m) you need to be to use something or revive someone. */
export const USE_RANGE = 1.8;

/**
 * Deep mud (owner, round 4): the surface out on the flanks (|x| past 17 m) bogs you down: no sprint and a bit over
 * half speed. Zombies wade through it. The middle of no-man's-land (craters, the bunker) stays firm. You sink a
 * little (drawn only) and the HUD warns you.
 */
export const DEEP_MUD = { speedMul: 0.55, sink: 0.12, x: 17 } as const;
export function inDeepMud(x: number, y: number): boolean {
  return Math.abs(x) > DEEP_MUD.x && y > -0.7 && y < 1.0;
}
/** The same input changes on client (prediction) and server while you're in deep mud. */
export function applyMud(move: MoveInput) {
  move.sprint = false;
  move.speedMul = (move.speedMul ?? 1) * DEEP_MUD.speedMul;
}

/** The same input changes on client (prediction) and server while you're down. */
export function applyDowned(move: MoveInput, weapon: WeaponInput) {
  move.crouch = true;
  move.sprint = false;
  move.jump = false;
  move.speedMul = (move.speedMul ?? 1) * DOWNED.speedMul;
  weapon.slot = DOWNED.slot;
}
