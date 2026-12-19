import { Shelling } from './Shelling.ts';
import { GunDrops, PICKUP_R, type GunItem } from './GunDrops.ts';
import { NORTH_SPAWN, MG, MG_POSTS, atMg, mgAt, mgStep, mgCool, mgClampAim, gateCost, type MgHeat, upTopAt, CROSSING, gasFront, SHELL_WHISTLE, atGenerator, GENERATOR, POWER_DEAD, POWER_READY, POWER_ON, FINALE, FIN_NONE, FIN_GEN, FIN_PHONE, FIN_QUIET, FIN_BOSS, FIN_EXTRACT, FIN_WON, atFinaleGen, atPhone, groundHeight, STIMS, atMedPack, BUNKER_CRATE, MAJOR_RIPPLE, MAJOR_P2, HORDE_GRAVITY,
  Horde,
  PLAYER_MOVE_FILTER,
  RAPIER,
  ZEvent,
  ZOMBIE_STATS,
  ZState,
  DOWNED,
  MUDLINE_ZOMBIES,
  USE_RANGE,
  type ZombiesLayout,
  zombieKindIndex,
  type MapDef,
  type Vec3, WEAPONS, crateCost, wallGunCentre, aimedWallBuy, PLAYER, ZSNAP_FULL_EVERY, ZSNAP_REC, writeZRec, zsnapWants, MUDLINE_LIP_WIRE, addLipWire, gateGroups, BREACH, ZOMBIES_SOLO, addZombieMapPieces, breachToRepair, zombieNavFor, inFire, type GrenadeArea, AIRDROP, BUY_HOLD, exitGates, useDistance, DEEP_MUD, FRONT_BELT, MG_FLANK_BLOCK, type ZResults } from '@blockops/shared';

/**
 * Zombies **test mode** (dev server only, TRD-006): the shared horde engine running for real in a room — waves on
 * Mudline, zombies hunt the players with the flow field, players shoot them through the normal server hitscan. A
 * playable slice of Z1 without the economy (points, gates, barricades, down / revive come with Z1 proper).
 *
 * Network:
 *   'zsnap' binary, per player (shared zombies/snap.ts): near zombies 20 Hz, further ones less often, a full list every 0.3 s
 * Waves are planned by the horde director (surges + loners, ZOMBIES.md); breaks are 30 s, F = ready.
 *   'zev'   [type, slot, ...]  1 swipe · 3 lunge · 9 death (head 0/1, fall dir ±1) · 10 blood (x, y, z, head)
 * The seed makes every client build the same zombie (skin, injuries, headgear).
 */

/** What Zombies needs to know and change about a human player (MatchRoom's ServerPlayer fits this). */
export interface ZPlayer {
  id: number;
  name: string;
  alive: boolean;
  body: { feet: { x: number; y: number; z: number }; move: { crouched: boolean } };
  loadoutIds: [string, string];
  /** Where they look (yaw 0 = −Z), for throwing a gun. */
  yaw: number;
  pitch: number;
  /** Use key held this tick, and last tick (press = buy / open; hold = revive). */
  zUse: boolean;
  zUsePrev: boolean;
  zUseTap: boolean;
  /** Down (ZOMBIES.md → the loop): bleeding out, revive progress and by whom, the solo self-revive used. */
  zDowned: boolean;
  zBleed: number;
  zDownT: number;
  zRevive: number;
  zReviver: number;
  zSelfRevived: boolean;
}

export interface ZombieHost {
  /** Standing players the horde hunts (alive), in a stable order for this tick. */
  targets(): { id: number; x: number; y: number; z: number }[];
  /** Player `id` is hurt by the dead (`melee`: a swipe, ram or slam, which share a hurt window: MatchRoom.zombieHurt). */
  hurt(id: number, amount: number, fromX: number, fromZ: number, melee?: boolean): void;
  broadcast(type: string, msg: unknown): void;
  /** One player only (points, the HUD on join). */
  sendTo(id: number, type: string, msg: unknown): void;
  /** Every human player (alive or not). */
  humans(): ZPlayer[];
  /** Put a bought gun in its slot (pistols slot 2, the rest slot 1), with full ammo. */
  giveWeapon(id: number, weapon: string): void;
  /** Fill the spare ammo of a gun they already own. */
  refillAmmo(id: number, weapon: string): void;
  /** Is that gun's spare ammo already full? */
  ammoFull(id: number, weapon: string): boolean;
  /** An airdrop: both guns' spare ammo filled, and (`nades`, the default) grenades up to the carry limit. */
  resupply(id: number, nades?: boolean): void;
  /** Picked up: back on their feet (`hp`: that share of their health; full if left out). */
  revive(id: number, hp?: number): void;
  /** Bled out: dead until the next wave. */
  bleedOut(id: number): void;
  /** The next wave starts: everyone who died comes back. */
  respawnDead(): void;
  /** The game's over (extracted or overrun): the results tablet and the vote, then a new game (MatchRoom). */
  endGame(res: ZResults): void;
  /** Take the gun out of their first slot (thrown): back to the knife. Null if there's no gun there. */
  takePrimary(id: number): GunItem | null;
  /** Put a gun (with its ammo) in their first slot; returns the gun they had there, or null. */
  givePrimary(id: number, item: GunItem): GunItem | null;
  /** The weapon in their hands. */
  heldWeapon(id: number): string | null;
  /** After the end screen: a fresh game. */
  restart(): void;
  /** A player's guns, ammo and grenades (and their Tab-board numbers), for a checkpoint. */
  kitOf(id: number): ZKit;
  /** Give a player back what a checkpoint saved (after they've respawned). */
  setKit(id: number, kit: ZKit): void;
  /** Back to the checkpoint: restoreCheckpoint, everyone respawned, then their kits (MatchRoom). */
  resume(): void;
  /** Move a player's body (getting on a machine gun puts you behind it). */
  placeAt(id: number, x: number, y: number, z: number): void;
  notice(text: string): void;
}

/** A player's things at a checkpoint (MatchRoom fills and applies it). */
export interface ZKit {
  ids: [string, string];
  mags: number[];
  reserve: number[];
  /** The Tab board's numbers. */
  board: [number, number, number, number];
}

/**
 * The campaign's checkpoints (owner, 2026-12-19), both at "start the generator": if the line falls after one, the host
 * can resume from it as many times as they like. `south`: wave V's barrage over, the bunker's generator to start (no
 * gas yet). `north`: wave X's barrage over, the second generator to start.
 */
export const CHECKPOINTS = { south: 'The South', north: 'The North' } as const;
export type CheckpointId = keyof typeof CHECKPOINTS;

/** Everything a checkpoint brings back (see saveCheckpoint). */
interface Checkpoint {
  id: CheckpointId;
  wave: number;
  kills: number;
  gameT: number;
  power: number;
  cross: number;
  crossWave: number;
  northShut: boolean;
  fin: number;
  gates: boolean[];
  planks: number[];
  exitBought: number[];
  exitOpen: number[];
  crateSpot: number;
  crateUsed: number[];
  mgOk: boolean[];
  medTaken: number[];
  /** Per player (by id, and by name for someone who rejoined): points, stats, stims, kit (null: was dead). */
  players: { id: number; name: string; points: number; stims: number; selfRevived: boolean; stats: { kills: number; heads: number; downs: number; deaths: number; revives: number }; kit: ZKit | null }[];
}

/** Break between waves (owner: 30 s); everyone pressing F (ready) cuts it to a 3 s countdown. */
const BREAK = 30;
/**
 * Who the Major goes for (owner, 2026-12-19: not always whoever's nearest), a threat table as bosses in co-op games
 * keep: each player's threat is the damage they've done him lately (`perDmg` a hit point, halving every `half` s) plus
 * how near they are (`near` for the nearest, less with distance). He looks again every `every` s (random), and sooner
 * if his target dies, goes down or falls back more than `slack` m behind the nearest; whoever he's been after loses
 * `tire` a second (so he moves on), and a little chance (`jitter`) keeps it from being a formula. Only players within
 * `slack` m of the nearest one count: he doesn't run off after someone far away while the rest hit him.
 */
const MAJOR_AGGRO = { every: [6, 12] as const, minHold: 3, perDmg: 1 / 120, half: 5, near: 2, slack: 8, tire: 0.12, jitter: 0.8 } as const;
/** The breather after the south door seals before the north's first hordes, s (owner, 2026-12-17). */
const SEAL_LULL = 30;
/** The Crossing's wave, as a share of the wave before it (owner, 2026-12-17: chiller than wave 5). */
const CROSS_WAVE_SIZE = 0.75;
/** From this wave on the horde grows by only LATE_STEP (not 8) a wave, before the x3 and the player scaling. */
const LATE_FROM = 5;
const LATE_STEP = 2;
/**
 * The finale's helicopter (ZOMBIES.md "The finale" 5): how fast it flies (m/s), how far out it circles the Major and
 * how high, how fast it goes round (rad/s); the door gun's bursts (s on, s off), rounds a second, damage a round, and
 * which of the dead it shoots: `near`–`far` m from the nearest player (never the ones already on someone, never
 * the Major), within `reach` m of the helicopter; how fast it settles to land (m/s).
 */
const HELI = { speed: 16, r: 17, h: 15, turn: 0.22, burst: 4, pause: 1.2, rate: 9, dmg: 70, near: 10, far: 30, reach: 55, descend: 7 } as const;
/**
 * The helicopter's fodder (owner, 2026-12-19: it should keep firing out there, it's doing a lot): a few of the dead
 * standing about out in the deep mud on the flanks, far from the fight, there to be cut down by the door gun when
 * nothing's near the players (panic, and hope). Up to `n` at once, a new one every `every` s, `x` from the middle
 * (both flanks), `z` along no-man's-land.
 */
const FODDER = { n: 7, every: 1.4, x: [20, 29], z: [-21, 4] } as const;
/** How fast the helicopter's door gun swings onto a new bearing (rad/s: about 80°/s, owner 2026-12-19). */
const DOOR_GUN_TURN = 1.4;
/** The finale's horde: spawned this many a second until FINALE.horde have come, then this many a second for good. */
const FIN_RATE = 2.5, FIN_TRICKLE = 0.6;
/**
 * Once air support has had its way (owner, 2026-12-18: it thinned the horde too much), a steady churn: `after` s from
 * when it got here, or sooner if the dead are down to `low` of the cap; then they keep coming at `rate` a second up to
 * `fill` of the cap.
 */
/** The dead come back this long into the peace after a wave (peaceRespawnT), s. */
const PEACE_RESPAWN = 3;
const FIN_CHURN = { after: 20, low: 0.4, rate: 1.6, fill: 0.75 } as const;
/** The finale's dead alive at once: this many solo, more per extra player (owner, 2026-12-18: far fewer than a wave). */
const FIN_CAP = 45, FIN_CAP_PER = 15;
/**
 * What the finale's dead are (owner, 2026-12-18): mostly Shamblers and crawlers, the other kinds rare.
 * [kind, weight].
 */
const FIN_MIX: [string, number][] = [['shambler', 10], ['crawler', 5], ['lunger', 0.6], ['sprinter', 0.5], ['gasser', 0.5], ['brute', 0.25]];
/** Points (ZOMBIES.md → Points and buying). */
const START_POINTS = 500;
/** Points (owner, after Z1: kill points cut about 3x with 3x the zombies, so income per wave stays about the same). */
const PTS = { kill: 20, knife: 45, wave: 50, revive: 50 } as const;
/** Points from the machine guns' hits and kills, as a share of the usual (owner, 2026-12-19: far fewer). */
const MG_POINTS = 0.3;
/**
 * The north's guns draw more of the dead (owner, 2026-12-19: unrelenting, soloing it was easy): while a wave's still
 * coming, every `every` s a pack of `base` + `per` for each gunner climbs out far off in no-man's-land (`z` band, out
 * in front of the guns), on top of the wave. It eases off by how many of the dead are already down in the trenches
 * (owner: that's what says the line's in trouble): none once there are `full` of them (by how many players are alive).
 */
const MG_PRESSURE = { every: 7, base: 3, per: 5, z: [-8, 10] as const, full: [10, 14, 17, 19, 20] as const } as const;
// (full: the dead in the trenches that stop the packs, by players alive: 1, 2, 3, 4, 5 or more. Owner, 2026-12-19.)
/**
 * Shells cut the waves down (owner, 2026-12-19: the first waves got thin): this share of the dead the shelling kills
 * mid-wave come back as loners later in it.
 */
const SHELL_REFUND = 0.8;
/**
 * A crowd at a barricade tears it faster (owner, 2026-12-19: one player could hold any horde off with E): each extra
 * zombie on it takes `crowd` (by how many are standing: solo, two, more) off the time between planks, down to `minGap`
 * s. One player puts a plank back every BREACH.repair s: solo, about 6 on it outpace them; two players, 4 (for one of
 * them). A Brute smashes it all and nobody can nail anything back for `bruteLock` s (solo, two, more).
 */
const TEAR = { crowd: [0.2, 0.35, 0.45] as const, minGap: 0.2, window: 2, bruteLock: [1.2, 2, 2.5] as const } as const;
/**
 * Every hit pays for the damage it does (owner, after the 5-player playtest: points on every hit, and a body-shot kill
 * should pay the same as a headshot kill). One point per this many HP taken off (overkill doesn't count), so a
 * Shambler is worth 15 + the kill however you drop it.
 */
const HP_PER_POINT = 3;
/** Headshot damage multiplier on zombies (the shooting code in MatchRoom uses it). */
export const ZOMBIE_HEADSHOT = 4;
/**
 * Per gun class, instead of ZOMBIE_HEADSHOT (owner, round 7: the Buzz-5 one-tapped heads, so the KV-47 felt like a
 * downgrade). SMG: 26 × 0.7 × 1.6 ≈ 29 a headshot, two for a small zombie; the KV-47 still one-taps (144).
 */
export const ZOMBIE_HEADSHOT_BY_CLASS: Record<string, number> = { smg: 1.6 };
/** Headshots on these kinds count at most this much, whatever the gun (owner, 2026-12-18: the Major, 2x). */
export const ZOMBIE_HEADSHOT_CAP: Record<string, number> = { major: 2 };
/** Share of headshot kills that blow the head off (owner, round 5: more often than 1 in 8; the rest just tumble). */
const HEAD_POP = 0.35;
/** A wave doesn't end while any zombie is this close (m) to a standing player. */
const DANGER_R = 12;
/** How close you need to be to pick someone up (m). */
const DOWNED_RANGE = 1.8;
const FIRST_BREAK = 10;
/**
 * The barrage that ends every wave (owner, 2026-12-16): the moment a wave is cleared everyone is warned, `warn` s later
 * it lands. Anyone still up top dies on the spot (scripted: no running from it), every zombie on the surface with them,
 * the airdrop goes, and every exit gate slams shut: there's no way up during the break. `shells` land for show over
 * `spread` s from that moment, all over no-man's-land.
 */
const BARRAGE = { warn: 8, shells: 26, spread: 1.6 } as const;
/** The barrage's aimed shells: one per bunch of zombies up top (a bunch spans BUNCH_R m), at most BUNCHES of them. */
const BUNCH_R = 3, BUNCHES = 28;
/** The hordes that climb out for the barrage to land on: how many, of how many each, and how far out (z, our side). */
const DECOYS = { hordes: 3, each: 8, z: [2, 8] } as const; // (the middle of no-man's-land: 15 m+ from the trench, too far to reach it in 8 s)
/**
 * The barrage's decoys (owner, 2026-12-19): they walk for the trenches, but at `speed` of their pace, so they never get
 * there before the shells land on them; and they pay `points` of the usual if someone shoots them first.
 */
const DECOY = { speed: 0.25, points: 0.2 } as const;
/**
 * A machine gun's nest can be torn apart (owner, 2026-12-19): the dead that reach a manned gun from in front hit its
 * nest, not the gunner, `hp` blows and it's gone (the gun with it: repaired for MG.repairCost). Ones that were at it
 * keep at it for up to `keep` s after the gunner's left, if they're within `near` m, as at a barricade.
 */
const NEST = { hp: 4, keep: 12, near: 5 } as const;
/**
 * Waiting on the generator with no way to it open yet (owner, 2026-12-16): a lone zombie now and then (every `every` s,
 * at most `max` about), so there are points to be had for opening the way.
 */
const TRICKLE = { every: 7, max: 3 } as const;
/** Recycle a zombie that hasn't gained 2 m on its route in this long (stuck, wandering a tunnel…) (s). */
const STUCK_AFTER = 25;
/** …or is this far from every player (m). */
const TOO_FAR = 55;
/** Kinds by wave: [kind, weight, from wave]. The Major comes with the second surge every 10th wave. */
const MIX: [string, number, number][] = [
  ['shambler', 10, 1], ['sprinter', 2, 3], ['crawler', 2, 4], ['lunger', 2, 4], ['gasser', 1.5, 6], ['brute', 1, 9], // (no Sappers on Mudline: owner, 2026-12-17, too much solo; a later map)
];
/** The big ones: a wave can't end while one is alive (owner). */
const BIG = new Set(['brute', 'major']);
const SCALE: Record<string, number> = { brute: 1.38, gasser: 1.08, major: 1.15 };
const SWIPE_DAMAGE: Record<string, number> = { brute: 60, major: 70 };
/** A Brute's charge landing on you (owner: sidestep it). */
const RAM_DAMAGE = 70;
/**
 * A Gasser's death cloud (ZOMBIES.md: "bursts into a green cloud when it dies: the cloud hurts and blurs your view for
 * 4 s"): `r` m round, lasts `time` s, `dps` to anyone in it, and each tick in it renews `blur` s of blurred view.
 */
export const GAS_CLOUD = { r: 3.2, time: 6, dps: 8, blur: 4, tick: 0.5 } as const;
/**
 * The Major (ZOMBIES.md: "He slams the ground and calls up Shamblers"): at most every `every` s, one of his slams
 * calls `n` Shamblers up out of the mud `rMin`–`rMax` m round him. Anyone else within `splash` m of him when a blow lands
 * takes `splashDmg` (the shockwave). He climbs out of the big crater east of the landing spot, at `from` (owner,
 * 2026-12-18: out of the mud, not the bunker's concrete roof).
 */
export const MAJOR = { every: 14, n: 5, rMin: 3, rMax: 6.5, splash: 4.5, splashDmg: 30, from: [13, -0.9, -11] } as const;

/**
 * The collapse in the bunker's roof, for the dead's paths. Covered: its cover is floor in their grid (zombieNavFor),
 * walked straight over (owner, 2026-12-19); only the rubble under it is off limits (`COLLAPSE_RUBBLE`). Open (the
 * finale): the cover's nodes and the rubble both (`COLLAPSE_NAV`). Just the hole, never the roof at its edge: the Major
 * stood on a blocked rim node with no way anywhere and stopped. (setBlocked pads 0.3 m in x/z, 0.5 m in y.)
 */
const COLLAPSE_NAV = [-3.7, -4.2, -0.7, 3.7, -0.5, 0.7] as const;
const COLLAPSE_RUBBLE = [-3.7, -4.2, -0.7, 3.7, -1.6, 0.7] as const;
/** A player standing above ground (not down in a trench, dugout or tunnel) is exposed (ZOMBIES.md). */
const EXPOSED_Y = -0.6;
// (Up top for the barrage and the end of a wave: upTopAt in the shared layout, by the ground under you.)
/** A zombie in the trenches that hasn't gained ground on its route for this long (s), or has no route, is stuck. */
const STUCK_FOR = 8;

interface Planned {
  /** Seconds into the wave. */
  at: number;
  kind: string;
  /** Surge id, or −1 for a loner. */
  group: number;
}

interface Surge {
  /** Spawn point (set when its first member comes out). */
  x: number;
  y: number;
  z: number;
  placed: boolean;
}

export class ZombieTest {
  readonly horde: Horde;
  /** Artillery on the surface during waves (owner, round 4). */
  private shells: Shelling;
  /** Guns thrown or lying about (owner, after the playtest). */
  private guns: GunDrops;
  /** Players who've had their free crate refill (once a game, owner round 7; then it's paid). */
  private crateUsed = new Set<number>();
  /** Which of the layout's crate spots has the crate this game (picked at random each new game). */
  private crateSpot = 0;
  /** Gasser clouds hanging in the air: where, time left, time to the next damage tick. */
  private gas: { x: number; y: number; z: number; t: number; tick: number }[] = [];
  /** Seconds until the Major can call up the dead again. */
  private majorCallT = 0;
  /** This wave's airdrop: when it launches (s into the wave), and the one in progress (plane, falling, on the ground). */
  private airAt = -1;
  private air: { stage: 'plane' | 'fall' | 'ground'; t: number; x: number; y: number; z: number; heli?: boolean; fall?: number } | null = null;
  /** The helicopter's ammo drop (FINALE.heliDrop): s into the Major's second phase, and whether it's gone out yet. */
  private heliDropT = 0;
  private heliDropped = false;
  /** Exit gates (owner, 2026-12-15): their gate indices, bought (wire cut, gate set) and open, per exit. */
  private exitIdx: number[] = [];
  private exitBought = new Uint8Array(0);
  private exitOpen = new Uint8Array(0);
  /** Holding E on something that needs a hold (buys, gates): what, for how long, and done until E is let go. */
  private holds = new Map<number, { key: string; t: number; latch: boolean }>();
  /** The generator (owner, 2026-12-16): dead, ready (after wave GENERATOR.fromWave), or running (the bunker's open). */
  private power = POWER_DEAD;
  private boardT = 0;
  private boardKey = '';
  /** The Crossing (owner, 2026-12-16): 0 not yet, 1 the gas is rolling in, 2 the south is sealed (we're north). */
  private cross = 0;
  /** After the Crossing, the bunker's north door shut behind the squad once they're all out of it (owner, 2026-12-18). */
  private northShut = false;
  /** The finale: the bunker shut for good (north door and the collapse) once everyone's up top. */
  private bunkerShut = false;
  /** Who's been told the gas is getting into the bunker (once each). */
  private gasT = 0;
  private fogSendT = 0;
  private fogHurtT = 0;
  /** Gassers walk out of the gas wall (after the Crossing, until the finale clears the gas). */
  private get gasWall(): boolean {
    return this.cross === 2 && this.fin < FIN_QUIET;
  }
  /** The fight has moved north (respawns, airdrops, the barrage's shells). */
  get crossed(): boolean {
    return this.cross === 2;
  }
  /**
   * Where the dead come back in the Major's fight (MatchRoom.respawn): up top round the landing spot (the bunker's
   * boarded up and the exits shut, so not the side room by its north door). Null: the usual.
   */
  get finaleSpawns(): { p: [number, number, number]; yaw: number }[] | null {
    if (this.fin < FIN_BOSS || this.fin >= FIN_WON) return null;
    const [lx, lz] = FINALE.land;
    return [[-2.5, -1.5], [2.5, -1.5], [-2.5, 1.5], [2.5, 1.5]].map(([dx, dz]) => ({ p: [lx + dx!, groundHeight(lx + dx!, lz + dz!) + 0.1, lz + dz!] as [number, number, number], yaw: 180 }));
  }
  /** The end-of-wave barrage: seconds until it lands (−1: none coming), and its shells still to launch. */
  private barrageT = -1;
  private barrageShells = 0;
  /**
   * The north's machine guns (owner, 2026-12-16; MG_POSTS): repaired yet, who's on it (player id, 0 nobody), its heat.
   * 'zmg' tells everyone (sendMgs).
   */
  private mgs: (MgHeat & { ok: boolean; gunner: number; yaw: number; pitch: number; nest: number })[] = MG_POSTS.map(() => ({ ok: false, gunner: 0, heat: 0, over: false, cd: 0, idle: 9, yaw: 0, pitch: 0, nest: NEST.hp }));
  /** The dead at a gun's nest (NEST): zombie slot → which gun, and when it last hit it. */
  private nestAt = new Map<number, { k: number; t: number }>();
  /** The decoys' slots (DECOY: fewer points). */
  private decoys = new Set<number>();
  private mgKey = '';
  private mgSendT = 0;
  /** Exit gates the barrage shut that someone was standing in: shut as soon as they step out. */
  private toShut = new Set<number>();
  /**
   * The dead come back in the peace (owner, 2026-12-19): PEACE_RESPAWN s after the barrage is over and the exit gates
   * are shut, so they have the break to buy a gun, get their Twins, start a generator (after waves V and X they used to
   * come back with the next wave, or not until the Major). Counting down: ≥ 0.
   */
  private peaceRespawnT = -1;
  /** Players told they're out in the open (artillery warning). */
  private exposedNow = new Set<number>();
  private seeds: Int32Array;
  private deadT: Float32Array;
  private seedSeq = 1;
  wave = 0;
  private phase: 'break' | 'wave' = 'break';
  private breakT = FIRST_BREAK;
  private waveT = 0;
  private plan: Planned[] = [];
  private surges: Surge[] = [];
  private lastBearing = Math.random() * Math.PI * 2;
  private exposedT = 0;
  /** The wave ends when this few small fry are left (and no big ones); they roll into the next wave. */
  private leftover = 0;
  /** The wave the Crossing happens in (the one after the generator), or 0: a lighter one (owner, 2026-12-17). */
  private crossWave = 0;
  /** No new dead until waveT reaches this (the lull after the south door seals). */
  private lullUntil = 0;
  private ready = new Set<number>();
  /** The finale (FINALE): its stage, seconds into it (the quiet: seconds left), the Major's slot, the horde spawned. */
  private fin = FIN_NONE;
  private finT = 0;
  private finMajor = -1;
  /**
   * The finale Major's entrance and phases: 0 the crater stirring, 1 climbing out, 2 screaming, 3 on his way, 4 changing
   * to the machete (MAJOR_P2), 5 the second phase.
   */
  private majorIn = 0;
  /** His health when he came up (the second phase starts at MAJOR_P2.at of it). */
  private finMajorMax = 1;
  /** The finale Major's damage budget (FINALE.bossCap) and when it was last topped up (finT). */
  private bossBudget = 0;
  private bossBudgetT = 0;
  /** Second phase: blows so far (odd: a wide slash, even: the combo), the combo's cuts still to come, the lunge. */
  private majorBlows = 0;
  /** His threat table (MAJOR_AGGRO): per player, who he's after, how long, and when he looks again. */
  private threat = new Map<number, number>();
  private aggroId = -1;
  private aggroOn = 0;
  private aggroT = 0;
  private comboQ: { t: number; k: number }[] = [];
  private lungeCd = 0;
  private lungeTell = -1;
  private lungeTo = { x: 0, z: 0 };
  private lunging = false;
  /** Which lunge he's on (MAJOR_P2.lunges). */
  private lungeKind: 'leap' | 'dash' | 'vault' = 'leap';
  /** The stand-alone spin's cooldown (MAJOR_P2.spin.every). */
  private spinCd = 0;
  private finSpawned = 0;
  /** When the helicopter got here (finT), and whether the churn has started (FIN_CHURN). */
  private heliSince = 0;
  private finChurn = false;
  /** The Major's next ripple slam may come once this is ≤ 0 (MAJOR_RIPPLE.every). */
  private rippleCd = 0;
  /** Ripples going out through the ground: where, how long since the club landed (negative: still winding up), who it hit. */
  private ripples: { x: number; y: number; z: number; t: number; hit: Set<number>; i: number; range: number; dmg: number }[] = [];
  private finSpawnT = 0;
  /** The surface the finale's horde climbs out of: no-man's-land, both halves (the gas is gone). */
  private finSurface: Int32Array;
  /** The helicopter (server truth; 'zheli' 10 times a second). */
  private heli: { stage: 'in' | 'circle' | 'land' | 'landed'; x: number; y: number; z: number; yaw: number; a: number; burst: number; shot: number; sendT: number; tx: number; ty: number; tz: number; aim: number; aimErr: number; mark: number; far: { x: number; z: number } | null; farT: number } | null = null;
  /** Stims each player carries, who's taken theirs from the medical supplies, and how long they've held E to use one. */
  private stims = new Map<number, number>();
  private medTaken = new Set<number>();
  private stimHold = new Map<number, number>();
  /** Seconds played this game (the EXTRACTED screen). */
  private gameT = 0;
  /** The slot the last spawnAt filled. */
  private lastSpawn = -1;
  private bestDist: Float32Array;
  private sinceProgress: Float32Array;
  private checkT = 0;
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
  private tgt: { id: number; x: number; y: number; z: number }[] = [];
  /** The targets out in the open this tick (up top and not on a machine gun). */
  private inOpen: { id: number; x: number; y: number; z: number }[] = [];
  /** Is player `id` on one of the machine guns? */
  private onGun(id: number): boolean {
    return this.mgs.some((m) => m.gunner === id);
  }
  kills = 0;
  /** Points per player id (personal; ZOMBIES.md). */
  private points = new Map<number, number>();
  /** Hit points not paid out yet (fractions; paid once a tick so a shotgun blast is one message). */
  private hitPts = new Map<number, number>();
  /** Last 'zhud' sent (only re-sent when it changes). */
  private hudKey = '';
  /** Players who have had their points + the HUD state (re-sent on their first standing tick: the join-time send can
   *  arrive before the client is listening). */
  private welcomed = new Set<number>();

  readonly layout: ZombiesLayout = MUDLINE_ZOMBIES;

  constructor(private world: RAPIER.World, map: MapDef, private host: ZombieHost) {
    const nav = zombieNavFor(map); // with the fire steps and the breach drops (owner, round 4)
    this.horde = new Horde(nav, 256, (ax, ay, az, bx, by, bz) => this.los(ax, ay, az, bx, by, bz));
    this.horde.defineBreaches(this.layout.breaches, BREACH.planks);
    this.exitIdx = exitGates(this.layout);
    this.exitBought = new Uint8Array(this.exitIdx.length);
    this.exitOpen = new Uint8Array(this.exitIdx.length);
    this.shells = new Shelling(nav, world, MUDLINE_LIP_WIRE, {
      broadcast: (type, msg) => this.host.broadcast(type, msg),
      hurt: (id, amount, x, z) => this.host.hurt(id, amount, x, z),
      blastZombies: (x, y, z, r, dmg) => this.refundShelled(this.blast(x, y, z, r, dmg, 0)),
      surfaceZombie: () => this.randomSurfaceZombie(),
    });
    this.guns = new GunDrops(world, (type, msg) => this.host.broadcast(type, msg), (id, item) => this.host.givePrimary(id, item));
    this.seeds = new Int32Array(this.horde.cap);
    this.deadT = new Float32Array(this.horde.cap);
    this.bestDist = new Float32Array(this.horde.cap);
    this.sinceProgress = new Float32Array(this.horde.cap);
    this.surface = surfaceNodes(world, nav);
    this.isSurface = new Uint8Array(nav.count);
    for (let i = 0; i < this.surface.length; i++) this.isSurface[this.surface[i]!] = 1;
    // After the Crossing (owner, 2026-12-17): the dead come only from the south, out of no-man's-land in front of the
    // north wire or out of the gas; Gassers only out of the gas.
    const southOf = (lo: number, hi: number) => Int32Array.from([...this.surface].filter((k) => nav.pz[k]! >= lo && nav.pz[k]! <= hi));
    this.northSurface = southOf(NORTH_SPAWN.z[0], NORTH_SPAWN.z[1]);
    this.gasSurface = southOf(NORTH_SPAWN.gas[0], NORTH_SPAWN.gas[1]);
    this.finSurface = southOf(-22, 22);
    // Where the dead may ever appear: under the open sky only (owner, 2026-12-15: never underground).
    this.openSky = openSkyNodes(world, nav);
    this.horde.emergeOk = this.openSky;
    this.initGates();
    this.buyCentres = this.layout.wallBuys.map((w) => wallGunCentre(w, map.blocks));
  }

  /** Walkable nodes zombies may climb out of (owner: the surface only — never in trenches, dugouts or tunnels). */
  private surface: Int32Array;
  private isSurface: Uint8Array;
  private openSky: Uint8Array;
  /** The surface the dead climb out of once the south is sealed (NORTH_SPAWN): no-man's-land and the gas's edge. */
  private northSurface: Int32Array;
  /** …and just inside the gas wall (Gassers). */
  private gasSurface: Int32Array;
  private randomSurfaceNode(): number {
    const s = this.fin >= FIN_QUIET ? this.finSurface : this.cross === 2 ? this.northSurface : this.surface;
    return s.length ? s[Math.floor(Math.random() * s.length)]! : -1;
  }
  /** A Gasser walking out of the gas wall (after the Crossing), near `x` along it. */
  private spawnFromGas(x: number): boolean {
    const nav = this.horde.nav, g = this.gasSurface;
    let best = -1, bestD = Infinity;
    for (let t = 0; t < 24 && g.length; t++) {
      const k = g[Math.floor(Math.random() * g.length)]!;
      const d = Math.abs(nav.px[k]! - x) + Math.random() * 6;
      if (d < bestD) { bestD = d; best = k; }
    }
    return best >= 0 && this.spawnAt('gasser', nav.px[best]!, nav.py[best]!, nav.pz[best]!);
  }

  private los(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz) || 1;
    const r = this.ray;
    r.origin.x = ax; r.origin.y = ay; r.origin.z = az;
    r.dir.x = dx / l; r.dir.y = dy / l; r.dir.z = dz / l;
    return !this.world.castRay(r, l, true, undefined, PLAYER_MOVE_FILTER);
  }

  /** Each player's game, for the results tablet: kills, headshot kills, times downed, deaths, teammates picked up. */
  private stats = new Map<number, { kills: number; heads: number; downs: number; deaths: number; revives: number }>();
  private stat(id: number) {
    let s = this.stats.get(id);
    if (!s) this.stats.set(id, (s = { kills: 0, heads: 0, downs: 0, deaths: 0, revives: 0 }));
    return s;
  }
  /** Bled out (counted for the results). */
  private bleed(id: number) {
    this.stat(id).deaths++;
    this.host.bleedOut(id);
  }
  /** The game's over: everyone's stats to MatchRoom (the results tablet). It waits for the next game from here on. */
  private finish(extracted: boolean) {
    const rows: ZResults['rows'] = [];
    for (const p of this.host.humans()) {
      const s = this.stat(p.id);
      rows.push([p.id, this.pointsOf(p.id), s.kills, s.heads, s.downs, s.deaths, s.revives]);
    }
    this.over = Infinity;
    this.host.endGame({ extracted, wave: this.wave, secs: Math.round(this.gameT), kills: this.kills, rows, checkpoint: this.checkpoint ? CHECKPOINTS[this.checkpoint.id] : undefined, retries: this.retries });
  }
  private extractedWon = false;
  /** The last checkpoint reached this game, and how many times it's been resumed from (owner: no limit). */
  private checkpoint: Checkpoint | null = null;
  private retries = 0;

  /** New game: clear the horde, back to the first break. `keepCheckpoint`: a resume (restoreCheckpoint) is using it. */
  reset(keepCheckpoint = false) {
    if (!keepCheckpoint) {
      this.checkpoint = null;
      this.retries = 0;
    }
    this.saveCheckpointSoon = null;
    this.stats.clear();
    this.extractedWon = false;
    this.shells.reset();
    for (let i = 0; i < this.horde.cap; i++) this.horde.remove(i);
    this.wave = 0;
    this.horde.wave = 1;
    this.leftover = 0;
    this.plan = [];
    this.phase = 'break';
    this.breakT = FIRST_BREAK;
    this.ready.clear();
    this.kills = 0;
    this.points.clear();
    this.hitPts.clear();
    this.welcomed.clear();
    this.over = -1;
    for (const p of this.host.humans()) {
      p.zSelfRevived = false;
      p.zDowned = false;
    }
    for (let i = 0; i < this.layout.gates.length; i++) this.closeGate(i);
    for (let b = 0; b < this.layout.breaches.length; b++) this.horde.setPlanks(b, BREACH.planks);
    this.exitBought.fill(0);
    this.exitOpen.fill(0);
    this.power = POWER_DEAD;
    this.barrageT = -1;
    this.barrageShells = 0;
    this.barrageHits.length = 0;
    this.barrageAfter = -1;
    this.horde.lockBreaches(false);
    this.toShut.clear();
    this.peaceRespawnT = -1;
    this.cross = 0;
    this.gasT = 0;
    this.crossWave = 0;
    this.lullUntil = 0;
    this.stims.clear();
    this.medTaken.clear();
    this.stimHold.clear();
    for (const p of this.host.humans()) this.sendStims(p.id);
    this.fin = FIN_NONE;
    this.finT = 0;
    this.finMajor = -1;
    this.fodder?.clear();
    this.majorIn = 0;
    this.majorBlows = 0;
    this.threat.clear();
    this.aggroId = -1;
    this.aggroOn = 0;
    this.aggroT = 0;
    this.comboQ.length = 0;
    this.lungeTell = -1;
    this.lunging = false;
    this.northShut = false;
    this.bunkerShut = false;
    this.finChurn = false;
    this.ripples.length = 0;
    this.finSpawned = 0;
    this.gameT = 0;
    if (this.heli) this.host.broadcast('zheli', [2]);
    this.heli = null;
    this.heliDropT = 0;
    this.heliDropped = false;
    this.host.broadcast('zfin', this.finMsg());
    this.host.broadcast('zfog', [0]);
    this.host.broadcast('zbar', [0]);
    for (let e = 0; e < this.exitIdx.length; e++) this.applyExit(e);
    this.holds.clear();
    for (const id of this.exposedNow) this.host.sendTo(id, 'zexp', [0]);
    this.exposedNow.clear();
    this.repairs.clear();
    this.tearers.clear();
    this.repairLock.fill(0);
    this.tearCd.fill(0);
    this.tearBank.fill(0);
    this.mgPressT = 0;
    this.guns.clear();
    this.crateUsed.clear();
    this.crateSpot = this.pickCrate(false);
    for (const m of this.mgs) Object.assign(m, { ok: false, gunner: 0, heat: 0, over: false, cd: 0, idle: 9, nest: NEST.hp });
    this.nestAt.clear();
    this.decoys.clear();
    this.mgKey = '';
    this.gas.length = 0;
    this.majorCallT = 0;
    this.airAt = -1;
    if (this.air) this.host.broadcast('zair', [2]);
    this.air = null;
    this.host.broadcast('zcrate', [1, this.crateSpot]);
    this.host.broadcast('zstate', this.stateMsg());
    this.host.broadcast('zdl', []); // nobody's down any more
    this.hudKey = '';
  }

  pointsOf(id: number): number {
    return this.points.get(id) ?? START_POINTS;
  }

  // ---- checkpoints (owner, 2026-12-19) --------------------------------------------------------------------------------

  private saveCheckpointSoon: CheckpointId | null = null;

  /** Reached a checkpoint: everything it brings back, as it is now. */
  private saveCheckpoint(id: CheckpointId) {
    this.checkpoint = {
      id,
      wave: this.wave,
      kills: this.kills,
      gameT: this.gameT,
      power: this.power,
      cross: this.cross,
      crossWave: this.crossWave,
      northShut: this.northShut,
      fin: this.fin,
      gates: [...this.gateOpen],
      planks: [...this.horde.planks],
      exitBought: [...this.exitBought],
      exitOpen: [...this.exitOpen],
      crateSpot: this.crateSpot,
      crateUsed: [...this.crateUsed],
      mgOk: this.mgs.map((m) => m.ok),
      medTaken: [...this.medTaken],
      players: this.host.humans().map((p) => ({
        id: p.id,
        name: p.name,
        points: this.pointsOf(p.id),
        stims: this.stims.get(p.id) ?? 0,
        selfRevived: p.zSelfRevived,
        stats: { ...this.stat(p.id) },
        kit: p.alive ? this.host.kitOf(p.id) : null, // (the dead come back with the start kit, as they would have)
      })),
    };
    console.log(`[zombies] checkpoint: ${CHECKPOINTS[id]} (wave ${this.wave})`);
  }

  /** The host can resume: the line fell after a checkpoint. */
  get canResume(): boolean {
    return !!this.checkpoint;
  }

  /**
   * Back to the checkpoint (MatchRoom.resume): a clean field (reset), then the game as it was. MatchRoom then respawns
   * everyone and calls restoreKits.
   */
  restoreCheckpoint(retry: boolean): boolean {
    const c = this.checkpoint;
    if (!c) return false;
    if (retry) this.retries++;
    this.reset(true);
    this.wave = c.wave;
    this.horde.wave = Math.max(1, c.wave);
    this.kills = c.kills;
    this.gameT = c.gameT;
    this.power = c.power;
    this.cross = c.cross;
    this.crossWave = c.crossWave;
    this.northShut = c.northShut;
    this.fin = c.fin;
    c.gates.forEach((open, i) => { if (open && !this.exitIdx.includes(i)) this.openGate(i); });
    c.planks.forEach((n, b) => this.horde.setPlanks(b, n));
    c.exitBought.forEach((v, e) => (this.exitBought[e] = v));
    c.exitOpen.forEach((v, e) => (this.exitOpen[e] = v));
    for (let e = 0; e < this.exitIdx.length; e++) this.applyExit(e);
    this.crateSpot = c.crateSpot;
    for (const id of c.crateUsed) this.crateUsed.add(id);
    c.mgOk.forEach((ok, k) => { if (this.mgs[k]) { this.mgs[k]!.ok = ok; this.mgs[k]!.nest = NEST.hp; } });
    for (const id of c.medTaken) this.medTaken.add(id);
    // The break: before wave VI (its clock and the vote), or waiting on the second generator.
    this.phase = 'break';
    this.breakT = BREAK; // (waiting on its generator)
    // The players, by id (or name, if they rejoined); anyone new gets the squad's lowest points (owner).
    const low = c.players.length ? Math.min(...c.players.map((q) => q.points)) : START_POINTS;
    for (const p of this.host.humans()) {
      const q = c.players.find((x) => x.id === p.id) ?? c.players.find((x) => x.name === p.name);
      this.points.set(p.id, q ? q.points : low);
      if (q) {
        this.stats.set(p.id, { ...q.stats });
        if (q.stims) this.stims.set(p.id, q.stims);
        p.zSelfRevived = q.selfRevived;
      }
      this.host.sendTo(p.id, 'zpts', [this.pointsOf(p.id), 0]);
      this.sendStims(p.id);
    }
    this.host.broadcast('zfin', this.finMsg());
    this.host.broadcast('zfog', this.fogMsg());
    this.host.broadcast('zcrate', [1, this.crateSpot]);
    for (const p of this.host.humans()) this.host.sendTo(p.id, 'zcrate', [this.crateUsed.has(p.id) ? 0 : 1, this.crateSpot]);
    this.host.broadcast('zstate', this.stateMsg());
    this.mgKey = '';
    this.hudKey = '';
    console.log(`[zombies] resumed from ${CHECKPOINTS[c.id]} (retry ${this.retries})`);
    return true;
  }

  /** After the respawns: everyone's guns, ammo and grenades as the checkpoint had them. */
  restoreKits() {
    const c = this.checkpoint;
    if (!c) return;
    for (const p of this.host.humans()) {
      const q = c.players.find((x) => x.id === p.id) ?? c.players.find((x) => x.name === p.name);
      if (q?.kit) this.host.setKit(p.id, q.kit);
    }
  }

  /** The host, after the line fell: back to the checkpoint. */
  resumeFromCheckpoint(): boolean {
    if (!this.checkpoint || this.over !== Infinity) return false;
    this.host.resume();
    return true;
  }

  /**
   * /checkpoint (cheats): set the game up as if the squad had just reached it, with what everyone has now, save it,
   * and resume from it (the same way as after the line falls, so it gets tried every time).
   */
  cheatCheckpoint(id: CheckpointId): boolean {
    if (this.over >= 0) return false;
    for (let i = 0; i < this.horde.cap; i++) this.horde.remove(i);
    this.plan = [];
    this.power = POWER_ON;
    this.cross = 2;
    this.crossWave = 6;
    const gi = (gid: string) => this.layout.gates.findIndex((g) => g.id === gid);
    const south = gi('bunker');
    if (south >= 0) this.closeGate(south);
    const nd = gi('bunker-north');
    if (id === 'south') {
      // Wave V over: the generator to start, the way to it open (the middle trenches, the tunnel), no gas yet.
      this.wave = 5;
      this.power = POWER_READY;
      this.cross = 0;
      this.crossWave = 0;
      this.fin = FIN_NONE;
      this.northShut = false;
      if (nd >= 0) this.closeGate(nd);
      this.layout.gates.forEach((g, i) => { if ((g.kind === 'gate' && !g.id.includes('north')) || g.id === 'tunnel') this.openGate(i); });
    } else {
      this.wave = FINALE.wave;
      this.fin = FIN_GEN;
      this.northShut = true;
      if (nd >= 0) this.closeGate(nd);
      // (A squad at the finale has opened the north's trenches.)
      this.layout.gates.forEach((g, i) => { if (g.kind === 'gate' && g.id.endsWith('-north')) this.openGate(i); });
    }
    this.crateSpot = this.pickCrate(id === 'north');
    this.crateUsed.clear();
    this.saveCheckpoint(id);
    this.host.resume();
    return true;
  }

  /** Give (or take, if negative) points; tells that player (the HUD shows the change). */
  award(id: number, n: number) {
    if (n > 0 && this.host.humans().length === 1) n = Math.round(n * ZOMBIES_SOLO.points); // solo bonus (owner)
    const v = this.pointsOf(id) + n;
    this.points.set(id, v);
    this.host.sendTo(id, 'zpts', [v, n]);
  }

  /** A player joined: their points and the wave state. */
  welcome(id: number) {
    this.host.sendTo(id, 'zpts', [this.pointsOf(id), 0]);
    this.host.sendTo(id, 'zhud', this.hudMsg());
    this.host.sendTo(id, 'zstate', this.stateMsg());
    this.host.sendTo(id, 'zcrate', [this.crateUsed.has(id) ? 0 : 1, this.crateSpot]);
    this.guns.welcome((msg) => this.host.sendTo(id, 'zgun', msg));
    if (this.air && this.air.stage !== 'plane') this.host.sendTo(id, 'zair', [this.air.heli ? 6 : 4, round(this.air.x), round(this.air.y), round(this.air.z)]);
    this.host.sendTo(id, 'zfog', this.fogMsg());
    this.host.sendTo(id, 'zfin', this.finMsg());
    this.sendStims(id);
    this.mgKey = '';
    this.mgSendT = 0;
  }

  // ---- airdrops ------------------------------------------------------------------------------------------------------

  /** A plane comes over: the crate's spot is picked now (on the surface near someone), the plane's line runs over it. */
  private launchAirdrop() {
    if (!this.tgt.length || this.air) return;
    const pt = this.dropSpot();
    if (!pt) return;
    this.air = { stage: 'plane', t: 0, ...pt };
    // 'zair' [0, x, y, z, bearing]: the plane (heard and seen); it's over the spot halfway through its pass.
    this.host.broadcast('zair', [0, round(pt.x), round(pt.y), round(pt.z), round(Math.random() * Math.PI * 2)]);
  }

  private tickAirdrop(dt: number) {
    const a = this.air;
    if (!a) return;
    a.t += dt;
    if (a.stage === 'plane' && a.t >= AIRDROP.plane / 2) {
      a.stage = 'fall';
      a.t = 0;
      this.host.broadcast('zair', [1, round(a.x), round(a.y), round(a.z)]); // the crate leaves the plane
    } else if (a.stage === 'fall' && a.t >= (a.fall ?? AIRDROP.fall)) {
      a.stage = 'ground';
      a.t = 0;
    }
  }

  /**
   * Where a crate lands (owner, 2026-12-15): in no-man's-land AIRDROP.beyond m out from the south front line, within
   * AIRDROP.nearExit m (sideways) of one of its exits (open ones first), on firm ground (not the deep-mud flanks).
   */
  private dropSpot(): { x: number; y: number; z: number } | null {
    const nav = this.horde.nav;
    const north = this.cross === 2;
    const front = this.exitIdx.map((gi, e) => ({ g: this.layout.gates[gi]!, e })).filter(({ g }) => (north ? /^exit-\d-north$/ : /^exit-\d$/).test(g.id) && g.kind === 'exit');
    const open = front.filter(({ e }) => this.exitBought[e] && this.exitOpen[e]);
    const pool = open.length ? open : front;
    for (let tries = 0; tries < 80 && pool.length; tries++) {
      const { g } = pool[Math.floor(Math.random() * pool.length)]!;
      const cx = (g.box[0] + g.box[3]) / 2;
      const s = north ? -1 : 1; // which way is the trench (south +z, north −z)
      const lip = (s > 0 ? Math.min(g.box[2], g.box[5]) : Math.max(g.box[2], g.box[5])) - s * 0.5; // the stairs come up just past the box
      const x = cx + (Math.random() * 2 - 1) * AIRDROP.nearExit;
      const z = lip - s * (AIRDROP.beyond[0] + Math.random() * (AIRDROP.beyond[1] - AIRDROP.beyond[0]));
      if (Math.abs(x) > DEEP_MUD.x - 1) continue;
      if (z * s < 2) continue; // our half of no-man's-land
      const k = nav.nodeAt(x, z, 0, 1, 1);
      if (k < 0 || !this.isSurface[k]) continue;
      return { x: nav.px[k]!, y: nav.py[k]!, z: nav.pz[k]! };
    }
    return null;
  }

  /** Someone pressing E at the crate: theirs. */
  private takeAirdrop(p: ZPlayer): boolean {
    const a = this.air, f = p.body.feet;
    if (!a || a.stage !== 'ground' || Math.hypot(a.x - f.x, a.z - f.z) > AIRDROP.reach || Math.abs(a.y - f.y) > 1.5) return false;
    this.air = null;
    this.host.broadcast('zair', [2]);
    if (a.heli) {
      // The helicopter's crate: ammo, and that's all (owner, 2026-12-19).
      for (const o of this.host.humans()) if (o.alive) this.host.resupply(o.id, false);
      this.host.notice(`${p.name} grabbed the ammo. Full ammo for everyone`);
      return true;
    }
    // Max Ammo for the whole squad (owner, 2026-12-15).
    for (const o of this.host.humans()) if (o.alive) this.host.resupply(o.id);
    this.host.notice(`${p.name} grabbed the supplies. Full ammo for everyone`);
    // …and a stim for whoever went up for it (owner, 2026-12-17: a second chance on the way back).
    if (this.giveStim(p.id)) this.host.sendTo(p.id, 'notice', 'There was a stim in the crate. It\'s yours');
    return true;
  }

  /**
   * 'zhud' [wave, phase (0 break, 1 wave), break seconds left, ready, standing, objective (1: start the generator, 2: the
   * barrage is on, 3: start the second generator, 4: crank the telephone, 5: the quiet (seconds left in slot 2), 6: kill
   * the Major, 7: get to the helicopter, 8: extracted), then in a break the ids of who's voted ready (the Tab board)].
   */
  private hudMsg(): number[] {
    const standing = this.tgt.length;
    const vote = this.readyVote();
    const ready = vote.yes;
    if (this.fin >= FIN_QUIET) {
      // The quiet: how many of them are up top (slot 3). The Major's fight: seconds until air support (0: it's here).
      const up = this.tgt.filter((t) => upTopAt(t.x, t.y, t.z)).length;
      const air = this.fin === FIN_BOSS && !this.heli ? Math.max(1, Math.ceil(FINALE.heliAfter - this.finT)) : 0;
      // (The extraction: how many are in the boarding ring, slot 3.)
      const aboard = this.tgt.filter((t) => Math.hypot(t.x - FINALE.land[0], t.z - FINALE.land[1]) <= FINALE.board && t.y > -1.2).length;
      return [this.wave, this.fin >= FIN_BOSS ? 1 : 0, air, this.fin === FIN_QUIET ? up : this.fin === FIN_EXTRACT ? aboard : ready, standing, this.fin - FIN_QUIET + 5];
    }
    // (9: the Crossing, through the bunker before the gas; the break's clock starts on the other side.)
    const obj = this.cross === 1 && this.phase === 'break' ? 9 : this.barrageT >= 0 && this.phase === 'break' ? 2 : this.fin === FIN_GEN && this.phase === 'break' ? 3 : this.fin === FIN_PHONE && this.phase === 'break' ? 4 : this.waitingOnGenerator() ? 1 : 0;
    return [this.wave, this.phase === 'wave' ? 1 : 0, this.phase === 'break' ? Math.max(0, Math.ceil(this.breakT)) : 0, ready, vote.all, obj, ...(this.phase === 'break' ? vote.ids : [])];
  }

  private trickleT = 0;
  /** Is there a way open to the generator (the tunnel barricade, or a sap's sandbags to the cross tunnel)? */
  private wayToGenerator(): boolean {
    return this.layout.gates.some((g, i) => this.gateOpen[i] && (g.id === 'tunnel' || g.id === 'sap-west' || g.id === 'sap-east'));
  }

  /** The break waits for the generator (owner, 2026-12-16): once it's ready, starting it is what starts the next wave. */
  private waitingOnGenerator(): boolean {
    return this.phase === 'break' && (this.power === POWER_READY || this.fin === FIN_GEN || this.fin === FIN_PHONE);
  }

  /**
   * The ready vote (owner, 2026-12-19): everyone in the squad counts, alive or dead; only the living can vote. The dead
   * are back 3 s into the peace (peaceRespawnT) and vote then, so it can't pass while anyone's still waiting to come back.
   */
  private readyVote(): { yes: number; all: number; ids: number[] } {
    const ps = this.host.humans();
    const ids = ps.filter((p) => p.alive && this.ready.has(p.id)).map((p) => p.id);
    return { yes: ids.length, all: ps.length, ids };
  }

  /** A player pressed F during the break: toggle ready (the living only). Everyone ready → the next wave in 3 s (tickBreak). */
  setReady(id: number) {
    if (this.phase !== 'break' || this.waitingOnGenerator()) return;
    if (!this.host.humans().some((p) => p.id === id && p.alive)) return;
    if (this.ready.has(id)) this.ready.delete(id);
    else this.ready.add(id);
  }

  /** Alive cap (owner, after Z1: doubled from 75–100): 150 solo, +25 per extra player, at most 200. */
  private cap(): number {
    return Math.min(200, 150 + 25 * Math.max(0, this.tgt.length - 1));
  }

  tick(dt: number) {
    const h = this.horde;
    // Pay out hit points (whole points; the rest waits for the next hit).
    for (const [id, v] of this.hitPts) {
      const n = Math.floor(v);
      if (n > 0) { this.award(id, n); this.hitPts.set(id, v - n); }
    }
    // A checkpoint reached last tick (sealSouth, the barrage): saved now, with the tick's changes done.
    if (this.saveCheckpointSoon && this.over < 0) {
      this.saveCheckpoint(this.saveCheckpointSoon);
      this.saveCheckpointSoon = null;
    }
    // Targets: standing players.
    this.tgt = this.fin === FIN_WON ? [] : this.host.targets(); // (aboard: the dead lose interest)
    // (Gunners are behind sandbags, not out in the open: no warning, no shells walked onto them, owner 2026-12-18.)
    this.inOpen.length = 0;
    for (const t of this.tgt) if (t.y > EXPOSED_Y && !this.onGun(t.id)) this.inOpen.push(t);
    h.targets.length = 0;
    for (const t of this.tgt) {
      // Up at a gun's nest but not on the gun (owner, 2026-12-19): nothing to draw the dead to its lip; for them they're
      // down on the trench floor behind it (manned, the gun is what they come for: NEST).
      const k = MG_POSTS.findIndex((_, j) => atMg(j, { x: t.x, y: t.y, z: t.z }) && t.y > -1.3);
      if (k >= 0 && this.mgs[k]!.gunner !== t.id) {
        const o = MG_POSTS[k]!.off;
        h.targets.push({ x: o[0], y: o[1], z: o[2], alive: true });
      } else h.targets.push({ x: t.x, y: t.y, z: t.z, alive: true });
    }
    this.nestTargetsFor(h);
    for (const t of this.tgt) if (!this.welcomed.has(t.id)) { this.welcomed.add(t.id); this.welcome(t.id); }

    if (this.over >= 0) {
      // The end screen's moment (the helicopter flying off, or the squad down), then the results tablet.
      this.over -= dt;
      if (this.extractedWon) this.tickSendOff(dt);
      if (this.over < 0) this.finish(this.extractedWon);
    } else if (this.fin >= FIN_QUIET) this.tickFinale(dt);
    else if (this.phase === 'break') this.tickBreak(dt);
    else this.tickWave(dt);
    if (this.over < 0) this.gameT += dt;
    this.tickPlayers(dt);
    this.guns.tick(dt, this.catchers());
    this.shells.tick(dt, this.tgt.filter((t) => !this.onGun(t.id)), EXPOSED_Y, this.phase === 'wave' && this.over < 0 && this.fin < FIN_QUIET); // (the telephone stops the shelling)
    const hud = this.hudMsg();
    const key = hud.join(',');
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.host.broadcast('zhud', hud);
    }

    h.step(dt);
    for (let e = 0; e < h.evCount; e++) {
      const i = h.evId[e]!, type = h.evType[e];
      // (The Major's second phase: every third blow is his spin, zev 22, so clients play it from the wind-up.)
      if (type === ZEvent.Swipe) this.host.broadcast('zev', [i === this.finMajor && this.majorIn === 5 && (this.majorBlows + 1) % 2 === 0 ? 22 : 1, i]);
      else if (type === ZEvent.Lunge) this.host.broadcast('zev', [3, i]);
      else if (type === ZEvent.Hit) {
        const t = this.tgt[h.evArg[e]!];
        const kind = ZOMBIE_STATS[h.kind[i]!]!.id;
        const p2 = i === this.finMajor && this.majorIn === 5;
        // A gun's nest (NEST): a blow at its gunner from in front of it, or at the nest itself, lands on the nest.
        const nk = t ? this.nestInFront(t.id, i) : this.nestTargets.indexOf(h.evArg[e]!);
        if (nk >= 0 && !p2 && kind !== 'major') { this.hitNest(nk, i); continue; }
        if (t && !p2) this.host.hurt(t.id, SWIPE_DAMAGE[kind] ?? 35, h.x[i]!, h.z[i]!, true);
        if (p2) this.majorSlash(i);
        else if (kind === 'major') this.majorSlam(i, t?.id ?? -1);
      } else if (type === ZEvent.Tear) this.tear(h.evArg[e]!, ZOMBIE_STATS[h.kind[i]!]!.id, i);
      else if (type === ZEvent.Charge) this.host.broadcast('zev', [11, i]);
      else if (type === ZEvent.Ram) {
        const t = this.tgt[h.evArg[e]!];
        if (t) this.host.hurt(t.id, RAM_DAMAGE, h.x[i]!, h.z[i]!, true);
        this.host.broadcast('zev', [12, i]);
      } else if (type === ZEvent.Burrow) this.host.broadcast('zev', [13, i]);
      else if (type === ZEvent.Emerge) this.host.broadcast('zev', [14, i]);
      else if (type === ZEvent.Landed && i === this.finMajor && this.lunging) this.lungeLanded(i);
    }
    this.tickGas(dt);
    this.tickRipples(dt);
    this.tickAirdrop(dt);
    this.tickBarrage(dt);
    this.tickCrossing(dt);
    this.tickNorthDoor();
    this.tickMgs(dt);
    // Everyone's points for the Tab board (owner, 2026-12-16), about once a second while they change.
    if ((this.boardT -= dt) <= 0) {
      this.boardT = 1;
      const msg: number[] = [];
      for (const p of this.host.humans()) msg.push(p.id, this.pointsOf(p.id));
      const key = msg.join(',');
      if (key !== this.boardKey) {
        this.boardKey = key;
        this.host.broadcast('zboard', msg);
      }
    }
    this.majorCallT -= dt;
    this.recycle(dt);
    // Free dead slots once the death animation has played on clients.
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] !== ZState.Dead) continue;
      this.deadT[i]! += dt;
      if (this.deadT[i]! > 7) h.remove(i);
    }
  }

  // ---- Z1: gates, buying, going down -------------------------------------------------------------------------------

  /** Gate colliders (closed gates are solid for players, bullets and grenades; zombies route round them). */
  private gateBodies: (RAPIER.RigidBody | null)[] = [];
  private gateOpen: boolean[] = [];
  /** Seconds left on the end screen; −1 while playing. */
  private over = -1;
  private zdownT = 0;
  private dlKey = '';

  private initGates() {
    for (let i = 0; i < this.layout.gates.length; i++) this.closeGate(i);
    addLipWire(this.world, MUDLINE_LIP_WIRE); // barbed wire along every trench lip (players only; owner, round 4)
    addLipWire(this.world, FRONT_BELT); // and a belt out in front of the front lines (players only; 2026-12-15)
    // Either side of the north guns: ground the dead can't cross (MG_FLANK_BLOCK; the rubble on it is in the map pieces).
    for (const b of MG_FLANK_BLOCK) this.horde.setBlocked(b, true);
    addZombieMapPieces(this.world); // fire steps
  }

  private closeGate(i: number) {
    const g = this.layout.gates[i]!;
    if (this.gateBodies[i]) return;
    this.makeBody(i);
    this.gateOpen[i] = false;
    if (g.id === 'collapse') {
      this.horde.setBlocked(COLLAPSE_NAV, false);
      this.horde.setBlocked(COLLAPSE_RUBBLE, true);
    } else this.horde.setBlocked(g.box, true);
  }

  private makeBody(i: number) {
    if (this.gateBodies[i]) return;
    const g = this.layout.gates[i]!;
    const [x0, y0, z0, x1, y1, z1] = g.box;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setCollisionGroups(gateGroups(g)),
      body,
    );
    this.gateBodies[i] = body;
  }

  private dropBody(i: number) {
    const body = this.gateBodies[i];
    if (body) this.world.removeRigidBody(body);
    this.gateBodies[i] = null;
  }

  /**
   * Make exit gate e match its state. Not bought (wired shut) or closed: a wall for everyone. Open: nothing there.
   * (Owner, 2026-12-15: the gate can't be broken.)
   */
  private applyExit(e: number) {
    const gi = this.exitIdx[e]!;
    const g = this.layout.gates[gi]!;
    const solid = !this.exitBought[e] || !this.exitOpen[e];
    if (solid) this.makeBody(gi);
    else this.dropBody(gi);
    this.gateOpen[gi] = !!this.exitBought[e];
    this.horde.setDoor(g.box, !solid); // (a door: never in the horde's field, a way in only for the dead close by)
  }

  /** Is anyone standing in a gate's box (so it can't shut on them)? */
  private someoneIn(box: readonly number[]): boolean {
    return this.host.humans().some((p) => {
      const f = p.body.feet;
      const r = PLAYER.radius - 0.05; // overlapping the box, not just touching it
      return p.alive && f.x > box[0]! - r && f.x < box[3]! + r && f.z > box[2]! - r && f.z < box[5]! + r && f.y > box[1]! - 1 && f.y < box[4]! + 0.5;
    });
  }

  private openGate(i: number) {
    const body = this.gateBodies[i];
    if (body) this.world.removeRigidBody(body);
    this.gateBodies[i] = null;
    this.gateOpen[i] = true;
    // (The collapse: open for you, never a way for the dead: they'd walk into the hole, and the Major down it into
    // the bunker. The cover's floor and the rubble under it both off limits while it's open.)
    if (this.layout.gates[i]!.id === 'collapse') this.horde.setBlocked(COLLAPSE_NAV, true);
    else this.horde.setBlocked(this.layout.gates[i]!.box, false);
    this.host.broadcast('zstate', this.stateMsg());
  }

  /** 'zstate' [open-gates bit mask (exit gates: bought), planks per breach..., open-exits mask, power]. */
  stateMsg(): number[] {
    let mask = 0;
    for (let i = 0; i < this.gateOpen.length; i++) if (this.gateOpen[i]) mask |= 1 << i;
    let open = 0;
    for (let e = 0; e < this.exitOpen.length; e++) if (this.exitOpen[e]) open |= 1 << e;
    return [mask, ...this.horde.planks, open, this.power];
  }

  // ---- breaches (owner, round 4): the dead tear the planks off, you nail them back --------------------------------

  /** Per player: seconds into nailing the current plank, and planks paid for this wave. */
  private repairs = new Map<number, { t: number; paid: number }>();

  /** A zombie ripped a plank off breach `b` (Brutes take two). */
  /** Seconds until each breach can lose another plank: a crowd at one breach is no faster than one zombie. */
  private tearCd = new Float32Array(32);
  /** Who's been tearing at each breach lately (zombie slot → when): the crowd (TEAR). */
  private tearers = new Map<number, Map<number, number>>();
  /** A Brute smashed it: no repairs until then (gameT). */
  private repairLock = new Float32Array(32);
  /** Swipes at each breach that came too soon after a plank went: they take the next ones (TEAR). */
  private tearBank = new Uint8Array(32);
  private mgPressT = 0;

  private tear(b: number, kind: string, i: number) {
    const left = this.horde.planks[b] ?? 0;
    if (left <= 0 || this.barrageT > 0) return; // (no tearing while the barrage comes)
    const big = kind === 'brute' || kind === 'major';
    // The crowd on it (TEAR): the more of them, the sooner the next plank goes.
    let who = this.tearers.get(b);
    if (!who) this.tearers.set(b, (who = new Map()));
    who.set(i, this.gameT);
    for (const [k, t] of who) if (this.gameT - t > TEAR.window) who.delete(k);
    if (!big && this.tearCd[b]! > 0) {
      // (Too soon after the last plank: the swipe isn't lost, it takes the next one as soon as it can: tickRepairs.)
      this.tearBank[b] = Math.min(3, this.tearBank[b]! + 1);
      return;
    }
    this.tearPlank(b, big);
  }

  /** A plank off breach `b` (`big`: a Brute's smash, the lot), and the wait till the next (the crowd on it: TEAR). */
  private tearPlank(b: number, big: boolean) {
    const left = this.horde.planks[b] ?? 0;
    if (left <= 0) return;
    const who = this.tearers.get(b);
    const standing = Math.max(1, this.tgt.length);
    const crowd = TEAR.crowd[Math.min(2, standing - 1)]!;
    this.tearCd[b] = Math.max(TEAR.minGap, BREACH.tearGap / (1 + crowd * ((who?.size ?? 1) - 1)));
    // A Brute (or the Major) smashes the whole barricade at once (ZOMBIES.md), whatever the others are doing, and it
    // can't be nailed back up for a moment.
    if (big) this.repairLock[b] = this.gameT + TEAR.bruteLock[Math.min(2, standing - 1)]!;
    this.horde.setPlanks(b, big ? 0 : left - 1);
    this.host.broadcast('zstate', this.stateMsg());
  }

  /** Holding E at a breach: a plank every BREACH.repair s, points for the first BREACH.paidPlanks a wave. */
  private tickRepairs(ps: ZPlayer[], dt: number) {
    for (let b = 0; b < this.layout.breaches.length; b++) {
      this.tearCd[b] = Math.max(0, this.tearCd[b]! - dt);
      // Swipes that came too soon take the next plank now (tear): a crowd's every blow counts.
      if (this.tearBank[b]! > 0) {
        const who = this.tearers.get(b);
        if (who) for (const [k, t] of who) if (this.gameT - t > TEAR.window) who.delete(k);
        if (!who?.size) this.tearBank[b] = 0; // (they've gone: nothing left to tear it)
      }
      if (this.tearCd[b]! <= 0 && this.tearBank[b]! > 0) {
        this.tearBank[b]!--;
        if (this.barrageT <= 0) this.tearPlank(b, false);
      }
    }
    for (const p of ps) {
      const r = this.repairs.get(p.id);
      const b = p.alive && !p.zDowned && p.zUse ? breachToRepair(this.layout.breaches, this.horde.planks, p.body.feet, p.yaw) : -1;
      if (b < 0) {
        if (r) r.t = 0;
        continue;
      }
      const st = r ?? { t: 0, paid: 0 };
      this.repairs.set(p.id, st);
      if (this.gameT < this.repairLock[b]!) { st.t = 0; continue; } // (a Brute just smashed it: TEAR.bruteLock)
      st.t += dt;
      if (st.t < BREACH.repair) continue;
      st.t = 0;
      this.horde.setPlanks(b, (this.horde.planks[b] ?? 0) + 1);
      this.host.broadcast('zstate', this.stateMsg());
      if (st.paid < BREACH.paidPlanks) {
        st.paid++;
        this.award(p.id, BREACH.points);
      }
    }
  }

  /** A player went down (their health hit zero from a zombie). */
  down(p: ZPlayer) {
    this.stat(p.id).downs++;
    p.zDowned = true;
    p.zBleed = DOWNED.bleedOut;
    p.zDownT = 0;
    p.zRevive = 0;
    p.zReviver = 0;
    this.host.sendTo(p.id, 'zdown', [1, DOWNED.bleedOut, 0]);
    this.host.notice(`${p.name} is down`);
  }

  private tickPlayers(dt: number) {
    const ps = this.host.humans();
    const solo = ps.length === 1;
    this.zdownT -= dt;
    const report = this.zdownT <= 0;
    if (report) this.zdownT = 0.25;
    // Use (E): a tap picks things up; anything that costs points (or opens / closes an exit gate) needs a BUY_HOLD
    // hold on the same thing (owner, 2026-12-15: tapping bought things by accident). One action per press.
    for (const p of ps) {
      // (zUseTap: a tap shorter than a tick still counts.)
      const held = p.alive && !p.zDowned && (p.zUse || p.zUseTap);
      p.zUseTap = false;
      const pressed = held && !p.zUsePrev;
      p.zUsePrev = p.zUse;
      let h = this.holds.get(p.id);
      if (!h) this.holds.set(p.id, (h = { key: '', t: 0, latch: false }));
      if (!held) { h.key = ''; h.t = 0; h.latch = false; continue; }
      if (h.latch) continue;
      const act = this.useTarget(p);
      if (!act) { h.key = ''; h.t = 0; continue; }
      if (act.hold <= 0) {
        if (pressed) { act.run(); h.latch = true; }
        continue;
      }
      if (act.key !== h.key) { h.key = act.key; h.t = 0; }
      h.t += dt;
      if (h.t >= act.hold) { act.run(); h.latch = true; }
    }
    // Out in the open during a wave: warn them the guns will find them (owner, 2026-12-15). Not in the finale once the
    // telephone's got through: the shelling's stopped and the fight is up top (it counts as a wave).
    for (const p of ps) {
      const on = p.alive && !p.zDowned && this.phase === 'wave' && this.over < 0 && this.fin < FIN_QUIET && p.body.feet.y > EXPOSED_Y && !this.onGun(p.id);
      if (on === this.exposedNow.has(p.id)) continue;
      if (on) this.exposedNow.add(p.id);
      else this.exposedNow.delete(p.id);
      this.host.sendTo(p.id, 'zexp', [on ? 1 : 0]);
    }
    this.tickRepairs(ps, dt);
    // Reviving: a standing teammate holding E next to you.
    for (const d of ps) {
      if (!d.alive || !d.zDowned) continue;
      let r: ZPlayer | null = null, best = DOWNED_RANGE;
      for (const o of ps) {
        if (o === d || !o.alive || o.zDowned || !o.zUse) continue;
        const dist = Math.hypot(o.body.feet.x - d.body.feet.x, o.body.feet.y - d.body.feet.y, o.body.feet.z - d.body.feet.z);
        if (dist < best) { best = dist; r = o; }
      }
      if (r) {
        if (d.zReviver !== r.id) { d.zReviver = r.id; d.zRevive = 0; }
        d.zRevive += dt;
        if (report) this.host.sendTo(r.id, 'zrev', [d.id, Math.min(1, d.zRevive / DOWNED.reviveTime)]);
        if (d.zRevive >= DOWNED.reviveTime) {
          this.host.revive(d.id);
          d.zDowned = false;
          this.award(r.id, PTS.revive);
          this.stat(r.id).revives++;
          this.host.sendTo(r.id, 'zrev', [d.id, -1]);
          this.host.notice(`${r.name} picked up ${d.name}`);
          continue;
        }
      } else if (d.zReviver) {
        this.host.sendTo(d.zReviver, 'zrev', [d.id, -1]);
        d.zReviver = 0;
        d.zRevive = 0;
      }
      // A stim (owner, 2026-12-17): hold E while you're down.
      const have = this.stims.get(d.id) ?? 0;
      if (have > 0 && d.zUse && !r) {
        const t = (this.stimHold.get(d.id) ?? 0) + dt;
        this.stimHold.set(d.id, t);
        if (t >= STIMS.hold) {
          this.stimHold.delete(d.id);
          this.stims.set(d.id, have - 1);
          this.sendStims(d.id);
          d.zDowned = false;
          if (d.zReviver) { this.host.sendTo(d.zReviver, 'zrev', [d.id, -1]); d.zReviver = 0; }
          this.host.revive(d.id, STIMS.hp);
          this.host.broadcast('zstimfx', [d.id, round(d.body.feet.x), round(d.body.feet.y), round(d.body.feet.z)]); // (the stim's hiss, where they are)
          this.host.notice(`${d.name} used a stim`);
          continue;
        }
      } else this.stimHold.delete(d.id);
      // Bleeding out (paused while someone's picking you up).
      d.zDownT += dt;
      if (!r) d.zBleed -= dt;
      if (solo && !d.zSelfRevived && d.zDownT >= DOWNED.selfRevive) {
        d.zSelfRevived = true;
        d.zDowned = false;
        this.host.revive(d.id);
        this.host.sendTo(d.id, 'notice', "Back on your feet. That only works once.");
        continue;
      }
      if (d.zBleed <= 0) {
        d.zDowned = false;
        this.bleed(d.id);
        continue;
      }
      if (report) this.host.sendTo(d.id, 'zdown', [1, Math.ceil(d.zBleed), Math.min(1, d.zRevive / DOWNED.reviveTime), Math.min(1, (this.stimHold.get(d.id) ?? 0) / STIMS.hold)]);
    }
    // Who's down (teammates see a "pick up" prompt).
    const dl = ps.filter((p) => p.alive && p.zDowned).map((p) => p.id);
    const key = dl.join(',');
    if (key !== this.dlKey) {
      this.dlKey = key;
      this.host.broadcast('zdl', dl);
    }
    // The line fell: everyone is down or dead.
    // (A solo player who still has their self-revive isn't out yet.)
    // (Nor is anyone down with a stim left.)
    if (ps.length && ps.every((p) => !p.alive || (p.zDowned && !(solo && !p.zSelfRevived) && !(this.stims.get(p.id) ?? 0))) && this.over < 0) {
      this.over = 5; // (the "the line fell" card a moment, then the results)
      this.extractedWon = false;
      this.phase = 'break';
      this.plan = [];
      this.host.broadcast('zover', [this.wave, this.kills, ...ps.flatMap((p) => [p.id, this.pointsOf(p.id)])]);
    }
  }

  private catchers() {
    const out: { id: number; x: number; y: number; z: number; emptyHands: boolean }[] = [];
    for (const p of this.host.humans()) {
      if (!p.alive || p.zDowned) continue;
      const f = p.body.feet;
      out.push({ id: p.id, x: f.x, y: f.y, z: f.z, emptyHands: WEAPONS[p.loadoutIds[0]]?.kind !== 'gun' });
    }
    return out;
  }

  /** G: throw the gun in your first slot where you're looking. */
  throwGun(p: ZPlayer) {
    if (!p.alive || p.zDowned || this.over >= 0) return;
    const item = this.host.takePrimary(p.id);
    if (!item) return this.host.sendTo(p.id, 'notice', 'Only your main gun can be thrown');
    const f = p.body.feet;
    this.guns.throw(item, p.id, f.x, f.y + 1.45, f.z, p.yaw, p.pitch);
  }

  /**
   * What E does for this player right now: a tap (hold 0) or a hold of BUY_HOLD on one thing (`key` names it, so
   * looking away restarts the hold). Null while E is for something else (picking someone up, repairing).
   * The client's ZombiesWorld.prompt mirrors this order.
   */
  private useTarget(p: ZPlayer): { key: string; hold: number; run: () => void } | null {
    const f = p.body.feet;
    // On a machine gun, E gets you off (nothing else).
    const on = this.mgOf(p.id);
    if (on >= 0) return { key: 'mgoff', hold: 0, run: () => this.dismount(on) };
    // Not while picking someone up (E is held for that).
    for (const d of this.host.humans()) {
      if (d !== p && d.zDowned && Math.hypot(d.body.feet.x - f.x, d.body.feet.y - f.y, d.body.feet.z - f.z) < DOWNED_RANGE) return null;
    }
    // Repairing a barricade (tickRepairs).
    if (breachToRepair(this.layout.breaches, this.horde.planks, f, p.yaw) >= 0) return null;
    const a = this.air;
    if (a && a.stage === 'ground' && Math.hypot(a.x - f.x, a.z - f.z) <= AIRDROP.reach && Math.abs(a.y - f.y) <= 1.5) {
      return { key: 'air', hold: 0, run: () => this.takeAirdrop(p) };
    }
    // A wall gun you're looking at (only then: owner, round 8).
    const buy = this.aimedBuy(p);
    // (Owner, 2026-12-16: nothing to hold E for unless you can pay for it.)
    if (buy >= 0) {
      const w = this.layout.wallBuys[buy]!;
      const owned = p.loadoutIds[0] === w.weapon || p.loadoutIds[1] === w.weapon;
      // Pistols never run dry in Zombies (the Twins: owner, 2026-12-17): once it's yours there's nothing to buy here.
      if (owned && isPistol(w.weapon)) return null;
      if (this.pointsOf(p.id) < (owned ? Math.round(w.cost / 2) : w.cost)) return null;
      return { key: 'w' + buy, hold: w.cost > 0 ? BUY_HOLD : 0, run: () => this.buyWall(p, buy) }; // (a free one, like the Twins: a tap)
    }
    const lying = this.guns.nearest(f.x, f.y, f.z);
    if (lying && Math.hypot(lying.x - f.x, lying.z - f.z) < PICKUP_R * 0.75) return { key: 'gun', hold: 0, run: () => this.guns.pickUp(lying, p.id) };
    // The medical supplies under the Twins: your stim, once a game (a tap).
    if (atMedPack(f)) {
      if (this.medTaken.has(p.id) || (this.stims.get(p.id) ?? 0) >= STIMS.max) return null;
      return { key: 'med', hold: 0, run: () => {
        this.medTaken.add(p.id);
        this.giveStim(p.id);
      } };
    }
    // A machine gun you're stood behind and facing the way it points: repair it (a hold, for points), or get on it (a tap).
    // Before the crate (owner, 2026-12-17: the middle north crate spot is right behind the middle gun; turned round to
    // it, E is the crate).
    {
      const i = mgAt(f, p.yaw);
      const m = this.mgs[i];
      if (m) {
        if (!m.ok) {
          if (!this.mgArmed() || this.pointsOf(p.id) < MG.repairCost) return null;
          return { key: 'mgfix' + i, hold: MG.repairHold, run: () => this.repairMg(p, i) };
        }
        if (m.gunner) return null;
        return { key: 'mgon' + i, hold: 0, run: () => this.mount(p, i) };
      }
    }
    const c = this.layout.ammoCrates[this.crateSpot];
    if (c && Math.abs(c.p[1] - f.y) <= 1.2 && Math.hypot(c.p[0] - f.x, c.p[2] - f.z) < USE_RANGE) {
      const held = this.host.heldWeapon(p.id);
      if (this.crateUsed.has(p.id) && held && this.pointsOf(p.id) < crateCost(this.layout, held)) return null;
      return { key: 'crate', hold: BUY_HOLD, run: () => this.useCrate(p) };
    }
    // The bunker's crate, unchained once the telephone has got through (owner, 2026-12-18).
    const bc = BUNKER_CRATE.p;
    if (this.fin >= FIN_QUIET && Math.abs(bc[1] - f.y) <= 1.2 && Math.hypot(bc[0] - f.x, bc[2] - f.z) < USE_RANGE) {
      const held = this.host.heldWeapon(p.id);
      if (this.crateUsed.has(p.id) && held && this.pointsOf(p.id) < crateCost(this.layout, held)) return null;
      return { key: 'crate', hold: BUY_HOLD, run: () => this.useCrate(p) };
    }
    if (lying) return { key: 'gun', hold: 0, run: () => this.guns.pickUp(lying, p.id) };
    // The generator, once it can be started: a long hold (it's a big moment).
    if (this.power === POWER_READY && atGenerator(f)) return { key: 'gen', hold: GENERATOR.hold, run: () => this.startGenerator(p) };
    // The finale: the second generator, then the field telephone (long holds: big moments).
    if (this.fin === FIN_GEN && atFinaleGen(f)) return { key: 'gen2', hold: FINALE.gen.hold, run: () => this.startFinaleGen(p) };
    if (this.fin === FIN_PHONE && atPhone(f)) return { key: 'phone', hold: FINALE.phone.hold, run: () => this.crankPhone(p) };
    // The nearest gate in reach: a closed one to buy open, or an exit gate (buy / open / close).
    let gate = -1, gateD = USE_RANGE;
    this.layout.gates.forEach((g, i) => {
      if (g.fixed || g.kind === 'iron' || (g.kind !== 'exit' && this.gateOpen[i])) return;
      const e = this.exitIdx.indexOf(i);
      const d = useDistance(g, f, e >= 0 && !!this.exitBought[e]);
      if (d < gateD) { gateD = d; gate = i; }
    });
    if (gate < 0) return null;
    const g = this.layout.gates[gate]!;
    const e = this.exitIdx.indexOf(gate);
    // Between waves the way up stays shut (owner, 2026-12-16): no opening an exit gate. Setting a new one is fine (owner,
    // 2026-12-17): it goes in shut. (While the barrage comes they still work: startBarrage.)
    if (e >= 0 && this.exitBought[e] && this.phase === 'break' && !this.exitOpen[e] && this.barrageT < 0 && this.fin < FIN_QUIET) return null;
    // (Once everyone's up top for the Major the way down is shut for good, owner 2026-12-19: the trenches are no place
    // to sit out the fight.)
    if (e >= 0 && this.bunkerShut) return null;
    if (e >= 0 && this.exitBought[e]) {
      // A tap opens or closes it (owner, 2026-12-15: holding was hard under pressure).
      if (this.exitOpen[e]) {
        return { key: 'xc' + e, hold: 0, run: () => {
          if (this.someoneIn(g.box)) return this.host.sendTo(p.id, 'notice', 'Someone is in the way');
          this.exitOpen[e] = 0;
          this.applyExit(e);
          this.host.broadcast('zstate', this.stateMsg());
        } };
      }
      return { key: 'xo' + e, hold: 0, run: () => {
        this.exitOpen[e] = 1;
        this.applyExit(e);
        if (this.barrageT >= 0) this.horde.setBlocked(g.box, true); // (a way in for you, not for the dead up top)
        this.host.broadcast('zstate', this.stateMsg());
      } };
    }
    // (The north's doors get dearer each time one is opened: owner, 2026-12-16.)
    const cost = gateCost(this.layout, gate, (j) => !!this.gateOpen[j]);
    if (this.pointsOf(p.id) < cost) return null;
    return { key: 'g' + gate + ':' + cost, hold: BUY_HOLD, run: () => {
      if (this.pointsOf(p.id) < cost) return this.host.sendTo(p.id, 'notice', `You need ${cost} points`);
      this.award(p.id, -cost);
      if (e >= 0) {
        // Cut the lane and set the gate, shut (owner, 2026-12-17): a tap of E opens it when you want to go through.
        this.exitBought[e] = 1;
        this.exitOpen[e] = 0;
        this.applyExit(e);
        this.host.broadcast('zstate', this.stateMsg());
      } else this.openGate(gate);
      this.host.notice(`${p.name} ${g.done}`);
    } };
  }

  /**
   * Someone got the generator going (owner, 2026-12-16): the bunker's lights come on and its iron door opens.
   * (The Crossing's gas push and the north side come later: ROADMAP Z3 part 2.)
   */
  private startGenerator(p: ZPlayer) {
    if (this.power !== POWER_READY) return;
    this.power = POWER_ON;
    // Both iron doors open: the way through to the north side.
    for (const id of ['bunker', 'bunker-north']) {
      const i = this.layout.gates.findIndex((g) => g.id === id);
      if (i >= 0) this.openGate(i);
    }
    this.host.notice(`${p.name} started the generator. Gas is coming. Get through the bunker to the north side`);
    // The Crossing: the gas rolls in over the south, and the next wave comes with it.
    this.cross = 1;
    this.gasT = 0;
    this.crossWave = this.wave + 1;
    this.fogSendT = 0;
    this.host.broadcast('zfog', this.fogMsg());
    // (The next wave waits for the other side, owner 2026-12-19: the break's clock starts once the south is sealed.)
  }

  // ---- the Crossing (owner, 2026-12-16) ------------------------------------------------------------------------------

  /** 'zfog' [0] no gas · [1, front z] rolling in · [2] the south is sealed (full of it). */
  private fogMsg(): number[] {
    if (this.fin >= FIN_QUIET) return [3]; // (the telephone cleared it)
    return this.cross === 0 ? [0] : this.cross === 1 ? [1, round(gasFront(this.gasT))] : [2];
  }

  private tickCrossing(dt: number) {
    if (this.cross !== 1 || this.over >= 0) return;
    this.gasT += dt;
    const front = gasFront(this.gasT);
    this.fogSendT -= dt;
    if (this.fogSendT <= 0) {
      this.fogSendT = 0.5;
      this.host.broadcast('zfog', this.fogMsg());
    }
    // The gas hurts whoever it's caught up with (anywhere south of its front, above or below ground).
    this.fogHurtT -= dt;
    if (this.fogHurtT <= 0) {
      this.fogHurtT = 0.5;
      for (const p of this.host.humans()) {
        if (!p.alive || p.body.feet.z <= front) continue;
        this.host.hurt(p.id, CROSSING.dps * 0.5, p.body.feet.x, p.body.feet.z + 3);
        this.host.sendTo(p.id, 'zgas', [2]);
      }
    }
    // Everyone through the south door (or time's up): seal it.
    const ps = this.host.humans().filter((p) => p.alive);
    if ((ps.length && ps.every((p) => p.body.feet.z < CROSSING.through)) || this.gasT >= CROSSING.sealAfter) this.sealSouth();
  }

  /**
   * Once the south is sealed and everyone is out of the bunker on the north side, its north door shuts behind them
   * (owner, 2026-12-18): nothing follows them through it and nobody wanders back in. The telephone opens it again
   * (the way up through the collapse).
   */
  private tickNorthDoor() {
    if (this.cross !== 2 || this.northShut || this.fin >= FIN_QUIET || this.over >= 0) return;
    const i = this.layout.gates.findIndex((g) => g.id === 'bunker-north');
    if (i < 0) return;
    const g = this.layout.gates[i]!;
    const ps = this.host.humans().filter((p) => p.alive);
    if (!ps.length || !ps.every((p) => p.body.feet.z < g.box[2] - 0.6) || this.someoneIn(g.box)) return;
    this.northShut = true;
    this.closeGate(i);
    this.host.broadcast('zstate', this.stateMsg());
  }

  /** The south door shuts for good: whoever's still south is lost to the gas, and so are the dead there. */
  private sealSouth() {
    this.cross = 2;
    const i = this.layout.gates.findIndex((g) => g.id === 'bunker');
    if (i >= 0) this.closeGate(i);
    for (const p of this.host.humans()) {
      if (!p.alive || p.body.feet.z < CROSSING.through) continue;
      this.bleed(p.id);
      this.host.notice(`${p.name} didn't make it out of the gas`);
    }
    // Every one of the dead goes down with it (owner, 2026-12-17): until now they all came from the south, and the
    // sprinters chasing you through the bunker used to arrive in the north with you while you found your feet.
    const h = this.horde;
    for (let k = 0; k < h.cap; k++) {
      if (h.state[k] === ZState.Free || h.state[k] === ZState.Dead) continue;
      this.damage(k, 99999, false, 0, { x: h.x[k]!, y: h.y[k]! + 1, z: h.z[k]! });
    }
    // Then a breather before the north's first hordes (owner: SEAL_LULL s to get your bearings): the break's clock
    // and the ready vote, from here (owner, 2026-12-19: it didn't show), and the dead back in it.
    if (this.phase === 'break') {
      this.breakT = SEAL_LULL;
      this.ready.clear();
      this.peaceRespawnT = PEACE_RESPAWN;
    }
    else if (this.wave === this.crossWave) this.planWave(this.waveSize(), this.waveT + SEAL_LULL);
    else this.lullUntil = this.waveT + SEAL_LULL;
    // Exit gates left open in the south don't matter any more; shut them so nothing walks about there.
    for (let e = 0; e < this.exitIdx.length; e++) {
      const g = this.layout.gates[this.exitIdx[e]!]!;
      if (!this.exitOpen[e] || g.box[2] < 0) continue;
      this.exitOpen[e] = 0;
      this.applyExit(e);
    }
    this.host.broadcast('zstate', this.stateMsg());
    this.host.broadcast('zfog', this.fogMsg());
    // The ammo crate moves up to the north front line, and everyone gets a free refill from it again.
    this.crateSpot = this.pickCrate(true);
    this.crateUsed.clear();
    this.host.broadcast('zcrate', [1, this.crateSpot]);
    this.host.notice('The south is sealed. Hold the north');
  }

  /** A crate spot on that side, at random. */
  private pickCrate(north: boolean): number {
    const pool: number[] = [];
    this.layout.ammoCrates.forEach((c, i) => { if (!!c.north === north) pool.push(i); });
    return pool.length ? pool[Math.floor(Math.random() * pool.length)]! : 0;
  }

  // ---- the north's machine guns (owner, 2026-12-16) ---------------------------------------------------------------

  /** Can the guns be repaired yet (from wave MG.fromWave, or once the south is sealed)? */
  private mgArmed(): boolean {
    return this.wave >= MG.fromWave || this.cross === 2;
  }

  /** The gun player `id` is on, or −1. */
  mgOf(id: number): number {
    for (let i = 0; i < this.mgs.length; i++) if (this.mgs[i]!.gunner === id) return i;
    return -1;
  }

  private repairMg(p: ZPlayer, i: number) {
    const m = this.mgs[i]!;
    if (m.ok || !this.mgArmed()) return;
    if (this.pointsOf(p.id) < MG.repairCost) return this.host.sendTo(p.id, 'notice', `You need ${MG.repairCost} points`);
    this.award(p.id, -MG.repairCost);
    m.ok = true;
    m.nest = NEST.hp; // (its nest built back up too)
    m.heat = 0;
    m.over = false;
    this.host.notice(`${p.name} got a machine gun working`);
    this.sendMgs(true);
  }

  private mount(p: ZPlayer, i: number) {
    const m = this.mgs[i]!;
    if (!m.ok || m.gunner || this.mgOf(p.id) >= 0) return;
    m.gunner = p.id;
    m.cd = 0;
    const s = MG_POSTS[i]!.seat;
    this.host.placeAt(p.id, s[0], s[1], s[2]);
    this.sendMgs(true);
  }

  /** Off the gun: back down on the trench floor behind it (owner, 2026-12-18: not left up on its stand). */
  private dismount(i: number) {
    const m = this.mgs[i]!;
    const id = m.gunner;
    m.gunner = 0;
    if (id) {
      const o = MG_POSTS[i]!.off;
      this.host.placeAt(id, o[0], o[1], o[2]);
    }
    this.sendMgs(true);
  }

  /**
   * One input tick of player `p` on a gun (MatchRoom, after their move): how many rounds it fires (MatchRoom fires
   * them, along mgAim). Their own gun is quiet meanwhile (applyMounted).
   */
  mgInput(p: ZPlayer, fire: boolean, dt: number): number {
    const i = this.mgOf(p.id);
    if (i < 0) return 0;
    const m = this.mgs[i]!;
    [m.yaw, m.pitch] = mgClampAim(i, p.yaw, p.pitch);
    return mgStep(m, fire && p.alive && !p.zDowned && this.over < 0, dt);
  }

  /** Where gun `i` is aimed (its gunner's look, held to its arc). */
  mgAim(i: number): [number, number] {
    const m = this.mgs[i]!;
    return [m.yaw, m.pitch];
  }

  /** Where each gun's nest is among the horde's targets this tick (−1: not one). */
  private nestTargets: number[] = MG_POSTS.map(() => -1);

  /** The gun whose nest a blow at player `id` from zombie `i` lands on: they're its gunner and it's in front. Or −1. */
  private nestInFront(id: number, i: number): number {
    const k = this.mgOf(id);
    if (k < 0 || !this.mgs[k]!.ok) return -1;
    const P = MG_POSTS[k]!, h = this.horde;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    return (h.x[i]! - P.seat[0]) * fx + (h.z[i]! - P.seat[2]) * fz > 0.2 ? k : -1;
  }

  /** A blow on gun `k`'s nest from zombie `i`: torn apart after NEST.hp, and the gun with it. */
  private hitNest(k: number, i: number) {
    const m = this.mgs[k]!;
    this.nestAt.set(i, { k, t: this.gameT });
    if (!m.ok) return;
    m.nest--;
    this.host.broadcast('zev', [25, k, m.nest]);
    if (m.nest > 0) return;
    m.ok = false;
    m.heat = 0;
    m.over = false;
    if (m.gunner) this.dismount(k);
    for (const [z, a] of this.nestAt) if (a.k === k) { this.nestAt.delete(z); this.horde.focus[z] = -1; }
    this.host.notice(`The ${MG_POSTS[k]!.p[0] < 0 ? 'west' : 'east'} gun's nest was torn apart`);
    this.sendMgs(true);
  }

  /**
   * The nests the dead are still set on with nobody at the gun (NEST.keep, NEST.near): a target only for them, so they
   * finish it off, as at a barricade. (Manned, the gunner is the target, and their blows land on the nest anyway.)
   */
  private nestTargetsFor(h: Horde) {
    this.nestTargets.fill(-1);
    for (const [z, a] of this.nestAt) {
      const m = this.mgs[a.k]!, P = MG_POSTS[a.k]!;
      const gone = h.state[z] === ZState.Free || h.state[z] === ZState.Dead;
      if (gone || !m.ok || this.gameT - a.t > NEST.keep || Math.hypot(h.x[z]! - P.seat[0], h.z[z]! - P.seat[2]) > NEST.near + 2) {
        this.nestAt.delete(z);
        if (!gone && h.focus[z]! >= this.tgt.length) h.focus[z] = -1;
        continue;
      }
      if (m.gunner) { if (h.focus[z]! >= this.tgt.length) h.focus[z] = -1; continue; }
      if (this.nestTargets[a.k]! < 0) {
        this.nestTargets[a.k] = h.targets.length;
        h.targets.push({ x: P.seat[0], y: P.seat[1], z: P.seat[2], alive: true, focusOnly: true });
      }
      h.focus[z] = this.nestTargets[a.k]!;
    }
  }

  private tickMgs(dt: number) {
    const ps = this.host.humans();
    for (let i = 0; i < this.mgs.length; i++) {
      const m = this.mgs[i]!;
      if (m.gunner) {
        const p = ps.find((o) => o.id === m.gunner);
        // Off it: gone, dead, down (down off the stand onto the trench floor, where they can be picked up), or pushed
        // away from it.
        if (p && p.alive && p.zDowned) this.dismount(i);
        else if (!p || !p.alive || !atMg(i, p.body.feet, MG.leave)) m.gunner = 0;
      } else {
        m.idle += dt;
        mgCool(m, dt);
      }
    }
    this.mgSendT -= dt;
    this.sendMgs(false);
  }

  /**
   * 'zmg' [armed, then per gun: repaired 0/1, gunner id (0 nobody), heat 0–100, too hot 0/1, aim yaw ×100, pitch ×100]:
   * at most 10 a second, when something changed (`now`: straight away).
   */
  private sendMgs(now: boolean) {
    if (!now && this.mgSendT > 0) return;
    const msg: number[] = [this.mgArmed() ? 1 : 0];
    for (const m of this.mgs) msg.push(m.ok ? 1 : 0, m.gunner, Math.round(m.heat * 100), m.over ? 1 : 0, m.gunner ? Math.round(m.yaw * 100) : 0, m.gunner ? Math.round(m.pitch * 100) : 0);
    const key = msg.join(',');
    if (key === this.mgKey) return;
    this.mgKey = key;
    this.mgSendT = 0.1;
    this.host.broadcast('zmg', msg);
  }

  /** Dev: the wave cleared now (testing the barrage): nothing more to spawn, every zombie dead but `keep` up top. */
  devClear(keep = 0) {
    if (this.phase !== 'wave') return;
    this.plan = [];
    const h = this.horde;
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead) continue;
      const far = this.tgt.every((t) => Math.hypot(t.x - h.x[i]!, t.z - h.z[i]!) > DANGER_R + 3); // (one close holds the wave open)
      if (keep > 0 && far && this.upTop(i) && !BIG.has(ZOMBIE_STATS[h.kind[i]!]!.id)) { keep--; continue; }
      this.damage(i, 99999, false, 0, { x: h.x[i]!, y: h.y[i]! + 1, z: h.z[i]! });
    }
  }

  /** Dev: the generator ready now (testing). */
  devPower() {
    if (this.power !== POWER_DEAD) return;
    this.power = POWER_READY;
    this.host.broadcast('zstate', this.stateMsg());
  }

  /** Where each wall gun hangs (for the aim test). */
  private buyCentres: [number, number, number][] = [];
  private aimedBuy(p: ZPlayer): number {
    const f = p.body.feet;
    const eye = { x: f.x, y: f.y + (p.body.move.crouched ? PLAYER.crouchEye : PLAYER.standEye), z: f.z };
    const c = Math.cos(p.pitch);
    return aimedWallBuy(this.layout.wallBuys, this.buyCentres, eye, { x: -Math.sin(p.yaw) * c, y: Math.sin(p.pitch), z: -Math.cos(p.yaw) * c });
  }

  private buyWall(p: ZPlayer, buy: number) {
    {
      const w = this.layout.wallBuys[buy]!;
      const owned = p.loadoutIds[0] === w.weapon || p.loadoutIds[1] === w.weapon;
      if (owned && isPistol(w.weapon)) return; // (endless: nothing to refill)
      const cost = owned ? Math.round(w.cost / 2) : w.cost;
      if (owned && this.host.ammoFull(p.id, w.weapon)) return this.host.sendTo(p.id, 'notice', 'Your ammo is already full');
      if (this.pointsOf(p.id) < cost) return this.host.sendTo(p.id, 'notice', `You need ${cost} points`);
      this.award(p.id, -cost);
      if (owned) this.host.refillAmmo(p.id, w.weapon);
      else this.host.giveWeapon(p.id, w.weapon);
    }
  }

  /** An ammo crate: fills the gun in your hands (once a wave free, then paid). */
  private useCrate(p: ZPlayer) {
    const w = this.host.heldWeapon(p.id);
    const def = w ? WEAPONS[w] : undefined;
    if (!w || def?.kind !== 'gun') return this.host.sendTo(p.id, 'notice', 'Hold the gun you want to fill up');
    if (def.class === 'pistol') return this.host.sendTo(p.id, 'notice', 'Your pistol never runs dry');
    if (this.host.ammoFull(p.id, w)) return this.host.sendTo(p.id, 'notice', 'Your ammo is already full');
    const free = !this.crateUsed.has(p.id);
    const cost = free ? 0 : crateCost(this.layout, w);
    if (this.pointsOf(p.id) < cost) return this.host.sendTo(p.id, 'notice', `You need ${cost} points`);
    if (cost) this.award(p.id, -cost);
    this.crateUsed.add(p.id);
    this.host.sendTo(p.id, 'zcrate', [0, this.crateSpot]);
    this.host.refillAmmo(p.id, w);
  }

  // ---- the break ---------------------------------------------------------------------------------------------------

  private tickBreak(dt: number) {
    if (!this.tgt.length) return; // nobody standing: the clock waits
    if (this.cross === 1) return; // the Crossing: the clock starts on the other side (sealSouth)
    if (this.waitingOnGenerator()) {
      // The next wave waits until someone starts it; if there's no way to it open yet, a few stragglers to earn it with.
      // After wave X, a few the whole time too, while the second generator and the telephone wait (owner, 2026-12-18:
      // as after wave V).
      const trickle = this.fin === FIN_NONE ? !this.wayToGenerator() : this.fin === FIN_GEN || this.fin === FIN_PHONE;
      if (trickle && this.barrageT < 0 && (this.trickleT -= dt) <= 0) {
        this.trickleT = TRICKLE.every;
        if (this.horde.alive < TRICKLE.max) {
          const t = this.tgt[Math.floor(Math.random() * this.tgt.length)]!;
          this.spawnAround(t, 'shambler', 18, 32);
        }
      }
      return;
    }
    if (this.barrageT >= 0) return; // the break starts once the barrage is over (owner, 2026-12-16)
    const vote = this.readyVote();
    if (vote.all && vote.yes === vote.all && !this.waitingOnGenerator()) this.breakT = Math.min(this.breakT, 3);
    this.breakT -= dt;
    if (this.breakT <= 0) this.startWave();
  }

  // ---- the barrage at the end of every wave (owner, 2026-12-16) --------------------------------------------------------

  private startBarrage() {
    // While it comes, the exit gates stay as they are and work as in a wave (owner, 2026-12-17: the "no opening between
    // waves" rule used to start at the whistle, so one shut then left whoever was up top no way back down); they shut
    // once it has landed, with everyone still up top dead (barrageLands). The dead left up top can't get in: the
    // barricades shut to them, and the open exits too (one opened now as well: openExit).
    this.horde.lockBreaches(true);
    for (let e = 0; e < this.exitIdx.length; e++) if (this.exitOpen[e]) this.horde.setBlocked(this.layout.gates[this.exitIdx[e]!]!.box, true);
    this.barrageT = BARRAGE.warn;
    this.barrageShells = BARRAGE.shells;
    this.spawnDecoys();
    this.host.broadcast('zbar', [BARRAGE.warn]);
  }

  /**
   * Out in no-man's-land, well away from the trenches, a few hordes climb out as the barrage comes (owner, 2026-12-16):
   * there for the shells to land on. They walk for the trenches, but the way in is shut until it lands.
   */
  private spawnDecoys() {
    const nav = this.horde.nav;
    const side = this.cross === 2 ? -1 : 1;
    let made = 0;
    for (let tries = 0; tries < 60 && made < DECOYS.hordes; tries++) {
      const n = this.randomSurfaceNode();
      if (n < 0) break;
      const cx = nav.px[n]!, cz = nav.pz[n]!;
      if (cz * side < DECOYS.z[0] || cz * side > DECOYS.z[1] || Math.abs(cx) > DEEP_MUD.x + 4) continue;
      made++;
      for (let k = 0; k < DECOYS.each; k++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * 2.5;
        const m = nav.nodeAt(cx + Math.sin(a) * r, cz + Math.cos(a) * r, nav.py[n]!, 1, 1);
        if (m >= 0 && this.spawnAt('shambler', nav.px[m]!, nav.py[m]!, nav.pz[m]!)) {
          this.horde.pace(this.lastSpawn, DECOY.speed, 1);
          this.horde.lurch[this.lastSpawn] = 1; // (the way in's shut till it lands: they shuffle on regardless)
          this.decoys.add(this.lastSpawn);
        }
      }
    }
  }

  private tickBarrage(dt: number) {
    // The dead back in the peace: once the barrage is done and the gates are shut (toShut below).
    if (this.peaceRespawnT >= 0 && this.toShut.size === 0 && this.over < 0) {
      this.peaceRespawnT -= dt;
      if (this.peaceRespawnT <= 0) {
        this.peaceRespawnT = -1;
        if (this.phase === 'break') this.host.respawnDead();
      }
    }
    // Exit gates still waiting to shut on someone standing in them.
    for (const e of this.toShut) {
      const g = this.layout.gates[this.exitIdx[e]!]!;
      if (this.phase !== 'break' || !this.exitOpen[e]) { this.toShut.delete(e); continue; }
      if (this.someoneIn(g.box)) continue;
      this.toShut.delete(e);
      this.exitOpen[e] = 0;
      this.applyExit(e);
      this.host.broadcast('zstate', this.stateMsg());
    }
    // After it lands: the aimed shells over its spread, then everything left up top dies.
    if (this.barrageAfter >= 0) {
      this.barrageAfter += dt;
      while (this.barrageHits.length && this.barrageHits[0]!.t <= this.barrageAfter) {
        const b = this.barrageHits.shift()!;
        this.shellOnZombies(b.x, b.y, b.z);
      }
      if (this.barrageAfter >= BARRAGE.spread) {
        // Whatever got away from its shell: a last shell on each bunch left, and every one up top dies, hit or not.
        for (const c of this.surfaceBunches()) this.shellOnZombies(c.x, c.y, c.z, true);
        const h = this.horde;
        for (let i = 0; i < h.cap; i++) if (h.state[i] !== ZState.Free && h.state[i] !== ZState.Dead && this.upTop(i)) this.damage(i, 99999, false, 0, { x: h.x[i]!, y: h.y[i]! + 1, z: h.z[i]! });
        this.barrageHits.length = 0;
        this.barrageAfter = -1;
        if (this.phase === 'break') this.peaceRespawnT = PEACE_RESPAWN;
        // The checkpoints: at each "start the generator", once its wave's barrage is over.
        if (this.phase === 'break' && this.fin === FIN_GEN) this.saveCheckpointSoon = 'north';
        else if (this.phase === 'break' && this.power === POWER_READY && this.fin === FIN_NONE) this.saveCheckpointSoon = 'south';
      }
    }
    if (this.barrageT < 0) return;
    const before = this.barrageT;
    this.barrageT -= dt;
    // The shells for show, launched so they land over BARRAGE.spread s from the moment it hits.
    const launchAt = SHELL_WHISTLE;
    while (this.barrageShells > 0 && this.barrageT <= launchAt - BARRAGE.spread * (1 - this.barrageShells / BARRAGE.shells)) {
      this.barrageShells--;
      const pt = this.shells.randomSpot(this.barrageShells % 3 === 0 ? 0 : this.cross === 2 ? -1 : 1);
      if (pt) this.shells.strike(pt.x, pt.y, pt.z, undefined, true);
    }
    if (before > 0 && this.barrageT <= 0) {
      // (Found 2026-12-16: the countdown going below zero used to stop this tick early, so only the first aimed shell
      // ever landed. The time after landing has its own clock now.)
      this.barrageT = -1;
      this.barrageAfter = 0;
      this.barrageLands();
    }
  }

  /** Seconds since the barrage landed, while its aimed shells are still coming down (−1: not now). */
  private barrageAfter = -1;

  /** Is zombie i up top (the surface, a crater, or climbing out of the mud there)? */
  private upTop(i: number): boolean {
    const h = this.horde;
    if (upTopAt(h.x[i]!, h.y[i]!, h.z[i]!)) return true;
    if (h.state[i] !== ZState.Rise) return false;
    const k = this.horde.nav.nearest(h.x[i]!, 0, h.z[i]!);
    return k >= 0 && !!this.isSurface[k];
  }

  /** Shells due on the dead up top: when (s after the barrage lands) and where. */
  private barrageHits: { t: number; x: number; y: number; z: number }[] = [];

  /** The zombies up top in bunches (each a spot within BUNCH_R m of its members), at most BUNCHES of them. */
  private surfaceBunches(): { x: number; y: number; z: number }[] {
    const h = this.horde, out: { x: number; y: number; z: number; n: number }[] = [];
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead || !this.upTop(i)) continue;
      const c = out.find((b) => Math.hypot(b.x - h.x[i]!, b.z - h.z[i]!) < BUNCH_R);
      if (c) c.n++;
      else out.push({ x: h.x[i]!, y: h.y[i]!, z: h.z[i]!, n: 1 });
    }
    return out.sort((a, b) => b.n - a.n).slice(0, BUNCHES);
  }

  /** A barrage shell lands on (x, y, z): the blast, and every zombie up top within reach of it dies (`all`: anywhere). */
  private shellOnZombies(x: number, y: number, z: number, all = false) {
    this.host.broadcast('boom', [-1, 0, 0, round(x), round(y), round(z), 0]);
    this.host.broadcast('zshell', [1, round(x), round(y), round(z)]);
    const h = this.horde;
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead || !this.upTop(i)) continue;
      if (!all && Math.hypot(h.x[i]! - x, h.z[i]! - z) > BUNCH_R + 1.5) continue;
      this.damage(i, 99999, false, 0, { x: h.x[i]!, y: h.y[i]! + 1, z: h.z[i]! });
    }
  }

  /** It lands: everyone and everything up top dies, the crate goes, the exits shut. */
  private barrageLands() {
    this.horde.lockBreaches(false);
    for (const t of this.tgt) this.award(t.id, PTS.wave); // the wave's over now
    for (const p of this.host.humans()) {
      if (!p.alive || !upTopAt(p.body.feet.x, p.body.feet.y, p.body.feet.z)) continue;
      this.host.broadcast('boom', [-1, 0, 0, round(p.body.feet.x), round(p.body.feet.y), round(p.body.feet.z), 0]);
      this.bleed(p.id);
      this.host.notice(`${p.name} was caught in the barrage`);
    }
    // The stuck ones down in the trenches go too: quietly when they're well away from everyone (nobody sees it), and
    // dropping dead when they're close (owner, 2026-12-18: waves VIII to X ran into each other; the stragglers near
    // you used to live on into the break). No points either way. The break is a break.
    const h = this.horde;
    let left = 0;
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead || this.upTop(i)) continue;
      if (i === this.finMajor) continue;
      if (this.tgt.some((t) => Math.hypot(t.x - h.x[i]!, t.z - h.z[i]!) < 15)) this.damage(i, 99999, false, 0, { x: h.x[i]!, y: h.y[i]! + 1, z: h.z[i]! });
      else h.remove(i);
      left++;
    }
    console.log(`[zombies] wave ${this.wave} cleared at ${Math.round(this.waveT)} s (${left} stragglers below ground cleared)`);
    // The dead up top: a shell on each bunch of them, one after another over the spread (tickBarrage).
    this.barrageHits = this.surfaceBunches().map((c, k, all) => ({ ...c, t: (k / Math.max(1, all.length)) * BARRAGE.spread * 0.9 }));
    if (this.air) {
      const a = this.air;
      if (a.stage === 'ground') this.host.broadcast('boom', [-1, 0, 0, round(a.x), round(a.y), round(a.z), 0]);
      this.air = null;
      this.host.broadcast('zair', [2]);
    }
    let changed = false;
    for (let e = 0; e < this.exitIdx.length; e++) {
      if (!this.exitOpen[e]) continue;
      if (this.someoneIn(this.layout.gates[this.exitIdx[e]!]!.box)) { this.toShut.add(e); continue; }
      this.exitOpen[e] = 0;
      this.applyExit(e);
      changed = true;
    }
    if (changed) this.host.broadcast('zstate', this.stateMsg());
  }

  // ---- the wave: the horde director --------------------------------------------------------------------------------

  /** /killall (cheats): every zombie up right now dies; the wave goes on. How many died. */
  cheatKillAll(): number {
    const h = this.horde;
    let n = 0;
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead) continue;
      this.damage(i, 99999, false, 0, { x: h.x[i]!, y: h.y[i]! + 1, z: h.z[i]! });
      n++;
    }
    return n;
  }

  /** /wave n (cheats): clear the field and start wave n now (the generator wait and the break are skipped). */
  cheatWave(n: number): boolean {
    if (this.over >= 0) return false;
    for (let i = 0; i < this.horde.cap; i++) this.horde.remove(i);
    this.plan = [];
    if (this.barrageT >= 0) {
      this.barrageT = -1;
      this.barrageShells = 0;
      this.host.broadcast('zbar', [0]);
    }
    this.barrageAfter = -1;
    this.barrageHits.length = 0;
    this.horde.lockBreaches(false);
    this.wave = Math.max(0, Math.round(n) - 1);
    this.startWave();
    this.host.broadcast('zhud', this.hudMsg());
    return true;
  }

  /**
   * Plan a wave (owner, ZOMBIES.md → The horde director): ~70 % in surges of 15–30 that climb out together at one spot,
   * 15–25 s apart and each from a new direction; ~30 % loners from anywhere in between. Every 10th wave the Major comes
   * with the second surge.
   */
  private startWave() {
    this.wave++;
    this.airAt = this.wave >= AIRDROP.fromWave ? AIRDROP.at[0] + Math.random() * (AIRDROP.at[1] - AIRDROP.at[0]) : -1;
    this.horde.wave = this.wave;
    this.waveT = 0;
    this.planWave(this.waveSize(), 0);
    this.phase = 'wave';
    this.host.respawnDead();
    for (const r of this.repairs.values()) r.paid = 0; // a fresh 20 paid planks each wave
    this.ready.clear();
    if (this.majorWave()) this.host.notice('The Major');
  }

  /** Every 10th wave has the Major, except the finale's wave (owner, 2026-12-18: he's the finale's boss). */
  private majorWave(): boolean {
    return this.wave % 10 === 0 && this.wave !== FINALE.wave;
  }

  /** How many dead this wave brings. */
  private waveSize(): number {
    const players = Math.max(1, this.tgt.length);
    // 3x the zombies at about a third of the health (owner, after Z1). Past wave LATE_FROM the count grows only
    // LATE_STEP a wave, not 8 (owner, 2026-12-17: the tougher kinds that come in later make up the difference).
    const size = (w: number) => Math.round(3 * (10 + 8 * Math.min(w, LATE_FROM) + LATE_STEP * Math.max(0, w - LATE_FROM)) * (0.6 + 0.2 * players));
    // The Crossing's wave is lighter than the one before it (owner, 2026-12-17: a new area to get used to, and the
    // Gassers to meet).
    return this.wave === this.crossWave ? Math.round(size(this.wave - 1) * CROSS_WAVE_SIZE) : size(this.wave);
  }

  /** The wave's spawns, from waveT `t0` on (nothing new before then). */
  private planWave(size: number, t0: number) {
    this.leftover = Math.max(2, Math.min(5, Math.round(size * 0.15)));
    const loners = Math.round(size * 0.3);
    let inSurges = size - loners;
    this.plan = [];
    this.surges = [];
    const surgeCount = Math.max(1, Math.round(inSurges / 22.5));
    const gap = Math.max(10, Math.min(25, 26 - surgeCount * 1.2));
    let t = t0 + 2;
    for (let g = 0; g < surgeCount; g++) {
      const n = g === surgeCount - 1 ? inSurges : Math.min(inSurges, 15 + Math.floor(Math.random() * 16));
      inSurges -= n;
      this.surges.push({ x: 0, y: 0, z: 0, placed: false });
      for (let k = 0; k < n; k++) this.plan.push({ at: t + k * 0.1, kind: this.pickKind(false), group: g });
      if (g === 1 && this.majorWave()) this.plan.push({ at: t + 0.5, kind: 'major', group: g });
      t += gap * (0.75 + Math.random() * 0.5);
      if (inSurges <= 0) break;
    }
    if (this.majorWave() && surgeCount < 2) this.plan.push({ at: t, kind: 'major', group: -1 });
    const span = t - t0 + 8;
    for (let k = 0; k < loners; k++) this.plan.push({ at: t0 + 1 + Math.random() * span, kind: this.pickKind(false), group: -1 });
    this.plan.sort((a, b) => a.at - b.at);
    this.lullUntil = t0;
  }

  /** A random zombie up on the surface (for the shells), or null. */
  private randomSurfaceZombie(): { x: number; y: number; z: number } | null {
    const h = this.horde;
    const start = Math.floor(Math.random() * h.cap);
    for (let n = 0; n < h.cap; n++) {
      const i = (start + n) % h.cap;
      const st = h.state[i];
      if (st === ZState.Free || st === ZState.Dead || st === ZState.Rise || h.y[i]! <= EXPOSED_Y) continue;
      return { x: h.x[i]!, y: h.y[i]!, z: h.z[i]! };
    }
    return null;
  }

  private tickWave(dt: number) {
    const h = this.horde;
    this.waveT += dt;
    if (this.airAt >= 0 && this.waveT >= this.airAt) {
      this.airAt = -1;
      this.launchAirdrop();
    }
    const cap = this.cap();
    // Due spawns, while there's room under the cap (the rest wait their turn).
    while (this.plan.length && this.plan[0]!.at <= this.waveT && this.waveT >= this.lullUntil && h.alive < cap && this.tgt.length) {
      const p = this.plan[0]!;
      if (!this.spawnPlanned(p)) {
        p.at += 0.5; // nowhere to put it right now: try again shortly
        this.plan.sort((a, b) => a.at - b.at);
        break;
      }
      this.plan.shift();
    }
    // The north's guns draw more of them (MG_PRESSURE): packs far out in no-man's-land, by how many are on the guns.
    this.mgPressT -= dt;
    if (this.cross === 2 && this.plan.length && this.waveT >= this.lullUntil && this.mgPressT <= 0) {
      this.mgPressT = MG_PRESSURE.every;
      const gunners = this.mgs.filter((m) => m.gunner && this.tgt.some((t) => t.id === m.gunner)).length;
      let down = 0;
      for (let i = 0; i < h.cap; i++) if (h.state[i] !== ZState.Free && h.state[i] !== ZState.Dead && !this.upTop(i)) down++;
      const alive = Math.max(1, this.host.humans().filter((p) => p.alive).length);
      const ease = Math.max(0, 1 - down / MG_PRESSURE.full[Math.min(alive, MG_PRESSURE.full.length) - 1]!);
      const n = Math.round((MG_PRESSURE.base + MG_PRESSURE.per * gunners) * ease);
      if (n > 0) {
        const nav = h.nav;
        let cx = 0, cz = 0;
        for (let tries = 0; tries < 30; tries++) {
          const k = this.randomSurfaceNode();
          if (k >= 0 && nav.pz[k]! >= MG_PRESSURE.z[0] && nav.pz[k]! <= MG_PRESSURE.z[1]) { cx = nav.px[k]!; cz = nav.pz[k]!; break; }
        }
        for (let j = 0; j < n && h.alive < cap; j++) {
          const a = Math.random() * Math.PI * 2, r = Math.random() * 4;
          const k = nav.nearest(cx + Math.sin(a) * r, 0, cz + Math.cos(a) * r);
          if (k >= 0 && this.isSurface[k]) this.spawnAt(this.pickKind(false), nav.px[k]!, nav.py[k]!, nav.pz[k]!);
        }
      }
    }
    // Exposed players: lone zombies keep climbing out of the craters near them (not in the lull after the seal).
    this.exposedT -= dt;
    if (this.exposedT <= 0 && this.waveT >= this.lullUntil) {
      this.exposedT = 4.5;
      const out = this.inOpen;
      if (out.length && h.alive < cap) {
        const t = out[Math.floor(Math.random() * out.length)]!;
        this.spawnAround(t, this.pickKind(true), 8, 16);
      }
    }
    // Wave end: all spawned, no big one alive, none close to anyone, only a handful of small fry left.
    if (this.plan.length) return;
    // Owner, 2026-12-16: up top, a handful of small fry may be left (the barrage takes them); in the trenches, none
    // that are still getting somewhere (the stuck ones don't count: the barrage clears those away).
    let small = 0;
    for (let i = 0; i < h.cap; i++) {
      const st = h.state[i];
      if (st === ZState.Free || st === ZState.Dead) continue;
      if (BIG.has(ZOMBIE_STATS[h.kind[i]!]!.id)) return;
      // One still close to someone (owner): they're busy fighting it, so the wave isn't over yet.
      for (const t of this.tgt) {
        const dx = h.x[i]! - t.x, dz = h.z[i]! - t.z;
        if (dx * dx + dz * dz < DANGER_R * DANGER_R && Math.abs(h.y[i]! - t.y) < 4) return;
      }
      if (this.upTop(i)) small++;
      else if (!this.stuck(i)) return;
    }
    if (small <= this.leftover) {
      this.phase = 'break';
      this.breakT = BREAK;
      this.startBarrage(); // (it takes the airdrop with it; the wave's points come when it lands)
      if (this.wave >= FINALE.wave && this.fin === FIN_NONE && this.cross === 2) {
        this.fin = FIN_GEN;
        this.host.broadcast('zfin', this.finMsg());
        this.host.notice('Start the generator by the command dugout. It powers the field telephone');
      }
      if (this.wave >= GENERATOR.fromWave && this.power === POWER_DEAD) {
        this.power = POWER_READY;
        this.host.broadcast('zstate', this.stateMsg());
        this.host.notice('Start the generator by the bunker door. The next wave waits for it');
      }
    }
  }

  /** A zombie with no way to anyone, or one that hasn't gained ground on its way for STUCK_FOR s. */
  private stuck(i: number): boolean {
    const h = this.horde;
    if (h.state[i] !== ZState.Chase) return false; // fighting, climbing, rising, charging: getting somewhere
    const node = h.node[i]!;
    return node < 0 || h.flow.dist[node] === Infinity || this.sinceProgress[i]! > STUCK_FOR;
  }

  private pickKind(exposedTarget: boolean): string {
    // Hunting someone in the open: twice the sprinters (once they exist).
    if (exposedTarget && this.wave >= 3 && Math.random() < 0.2) return 'sprinter';
    // No crawlers from wave VI on (the north: owner, 2026-12-19, they're a pain from the machine guns; the finale's
    // own mix, FIN_MIX, still has them).
    const ok = (k: string, from: number) => this.wave >= from && !(k === 'crawler' && this.wave >= 6);
    let total = 0;
    for (const [k, w, from] of MIX) if (ok(k, from)) total += w;
    let r = Math.random() * total;
    for (const [k, w, from] of MIX) {
      if (!ok(k, from)) continue;
      if ((r -= w) <= 0) return k;
    }
    return 'shambler';
  }

  /**
   * The player a surge goes for (owner: the weakest point): someone exposed, else someone on their own (15 m+ from the
   * rest), else anyone.
   */
  private surgeTarget(): { t: { id: number; x: number; y: number; z: number }; exposed: boolean } {
    const out = this.inOpen;
    if (out.length) return { t: out[Math.floor(Math.random() * out.length)]!, exposed: true };
    let lone: (typeof this.tgt)[number] | null = null, far = 15;
    for (const a of this.tgt) {
      let near = Infinity;
      for (const b of this.tgt) if (a !== b) near = Math.min(near, Math.hypot(a.x - b.x, a.z - b.z));
      if (near !== Infinity && near > far) { far = near; lone = a; }
    }
    return { t: lone ?? this.tgt[Math.floor(Math.random() * this.tgt.length)]!, exposed: false };
  }

  private spawnPlanned(p: Planned): boolean {
    // The Major climbs out of the central crater (ZOMBIES.md), wherever his surge comes from.
    if (p.kind === 'major') return this.spawnAt('major', MAJOR.from[0], MAJOR.from[1], MAJOR.from[2]);
    if (this.gasWall && p.kind === 'gasser') {
      const s = p.group >= 0 ? this.surges[p.group] : undefined;
      const t = this.tgt[Math.floor(Math.random() * this.tgt.length)]!;
      return this.spawnFromGas(s?.placed ? s.x : t.x);
    }
    if (p.group < 0) {
      const t = this.tgt[Math.floor(Math.random() * this.tgt.length)]!;
      return this.spawnAround(t, p.kind, 15, 30);
    }
    const s = this.surges[p.group]!;
    if (!s.placed) {
      // Place the surge: 25–40 m from its target (12–25 if they're exposed), turned well away from the last surge.
      const { t, exposed } = this.surgeTarget();
      const pt = this.pickSpot(t, exposed ? 12 : 25, exposed ? 25 : 40, this.lastBearing + Math.PI * (0.5 + Math.random()));
      if (!pt) return false;
      s.x = pt.x; s.y = pt.y; s.z = pt.z;
      s.placed = true;
      this.lastBearing = Math.atan2(pt.x - t.x, pt.z - t.z);
      if (exposed && p.kind === 'shambler' && Math.random() < 0.2) p.kind = 'sprinter';
    }
    // Members climb out within ~3 m of the surge's spot.
    const nav = this.horde.nav;
    for (let tries = 0; tries < 6; tries++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 4.5;
      const k = nav.nearest(s.x + Math.sin(a) * r, s.y, s.z + Math.cos(a) * r);
      if (k < 0 || !this.isSurface[k]) continue;
      return this.spawnAt(p.kind, nav.px[k]!, nav.py[k]!, nav.pz[k]!);
    }
    return this.spawnAt(p.kind, s.x, s.y, s.z); // the surge spot itself is a surface node
  }

  /** A walkable point `dMin`–`dMax` from `t`, ideally near `bearing`, and not closer than `dMin` to anyone. */
  private pickSpot(t: { x: number; z: number }, dMin: number, dMax: number, bearing?: number): { x: number; y: number; z: number } | null {
    const nav = this.horde.nav;
    // After the Crossing everything comes from the south (randomSurfaceNode), so the distances are only a preference:
    // from the north spawn trench, no-man's-land is all over 40 m away.
    const north = this.cross === 2;
    let best: { x: number; y: number; z: number } | null = null, bestScore = Infinity;
    for (let tries = 0; tries < 40; tries++) {
      const n = this.randomSurfaceNode();
      if (n < 0) break;
      const x = nav.px[n]!, y = nav.py[n]!, z = nav.pz[n]!;
      const d = Math.hypot(x - t.x, z - t.z);
      if (d < (north ? dMin * 0.6 : dMin) || (!north && d > dMax)) continue;
      let near = Infinity;
      for (const o of this.tgt) near = Math.min(near, Math.hypot(o.x - x, o.z - z));
      if (near < dMin * (north ? 0.5 : 0.8)) continue;
      let score = Math.random() + (d > dMax ? (d - dMax) / 5 : 0);
      if (bearing !== undefined) {
        const b = Math.atan2(x - t.x, z - t.z);
        score += Math.abs(Math.atan2(Math.sin(b - bearing), Math.cos(b - bearing)));
      }
      if (score < bestScore) { bestScore = score; best = { x, y, z }; }
    }
    return best;
  }

  private spawnAround(t: { x: number; z: number }, kind: string, dMin: number, dMax: number): boolean {
    if (this.gasWall && kind === 'gasser') return this.spawnFromGas(t.x);
    const pt = this.pickSpot(t, dMin, dMax);
    return !!pt && this.spawnAt(kind, pt.x, pt.y, pt.z);
  }

  /** `hold`: it climbs out and stands its ground (the barrage's dead: Horde.hold). */
  private spawnAt(kind: string, x: number, y: number, z: number, hold = false): boolean {
    const k = this.horde.nav.nearest(x, y, z);
    if (k < 0 || !this.openSky[k]) return false; // never under a roof (a tunnel, the bunker, a dugout)
    const i = this.horde.spawn(zombieKindIndex(kind), x, y, z, kind !== 'major', hold);
    if (i < 0) return false;
    this.lastSpawn = i;
    this.decoys.delete(i); // (a new one in the slot: not a decoy, not at a nest)
    this.nestAt.delete(i);
    this.seeds[i] = this.seedSeq++;
    this.deadT[i] = 0;
    this.bestDist[i] = Infinity;
    this.sinceProgress[i] = 0;
    return true;
  }

  /**
   * Once a second: a zombie that can't reach anyone, is far from everyone, or hasn't gained ground on its route in
   * STUCK_AFTER seconds is removed and a fresh one of the same kind climbs out nearer the players.
   */
  private recycle(dt: number) {
    const h = this.horde;
    // (Not while the barrage comes: the way in is shut, so everything up top looks stuck, and they'd be pulled out and
    // climb out again and again before it landed: owner, 2026-12-17.)
    if (this.barrageT >= 0) return;
    this.checkT -= dt;
    const step = this.checkT <= 0;
    if (step) this.checkT = 1;
    for (let i = 0; i < h.cap; i++) {
      const st = h.state[i];
      if (st !== ZState.Chase) continue;
      // Never the Major (owner, 2026-12-18: he'd vanish and a fresh one climb out across the map, at his usual health),
      // nor the ones that stand their ground (the barrage's decoys, the helicopter's fodder).
      if (ZOMBIE_STATS[h.kind[i]!]!.id === 'major' || h.hold[i]) continue;
      const node = h.node[i]!;
      const d = node >= 0 ? h.flow.dist[node]! : Infinity;
      if (d < this.bestDist[i]! - 2) { this.bestDist[i] = d; this.sinceProgress[i] = 0; }
      else this.sinceProgress[i]! += dt;
      if (!step || !this.tgt.length || h.flow.version === 0) continue;
      let near = Infinity;
      for (const t of this.tgt) near = Math.min(near, Math.hypot(t.x - h.x[i]!, t.z - h.z[i]!));
      if (near < 6) { this.sinceProgress[i] = 0; continue; } // in the fight: never recycled
      if (d === Infinity || near > TOO_FAR || this.sinceProgress[i]! > STUCK_AFTER) {
        const kind = ZOMBIE_STATS[h.kind[i]!]!.id;
        h.remove(i);
        const t = this.tgt[Math.floor(Math.random() * this.tgt.length)]!;
        if (!this.spawnAround(t, kind, 20, 35)) this.plan.unshift({ at: this.waveT, kind, group: -1 });
      }
    }
  }

  /**
   * Nearest zombie a ray hits before `maxT` (rotated boxes: head, body; scaled per kind; a crawler lies flat).
   * `pad` widens the boxes (knife swings).
   */
  private pierceHits: { i: number; t: number; head: boolean }[] = [];
  /** Every zombie along the ray (nearest first, at most `max`): shotgun pellets go through the crowd. */
  rayHitAll(o: Vec3, d: Vec3, maxT: number, max: number): readonly { i: number; t: number; head: boolean }[] {
    const out = this.pierceHits;
    out.length = 0;
    let t0 = 0;
    // Walk along: find the nearest, then the nearest past it, and so on (a handful at most).
    for (let k = 0; k < max; k++) {
      const hit = this.rayHit(o, d, maxT, 0, t0, out);
      if (!hit) break;
      out.push(hit);
      t0 = hit.t;
    }
    return out;
  }

  rayHit(o: Vec3, d: Vec3, maxT: number, pad = 0, minT = 0, skip: readonly { i: number }[] = []): { i: number; t: number; head: boolean } | null {
    const h = this.horde;
    let best: { i: number; t: number; head: boolean } | null = null;
    for (let i = 0; i < h.cap; i++) {
      const st = h.state[i];
      if (st === ZState.Free || st === ZState.Dead || h.underground(i)) continue;
      const kind = ZOMBIE_STATS[h.kind[i]!]!.id;
      const s = SCALE[kind] ?? 1;
      // Into the zombie's frame (feet at 0, facing −Z), unscaled.
      const c = Math.cos(-h.yaw[i]!), sn = Math.sin(-h.yaw[i]!);
      const rx = o.x - h.x[i]!, ry = o.y - h.y[i]!, rz = o.z - h.z[i]!;
      const lx = (rx * c + rz * sn) / s, ly = ry / s, lz = (-rx * sn + rz * c) / s;
      const dx = d.x * c + d.z * sn, dy = d.y, dz = -d.x * sn + d.z * c;
      if (Math.hypot(lx, lz) - 4 > maxT / s) continue; // far away: skip the box math
      const p = pad / s;
      const [head, body] = BOXES[kind] ?? BOXES.default!;
      const th = rayBox(lx, ly, lz, dx, dy, dz, head, p);
      const tb = rayBox(lx, ly, lz, dx, dy, dz, body, p);
      const tl = th !== null && (tb === null || th <= tb) ? th : tb;
      if (tl === null) continue;
      const tw = tl * s;
      if (tw < maxT && tw >= minT && (!best || tw < best.t) && !skip.some((s) => s.i === i)) best = { i, t: tw, head: tl === th };
    }
    return best;
  }

  /** Damage a zombie. Returns true if it died. `fromYaw` = the shooter's yaw (which way it falls). */
  /** A headshot's multiplier on zombie `i` from a gun that would deal `mul` (capped for some kinds: ZOMBIE_HEADSHOT_CAP). */
  headMul(i: number, mul: number): number {
    const cap = ZOMBIE_HEADSHOT_CAP[ZOMBIE_STATS[this.horde.kind[i]!]?.id ?? ''];
    return cap === undefined ? mul : Math.min(mul, cap);
  }

  damage(i: number, amount: number, head: boolean, fromYaw: number, at: Vec3, by?: { id: number; knife: boolean; mg?: boolean }): boolean {
    const h = this.horde;
    if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead || h.underground(i)) return false;
    if (i === this.finMajor && (this.majorIn < 2 || this.majorIn === 4)) return false; // climbing out, or changing weapons
    // The finale Major's pace (FINALE.bossCap): a cap on each hit and a budget that refills over the fight. (Not the
    // scripted kills, 99999: the dev's clear.)
    if (i === this.finMajor && amount < 99999) {
      const c = FINALE.bossCap, rate = this.finMajorMax / c.minFight;
      this.bossBudget = Math.min(rate * c.burst, this.bossBudget + rate * Math.max(0, this.finT - this.bossBudgetT));
      this.bossBudgetT = this.finT;
      amount = Math.min(amount, c.hit, this.bossBudget);
      this.bossBudget -= amount;
    }
    const dealt = Math.min(amount, Math.max(0, h.hp[i]!));
    h.hp[i]! -= amount;
    if (i === this.finMajor && by) this.threat.set(by.id, (this.threat.get(by.id) ?? 0) + dealt * MAJOR_AGGRO.perDmg);
    this.host.broadcast('zev', [10, i, round(at.x), round(at.y), round(at.z), head ? 1 : 0]);
    const ptsMul = (by?.mg ? MG_POINTS : 1) * (this.decoys.has(i) ? DECOY.points : 1); // (the guns and the barrage's decoys pay less)
    if (by) this.hitPts.set(by.id, (this.hitPts.get(by.id) ?? 0) + (dealt / HP_PER_POINT) * ptsMul);
    if (h.hp[i]! > 0) return false;
    if (by) {
      this.award(by.id, Math.round((by.knife ? PTS.knife : PTS.kill) * ptsMul));
      const s = this.stat(by.id);
      s.kills++;
      if (head) s.heads++;
    }
    h.kill(i);
    this.deadT[i] = 0;
    this.kills++;
    // At a barricade they fall back, off it, and the body goes sooner (owner, 2026-12-18: they fell on their faces over
    // the planks and blocked the view): dir 2.
    const atBreach = this.layout.breaches.some((b) => Math.hypot(b.x - h.x[i]!, b.z - h.z[i]!) < 2.4 && Math.abs(h.y[i]! - b.y) < 2.5);
    const dir = atBreach ? 2 : Math.cos(h.yaw[i]! - fromYaw) > 0 ? 1 : -1;
    // The head only comes off now and then (owner): most fall with it on, so you can't be sure they're done.
    const pop = head && Math.random() < HEAD_POP;
    this.host.broadcast('zev', [9, i, pop ? 1 : 0, dir]);
    if (ZOMBIE_STATS[h.kind[i]!]!.id === 'gasser') {
      this.gas.push({ x: h.x[i]!, y: h.y[i]!, z: h.z[i]!, t: GAS_CLOUD.time, tick: 0 });
      // Every cloud, to everyone (owner, 2026-12-16: drawn off the death animation, some never showed).
      this.host.broadcast('zgc', [round(h.x[i]!), round(h.y[i]!), round(h.z[i]!)]);
    }
    return true;
  }

  // ---- stims (owner, 2026-12-17) ---------------------------------------------------------------------------------------

  /** /give stim (cheats): one more stim; how many they have now, or −1 if they were full. */
  cheatStim(id: number): number {
    return this.giveStim(id) ? (this.stims.get(id) ?? 0) : -1;
  }

  /** /finale (cheats): straight to the finale; 'boss' straight to the Major. */
  cheatFinale(arg: string): boolean {
    if (this.over >= 0) return false;
    if (arg === 'south' || arg === 'north') return this.cheatCheckpoint(arg);
    this.devFinale('boss');
    return true;
  }

  /** One more stim for player `id` (up to STIMS.max); false if they're full. */
  private giveStim(id: number): boolean {
    const n = this.stims.get(id) ?? 0;
    if (n >= STIMS.max) return false;
    this.stims.set(id, n + 1);
    this.sendStims(id);
    return true;
  }

  /** 'zstim' [stims carried, taken yours from the medical supplies 0/1]. */
  private sendStims(id: number) {
    this.host.sendTo(id, 'zstim', [this.stims.get(id) ?? 0, this.medTaken.has(id) ? 1 : 0]);
  }

  // ---- the finale (owner, 2026-12-15 → ZOMBIES.md "The finale"; built 2026-12-17) ------------------------------------

  /** 'zfin' [stage, ...]: the finale's stage (FIN_*), for the second generator, the telephone, the sirens and the gas. */
  private finMsg(): number[] {
    return [this.fin];
  }

  /** Someone started the second generator: the field telephone has power. */
  private startFinaleGen(p: ZPlayer) {
    if (this.fin !== FIN_GEN) return;
    this.fin = FIN_PHONE;
    this.host.broadcast('zfin', this.finMsg());
    this.host.notice(`${p.name} started the generator. Crank the field telephone in the command dugout`);
  }

  /**
   * Someone got through on the field telephone: the sirens go, the gas over the south clears, the shelling stops, and
   * the collapse in the bunker's roof opens onto the crater. No clock (owner, 2026-12-19): the quiet lasts until
   * everyone standing is up top; then the bunker's boarded up, and the Major comes.
   */
  private crankPhone(p: ZPlayer | null) {
    if (this.fin !== FIN_PHONE) return;
    this.fin = FIN_QUIET;
    this.finT = 0;
    // The quiet is quiet: whatever was left of the dead goes.
    const h = this.horde;
    for (let i = 0; i < h.cap; i++) if (h.state[i] !== ZState.Free) h.remove(i);
    this.plan = [];
    this.gas.length = 0;
    // The way up: the collapse in the bunker's roof (the north exits work too, open or shut).
    const c = this.layout.gates.findIndex((g) => g.id === 'collapse');
    if (c >= 0) this.openGate(c);
    const nd = this.layout.gates.findIndex((g) => g.id === 'bunker-north');
    if (nd >= 0 && this.northShut) this.openGate(nd); // (and the bunker's north door again, to get to it)
    this.host.broadcast('zfin', this.finMsg());
    this.host.broadcast('zfog', [3]); // the gas clears
    this.host.notice(p ? `${p.name} called in the chopper` : 'The chopper is called in'); // (short: the title says the rest)
  }

  private tickFinale(dt: number) {
    const h = this.horde;
    this.tickBunkerFinale();
    if (this.fin === FIN_QUIET) {
      // Until everyone standing is up top and the bunker's boarded up behind them (tickBunkerFinale), however long.
      if (!this.bunkerShut) return;
      this.fin = FIN_BOSS;
      this.finT = 0;
      this.finSpawned = 0;
      // The horde waits for him: his entrance, then FINALE.entrance.hordeAfter more (owner, 2026-12-18).
      const e = FINALE.entrance;
      this.finSpawnT = e.stir + e.rise + e.scream + e.hordeAfter;
      this.majorIn = 0;
      this.phase = 'wave';
      this.waveT = 0;
      this.lullUntil = 0;
      this.host.respawnDead(); // everyone for the last fight
      this.host.broadcast('zfin', this.finMsg());
      // Something stirs under the crater (a sound from there, the ground shaking: everyone looks).
      this.host.broadcast('zmajor', [0, MAJOR.from[0], MAJOR.from[1], MAJOR.from[2]]);
      this.host.notice('The ground is shaking by the crater');
      return;
    }
    this.finT += dt;
    this.waveT += dt;
    if (this.fin === FIN_BOSS) {
      this.majorEntrance();
      this.tickMajorAggro(dt);
      if (this.majorIn === 3 || this.majorIn === 5) this.tickMajorReach(dt);
      this.tickMajorPhase(dt);
      if (this.majorIn === 0) { /* not up yet */ }
      else if (this.finMajor < 0) this.spawnFinMajor();
      else if (h.state[this.finMajor] === ZState.Dead || h.state[this.finMajor] === ZState.Free) {
        this.fin = FIN_EXTRACT;
        this.finMajor = -1;
        this.host.broadcast('zfin', this.finMsg());
        this.host.notice('The Major is dead. Get to the helicopter');
        if (this.heli) this.heli.stage = 'land';
      }
      if (!this.heli && this.finT >= FINALE.heliAfter) this.heliArrives();
    } else if (this.fin === FIN_EXTRACT) {
      if (!this.heli) this.heliArrives(true);
      const hl = this.heli!;
      if (hl.stage !== 'land' && hl.stage !== 'landed') hl.stage = 'land';
      // Everyone standing at the helicopter (the downed are carried): extracted.
      if (hl.stage === 'landed' && this.tgt.length && this.tgt.every((t) => Math.hypot(t.x - FINALE.land[0], t.z - FINALE.land[1]) <= FINALE.board && t.y > -1.2)) {
        this.extracted();
        return;
      }
    }
    // The horde: FINALE.horde of them climb out fast, then a steady trickle until it's over.
    this.finSpawnT -= dt;
    const cap = Math.min(this.cap(), FIN_CAP + FIN_CAP_PER * Math.max(0, this.tgt.length - 1));
    if (!this.finChurn && this.heli && this.finT - this.heliSince > 3 && (this.finT - this.heliSince > FIN_CHURN.after || h.alive < cap * FIN_CHURN.low)) this.finChurn = true;
    const upTo = this.finChurn ? Math.round(cap * FIN_CHURN.fill) : cap;
    let n = 0;
    while (this.finSpawnT <= 0 && h.alive < upTo && this.tgt.length && n++ < 4) {
      this.finSpawnT += this.finChurn ? 1 / FIN_CHURN.rate : this.finSpawned < FINALE.horde ? 1 / FIN_RATE : 1 / FIN_TRICKLE;
      const t = this.tgt[Math.floor(Math.random() * this.tgt.length)]!;
      if (this.spawnAround(t, finKind(), 14, 34)) this.finSpawned++;
    }
    if (this.finSpawnT < 0) this.finSpawnT = 0;
    this.tickFodder(dt);
    this.tickHeli(dt);
    this.tickHeliDrop(dt);
  }

  /**
   * The helicopter's ammo drop (FINALE.heliDrop): once, in the Major's second phase, a crate pushed out of its door
   * falls straight down onto firm ground under it. 'zair' [5, x, y, z, from y]: it falls from the helicopter.
   */
  private tickHeliDrop(dt: number) {
    const hl = this.heli, D = FINALE.heliDrop;
    if (this.heliDropped || this.majorIn !== 5 || !hl || hl.stage !== 'circle' || this.air) return;
    this.heliDropT += dt;
    if (this.heliDropT < D.after) return;
    const nav = this.horde.nav, i = this.finMajor, h = this.horde;
    const k = nav.nodeAt(hl.x, hl.z, groundHeight(hl.x, hl.z), 1, 1);
    if (k < 0 || !this.isSurface[k]) return; // (over a trench: a moment later, it's still circling)
    const x = nav.px[k]!, y = nav.py[k]!, z = nav.pz[k]!;
    if (Math.abs(x) > DEEP_MUD.x - 1 || (Math.abs(x) < 4.5 && Math.abs(z) < 1.5)) return; // (not the deep mud, not the collapse)
    if (i >= 0 && Math.hypot(h.x[i]! - x, h.z[i]! - z) < D.clear) return;
    this.heliDropped = true;
    const from = Math.max(y + 3, hl.y - 1);
    const fall = Math.sqrt((2 * (from - y)) / 9.8);
    this.air = { stage: 'fall', t: 0, x, y, z, heli: true, fall };
    this.host.broadcast('zair', [5, round(x), round(y), round(z), round(from)]);
    this.host.notice('Ammo drop from the chopper');
  }

  /**
   * The finale Major's entrance (FINALE.entrance): after the stir he climbs out of the crater (can't be hurt while he's
   * down there), stands and screams (he can be shot now), then comes for them.
   */
  private majorEntrance() {
    const e = FINALE.entrance, h = this.horde, i = this.finMajor;
    if (this.majorIn === 0) {
      if (this.finT < e.stir) return;
      this.spawnFinMajor();
      if (this.finMajor < 0) return; // try again next tick
      this.majorIn = 1;
      this.host.broadcast('zmajor', [1, this.finMajor]);
    } else if (this.majorIn === 1) {
      if (i < 0 || h.state[i] === ZState.Rise) return;
      // Up: he stands there and screams.
      this.majorIn = 2;
      h.stand(i, e.scream);
      this.host.broadcast('zmajor', [2, i]); // (his title comes with the music after the scream: the client, owner 2026-12-19)
    } else if (this.majorIn === 2) {
      if (i < 0 || h.state[i] !== ZState.Rise) this.majorIn = 3;
    }
  }

  /**
   * The bunker in the finale (owner, 2026-12-19). Its north door shuts behind the squad once everyone standing is
   * through it (in the bunker or up top). Once everyone standing is up top, the bunker's boarded up for good (the north
   * door and the collapse) and every exit gate shuts and stays shut: the Major comes then (tickFinale). No clock: the
   * fight waits for the last one up.
   */
  private tickBunkerFinale() {
    if (this.bunkerShut || this.fin < FIN_QUIET || this.fin >= FIN_WON) return;
    const ps = this.host.humans().filter((p) => p.alive);
    const ids = ['bunker-north', 'collapse'].map((id) => this.layout.gates.findIndex((g) => g.id === id)).filter((i) => i >= 0);
    const nd = this.layout.gates.findIndex((g) => g.id === 'bunker-north');
    if (nd >= 0 && this.gateOpen[nd]) {
      const box = this.layout.gates[nd]!.box;
      const through = ps.every((p) => p.body.feet.z > box[5] + 0.6 || upTopAt(p.body.feet.x, p.body.feet.y, p.body.feet.z));
      if (through && !this.someoneIn(box)) {
        this.closeGate(nd);
        this.host.broadcast('zstate', this.stateMsg());
      }
    }
    if (ps.length && ps.every((p) => upTopAt(p.body.feet.x, p.body.feet.y, p.body.feet.z)) && !ids.some((i) => this.someoneIn(this.layout.gates[i]!.box))) {
      this.bunkerShut = true;
      for (const i of ids) this.closeGate(i);
      for (let e = 0; e < this.exitIdx.length; e++) {
        if (!this.exitOpen[e] || this.someoneIn(this.layout.gates[this.exitIdx[e]!]!.box)) continue;
        this.exitOpen[e] = 0;
        this.applyExit(e);
      }
      this.host.broadcast('zstate', this.stateMsg());
    }
  }

  /** The Major climbs out of the central crater (spawnAt picks his slot), slowly (FINALE.entrance.rise). */
  private spawnFinMajor() {
    if (!this.spawnAt('major', MAJOR.from[0], MAJOR.from[1], MAJOR.from[2])) return;
    const i = this.lastSpawn;
    this.finMajor = i;
    // His look comes from his seed (every client builds him from it): a random one, not the next in line, so he's not
    // the same Major every game (owner, 2026-12-18: always the torn half-face one; /finale made it worse).
    this.seeds[i] = 40000 + Math.floor(Math.random() * 25000); // (the snapshot carries 16 bits; ordinary seeds count up from 1)
    this.horde.hp[i] = this.horde.hp[i]! * FINALE.majorHp;
    this.finMajorMax = this.horde.hp[i]!;
    this.bossBudget = 0;
    this.bossBudgetT = this.finT;
    if (this.majorIn < 2) this.horde.stand(i, FINALE.entrance.rise);
  }

  /** The helicopter comes in from the north, high. */
  private heliArrives(near = false) {
    // (near: the Major went down before it got here: it was close, so it doesn't keep you waiting.)
    this.heliSince = this.finT;
    this.heli = { stage: 'in', x: 0, y: near ? 20 : 34, z: near ? -45 : -95, yaw: 0, a: -Math.PI / 2, burst: HELI.pause, shot: 0, sendT: 0, tx: 0, ty: 0, tz: 0, aim: 0, aimErr: 9, mark: -1, far: null, farT: 0 };
    this.host.notice('Air support is here');
  }

  /** Where the helicopter's spotlight points and what it circles: the Major (the landing spot once he's dead). */
  private heliFocus(): { x: number; y: number; z: number } {
    const i = this.finMajor, h = this.horde;
    if (i >= 0 && h.state[i] !== ZState.Dead && h.state[i] !== ZState.Free) return { x: h.x[i]!, y: h.y[i]!, z: h.z[i]! };
    return { x: FINALE.land[0], y: groundHeight(FINALE.land[0], FINALE.land[1]), z: FINALE.land[1] };
  }

  private tickHeli(dt: number) {
    const hl = this.heli;
    if (!hl) return;
    const f = this.heliFocus();
    // Its spotlight eases onto what it's watching.
    const k = Math.min(1, dt * 3);
    hl.tx += (f.x - hl.tx) * k; hl.ty += (f.y - hl.ty) * k; hl.tz += (f.z - hl.tz) * k;
    let gx: number, gy: number, gz: number;
    if (hl.stage === 'land' || hl.stage === 'landed') {
      const ground = groundHeight(FINALE.land[0], FINALE.land[1]);
      gx = FINALE.land[0]; gz = FINALE.land[1];
      const d = Math.hypot(gx - hl.x, gz - hl.z);
      // Over the spot first, then straight down.
      gy = d > 1.5 ? ground + 12 : ground;
      if (hl.stage === 'land' && d < 0.3 && hl.y - ground < 0.05) hl.stage = 'landed';
    } else {
      // Round the Major, its door (left side) facing him.
      hl.a += HELI.turn * dt;
      gx = f.x + Math.cos(hl.a) * HELI.r;
      gz = f.z + Math.sin(hl.a) * HELI.r;
      gy = groundHeight(gx, gz) + HELI.h;
      if (hl.stage === 'in' && Math.hypot(gx - hl.x, gz - hl.z) < 4) hl.stage = 'circle';
    }
    // Fly there (capped speed; slower going down to land).
    const dx = gx - hl.x, dy = gy - hl.y, dz = gz - hl.z, d = Math.hypot(dx, dz);
    const step = HELI.speed * dt * (hl.stage === 'land' ? Math.min(1.4, 0.35 + d / 10) : 1);
    if (d > 0.001) { const m = Math.min(1, step / d); hl.x += dx * m; hl.z += dz * m; }
    hl.y += Math.sign(dy) * Math.min(Math.abs(dy), (hl.stage === 'land' && d < 1.5 ? HELI.descend * Math.max(0.15, Math.min(1, Math.abs(dy) / 6)) : HELI.speed * 0.6) * dt);
    // Nose: along its way while flying in or landing; round the circle, the door towards the middle.
    const want = hl.stage === 'circle' ? Math.atan2(-(-Math.sin(hl.a)), -Math.cos(hl.a)) : d > 1 ? Math.atan2(-dx, -dz) : hl.yaw;
    hl.yaw += Math.atan2(Math.sin(want - hl.yaw), Math.cos(want - hl.yaw)) * Math.min(1, dt * 1.5);
    // The door gun: bursts at the outer horde while it circles (and while it waits on the ground).
    if (hl.stage === 'circle' || hl.stage === 'landed') {
      this.aimDoorGun(hl, dt);
      hl.burst -= dt;
      if (hl.burst < -HELI.burst) hl.burst = HELI.pause * (0.7 + Math.random() * 0.6);
      if (hl.burst < 0) {
        hl.shot -= dt;
        while (hl.shot <= 0) {
          hl.shot += 1 / HELI.rate;
          this.doorGunRound(hl);
        }
      }
    }
    hl.sendT -= dt;
    if (hl.sendT <= 0) {
      hl.sendT = 0.1;
      this.host.broadcast('zheli', [0, round(hl.x), round(hl.y), round(hl.z), round(hl.yaw), round(hl.tx), round(hl.ty), round(hl.tz), hl.stage === 'landed' ? 2 : hl.stage === 'land' ? 1 : 0]);
    }
  }

  private fodder = new Set<number>();
  private fodderT = 0;
  /** The helicopter's fodder (FODDER): kept topped up out in the deep mud while it's here. */
  private tickFodder(dt: number) {
    const h = this.horde;
    for (const i of this.fodder) if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead || !h.hold[i]) this.fodder.delete(i);
    if (!this.heli || this.fin >= FIN_WON) return;
    if ((this.fodderT -= dt) > 0 || this.fodder.size >= FODDER.n) return;
    this.fodderT = FODDER.every;
    const nav = h.nav;
    for (let tries = 0; tries < 8; tries++) {
      const x = (Math.random() < 0.5 ? -1 : 1) * (FODDER.x[0] + Math.random() * (FODDER.x[1] - FODDER.x[0]));
      const z = FODDER.z[0] + Math.random() * (FODDER.z[1] - FODDER.z[0]);
      const k = nav.nodeAt(x, z, 0, 1.5, 1.5);
      if (k < 0 || !this.isSurface[k]) continue;
      if (this.spawnAt(finKind() === 'crawler' ? 'crawler' : 'shambler', nav.px[k]!, nav.py[k]!, nav.pz[k]!, true)) this.fodder.add(this.lastSpawn);
      return;
    }
  }

  /** Can the door gun go for zombie i (the outer horde round the players, or its fodder out in the mud)? */
  private gunnable(i: number): boolean {
    const h = this.horde, st = h.state[i];
    if (i < 0 || st === ZState.Free || st === ZState.Dead || st === ZState.Rise || i === this.finMajor || h.underground(i)) return false;
    if (h.hold[i]) return this.fodder.has(i);
    let near = Infinity;
    for (const t of this.tgt) near = Math.min(near, Math.hypot(t.x - h.x[i]!, t.z - h.z[i]!));
    return near >= HELI.near && near <= HELI.far;
  }

  /**
   * The door gun's aim (owner, 2026-12-19: no snapping from target to target): a bearing that turns at most
   * DOOR_GUN_TURN rad a second. It stays on its mark till that's down, then takes whichever target is nearest to where
   * it already points (so it sweeps across the field), the outer horde before its fodder. With nothing about, it rakes
   * the far treeline (a spot out past the map near where it points, moving on every few seconds).
   */
  private aimDoorGun(hl: NonNullable<ZombieTest['heli']>, dt: number) {
    const h = this.horde;
    const bearing = (x: number, z: number) => Math.atan2(x - hl.x, z - hl.z);
    const off = (b: number) => Math.abs(Math.atan2(Math.sin(b - hl.aim), Math.cos(b - hl.aim)));
    if (!this.gunnable(hl.mark)) {
      hl.mark = -1;
      let best = Infinity;
      for (let i = 0; i < h.cap; i++) {
        if (!this.gunnable(i)) continue;
        const score = off(bearing(h.x[i]!, h.z[i]!)) + (h.hold[i] ? 0.8 : 0);
        if (score < best) { best = score; hl.mark = i; }
      }
    }
    let want: number;
    if (hl.mark >= 0) want = bearing(h.x[hl.mark]!, h.z[hl.mark]!);
    else {
      hl.farT -= dt;
      if (!hl.far || hl.farT <= 0) {
        const b = hl.aim + (Math.random() - 0.5) * 1.2, d = 55 + Math.random() * 25;
        hl.far = { x: hl.x + Math.sin(b) * d, z: hl.z + Math.cos(b) * d };
        hl.farT = 2.5 + Math.random() * 2.5;
      }
      want = bearing(hl.far.x, hl.far.z);
    }
    const diff = Math.atan2(Math.sin(want - hl.aim), Math.cos(want - hl.aim));
    hl.aim += Math.max(-DOOR_GUN_TURN * dt, Math.min(DOOR_GUN_TURN * dt, diff));
    hl.aimErr = Math.abs(Math.atan2(Math.sin(want - hl.aim), Math.cos(want - hl.aim)));
  }

  /**
   * One round from the door gun, along its aim (aimDoorGun): on its mark once the aim's on it (or the mud beside it,
   * now and then); till then into the ground along the way, walking onto it; with no mark, into the far treeline.
   */
  private doorGunRound(hl: NonNullable<ZombieTest['heli']>) {
    const h = this.horde;
    const best = hl.mark;
    if (best < 0 || hl.aimErr > 0.07) {
      const far = best < 0 ? hl.far : { x: h.x[best]!, z: h.z[best]! };
      if (!far) return;
      const d = Math.hypot(far.x - hl.x, far.z - hl.z) + (Math.random() - 0.5) * 2;
      const b = hl.aim + (Math.random() - 0.5) * 0.04;
      const mx = hl.x + Math.sin(b) * d, mz = hl.z + Math.cos(b) * d;
      const g = groundHeight(mx, mz);
      this.host.broadcast('zheli', [1, round(mx), round(g < -50 || g > 50 ? 0 : g), round(mz)]);
      return;
    }
    const x = h.x[best]!, y = h.y[best]!, z = h.z[best]!;
    if (Math.random() < 0.3) {
      // A miss: the round kicks up the mud beside it.
      const a = Math.random() * Math.PI * 2;
      const mx = x + Math.sin(a) * 1.2, mz = z + Math.cos(a) * 1.2;
      this.host.broadcast('zheli', [1, round(mx), round(groundHeight(mx, mz)), round(mz)]);
      return;
    }
    this.damage(best, HELI.dmg, false, hl.yaw, { x, y: y + 1, z });
    this.host.broadcast('zheli', [1, round(x), round(y + 0.9), round(z)]);
  }

  /** Everyone standing is aboard: EXTRACTED ('zwin' [waves, kills, seconds, id, points, ...]); a new game after. */
  /** The send-off's sweep (FINALE.sendOff): s left of it, and the time to its next round. */
  private sendOffT = 0;
  private sendOffShot = 0;
  /** The door gun's last word: the dead round the landing spot cut down one after another, swept round in order. */
  private tickSendOff(dt: number) {
    if (this.sendOffT <= 0) return;
    this.sendOffT -= dt;
    const S = FINALE.sendOff, h = this.horde, [lx, lz] = FINALE.land;
    this.sendOffShot -= dt;
    while (this.sendOffShot <= 0) {
      this.sendOffShot += 1 / S.rate;
      // The next along the sweep: the one whose bearing from the helicopter is the least turn on from the last.
      let best = -1, bestTurn = Infinity;
      for (let i = 0; i < h.cap; i++) {
        const st = h.state[i];
        if (st === ZState.Free || st === ZState.Dead || h.underground(i)) continue;
        if (Math.hypot(h.x[i]! - lx, h.z[i]! - lz) > S.r) continue;
        const b = Math.atan2(h.x[i]! - lx, h.z[i]! - lz);
        const turn = (b - this.sendOffAim + Math.PI * 4) % (Math.PI * 2);
        if (turn < bestTurn) { bestTurn = turn; best = i; }
      }
      if (best < 0) { this.sendOffT = 0; return; }
      const x = h.x[best]!, y = h.y[best]!, z = h.z[best]!;
      this.sendOffAim = Math.atan2(x - lx, z - lz);
      this.host.broadcast('zheli', [1, round(x), round(y + 0.9), round(z)]);
      this.damage(best, 99999, false, 0, { x, y: y + 1, z });
    }
  }
  private sendOffAim = 0;

  private extracted() {
    this.fin = FIN_WON;
    this.over = 9.5 + FINALE.sendOff.hold; // (the send-off, the helicopter flying off about 9 s, then the results tablet)
    this.sendOffT = FINALE.sendOff.hold - 0.3;
    this.sendOffShot = 0.35; // (a beat before it opens up)
    this.sendOffAim = Math.random() * Math.PI * 2;
    this.extractedWon = true;
    this.plan = [];
    this.host.broadcast('zfin', this.finMsg());
    const ps = this.host.humans();
    this.host.broadcast('zwin', [this.wave, this.kills, Math.round(this.gameT), ...ps.flatMap((p) => [p.id, this.pointsOf(p.id)])]);
  }

  /**
   * Dev only ('zfinale'): straight to the finale. Everyone is put in the north spawn trench, the south sealed, the north's
   * doors opened, wave FINALE.wave over: the second generator is ready.
   */
  devFinale(to?: unknown) {
    if (this.over >= 0) return;
    // ('boss': past the generator and the telephone, everyone at the crater, the Major in a few seconds.)
    if (to === 'boss') {
      this.devFinale();
      this.fin = FIN_PHONE;
      this.crankPhone(null);
      for (const p of this.host.humans()) if (p.alive) this.host.placeAt(p.id, 6 + Math.random() * 3, groundHeight(7, -12) + 0.1, -12 + Math.random() * 2);
      return;
    }
    // ('zfinale' "p2": the Major down to half his health: his second phase, for testing it.)
    if (to === 'p2') {
      if (this.finMajor >= 0 && this.majorIn === 3) this.horde.hp[this.finMajor] = this.finMajorMax * MAJOR_P2.at - 1;
      return;
    }
    // ('zfinale' "heli": everyone to the landing spot, for testing the extraction.)
    if (to === 'med') { // (and 'zfinale med': in front of the medical supplies, for testing stims)
      for (const p of this.host.humans()) if (p.alive) this.host.placeAt(p.id, STIMS.med.p[0], STIMS.med.p[1], STIMS.med.p[2] + 0.8);
      return;
    }
    if (to === 'heli') {
      for (const p of this.host.humans()) if (p.alive) this.host.placeAt(p.id, FINALE.land[0] + 2, groundHeight(FINALE.land[0] + 2, FINALE.land[1]) + 0.1, FINALE.land[1]);
      return;
    }
    for (const p of this.host.humans()) if (p.alive) this.host.placeAt(p.id, -2.5 + Math.random() * 5, -2, -38.5);
    for (let i = 0; i < this.horde.cap; i++) this.horde.remove(i);
    this.plan = [];
    this.power = POWER_ON;
    for (const id of ['bunker', 'bunker-north']) {
      const i = this.layout.gates.findIndex((g) => g.id === id);
      if (i >= 0) this.openGate(i);
    }
    if (this.cross !== 2) {
      this.cross = 2;
      this.sealSouth();
    }
    this.layout.gates.forEach((g, i) => { if (g.kind === 'gate' && g.id.endsWith('-north')) this.openGate(i); });
    this.wave = FINALE.wave;
    this.horde.wave = this.wave;
    this.phase = 'break';
    this.breakT = BREAK;
    this.barrageT = -1;
    this.fin = FIN_GEN;
    this.host.broadcast('zfin', this.finMsg());
    this.host.broadcast('zstate', this.stateMsg());
    this.host.broadcast('zhud', this.hudMsg());
  }

  /** Gasser clouds: hurt and blur whoever stands in one. */
  private tickGas(dt: number) {
    for (let g = this.gas.length - 1; g >= 0; g--) {
      const c = this.gas[g]!;
      c.t -= dt;
      c.tick -= dt;
      if (c.tick <= 0) {
        c.tick = GAS_CLOUD.tick;
        for (const p of this.tgt) {
          if (Math.hypot(p.x - c.x, p.z - c.z) > GAS_CLOUD.r || Math.abs(p.y - c.y) > 2.2) continue;
          this.host.hurt(p.id, GAS_CLOUD.dps * GAS_CLOUD.tick, c.x, c.z);
          this.host.sendTo(p.id, 'zgas', [GAS_CLOUD.blur]);
        }
      }
      if (c.t <= 0) this.gas.splice(g, 1);
    }
  }

  /**
   * One of the Major's blows landed: the shockwave hits everyone else close to him, and now and then the slam calls the
   * dead up out of the mud around him.
   */
  private majorSlam(i: number, targetId: number) {
    const h = this.horde;
    if (this.rippleCd <= 0) this.startRipple(i, 0); // (not every blow: MAJOR_RIPPLE.every)
    for (const p of this.tgt) {
      if (p.id !== targetId && Math.hypot(p.x - h.x[i]!, p.z - h.z[i]!) < MAJOR.splash) this.host.hurt(p.id, MAJOR.splashDmg, h.x[i]!, h.z[i]!, true);
    }
    this.majorCall(i);
  }

  /** Now and then (MAJOR.every) his blow calls the dead up out of the mud round him. */
  private majorCall(i: number) {
    const h = this.horde;
    if (this.majorCallT > 0 || (this.phase !== 'wave' && this.fin !== FIN_BOSS)) return;
    this.majorCallT = MAJOR.every;
    this.host.broadcast('zev', [15, i]);
    for (let n = 0; n < MAJOR.n; n++) {
      const a = Math.random() * Math.PI * 2, r = MAJOR.rMin + Math.random() * (MAJOR.rMax - MAJOR.rMin);
      this.spawnAt('shambler', h.x[i]! + Math.sin(a) * r, h.y[i]!, h.z[i]! + Math.cos(a) * r);
    }
  }

  /**
   * The Major slams the ground at someone who's keeping their distance (MAJOR_RIPPLE.minReach–reach m): he stops, the
   * club goes up, and when it lands the ripple goes out (owner, 2026-12-18).
   */
  /** Who the Major goes for (MAJOR_AGGRO), told to the horde as his focus. */
  private tickMajorAggro(dt: number) {
    const i = this.finMajor, h = this.horde, A = MAJOR_AGGRO;
    const decay = Math.pow(0.5, dt / A.half);
    for (const [id, v] of this.threat) this.threat.set(id, v * decay);
    if (i < 0 || h.state[i] === ZState.Free || h.state[i] === ZState.Dead) return;
    const ts = this.tgt;
    const dist = (t: { x: number; z: number }) => Math.hypot(t.x - h.x[i]!, t.z - h.z[i]!);
    let nearest = Infinity;
    for (const t of ts) nearest = Math.min(nearest, dist(t));
    const inReach = (t: { x: number; z: number }) => dist(t) <= nearest + A.slack;
    const cur = ts.find((t) => t.id === this.aggroId);
    this.aggroT -= dt;
    if (cur) this.aggroOn += dt;
    const lost = !cur || !inReach(cur);
    if (lost || (this.aggroT <= 0 && this.aggroOn >= A.minHold)) {
      let best: (typeof ts)[number] | null = null, bestS = -Infinity;
      for (const t of ts) {
        if (!inReach(t)) continue;
        const s = (this.threat.get(t.id) ?? 0) + A.near * (Math.max(1, nearest) / Math.max(1, dist(t))) - (t.id === this.aggroId ? this.aggroOn * A.tire : 0) + Math.random() * A.jitter;
        if (s > bestS) { bestS = s; best = t; }
      }
      if (best && best.id !== this.aggroId) {
        console.log(`[zombies] the Major goes for player ${best.id} (${dist(best).toFixed(1)} m, nearest ${nearest.toFixed(1)} m${lost ? ', lost the last one' : ''})`);
        this.aggroId = best.id;
        this.aggroOn = 0;
      }
      this.aggroT = A.every[0] + Math.random() * (A.every[1] - A.every[0]);
    }
    h.focus[i] = ts.findIndex((t) => t.id === this.aggroId);
  }

  private tickMajorReach(dt: number) {
    this.rippleCd -= dt;
    this.lungeCd -= dt;
    const i = this.finMajor, h = this.horde;
    if (i < 0 || h.state[i] !== ZState.Chase || this.lungeTell >= 0) return;
    let near = Infinity, nt: { x: number; z: number } | null = null;
    for (const t of this.tgt) {
      if (Math.abs(t.y - h.y[i]!) >= MAJOR_RIPPLE.below) continue;
      const d = Math.hypot(t.x - h.x[i]!, t.z - h.z[i]!);
      if (d < near) { near = d; nt = t; }
    }
    // The second phase: the spin on its own whenever someone's close (owner, 2026-12-19: far more spins), and a lunge
    // at whoever's keeping their distance, its kind by how far (each with its own tell).
    if (this.majorIn === 5 && nt) {
      const S = MAJOR_P2.spin;
      this.spinCd -= dt;
      if (this.spinCd <= 0 && near <= S.reach) {
        this.spinCd = S.every;
        h.stand(i, S.hitAt + 0.9);
        this.host.broadcast('zev', [22, i]);
        this.comboQ.push({ t: S.hitAt, k: 9 });
        return;
      }
      // (The lunges go for whoever he's after, MAJOR_AGGRO; the spin above for whoever's close.)
      const ft = this.tgt.find((t) => t.id === this.aggroId && Math.abs(t.y - h.y[i]!) < MAJOR_RIPPLE.below);
      if (ft) { nt = ft; near = Math.hypot(ft.x - h.x[i]!, ft.z - h.z[i]!); }
      const kinds = (Object.keys(MAJOR_P2.lunges) as ('leap' | 'dash' | 'vault')[]).filter((k) => near >= MAJOR_P2.lunges[k].min && near <= MAJOR_P2.lunges[k].max);
      // (Never at someone over the collapse while it's open: he'd come down into the hole.)
      const c = this.layout.gates.findIndex((g) => g.id === 'collapse');
      const hole = c >= 0 && this.gateOpen[c] && Math.abs(nt.x) < 4.5 && Math.abs(nt.z) < 1.5;
      if (this.lungeCd <= 0 && kinds.length && !hole) {
        const kind = kinds[Math.floor(Math.random() * kinds.length)]!;
        const L = MAJOR_P2.lunges[kind];
        this.lungeKind = kind;
        this.lungeCd = MAJOR_P2.lunge.every;
        this.lungeTell = L.tell;
        this.lungeTo = { x: nt.x, z: nt.z };
        h.stand(i, L.tell + 0.1);
        this.host.broadcast('zev', kind === 'leap' ? [20, i] : [23, i, kind === 'dash' ? 1 : 2]);
        return;
      }
    }
    if (this.rippleCd > 0) return;
    if (near < MAJOR_RIPPLE.minReach || near > MAJOR_RIPPLE.reach) return;
    h.stand(i, 1.7);
    this.host.broadcast('zev', [16, i]);
    if (this.majorIn === 5) {
      this.startRipple(i, -MAJOR_RIPPLE.windup, MAJOR_P2.ripple.range, MAJOR_P2.ripple.dmg);
      this.rippleCd = MAJOR_P2.rippleEvery;
    } else this.startRipple(i, -MAJOR_RIPPLE.windup);
  }

  /**
   * The finale Major's second phase (MAJOR_P2; owner, 2026-12-18): at half his health he changes to the machete, then
   * fights faster; his combo's later cuts and his lunge are timed here.
   */
  private tickMajorPhase(dt: number) {
    const i = this.finMajor, h = this.horde, P = MAJOR_P2;
    if (i < 0 || h.state[i] === ZState.Dead || h.state[i] === ZState.Free) return; // (killed outright: no change)
    if (this.majorIn === 3 && h.hp[i]! <= this.finMajorMax * P.at) {
      this.majorIn = 4;
      this.comboQ.length = 0;
      h.stand(i, P.change);
      this.host.broadcast('zmajor', [3, i]);
      this.finSpawnT = Math.max(this.finSpawnT, P.change + P.hordePause);
      return;
    }
    if (this.majorIn === 4) {
      if (h.state[i] === ZState.Rise) return;
      this.majorIn = 5;
      h.pace(i, P.speed, P.cool);
      this.rippleCd = 4;
      this.lungeCd = 2;
      return;
    }
    if (this.majorIn !== 5) return;
    // The combo's next cuts.
    for (let k = this.comboQ.length - 1; k >= 0; k--) {
      const c = this.comboQ[k]!;
      c.t -= dt;
      if (c.t > 0) continue;
      this.comboQ.splice(k, 1);
      if (c.k === 9) { this.arcHit(i, P.spin.range, Math.PI, P.spin.dmg, true); continue; } // (the stand-alone spin)
      this.host.broadcast('zev', [18, i, c.k]);
      this.arcHit(i, P.combo.range, P.combo.half, P.combo.dmg, false);
      if (c.k === 3) {
        h.stand(i, P.combo.breath); // spent: catching his breath (the time to hit back)
        this.host.broadcast('zev', [19, i]);
      }
    }
    // The lunge: coiled; now he goes.
    if (this.lungeTell >= 0) {
      this.lungeTell -= dt;
      if (this.lungeTell < 0) {
        const L = P.lunges[this.lungeKind];
        let dx = this.lungeTo.x - h.x[i]!, dz = this.lungeTo.z - h.z[i]!;
        const d0 = Math.hypot(dx, dz);
        // (The dash goes on past where you were.)
        if (d0 > 0.1 && L.over) { dx += (dx / d0) * L.over; dz += (dz / d0) * L.over; }
        const d = Math.hypot(dx, dz);
        const flight = (2 * L.vy) / HORDE_GRAVITY;
        const v = Math.min(L.cap, d / flight);
        if (d > 0.1) {
          h.yaw[i] = Math.atan2(-dx, -dz);
          h.leap(i, (dx / d) * v, L.vy, (dz / d) * v);
          this.lunging = true;
        }
      }
    }
  }

  /**
   * The second phase's blows, in turn (owner, 2026-12-19: more spins): a wide slash, the spin, the first cut of three,
   * the spin (all round him).
   */
  private majorSlash(i: number) {
    const P = MAJOR_P2;
    this.majorBlows++;
    const m = this.majorBlows % 4;
    if (m === 1) this.arcHit(i, P.slash.range, P.slash.half, P.slash.dmg, true);
    else if (m === 0 || m === 2) this.arcHit(i, P.spin.range, Math.PI, P.spin.dmg, true);
    else {
      this.arcHit(i, P.combo.range, P.combo.half, P.combo.dmg, true);
      this.comboQ.push({ t: P.combo.gap, k: 2 }, { t: P.combo.gap * 2, k: 3 });
      this.horde.stand(i, P.combo.gap * 2 + 0.05); // (stood his ground through the cuts)
    }
    this.majorCall(i);
  }

  /** Down from the lunge: the cut as he lands, all round him. */
  private lungeLanded(i: number) {
    this.lunging = false;
    const kind = this.lungeKind, L = MAJOR_P2.lunges[kind];
    this.host.broadcast('zev', kind === 'dash' ? [24, i] : [21, i]);
    this.arcHit(i, L.range, L.half, L.dmg, true);
    // The vault comes down hard: a small ripple round him.
    if (kind === 'vault') this.startRipple(i, 0, MAJOR_P2.ripple.range, MAJOR_P2.ripple.dmg, true);
  }

  /** Everyone standing within `range` m of the Major and `half` rad either side of where he's facing takes `dmg`. */
  private arcHit(i: number, range: number, half: number, dmg: number, melee: boolean) {
    const h = this.horde, yaw = h.yaw[i]!;
    for (const p of this.host.humans()) {
      if (!p.alive || p.zDowned) continue;
      const f = p.body.feet;
      const dx = f.x - h.x[i]!, dz = f.z - h.z[i]!;
      const d = Math.hypot(dx, dz);
      if (d > range || Math.abs(f.y - h.y[i]!) > 2) continue;
      const a = Math.atan2(-dx, -dz) - yaw;
      if (d > 1 && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > half) continue;
      this.host.hurt(p.id, dmg, h.x[i]!, h.z[i]!, melee);
    }
  }

  /** A ripple from where the Major's club lands (in front of him), `t0` s from now (negative: once the club comes down). */
  /** A ripple from his blow (`range` m, `dmg`; phase two's are small); `centre`: round his feet, not his club. */
  private startRipple(i: number, t0: number, range: number = MAJOR_RIPPLE.range, dmg: number = MAJOR_RIPPLE.dmg, centre = false) {
    const h = this.horde;
    this.rippleCd = Math.max(this.rippleCd, MAJOR_RIPPLE.every);
    const yaw = h.yaw[i]!, off = centre ? 0 : 2.2;
    const x = h.x[i]! - Math.sin(yaw) * off, z = h.z[i]! - Math.cos(yaw) * off;
    this.ripples.push({ x, y: h.y[i]!, z, t: t0, hit: new Set(), i, range, dmg });
    if (t0 >= 0) this.host.broadcast('zev', [17, i, round(x), round(h.y[i]!), round(z), range]);
  }

  /** The ripples going out: anyone on the ground in the ring as it passes is hurt (once a ripple). */
  private tickRipples(dt: number) {
    const R = MAJOR_RIPPLE;
    for (let k = this.ripples.length - 1; k >= 0; k--) {
      const rp = this.ripples[k]!;
      const was = rp.t;
      rp.t += dt;
      if (was < 0 && rp.t >= 0) this.host.broadcast('zev', [17, rp.i, round(rp.x), round(rp.y), round(rp.z), rp.range]);
      if (rp.t < 0) continue;
      const r = R.speed * rp.t;
      if (r - R.width > rp.range) { this.ripples.splice(k, 1); continue; }
      for (const p of this.host.humans()) {
        if (!p.alive || rp.hit.has(p.id)) continue;
        const f = p.body.feet;
        if (f.y < rp.y - R.below) continue; // down in a trench: it goes over them
        const d = Math.hypot(f.x - rp.x, f.z - rp.z);
        if (d > rp.range || Math.abs(d - r) > R.width / 2) continue;
        if (f.y - groundHeight(f.x, f.z) > 0.45) continue; // in the air: jumped it
        rp.hit.add(p.id);
        this.host.hurt(p.id, rp.dmg, rp.x, rp.z, true);
      }
    }
  }

  /** Frag / fire: every zombie within `r` of the point takes damage falling off to 0 at the edge. */
  blast(x: number, y: number, z: number, r: number, dmg: number, fromYaw: number, ownerId?: number): number {
    const h = this.horde;
    let killed = 0;
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead) continue;
      const d = Math.hypot(h.x[i]! - x, (h.y[i]! - y) * 0.7, h.z[i]! - z);
      if (d < r && this.damage(i, dmg * (1 - d / r), false, fromYaw, { x: h.x[i]!, y: h.y[i]! + 1, z: h.z[i]! }, ownerId !== undefined ? { id: ownerId, knife: false } : undefined)) killed++;
    }
    return killed;
  }

  /** The shelling killed `n` mid-wave: most of them come back later in it, as loners (SHELL_REFUND). */
  private refundShelled(n: number) {
    if (this.phase !== 'wave' || this.barrageT >= 0 || this.fin >= FIN_QUIET || !n) return;
    let k = 0;
    for (let j = 0; j < n; j++) if (Math.random() < SHELL_REFUND) { this.plan.push({ at: this.waveT + 3 + Math.random() * 12, kind: this.pickKind(false), group: -1 }); k++; }
    if (k) this.plan.sort((a, b) => a.at - b.at);
  }

  /** A fire's damage tick: every zombie standing in the fire takes the same `dmg` (no falloff to the edge). */
  burnArea(a: GrenadeArea, dmg: number, fromYaw: number, ownerId: number) {
    const h = this.horde;
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead) continue;
      if (inFire(a, h.x[i]!, h.y[i]!, h.z[i]!)) this.damage(i, dmg, false, fromYaw, { x: h.x[i]!, y: h.y[i]! + 1, z: h.z[i]! }, { id: ownerId, knife: false });
    }
  }

  private snapBuf = new Uint8Array(1 + 256 * ZSNAP_REC);
  private snapView = new DataView(this.snapBuf.buffer);
  /**
   * Snapshot number `n` (20 Hz) for a player standing at (px, pz): the zombies this snap carries for them (by distance,
   * zsnapWants). The bytes are only valid until the next call (send them straight away).
   */
  snapshotFor(n: number, px: number, pz: number): Uint8Array {
    const h = this.horde;
    const full = n % ZSNAP_FULL_EVERY === 0;
    this.snapBuf[0] = full ? 1 : 0;
    let o = 1;
    for (let i = 0; i < h.cap && o + ZSNAP_REC <= this.snapBuf.length; i++) {
      const st = h.state[i]!;
      if (st === ZState.Free) continue;
      const dx = h.x[i]! - px, dz = h.z[i]! - pz;
      if (!zsnapWants(n, dx * dx + dz * dz)) continue;
      writeZRec(this.snapView, o, i, h.kind[i]!, st, this.seeds[i]!, h.x[i]!, h.y[i]!, h.z[i]!, h.yaw[i]!, h.speed[i]!);
      o += ZSNAP_REC;
    }
    return this.snapBuf.subarray(0, o);
  }
}

type Box = [[number, number, number], [number, number, number]];
/** [head, body] boxes in the zombie's local frame (unscaled). */
const BOXES: Record<string, [Box, Box]> = {
  default: [[[-0.25, 1.32, -0.5], [0.25, 1.8, 0.05]], [[-0.32, 0, -0.35], [0.32, 1.35, 0.3]]],
  crawler: [[[-0.25, 0.1, -1.75], [0.25, 0.6, -1.2]], [[-0.35, 0, -1.25], [0.35, 0.5, 0.5]]],
  major: [[[-0.36, 2.3, -1.35], [0.36, 3.0, -0.5]], [[-1.0, 0, -0.7], [1.0, 3.2, 0.65]]],
};

function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, b: Box, pad: number): number | null {
  let t0 = 0, t1 = 1e9;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  for (let k = 0; k < 3; k++) {
    const mn = b[0][k]! - pad, mx = b[1][k]! + pad;
    if (Math.abs(d[k]!) < 1e-9) {
      if (o[k]! < mn || o[k]! > mx) return null;
      continue;
    }
    let a = (mn - o[k]!) / d[k]!, c = (mx - o[k]!) / d[k]!;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return null;
  }
  return t0;
}

const round = (v: number) => Math.round(v * 100) / 100;

/**
 * The surface (owner, 2026-12-13: zombies only ever spawn up top): walkable nodes on the main map that are above trench
 * depth (y > −1 m: crater bottoms are −0.9, fire steps −1.2, trench floors −2), have open sky overhead (no dugout,
 * tunnel or comm-trench roof), and aren't within 1 m of a drop into a trench (exit stairs, the lip). Computed once per
 * room (a few thousand rays at creation).
 */
/** Nav nodes with open sky overhead (no roof, tunnel, dugout or bunker above them). */
function openSkyNodes(world: RAPIER.World, nav: Horde['nav']): Uint8Array {
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  const out = new Uint8Array(nav.count);
  for (let k = 0; k < nav.count; k++) {
    ray.origin.x = nav.px[k]!; ray.origin.y = nav.py[k]! + 0.3; ray.origin.z = nav.pz[k]!;
    if (!world.castRay(ray, 40, true, undefined, PLAYER_MOVE_FILTER)) out[k] = 1;
  }
  return out;
}

function surfaceNodes(world: RAPIER.World, nav: Horde['nav']): Int32Array {
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  const main = nav.roam.length ? nav.comp[nav.roam[0]!]! : -1;
  const out: number[] = [];
  for (let k = 0; k < nav.count; k++) {
    const y = nav.py[k]!;
    if (y < -1 || nav.comp[k] !== main) continue;
    if (Math.abs(nav.px[k]!) < 4 && Math.abs(nav.pz[k]!) < 1 && y < -0.7) continue; // (the collapse's cover: nothing climbs up out of sandbags)
    ray.origin.x = nav.px[k]!; ray.origin.y = y + 0.3; ray.origin.z = nav.pz[k]!;
    if (world.castRay(ray, 40, true, undefined, PLAYER_MOVE_FILTER)) continue; // a roof overhead
    // Not next to a trench: no node within 1 m (2 cells) that sits more than 1 m lower.
    const cx = nav.cellX(nav.px[k]!), cz = nav.cellZ(nav.pz[k]!);
    let lip = false;
    for (let dz = -2; dz <= 2 && !lip; dz++) for (let dx = -2; dx <= 2 && !lip; dx++) {
      const ix = cx + dx, iz = cz + dz;
      if (ix < 0 || iz < 0 || ix >= nav.nx || iz >= nav.nz) continue;
      const col = iz * nav.nx + ix;
      let top = -Infinity;
      for (let j = nav.colStart[col]!, e = j + nav.colCount[col]!; j < e; j++) top = Math.max(top, nav.py[j]!);
      if (top !== -Infinity && top < y - 1) lip = true;
    }
    if (!lip) out.push(k);
  }
  return Int32Array.from(out);
}

/** Pistols have endless ammo in Zombies (MatchRoom.zFillAmmo). */
function isPistol(id: string): boolean {
  const d = WEAPONS[id];
  return d?.kind === 'gun' && d.class === 'pistol';
}

/** One of the finale's dead (FIN_MIX). */
function finKind(): string {
  let total = 0;
  for (const [, w] of FIN_MIX) total += w;
  let r = Math.random() * total;
  for (const [k, w] of FIN_MIX) if ((r -= w) <= 0) return k;
  return 'shambler';
}
