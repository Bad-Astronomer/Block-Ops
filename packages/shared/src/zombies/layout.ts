import type { LoadoutIds } from '../weapons/defs.ts';
import type { GrenadeIds } from '../weapons/grenades.ts';
import type { MoveInput } from '../movement.ts';
import type { WeaponInput } from '../weapons/WeaponState.ts';
import { MAP_GROUPS, RAPIER, WIRE_GROUPS, createMapWorld } from '../physics/world.ts';
import { NAV_DROP, NAV_JUMP, NavGrid } from '../nav/NavGrid.ts';
import type { Block, LightDef, MapDef } from '../map.ts';
import { MUDLINE_LIP_WIRE, MUDLINE_LIP_WIRE_BRIDGE } from './mudlineWire.ts';
import { MUDLINE, fireRow, FRONT_BRIDGES } from '../maps/mudline.ts';
import { PLAYER } from '../constants.ts';

const PLAYER_EYE = PLAYER.standEye;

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

/**
 * `exit` (owner, 2026-12-15): a way over the top. Wired shut at first; buy it once (hold E) to cut the lane and set a
 * gate (a wire-wrapped timber frame), which you then open and close with a tap of E, for free. Owner, after playing it:
 * the gate can't be broken. Closed, it's a wall for everyone; open, it's a way up for you and a way in for the dead.
 */
/**
 * `iron` (owner, 2026-12-16): the bunker's steel doors. Not for sale: the generator opens them (GENERATOR).
 */
export type GateKind = 'gate' | 'wire' | 'sandbags' | 'barricade' | 'exit' | 'iron';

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
  /** Stays shut for good in this game (no prompt): the ways over the top that aren't used (owner, 2026-12-15). */
  fixed?: boolean;
  /**
   * Doors that get dearer each time (owner, 2026-12-16, the north): the price is this list's entry for how many of the
   * doors sharing the same list are open already (the last entry once past its end). `cost` is the first price.
   */
  ladder?: readonly number[];
}

/** What gate `i` costs now: its ladder step if it has one (`isOpen` says which gates are open), else its cost. */
export function gateCost(layout: ZombiesLayout, i: number, isOpen: (j: number) => boolean): number {
  const g = layout.gates[i]!;
  if (!g.ladder) return g.cost;
  let n = 0;
  layout.gates.forEach((o, j) => { if (o.ladder === g.ladder && isOpen(j)) n++; });
  return g.ladder[Math.min(n, g.ladder.length - 1)]!;
}

export interface WallBuyDef {
  weapon: string;
  /** Price of the gun; ammo for it costs half. */
  cost: number;
  /** The board's centre on the trench wall, and the way it faces (into the trench). */
  p: [number, number, number];
  yaw: number;
  /**
   * A free-standing rack planted in the floor at this height instead of a wall rack (owner, round 8): `p` is then the
   * gun's centre. Solid (RACK_BOX around it), so you walk round it.
   */
  floor?: number;
}

/** A free-standing rack's solid box, around the gun's centre: half-width along the gun, half-depth, height above it. */
export const RACK_BOX = { half: 0.95, depth: 0.16, above: 0.36 } as const;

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
/** Repairing: the barricade within this angle (cos of it) of where you look, sideways (about 55°, on screen). */
export const REPAIR_VIEW_COS = Math.cos((55 * Math.PI) / 180);
export const BREACH = { planks: 5, repair: 0.7, tearGap: 1.1, points: 10, paidPlanks: 20, width: 2, reach: 2.6, side: 0.3 } as const;

/**
 * The breach someone at `feet` can repair (in the trench in front of it, below its lip, not full), or −1. Server and client.
 * `yaw` (where they look): the barricade has to be on their screen, roughly (owner, 2026-12-16: within REPAIR_VIEW of
 * straight ahead, sideways; they needn't aim at it, they can be shooting).
 */
export function breachToRepair(breaches: readonly BreachDef[], planks: ArrayLike<number>, feet: { x: number; y: number; z: number }, yaw?: number): number {
  let best = -1, bestD = Infinity;
  const fx = yaw === undefined ? 0 : -Math.sin(yaw), fz = yaw === undefined ? 0 : -Math.cos(yaw);
  breaches.forEach((br, b) => {
    if ((planks[b] ?? 0) >= BREACH.planks || feet.y > br.y - 0.6) return;
    const out = (br.z - feet.z) * br.ground; // metres from the lip into the trench (the trench is opposite the ground)
    if (out < -0.2 || out > BREACH.reach || Math.abs(feet.x - br.x) > BREACH.width / 2 + BREACH.side) return;
    if (yaw !== undefined) {
      const dx = br.x - feet.x, dz = br.z - feet.z, d = Math.hypot(dx, dz);
      if (d > 0.5 && (dx * fx + dz * fz) / d < REPAIR_VIEW_COS) return;
    }
    if (out < bestD) { bestD = out; best = b; }
  });
  return best;
}

export interface ZombiesLayout {
  gates: GateDef[];
  wallBuys: WallBuyDef[];
  breaches: BreachDef[];
  /**
   * Where the ammo crate can stand: on the trench floor (against the wall), and which way its front faces. One big
   * crate per game, at one of these picked at random (owner, round 7: one crate, not one per comm trench).
   */
  ammoCrates: { p: [number, number, number]; yaw: number; /** on the north side (used after the Crossing) */ north?: boolean }[];
}

/**
 * The ammo crate on the front line (owner, after the 5-player playtest): refills the gun in your hands. Round 7 (owner):
 * one big crate per set of trenches (the south front line now, the north one when it's built), at a random spot from
 * `ammoCrates`, drawn `scale` times the old size. Each player gets one free refill from it a game (it's behind the
 * front-line gates, so: once you've unlocked it), after that it costs what the wall charges for that gun's ammo.
 */
export const CRATE = { otherCost: 500, scale: 1.6 } as const;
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
  for (const [x0, y0, z0, x1, y1, z1] of [...FIRE_STEPS, GENERATOR.box, FINALE.gen.box, ...MG_POSTS.flatMap((m) => [m.platform, ...m.steps, m.nest]), ...NORTH_FLANKS, ...NORTH_BRIDGE_BLOCKS, ...MG_FLANK_RUBBLE.map((r) => r.box)]) {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setFriction(0).setCollisionGroups(MAP_GROUPS),
      body,
    );
  }
  // Free-standing gun racks.
  for (const w of MUDLINE_ZOMBIES.wallBuys) {
    if (w.floor === undefined) continue;
    const top = w.p[1] + RACK_BOX.above, hy = (top - w.floor) / 2;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(RACK_BOX.half, hy, RACK_BOX.depth).setTranslation(w.p[0], w.floor + hy, w.p[2])
        .setRotation({ w: Math.cos(w.yaw / 2), x: 0, y: Math.sin(w.yaw / 2), z: 0 }).setFriction(0).setCollisionGroups(MAP_GROUPS),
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
    // The collapse's cover, as floor (owner, 2026-12-19: it's floor now, the dead run straight over it). The server
    // blocks these nodes while it's open (the finale).
    const cover = MUDLINE_ZOMBIES.gates.find((g) => g.id === 'collapse');
    if (cover) {
      const [x0, y0, z0, x1, y1, z1] = cover.box;
      world.createCollider(RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setCollisionGroups(MAP_GROUPS), world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
    }
    world.step(); // new colliders only show up in queries after a step
    nav = new NavGrid(world, map);
    nav.addEdges(breachLinks(nav, breaches));
    nav.addEdges(stepLinks(nav, world));
    zombieNavs.set(map, nav);
    console.log(`[zombies] nav grid for ${map.name}: ${nav.count} nodes, ${nav.buildMs.toFixed(0)} ms`);
  }
  return nav;
}

/**
 * Fire steps ↔ trench floor (found 2026-12-15): the scan leaves no node against a step's face, so a 0.8 m fire step
 * (the front line's, the MG nests') had no way down to the floor and back up in the nav: the dead that dropped onto a
 * step could only shuffle along it. Link each step node to the floor node 0.75–1.25 m away (straight, nothing in
 * between at knee height): down (drop) and up (climb).
 */
function stepLinks(nav: NavGrid, world: RAPIER.World) {
  const links: { a: number; b: number; how: number; cost: number }[] = [];
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
  const linked = (a: number, b: number) => {
    for (let e = nav.edgeStart[a]!; e < nav.edgeStart[a + 1]!; e++) if (nav.edgeTo[e] === b) return true;
    return false;
  };
  for (let k = 0; k < nav.count; k++) {
    const y = nav.py[k]!;
    if (y < -1.35 || y > -1.05) continue; // a fire-step top
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      for (const d of [0.75, 1, 1.25]) {
        const m = nav.nodeAt(nav.px[k]! + dx * d, nav.pz[k]! + dz * d, y - 0.8, 0.2, 0.25);
        if (m < 0 || nav.py[m]! > y - 0.6 || nav.py[m]! < y - 1.0 || linked(k, m)) continue;
        ray.origin = { x: nav.px[k]!, y: y + 0.4, z: nav.pz[k]! };
        ray.dir = { x: dx, y: 0, z: dz };
        if (world.castRay(ray, d, true, undefined, MAP_GROUPS)) break; // a wall between
        links.push({ a: k, b: m, how: NAV_DROP, cost: d + 0.3 }, { a: m, b: k, how: NAV_JUMP, cost: d + 0.6 });
        break;
      }
    }
  }
  return links;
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
export const gateGroups = (g: GateDef) => (g.kind === 'wire' || g.kind === 'exit' ? WIRE_GROUPS : MAP_GROUPS);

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
  { id: name + '-front', kind: 'gate', prompt: 'Open the gate to the front line', done: `opened the ${name} trench to the front line`, cost: 1000, box: [x0, -2, 28.35, x0 + 2, 0, 28.65] }, // under the roof, before the (3 m) front line
] satisfies GateDef[]);
// Ways over the top from the front line: 2 m stairs at x, climbing north from the bay's fire-step row. Only the two
// nearest the middle get gates (owner, 2026-12-15: the outer ones put you in the deep mud, and sat by the corner
// barricades); the outer two, and the MG nests' ways out, stay wired shut for good.
const exitWire = (x: number, row: number, n: number, used = true): GateDef => used
  ? { id: 'exit-' + n, kind: 'exit', prompt: 'Cut the wire and set a gate', done: 'set a gate in the wire', cost: 1000, box: [x, -1.4, row - 2.6, x + 2, 0.6, row - 1.4] }
  : { id: 'exit-' + n, kind: 'wire', prompt: '', done: '', cost: 0, fixed: true, box: [x, -1.4, row - 2.6, x + 2, 0.6, row - 1.4] };

/**
 * The north's doors (owner, 2026-12-16): each comm trench door off the north front line costs more than the last one
 * opened (NORTH_DOORS), and the doors on into the north spawn trench are the dearest of all (the last unlock).
 */
export const NORTH_DOORS: readonly number[] = [3000, 3500, 4000]; // (owner, 2026-12-19: from 3,000, was 1,500)
export const NORTH_SPAWN_DOOR = 5000; // (owner, 2026-12-19: was 6,000)
const northGates: GateDef[] = SIDES.flatMap(([name, x0]) => [
  { id: name + '-front-north', kind: 'gate', prompt: `Open the ${name} trench`, done: `opened the ${name} trench on the north side`, cost: NORTH_DOORS[0]!, ladder: NORTH_DOORS, box: [x0, -2, -28.65, x0 + 2, 0, -28.35] },
  { id: name + '-north', kind: 'gate', prompt: 'Open the way to the north spawn trench', done: 'opened the north spawn trench', cost: NORTH_SPAWN_DOOR, box: [x0, -2, -35.65, x0 + 2, 0, -35.35] },
] satisfies GateDef[]);

/** The same blocker on the north side (the map is mirrored in z). */
const mirrorNorth = (g: GateDef): GateDef => ({ ...g, id: g.id + '-north', done: g.done + ' on the north side', box: [g.box[0], g.box[1], -g.box[5], g.box[3], g.box[4], -g.box[2]] });

export const MUDLINE_ZOMBIES: ZombiesLayout = {
  gates: [
    ...commGates,
    exitWire(-23, 25, 1, false), exitWire(-10, 25, 2), exitWire(8, 25, 3), exitWire(21, 25, 4, false), // (mirrored pairs since 2026-12-18)
    // Saps from the ends of the front line out to the MG nests, and the nests' own ways out.
    // (Owner, 2026-12-16: the ways on to the bunker cost 2,000: the saps lead there through the cross tunnel.)
    { id: 'sap-west', kind: 'sandbags', prompt: 'Clear the sandbags', done: 'opened the west sap', cost: 2000, box: [-28, -2, 20.35, -26, 0, 20.65] },
    { id: 'sap-east', kind: 'sandbags', prompt: 'Clear the sandbags', done: 'opened the east sap', cost: 2000, box: [26, -2, 20.35, 28, 0, 20.65] },
    { id: 'nest-west', kind: 'wire', prompt: '', done: '', cost: 0, fixed: true, box: [-22.6, -1.4, 11, -21.4, 0.6, 13] },
    { id: 'nest-east', kind: 'wire', prompt: '', done: '', cost: 0, fixed: true, box: [21.4, -1.4, 11, 22.6, 0.6, 13] },
    // The tunnel down from behind the middle of the front line. Owner, 2026-12-16: one door on each way to the bunker,
    // so the cross tunnel has none of its own any more: the saps' sandbags open it (sap → cross tunnel → tunnel).
    { id: 'tunnel', kind: 'barricade', prompt: 'Break the barricade', done: 'opened the tunnel', cost: 2000, box: [-1, -2.8, 21.35, 1, 0, 21.65] },
    // The bunker under the central crater: an iron door at each tunnel mouth (owner, 2026-12-16). The generator opens
    // the south one after wave 5; the north one stays shut until the north side is played (the campaign's part 2).
    { id: 'bunker', kind: 'iron', prompt: '', done: 'the bunker door is open', cost: 0, box: [-1, -4, 6.35, 1, -1.6, 6.65] },
    { id: 'bunker-north', kind: 'iron', prompt: '', done: '', cost: 0, fixed: true, box: [-1, -4, -6.65, 1, -1.6, -6.35] },
    // The collapse in the bunker's roof, sandbagged over (owner, 2026-12-16: the dead only ever come in at a
    // barricade, and this was a way down into the bunker). The finale opens it.
    { id: 'collapse', kind: 'sandbags', prompt: '', done: '', cost: 0, fixed: true, box: [-4, -1.45, -1, 4, -0.9, 1] }, // (its top just over the roof round the hole, −1.0: no rail round it, owner 2026-12-19)
    // The north side (the mirror of the south), played after the Crossing (owner, 2026-12-16): the two middle exits
    // can be cut there too, dearer (1,500); the outer two stay wired shut.
    ...[1, 2, 3, 4].map((n) => {
      const g = mirrorNorth(exitWire([-23, -10, 8, 21][n - 1]!, 25, n, n === 2 || n === 3));
      return g.kind === 'exit' ? { ...g, cost: 1500 } : g;
    }),
    mirrorNorth({ id: 'nest-west', kind: 'wire', prompt: '', done: '', cost: 0, fixed: true, box: [-22.6, -1.4, 11, -21.4, 0.6, 13] }),
    mirrorNorth({ id: 'nest-east', kind: 'wire', prompt: '', done: '', cost: 0, fixed: true, box: [21.4, -1.4, 11, 22.6, 0.6, 13] }),
    // The north comm trenches: a door off the front line into each, and one on into the north spawn trench.
    ...northGates,
  ],
  breaches: [
    // Home Trench: two over the fire steps on the front wall, two on the back wall between the dugouts.
    { x: -10, z: 36, y: 0, ground: -1 },
    { x: 3.5, z: 36, y: 0, ground: -1 },
    { x: -5, z: 41, y: 0, ground: 1 },
    { x: 5, z: 41, y: 0, ground: 1 },
    // Front line: a fortress (owner, 2026-12-15): no barricades along its lip, only one at each end (west and east,
    // by the saps). The dead break in there and come along the line; the exit gates are the other ways in.
    { x: -25, z: 23, y: 0, ground: -1 }, // (the east corner's mirror)
    { x: 25, z: 23, y: 0, ground: -1 },
    // The north side: the front line's two corners, mirrored (owner, 2026-12-16: after the Crossing the fight moves
    // there, and the dead only ever come in at a barricade). The north spawn trench has none (owner, 2026-12-17: the
    // dead come only from the south now, and NORTH_FLANKS keeps them off the ground behind the front line).
    { x: -25, z: -23, y: 0, ground: 1 },
    { x: 25, z: -23, y: 0, ground: 1 },
  ],
  // One fixed spot on each front line (owner, 2026-12-19: its light is baked, so it can't move about): the middle of
  // the line, about as far from both corner barricades, against the back wall beside the middle comm trench's mouth.
  ammoCrates: [
    { p: [-2.6, -2, 26.42], yaw: 0 },
    // The north front line: the crate moves here when the south is sealed.
    { p: [-2.6, -2, -26.42], yaw: Math.PI, north: true },
  ],
  wallBuys: [
    // The Buzz-5 (owner, 2026-12-18: back, the early game needs it): on the Home Trench's front wall, right in front of
    // where you start (you face it when you come in), over the fire step, its rack lit by a lantern.
    { weapon: 'buzz5', cost: 1000, p: [-3.7, -0.45, 36.02], yaw: Math.PI },
    // The south (waves I to V; owner, 2026-12-18: out of the comm trenches and on to the front line, only two guns):
    // the BX Bullpup and the Breacher on the front line's back wall, in the bays either side of the middle comm trench.
    // Rifles 1,500, shotguns 2,000. (No Service: pistols never run dry, owner round 7.)
    { weapon: 'bx', cost: 1500, p: [-4.5, -0.9, 26.98], yaw: 0 },
    { weapon: 'breacher', cost: 2000, p: [4.5, -0.9, 26.98], yaw: 0 },
    // The Twins (owner, 2026-12-16): on the bunker's north wall beside the iron door, so the whole squad passes them
    // in the Crossing (and they're out of reach until the generator opens the bunker). Endless ammo, like every pistol.
    // Free from 2026-12-17 (owner): with the med pack under them, the reward for getting through wave V.
    { weapon: 'twins', cost: 0, p: [-3.2, -2.9, -5.98], yaw: Math.PI },
    // The north side (owner, 2026-12-18): two guns on the north front line's back wall either side of the middle comm
    // trench, the KV-47 and the Auto-12, the one shotgun (the Major's fight is at mid range: close in, his slams get you).
    { weapon: 'kv47', cost: 2000, p: [-4.5, -0.9, -26.98], yaw: Math.PI }, // (owner, 2026-12-19: 2,000)
    { weapon: 'auto12', cost: 2500, p: [4.5, -0.9, -26.98], yaw: Math.PI }, // (owner, 2026-12-19: 2,500)
  ],
};

/**
 * Where the dead come back on the north side (owner, 2026-12-18): the side room off the tunnel, just outside the
 * bunker's north door, when the next wave starts. Feet, and the way they face (degrees, as SpawnPoint): out to the tunnel.
 */
export const NORTH_RESPAWN: readonly { p: [number, number, number]; yaw: number }[] = [
  { p: [1.7, -3.95, -8.7], yaw: 90 },
  { p: [2.9, -3.95, -8.7], yaw: 90 },
  { p: [1.7, -3.95, -9.7], yaw: 90 },
  { p: [2.9, -3.95, -9.6], yaw: 90 },
];

/**
 * A second ammo crate in the bunker, beside the foot of the rubble up through the collapse, facing north (owner,
 * 2026-12-18 / 19): chained
 * shut when you first come through, open once the telephone has got through (the way up for the Major's fight). It
 * works like the other crate (the same free fill a wave).
 */
export const BUNKER_CRATE = { p: [1.6, -4, -1.5] as [number, number, number], yaw: 0 } as const; // (backed against the north face of the rubble up through the collapse, facing the north door: hard to miss, owner 2026-12-19)

// 'zstate' sends the open gates as a 32-bit mask.
if (MUDLINE_ZOMBIES.gates.length > 31) throw new Error(`${MUDLINE_ZOMBIES.gates.length} gates: the 'zstate' mask holds 31`);

/**
 * Mounted machine guns (owner, 2026-12-16; ZOMBIES.md → Waves 6–9): three on the north front line's fire steps, out over
 * the parapet across no-man's-land (owner, 2026-12-17; they were at the back of the comm trenches, aimed up them at
 * the front line: one zombie missed and you were dead). Broken until someone repairs one (hold E `repairHold` s, `repairCost` points; from wave
 * `fromWave`, or once the south is sealed); then a tap of E gets you on (you're stood behind it, can't move, and look
 * round only within `arc` either side and `pitch` [down, up]) and another gets you off. Endless ammo but it heats up:
 * `heatPerShot` a round (1 = too hot), cooling by `cool` a second once you've let go for `coolDelay` s; too hot, it
 * won't fire until it has cooled right down (`overCool` a second). Rounds do `damage` (× `headMul` on the head) and go
 * on through up to `pierce` of the dead (each after the first `falloff` less), with a little `spread` (rad).
 */
export const MG = {
  fromWave: 6, repairCost: 750, repairHold: 1.5, rpm: 600, damage: 50, headMul: 2, pierce: 2, falloff: 0.75, spread: 0.012, range: 90,
  heatPerShot: 1 / 45, cool: 0.35, coolDelay: 0.25, overCool: 0.45,
  arc: (62 * Math.PI) / 180, pitch: [(-25 * Math.PI) / 180, (18 * Math.PI) / 180] as const,
  /**
   * How close to its seat (m) you have to be to use it, and how far you can be pushed off it before you're off.
   * (2.4: anywhere on the trench floor behind it: one tap of E from down there puts you on it, owner 2026-12-18.)
   */
  reach: 2.4, leave: 0.8,
  /** How far round from the gun's line you can be looking and still get on it (rad): anything but looking back at the door behind it. */
  facing: (115 * Math.PI) / 180,
} as const;

export interface MgPostDef {
  /** The gun's pivot (where it turns). */
  p: [number, number, number];
  /** The way it points when centred (yaw, 0 = −z). */
  yaw: number;
  /** Where the gunner stands (feet). */
  seat: [number, number, number];
  /** The height (y) all three tripod feet stand at: the top of the parapet and of the nest behind it. */
  feet: number;
  /** Where you land when you get off it (feet): the trench floor right behind it. */
  off: [number, number, number];
  /** The gunner's eye height (y) standing on it: the gun's line of fire. */
  eye: number;
  /** Solid boxes [x0, y0, z0, x1, y1, z1]: the gunner's stand, the steps up to it (low to high, every one walkable:
   *  under STEP_HEIGHT), and the nest (sandbags filling the fire step's front edge up to the parapet's top, under the
   *  tripod's back leg). */
  platform: Box6;
  steps: Box6[];
  nest: Box6;
}
type Box6 = [number, number, number, number, number, number];
/**
 * The north front line's guns (owner, 2026-12-17): on the fire steps of the bays between the exits (west, middle
 * on the tunnel landing's edge (clear of the next bridge's knife rest), east; clear of the bridges and of the dead trees out front), pointing out over the
 * parapet (+z) at no-man's-land and the gas beyond. `fr`: the bay's fire-step row (mudline's fireRow).
 * Polish round (owner: higher, the stand planted, a clear view): the gunner stands on ammo boxes 0.7 m up the fire
 * step, eyes 1.12 m over the ground, above the fallen trunks and the wire coils out front (the lip wire's coils are
 * cut away round each gun, the client's wire drawing: MG_WIRE_GAP); the gun is 0.36 m under the eye, 1 m ahead, its
 * tripod's three feet all on one level sandbag top (the parapet's 0.3 m, and the nest filled up to it behind).
 */
/** The gunner's stand: their feet here (eyes 1.12 m over the ground, over the wire). */
const MG_PLATFORM_TOP = -0.5;
/**
 * The steps up to it from the trench floor (−2): crates to −1.6, then −1.2 (the fire step's height), then −0.85, then
 * the stand: every rise under the step-up height (0.45 m), so you walk up. Each `MG_STEP_D` deep.
 */
const MG_STEP_TOPS = [-1.6, -1.2, -0.85] as const;
const MG_STEP_D = 0.42;
const PARAPET_TOP = 0.3;
/** Half the width (m) of the gap cut in the wire coils in front of each gun. */
export const MG_WIRE_GAP = 2.1;
/*
 * Getting on and off (owner, 2026-12-18: you couldn't climb it without jumping, nobody new would manage it; and no
 * visual tricks, they looked wrong to everyone else and to spectators): three low steps of ammo crates up to the
 * gunner's stand, every one walkable, and the trench dug a metre wider behind each gun (mudline MG_ALCOVES) so they
 * don't block it (since moved half a metre forward, so the steps stop short of the duckboards: the alcoves went). The
 * gunner really stands at the gun. Tap E (from the floor behind it too) and you're on it; tap E
 * again and you're back down on the floor behind the steps (`off`).
 */
// (Owner, 2026-12-18: pushed forward till the steps are clear of the duckboards down the trench's middle: the stand on
// the fire step's front half, the nest over the trench's edge into the parapet. `F`: the stand's front edge. The
// gunner's body can't go further forward: the earth's edge is at fr + 1, and their feet are below it.)
// (Owner, 2026-12-18: two guns, not three: the middle one went (too strong, right by the tunnel), and the front line
// was made symmetric, so the west gun is the east one's mirror: both in forward bays, as far out as the line goes,
// each beside its comm trench's mouth.)
export const MG_POSTS: readonly MgPostDef[] = ([[-12.7, -24], [12.7, -24]] as const).map(([x, fr]) => {
  const F = fr + 0.5;
  return {
    p: [x, MG_PLATFORM_TOP + PLAYER_EYE - 0.36, F + 1.15] as [number, number, number],
    yaw: Math.PI,
    seat: [x, MG_PLATFORM_TOP, F + 0.15] as [number, number, number], // (as far forward as a body goes: the nest's bags start at F + 0.5)
    off: [x, -2, F - MG_STEP_D * 3 - 0.5] as [number, number, number],
    eye: MG_PLATFORM_TOP + PLAYER_EYE,
    feet: PARAPET_TOP,
    platform: [x - 0.6, -2, F, x + 0.6, MG_PLATFORM_TOP, F + 0.5] as Box6,
    steps: MG_STEP_TOPS.map((top, k) => [x - 0.6, -2, F - MG_STEP_D * (3 - k), x + 0.6, top, F - MG_STEP_D * (2 - k)] as Box6),
    nest: [x - 0.7, -2, F + 0.5, x + 0.7, PARAPET_TOP, F + 1] as Box6, // (down to the floor: the middle one stands half over the tunnel landing)
  };
});

/**
 * The north front line's flanks (owner, 2026-12-17: after the Crossing the dead come only from the south): a wall of
 * sandbags and wire from each end of the line out past the map's edge, so nothing walks round the line onto the ground
 * behind it (the comm trenches, the north spawn trench). Solid for everyone. Boxes [x0, y0, z0, x1, y1, z1].
 */
export const NORTH_FLANKS: readonly (readonly [number, number, number, number, number, number])[] = [
  [-36, -0.5, -25.9, -29.9, 1.5, -25.1], // (the east one's mirror since 2026-12-18)
  [29.9, -0.5, -25.9, 36, 1.5, -25.1],
];
/**
 * …and a knife rest (a timber X-frame strung with wire) across each bridge over the north front line, at its
 * no-man's-land end over the fire step: the dead walked over the bridges (the lip wire only stops players). Mudline's
 * FRONT_BRIDGES (x) and the bay's fire-step row there.
 */
export const NORTH_BRIDGE_BLOCKS: readonly (readonly [number, number, number, number, number, number])[] = FRONT_BRIDGES.map((x) => {
  const fr = fireRow(x);
  return [x - 0.75, 0, fr + 0.5, x + 0.75, 1.5, fr + 1] as const;
});

/**
 * Where the dead come from once the south is sealed (owner, 2026-12-17): only the south, out of the craters in the
 * north half of no-man's-land in front of the wire (`z`), or out of the gas wall (`gas`: just inside it, so they
 * walk out of the green). Gassers always come out of the gas (the cloud made them).
 */
export const NORTH_SPAWN = { z: [-17, 11] as const, gas: [7.7, 11.4] as const }; // (the gas wall: CROSSING.to, 6.9)

/** Can someone at `feet` use machine gun `i` (at its seat, or below it on the trench floor behind its platform)? */
export function atMg(i: number, feet: { x: number; y: number; z: number }, r: number = MG.reach): boolean {
  const s = MG_POSTS[i]!.seat;
  return Math.hypot(feet.x - s[0], feet.z - s[2]) <= r && Math.abs(feet.y - s[1]) < 1.6; // (1.5 m: from the trench floor behind the platform)
}
/**
 * The machine gun someone at `feet` looking along `yaw` can use, or −1: at its seat and facing the way it points
 * (within MG.facing). The spawn trench's door is right behind the gun: turned round, E is for the door.
 */
export function mgAt(feet: { x: number; y: number; z: number }, yaw: number): number {
  for (let i = 0; i < MG_POSTS.length; i++) {
    if (!atMg(i, feet)) continue;
    let d = yaw - MG_POSTS[i]!.yaw;
    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    if (Math.abs(d) <= MG.facing) return i;
  }
  return -1;
}

/** Where a gunner on post `i` can look: yaw within MG.arc of the gun's line, pitch within MG.pitch. */
export function mgClampAim(i: number, yaw: number, pitch: number): [number, number] {
  const c = MG_POSTS[i]!.yaw;
  let d = yaw - c;
  d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
  d = Math.max(-MG.arc, Math.min(MG.arc, d));
  return [c + d, Math.max(MG.pitch[0], Math.min(MG.pitch[1], pitch))];
}

/** A gun's heat (shared: the server fires it, the gunner's client runs the same to show it at once). */
export interface MgHeat { heat: number; over: boolean; cd: number; idle: number }
/** One input tick of a gunner holding (or not) the trigger: how many rounds go off. */
export function mgStep(st: MgHeat, fire: boolean, dt: number): number {
  st.cd = Math.max(0, st.cd - dt);
  let shots = 0;
  if (fire && !st.over) {
    st.idle = 0;
    while (st.cd <= 1e-6) { // (a hair over 0: six 1/60 s ticks to a round at 600 a minute, not seven by rounding)
      shots++;
      st.cd += 60 / MG.rpm;
      st.heat += MG.heatPerShot;
      if (st.heat >= 1) { st.heat = 1; st.over = true; break; }
    }
  } else {
    st.idle += dt;
    mgCool(st, dt);
  }
  return shots;
}
/** Cooling (an unmanned gun, or the trigger let go). */
export function mgCool(st: MgHeat, dt: number) {
  if (st.over) {
    st.heat -= MG.overCool * dt;
    if (st.heat <= 0) { st.heat = 0; st.over = false; }
  } else if (st.idle >= MG.coolDelay) st.heat = Math.max(0, st.heat - MG.cool * dt);
}

/** The same input changes on client (prediction) and server while you're on a machine gun: stood still, your own gun quiet. */
export function applyMounted(move: MoveInput, weapon: WeaponInput) {
  move.forward = 0;
  move.right = 0;
  move.jump = false;
  move.crouch = false;
  move.sprint = false;
  move.ads = false;
  weapon.fire = false;
  weapon.alt = false;
  weapon.reload = false;
}

/**
 * Buying a wall gun means looking at it (owner, round 8: standing near one bought it by accident too often). The gun is
 * a segment along the wall, `half` m each side of its centre; your aim has to pass within `r` m of it, from in front of
 * the wall, no further than `range` m away. Server and client use the same test (the client outlines what it finds).
 */
export const WALL_BUY_AIM = { range: 3.2, half: 0.85, r: 0.38 } as const;

/**
 * Where a wall gun hangs: pushed out from its wall spot just past whatever sticks out of the wall there (revetment
 * boards, posts) over its length, measured from the map's blocks. The client draws it there; the aim test uses it.
 */
export function wallGunCentre(w: WallBuyDef, blocks: readonly Block[], half: number = WALL_BUY_AIM.half): [number, number, number] {
  if (w.floor !== undefined) return [w.p[0], w.p[1], w.p[2]]; // free-standing: right where it's put
  const fx = -Math.sin(w.yaw), fz = -Math.cos(w.yaw); // out of the wall, into the trench
  const tx = Math.cos(w.yaw), tz = -Math.sin(w.yaw); // along the wall
  let stand = 0;
  for (const b of blocks) {
    const hy = b.s[1] / 2;
    if (b.p[1] + hy < w.p[1] - 0.3 || b.p[1] - hy > w.p[1] + 0.3) continue;
    const r = b.r ? Math.hypot(b.s[0], b.s[2]) / 2 : 0;
    const hx = r || b.s[0] / 2, hz = r || b.s[2] / 2;
    let along0 = Infinity, along1 = -Infinity, depth = -Infinity;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cx = b.p[0] + sx * hx - w.p[0], cz = b.p[2] + sz * hz - w.p[2];
      const a = cx * tx + cz * tz, d = cx * fx + cz * fz;
      along0 = Math.min(along0, a); along1 = Math.max(along1, a); depth = Math.max(depth, d);
    }
    if (along1 < -half - 0.1 || along0 > half + 0.1) continue; // not behind the gun
    if (depth > 0.6) continue; // that's something standing in the trench, not the wall
    stand = Math.max(stand, depth);
  }
  return [w.p[0] + fx * stand, w.p[1], w.p[2] + fz * stand];
}

/**
 * The wall gun someone is looking at (eye, unit look direction), or −1. `centres` = wallGunCentre for each wall-buy.
 * Closest approach of the look ray to each gun's segment; the nearest one along the ray wins.
 */
export function aimedWallBuy(buys: readonly WallBuyDef[], centres: readonly (readonly [number, number, number])[], eye: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }): number {
  let best = -1, bestT = Infinity;
  const { range, half, r } = WALL_BUY_AIM;
  for (let i = 0; i < buys.length; i++) {
    const w = buys[i]!, c = centres[i]!;
    const fx = -Math.sin(w.yaw), fz = -Math.cos(w.yaw);
    const ux = Math.cos(w.yaw), uz = -Math.sin(w.yaw);
    const wx = eye.x - c[0], wy = eye.y - c[1], wz = eye.z - c[2];
    if (wx * fx + wz * fz < 0.05) continue; // behind the wall
    const b = dir.x * ux + dir.z * uz, dd = dir.x * wx + dir.y * wy + dir.z * wz, e = ux * wx + uz * wz;
    const den = 1 - b * b;
    let s = den > 1e-6 ? (e - b * dd) / den : 0;
    s = Math.max(-half, Math.min(half, s));
    // Closest point on the ray to that point on the gun, then back onto the gun from there.
    const px = c[0] + ux * s, py = c[1], pz = c[2] + uz * s;
    let t = Math.max(0, Math.min(range, (px - eye.x) * dir.x + (py - eye.y) * dir.y + (pz - eye.z) * dir.z));
    const qx = eye.x + dir.x * t, qz = eye.z + dir.z * t;
    s = Math.max(-half, Math.min(half, (qx - c[0]) * ux + (qz - c[2]) * uz));
    const gx = c[0] + ux * s, gz = c[2] + uz * s;
    t = Math.max(0, Math.min(range, (gx - eye.x) * dir.x + (c[1] - eye.y) * dir.y + (gz - eye.z) * dir.z));
    const ex = eye.x + dir.x * t - gx, ey = eye.y + dir.y * t - c[1], ez = eye.z + dir.z * t - gz;
    if (ex * ex + ey * ey + ez * ez > r * r || t >= bestT || t >= range) continue;
    bestT = t;
    best = i;
  }
  return best;
}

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

// Round 7 (owner): 7 was too much (it was 4 before the playtest), so 5.
export const ZOMBIES_SPARE_MAGS = { other: 5 } as const;
/**
 * Airdrops (ZOMBIES.md, owner: "planes fly overhead to drop supply crates"; the crate refills your ammo and gives a frag
 * or a molotov). One a wave from `fromWave`, launched [min, max] s into it (owner, 2026-12-16: right at its start, the plane takes ~17 s to get there): the plane takes `plane` s to cross (it drops
 * the crate overhead, halfway), the crate falls for `fall` s under a flare-lit parachute and lands in no-man's-land
 * `beyond` m out from the front line, within `nearExit` m (sideways) of an exit (open ones first), never in deep mud.
 * Owner, 2026-12-15: it stays the whole wave, and the end-of-wave barrage blows it up. A tap of E (within `reach`)
 * grabs it, and it's a Max Ammo for the whole squad: full spare ammo on both guns, grenades up to 2 frags + 2 molotovs.
 */
export const AIRDROP = { fromWave: 2, at: [1, 4], plane: 35, fall: 9, reach: 1.8, alt: 90, drop: 60, beyond: [12, 25], nearExit: 7 } as const;
/**
 * Grenades in Zombies (owner, round 7): your loadout's picks don't count. Frags and molotovs only (flashbangs and smoke
 * do nothing useful against a horde); everyone spawns with one molotov and carries at most `perType` of each (owner, 2026-12-15: 2 frags + 2 molotovs).
 * Against zombies only (players are unchanged): frags reach `fragRadius` m (TDM 6), and fire does a flat `fireDps`
 * to every zombie in it, enough that a Sprinter running straight through dies about halfway across (2 ticks of 20 =
 * 40 > its 35 hp in 0.5 s, 3.7 m of the 7 m patch); the small ones all die in 2 to 3 ticks.
 */
export const ZOMBIES_NADES = { ids: ['frag', 'molotov', 'smoke'] as GrenadeIds, start: [0, 1, 0], perType: 2, hidden: ['flash', 'smoke'], fragRadius: 10, fireDps: 80 } as const;
/** Playing alone (owner, round 5: solo needs a hand): extra spare magazines per gun, and points × this. */
export const ZOMBIES_SOLO = { extraMags: 2, points: 1.5 } as const;
/**
 * Damage to zombies by gun class (owner, round 5): SMGs hit softer, shotguns chew through a crowd. Shotgun pellets go
 * on through up to `pierce` zombies, each one after the first taking `pierceFalloff` less.
 */
export const ZOMBIE_GUN_MUL: Record<string, number> = { smg: 0.7, shotgun: 1.6, rifle: 1, sniper: 1, pistol: 1 };
/**
 * Per gun, over its class (owner, 2026-12-16): the Twins (endless ammo in Zombies) one body shot more on every small
 * zombie than at 30 a round, still a one-shot headshot on all of them: 30 × 0.56 ≈ 17 (×4 on the head ≈ 67).
 */
export const ZOMBIE_GUN_MUL_BY_ID: Record<string, number> = { twins: 0.56, bx: 0.94, auto12: 2.4 };
// (auto12, owner 2026-12-19: a blast does what the Breacher's does, 6 pellets × 2.4 = 9 × 1.6, and pierces the same
// (SHOTGUN_PIERCE, by class): the Auto-12 is the Breacher made faster, an upgrade.)
// (bx, owner 2026-12-18: the BX Bullpup a touch under the KV-47 and the R4 on the dead: 32 × 0.94 ≈ 30, the R4 32, the
// KV-47 36.)
export const SHOTGUN_PIERCE = { pierce: 4, falloff: 0.75 } as const;

/** Going down (ZOMBIES.md → the loop): crawl at this share of normal speed, pistol only, 30 s to be picked up. */
export const DOWNED = { speedMul: 0.35, slot: 1, bleedOut: 30, reviveTime: 3, selfRevive: 4 } as const;
/**
 * Stims (owner, 2026-12-17): you carry up to `max`. Down, hold E `hold` s to use one: you're back up with `hp` of
 * your health and the few seconds' safety of being picked up. One each, free, from the medical supplies under the
 * Twins in the bunker (once a game), and one for whoever grabs an airdrop. No refills. Only for yourself (a teammate
 * is still picked up by hand). (Solo's one free self-revive is separate: the emergency stim.)
 */
// (The medical supplies: a cabinet on the bunker's north wall just right of the Twins, owner 2026-12-18; `p` is the
// floor under it, which is what's in reach.)
export const STIMS = { max: 2, hold: 1, hp: 0.5, med: { p: [-2.05, -4, -5.7] as const, reach: 1.5 } } as const;
/** Is someone at `feet` close enough to the medical supplies? */
export function atMedPack(feet: { x: number; y: number; z: number }): boolean {
  const [x, y, z] = STIMS.med.p;
  return Math.hypot(feet.x - x, feet.z - z) <= STIMS.med.reach && Math.abs(feet.y - y) < 1;
}
/** How close (m) you need to be to use something or revive someone. */
export const USE_RANGE = 1.8;
/**
 * Hold E this long (s) to buy anything that costs points, and to open or close an exit gate (owner, 2026-12-15: a
 * tap bought things by accident). Picking things up stays a tap.
 */
export const BUY_HOLD = 0.5;
/**
 * A set exit gate opens and closes from this far (m, gateReach) (owner, 2026-12-16: the gate swings back into the
 * trench, and stepping close enough to close it put you in the gateway, so it said you were in the way).
 */
export const EXIT_REACH = 4;
/** How far gate `g` can be used from: further for an exit gate that has been set. Scaled so the nearest wins fairly. */
export function useDistance(g: GateDef, feet: { x: number; y: number; z: number }, setExit: boolean): number {
  const d = gateReach(g, feet);
  return setExit ? d * (USE_RANGE / EXIT_REACH) : d;
}

/**
 * The fortress front line (owner, 2026-12-15): a second belt of wire out in front of each front line's parapet, the
 * same boxes as its lip wire pushed BELT_OUT m into no-man's-land, with gaps at the exits, the bridges and the corner
 * barricades. Players only, like the lip wire (addLipWire); the dead walk through it.
 */
const BELT_OUT = 1.8;

/**
 * The ground's height on Mudline at (x, z): the top of the dug grid there (trench floors, craters, roofs over tunnels
 * and dugouts, the surface), sampled every 0.25 m. For keeping wire and other dressing off holes (owner: nothing
 * floating). Built on first use.
 */
let GROUND: { h: Float32Array; x0: number; z0: number; nx: number; nz: number } | null = null;
const GROUND_STEP = 0.25;
export function groundHeight(x: number, z: number): number {
  if (!GROUND) {
    const [sx, sz] = MUDLINE.size;
    const x0 = -sx / 2, z0 = -sz / 2, nx = Math.ceil(sx / GROUND_STEP), nz = Math.ceil(sz / GROUND_STEP);
    const h = new Float32Array(nx * nz).fill(-99);
    for (const b of MUDLINE.blocks) {
      if (b.hidden || b.r || (b.surface !== 'mud' && b.surface !== 'concrete')) continue;
      const top = b.p[1] + b.s[1] / 2;
      if (top > 0.65) continue;
      const i0 = Math.max(0, Math.ceil((b.p[0] - b.s[0] / 2 - x0) / GROUND_STEP - 0.5)), i1 = Math.min(nx - 1, Math.floor((b.p[0] + b.s[0] / 2 - x0) / GROUND_STEP - 0.5));
      const j0 = Math.max(0, Math.ceil((b.p[2] - b.s[2] / 2 - z0) / GROUND_STEP - 0.5)), j1 = Math.min(nz - 1, Math.floor((b.p[2] + b.s[2] / 2 - z0) / GROUND_STEP - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) h[i + j * nx] = Math.max(h[i + j * nx]!, top);
    }
    GROUND = { h, x0, z0, nx, nz };
  }
  const g = GROUND;
  const i = Math.round((x - g.x0) / GROUND_STEP - 0.5), j = Math.round((z - g.z0) / GROUND_STEP - 0.5);
  if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) return 0;
  return g.h[i + j * g.nx]!;
}

/**
 * Out in the open for the barrage (owner, 2026-12-16): the ground under you is the surface or a crater (above −1.05:
 * trench floors are −2, fire steps −1.2), and you're on it, not under it in a tunnel or the bunker. Going by the ground,
 * not your height: jumping in a trench doesn't put you up top, crouching on the surface doesn't take you down.
 */
export function upTopAt(x: number, y: number, z: number): boolean {
  const g = groundHeight(x, z);
  return g > -1.05 && y > g - 1.0;
}

/**
 * A run of wire [x0, y0, z0, x1, y1, z1] cut into the stretches that have ground under them (not over a crater, a
 * trench or a stairwell): its pieces, as boxes in `out`. Pieces shorter than `min` are dropped.
 */
export function wireOnGround(box: readonly number[], out: number[], min = 0.4) {
  const [x0, y0, z0, x1, y1, z1] = box as [number, number, number, number, number, number];
  const alongX = x1 - x0 >= z1 - z0;
  const a = alongX ? x0 : z0, b = alongX ? x1 : z1;
  const ok = (t: number) => groundHeight(alongX ? t : (x0 + x1) / 2, alongX ? (z0 + z1) / 2 : t) > y0 - 0.3;
  const step = 0.125;
  let start: number | null = null;
  for (let t = a; t <= b + 1e-6; t += step) {
    const good = ok(Math.min(t, b - 0.01));
    if (good && start === null) start = t;
    if ((!good || t + step > b + 1e-6) && start !== null) {
      const end = good ? b : t;
      if (end - start >= min) {
        if (alongX) out.push(start, y0, z0, end, y1, z1);
        else out.push(x0, y0, start, x1, y1, end);
      }
      start = null;
    }
  }
}
export const FRONT_BELT: readonly number[] = (() => {
  const W = MUDLINE_LIP_WIRE;
  const bridge = new Set(MUDLINE_LIP_WIRE_BRIDGE);
  const inBand = (zc: number) => Math.abs(zc) > 22.4 && Math.abs(zc) < 24.6;
  const gaps: { side: number; a: number; b: number }[] = [];
  for (const g of MUDLINE_ZOMBIES.gates) {
    if (g.kind !== 'exit') continue; // the gates (the wired-shut exits get the belt across them too)
    gaps.push({ side: Math.sign(g.box[2] + g.box[5]), a: g.box[0] - 0.7, b: g.box[3] + 0.7 });
  }
  for (const br of MUDLINE_ZOMBIES.breaches) if (inBand(br.z)) gaps.push({ side: Math.sign(br.z), a: br.x - BREACH.width / 2 - 1, b: br.x + BREACH.width / 2 + 1 });
  for (let i = 0, n = 0; i + 6 <= W.length; i += 6, n++) {
    if (!bridge.has(n)) continue;
    const zc = (W[i + 2]! + W[i + 5]!) / 2;
    if (inBand(zc) || Math.abs(zc) < 23 + 3) gaps.push({ side: Math.sign(zc), a: W[i]! - 0.6, b: W[i + 3]! + 0.6 });
  }
  const out: number[] = [];
  for (let i = 0, n = 0; i + 6 <= W.length; i += 6, n++) {
    const x0 = W[i]!, y0 = W[i + 1]!, z0 = W[i + 2]!, x1 = W[i + 3]!, y1 = W[i + 4]!, z1 = W[i + 5]!;
    const zc = (z0 + z1) / 2;
    if (bridge.has(n) || y0 > 0.05 || x1 - x0 < z1 - z0 || !inBand(zc)) continue;
    const s = Math.sign(zc), dz = -s * BELT_OUT;
    let a = x0;
    for (const gp of gaps.filter((g) => g.side === s).sort((p, q) => p.a - q.a)) {
      if (gp.b <= a || gp.a >= x1) continue;
      if (gp.a - a > 0.4) out.push(a, y0, z0 + dz, gp.a, y1, z1 + dz);
      a = Math.max(a, gp.b);
    }
    if (x1 - a > 0.4) out.push(a, y0, z0 + dz, x1, y1, z1 + dz);
  }
  // Not over the craters in front of the line (owner: nothing floating).
  // The stray coils out beside each machine gun, past its bridge's knife rest (owner, 2026-12-18 west, 2026-12-19
  // east: with the coil in front of the gun they funnelled the dead in on the gunner). [x0, x1, z0, z1]: pieces
  // inside are dropped.
  const CUT: [number, number, number, number][] = [[-17.8, -16.85, -21.3, -20.8], [16.0, 17.8, -21.3, -20.8], [13.2, 14.0, -21.3, -20.8]];
  const grounded: number[] = [];
  for (let i = 0; i + 6 <= out.length; i += 6) wireOnGround(out.slice(i, i + 6), grounded);
  const kept: number[] = [];
  for (let i = 0; i + 6 <= grounded.length; i += 6) {
    const [x0, , z0, x1, , z1] = grounded.slice(i, i + 6) as [number, number, number, number, number, number];
    if (!CUT.some(([a, b, c, d]) => x0 >= a && x1 <= b && z0 >= c && z1 <= d)) kept.push(...grounded.slice(i, i + 6));
  }
  return kept;
})();

/**
 * Either side of each north gun, along the lip (owner, 2026-12-19: the dead walked along the trench's edge to the
 * gunner's side, a single file the gun couldn't swing onto, and hit them from there): ground the dead can't cross
 * (`MG_FLANK_BLOCK`, the horde's grid: no slipping between the pieces), so they come at the gun from in front, in its
 * swing; the corner barricades still take the rest. Gaps where the north exits come up (x ±8…±10). What you see there
 * is rubble (`MG_FLANK_RUBBLE`, solid). Checked by scripts/zombie-mg-funnel-sim.ts. Mirrored: [x0, x1] east of the
 * middle, the west's are the same flipped.
 */
const MG_FLANK_X: readonly (readonly [number, number])[] = [[4.7, 7.3], [10.7, 11.1], [14.3, 20.3]];
const MG_FLANK_Z = [-22.4, -19.5] as const;
export const MG_FLANK_BLOCK: readonly (readonly [number, number, number, number, number, number])[] = [1, -1].flatMap((s) =>
  MG_FLANK_X.map(([a, b]) => [Math.min(s * a, s * b), -1, MG_FLANK_Z[0], Math.max(s * a, s * b), 1, MG_FLANK_Z[1]] as const),
);
/**
 * The rubble on those strips (owner, 2026-12-19: not more coils): sandbag heaps, a fallen beam, broken stakes, a
 * smashed crate, a mound of spoil; each a solid box [x0, y0, z0, x1, y1, z1] standing on the ground (addZombieMapPieces),
 * `kind` for how it's drawn, `yaw` for which way it lies. East of the middle; the west's are mirrored.
 */
export type RubbleKind = 'bags' | 'beam' | 'post' | 'crate' | 'earth';
const RUBBLE_EAST: readonly { kind: RubbleKind; x: number; z: number; w: number; h: number; d: number }[] = [
  { kind: 'bags', x: 5.5, z: -21.3, w: 1.5, h: 0.55, d: 0.9 },
  { kind: 'beam', x: 6.7, z: -20.1, w: 1.5, h: 0.32, d: 0.32 },
  { kind: 'post', x: 10.9, z: -20.9, w: 0.3, h: 0.9, d: 0.3 },
  { kind: 'crate', x: 15.0, z: -21.4, w: 0.85, h: 0.7, d: 0.85 },
  { kind: 'earth', x: 16.5, z: -20.2, w: 1.7, h: 0.45, d: 1.1 },
  { kind: 'bags', x: 18.0, z: -21.5, w: 1.5, h: 0.55, d: 0.9 },
  { kind: 'beam', x: 19.2, z: -20.2, w: 1.8, h: 0.32, d: 0.32 },
  { kind: 'post', x: 20.0, z: -21.7, w: 0.3, h: 0.85, d: 0.3 },
];
export const MG_FLANK_RUBBLE: readonly { kind: RubbleKind; box: readonly [number, number, number, number, number, number]; seed: number }[] = [1, -1].flatMap((s) =>
  RUBBLE_EAST.map((r, k) => {
    const x = r.x * s, g = groundHeight(x, r.z);
    return { kind: r.kind, box: [x - r.w / 2, g - 0.05, r.z - r.d / 2, x + r.w / 2, g + r.h, r.z + r.d / 2] as const, seed: k * 2 + (s > 0 ? 0 : 1) };
  }),
);

/** The exit gates' indices in a layout's gate list, in order. */
export function exitGates(layout: ZombiesLayout): number[] {
  const out: number[] = [];
  layout.gates.forEach((g, i) => { if (g.kind === 'exit') out.push(i); });
  return out;
}

/**
 * The generator (owner, 2026-12-15): in the side room by the bunker's door, outside it (the old ammo store), with a
 * work lamp that guides you there. Part 2 of the campaign wires it up (the Crossing); its marker shows once it's ready.
 * A solid box [x0, y0, z0, x1, y1, z1] (added by addZombieMapPieces), the lamp's spot, and which way its front faces.
 */
export const GENERATOR = { box: [2.9, -4, 8.3, 3.9, -2.9, 9.7] as const, lamp: [2.15, -2.1, 9.0] as const, yaw: Math.PI / 2, fromWave: 5, hold: 3, reach: 1.5 } as const;
/**
 * The generator's state (owner, 2026-12-16): dead until wave `fromWave` is over, then ready (its marker shows); hold E
 * for `hold` s within `reach` m of it to start it, and the bunker's iron door opens.
 */
export const POWER_DEAD = 0, POWER_READY = 1, POWER_ON = 2;
/**
 * The Crossing (owner, 2026-12-16): starting the generator opens both bunker doors and poison gas rolls in over the
 * south, from the back of the Home Trench (z `from`) to the bunker's south door (z `to`) in `time` s. Anyone south of
 * the gas front takes `dps`. Once everyone is through the south door (z < `through`), or `sealAfter` s have gone by,
 * the south door shuts for good: whoever's still south dies, and the game goes on in the north (respawns, airdrops,
 * the dead's spawns). Wave 6 comes after a break there (owner, 2026-12-19: its clock starts once the south is sealed).
 */
export const CROSSING = { from: 44, to: 6.9, time: 60, dps: 20, sealAfter: 80, through: 5.9 } as const;
/** Where the gas front is (z) `t` s after it started. */
export function gasFront(t: number): number {
  return CROSSING.from - (CROSSING.from - CROSSING.to) * Math.min(1, Math.max(0, t) / CROSSING.time);
}

/**
 * The finale (owner, 2026-12-15 → ZOMBIES.md "The finale"; built 2026-12-17). After wave `wave`:
 *   - the **second generator** (in the command dugout, beside the map table) can be started (hold E `gen.hold` s);
 *   - it powers the **field telephone** on the command dugout's map table: crank it (hold E `phone.hold` s) and the
 *     sirens go, the gas over the south clears, the shelling stops, and the collapse in the bunker's roof opens;
 *   - `quiet` s of quiet, then the Major climbs out of the central crater with about `horde` of the dead;
 *   - `heliAfter` s into that fight the helicopter comes (spotlight on the Major, door-gun bursts at the outer horde);
 *   - the Major dead, it lands at `land`: everyone standing within `board` m of it is extracted.
 */
export const FINALE = {
  wave: 10,
  // (Owner, 2026-12-18: inside the command dugout with the telephone, its panel facing out of the doorway; it stood
  // side-on out in the trench before.)
  gen: { box: [-3.85, -2, -42.85, -2.45, -0.9, -41.95] as const, lamp: [-3.35, -0.55, -41.75] as const, hold: 2.5, reach: 1.5 }, // (hold halved: owner, 2026-12-19)
  phone: { p: [-0.5, -1.2, -42.4] as const, hold: 5, reach: 1.7 }, // (on the table left of the lantern, not against it: owner 2026-12-19)
  /** (Owner, after playing it 2026-12-18: 200 with plenty of runners was too much; mostly Shamblers and crawlers now.) */
  horde: 90,
  /** The finale's Major has this many times his usual health (owner, 2026-12-18: 4-5 shotgun blasts killed him; 4x
   *  was too much, 2x with headshots on him only 2x). */
  majorHp: 2,
  /**
   * The fight's pace (owner, 2026-12-19: he died far too fast): no one hit on him does more than `hit`, and the damage
   * he can take comes from a budget that refills at his full health over `minFight` s, `burst` s of it banked (so a
   * good volley still tells, but the fight can't be over in less than about `minFight` s however many shoot him).
   */
  bossCap: { hit: 120, minFight: 150, burst: 3 },
  /**
   * The send-off (owner, 2026-12-19): everyone aboard, the helicopter holds on the ground `hold` s while its door gun
   * sweeps round and cuts down every one of the dead within `r` m of it (`rate` rounds a second), then lifts off.
   */
  sendOff: { hold: 3.2, r: 40, rate: 9 }, // (rate: its door gun's usual, HELI.rate: owner 2026-12-19)
  /**
   * The helicopter's ammo drop (owner, 2026-12-19): once, in the Major's second phase, `after` s into it (or once it's
   * circling, if later), it pushes a crate out of the door: no parachute, it falls straight down onto firm ground
   * under it (at least `clear` m from the Major). Ammo for everyone, nothing else (no stim, no grenades).
   */
  heliDrop: { after: 8, clear: 7 },
  /**
   * His entrance (owner, 2026-12-18: he just popped in): the crater rumbles and shakes for `stir` s (a sound from where he
   * is, so everyone looks), he climbs out over `rise` s, then screams (`scream` s, standing there). The horde starts
   * `hordeAfter` s after the scream. ('zmajor' [0 stir, x, y, z] / [1 rise, slot] / [2 scream, slot].)
   */
  entrance: { stir: 5, rise: 4.5, scream: 3.2, hordeAfter: 12 },
  /** (From when the Major's stage starts, so after his entrance.) */
  heliAfter: 40,
  land: [0, -12.5] as const,
  board: 5,
} as const;
/** The finale's stages (server 'zfin' [stage, ...]). */
/**
 * The Major's slam ripples out through the ground (owner, 2026-12-18: like a Minecraft slam, the blocks jump up and fall
 * back): a ring going out from where the club lands at `speed` m/s, `width` m deep, out to `range` m. Anyone standing
 * on the ground in the ring as it passes takes `dmg` (jump it); not those down in a trench (more than `below` m under
 * where it landed). He slams from up to `reach` m away (not just in your face), at most every `every` s.
 * Server: ZombieTest (zev 16 the slam begins, zev 17 [slot, x, y, z] the ripple starts); client: ZombiesClient.
 */
export const MAJOR_RIPPLE = { speed: 8, width: 1.6, range: 11, dmg: 30, below: 1.5, reach: 10, minReach: 3.5, every: 7, windup: 1.0 } as const;
/**
 * The finale Major's second phase (owner, 2026-12-18: the fight went flat once air support came): at `at` of his health
 * he goes down on a knee, throws his mace away and draws a machete (`change` s, can't be hurt), then he's faster
 * (`speed`) and attacks twice as often (`cool`). His blows become a wide `slash` (an arc in front of him) and, every
 * other time, a three-cut `combo` (`gap` s apart) that leaves him catching his breath (`breath` s: the time to punish
 * him). From `lunge.min`-`lunge.max` m away he coils (`tell` s) and leaps at you, cutting down as he lands. The ripple
 * slam stays, much rarer (`rippleEvery`; owner 2026-12-19: fewer slams). Every other blow is a `spin` (owner,
 * 2026-12-19): one full turn with the machete held out, all round him. The horde holds off `hordePause` s after the
 * change. Damage per [range m, half arc (rad), hurt]. ('zmajor' [3, slot]: the change; 'zev' 18 combo cut, 19
 * catching breath, 20 coiling, 21 the landing cut, 22 the spin.)
 */
export const MAJOR_P2 = {
  at: 0.5, change: 3.2, speed: 1.3, cool: 0.5, hordePause: 5, rippleEvery: 28,
  /** His slam in this phase: a much smaller ring (owner, 2026-12-19). */
  ripple: { range: 4.5, dmg: 25 },
  /**
   * The spin (every other blow, and on its own: owner, 2026-12-19, a lot more often): when anyone is within `reach` m,
   * at most every `every` s, it lands `hitAt` s after the wind-up starts (the middle of the turn).
   */
  spin: { range: 4.6, dmg: 45, reach: 6, every: 4, hitAt: 0.88 },
  /**
   * His lunges, picked by how far you are (owner, 2026-12-19: more than one kind, each told apart): `leap` the coil and
   * leap and the cut on landing (all round him); `dash` dragging the blade low, then a long, flat rush past you,
   * slashing ahead as he lands; `vault` a deep crouch, arms up, then a high leap that comes down with a small ripple.
   * Each: [min, max] m, its tell (s), its upward speed, its fastest flight (m/s), how far past you it goes, and what
   * the landing does (range, half arc, damage).
   */
  lunges: {
    leap: { min: 4, max: 9, tell: 0.6, vy: 5, cap: 14, over: 0, range: 3.4, half: Math.PI, dmg: 50 },
    dash: { min: 5, max: 12, tell: 0.8, vy: 2.2, cap: 18, over: 2.5, range: 3.8, half: 1.3, dmg: 45 },
    vault: { min: 7, max: 15, tell: 1.1, vy: 9, cap: 11, over: 0, range: 3, half: Math.PI, dmg: 55 },
  },
  slash: { range: 4.8, half: 1.4, dmg: 55 },
  combo: { gap: 0.45, range: 4.4, half: 1.1, dmg: 25, breath: 2 },
  lunge: { min: 4, max: 9, tell: 0.6, every: 6, range: 3.4, dmg: 50, vy: 5 },
} as const;
export const FIN_NONE = 0, FIN_GEN = 1, FIN_PHONE = 2, FIN_QUIET = 3, FIN_BOSS = 4, FIN_EXTRACT = 5, FIN_WON = 6;
/** Is someone at `feet` close enough to the second generator to work it? */
export function atFinaleGen(feet: { x: number; y: number; z: number }): boolean {
  const [x0, y0, z0, x1, , z1] = FINALE.gen.box;
  const dx = Math.max(x0 - feet.x, 0, feet.x - x1), dz = Math.max(z0 - feet.z, 0, feet.z - z1);
  return Math.hypot(dx, dz) <= FINALE.gen.reach && Math.abs(feet.y - y0) < 1;
}
/** …and to the field telephone? */
export function atPhone(feet: { x: number; y: number; z: number }): boolean {
  const [x, , z] = FINALE.phone.p;
  return Math.hypot(feet.x - x, feet.z - z) <= FINALE.phone.reach && Math.abs(feet.y - -2) < 1;
}

/** Is someone at `feet` close enough to the generator to work it? */
export function atGenerator(feet: { x: number; y: number; z: number }): boolean {
  const [x0, y0, z0, x1, , z1] = GENERATOR.box;
  const dx = Math.max(x0 - feet.x, 0, feet.x - x1), dz = Math.max(z0 - feet.z, 0, feet.z - z1);
  return Math.hypot(dx, dz) <= GENERATOR.reach && Math.abs(feet.y - y0) < 1;
}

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

/**
 * Zombies' own lamps (owner, 2026-12-18: the glowing things should light what's round them, faintly, so you can see
 * them without your torch; baked, so they cost nothing; no extra lantern models, "lamp spam"): a faint glow round the
 * wall guns, the medical cabinet and the bunker's crate, and the lanterns on the exit gates' posts and the generators. Baked into
 * Zombies' own Mudline lightmap (`MUDLINE_ZOMBIES_LIT`), so Team Deathmatch's lighting is untouched. (The ammo crate's
 * spot is picked each game: it gets a live light instead, ZombiesWorld.)
 */
export const ZOMBIE_LAMPS: readonly LightDef[] = (() => {
  const warm = 0xffa04a;
  const out: LightDef[] = [];
  // (No lights behind the wall guns or the medical cabinet: owner, 2026-12-18, they drew circles on the walls; those
  // get the ammo crate's glow and a soft light of their own instead, ZombiesWorld.)
  for (const g of MUDLINE_ZOMBIES.gates) {
    if (g.kind !== 'exit') continue;
    out.push({ p: [g.box[0] - 0.12, 2.0, (g.box[2] + g.box[5]) / 2], color: warm, intensity: 0.9, range: 6 });
  }
  const gens = [GENERATOR.box, FINALE.gen.box];
  for (const b of gens) out.push({ p: [(b[0] + b[3]) / 2, b[4] + 0.45, (b[2] + b[5]) / 2], color: warm, intensity: 0.7, range: 4 });
  // The ammo crates (one fixed spot each side, owner 2026-12-19): about the generator lamp's light, over the crate's front.
  // (…and the bunker's, the same: owner 2026-12-19.)
  for (const c of [...MUDLINE_ZOMBIES.ammoCrates, BUNKER_CRATE]) {
    const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
    out.push({ p: [c.p[0] + fx * 0.45, c.p[1] + 1.25, c.p[2] + fz * 0.45], color: warm, intensity: 0.7, range: 4 });
  }
  return out;
})();

/** Mudline as Zombies draws it: the same map with Zombies' lamps baked in (its own lightmap file). */
export const MUDLINE_ZOMBIES_LIT: MapDef = {
  ...MUDLINE,
  lights: [...(MUDLINE.lights ?? []), ...ZOMBIE_LAMPS.map((l) => ({ ...l, bakedOnly: true }))], // (the light only: the objects and their lanterns draw their own glow)
  lightmap: { file: 'mudline-zombies', density: MUDLINE.lightmap!.density },
};

/** The map a Zombies room draws for `def` (Mudline gets its Zombies lighting; others as they are). */
export function zombiesMapDef(def: MapDef): MapDef {
  return def === MUDLINE ? MUDLINE_ZOMBIES_LIT : def;
}
