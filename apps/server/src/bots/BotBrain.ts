import {
  PLAYER_MOVE_FILTER,
  RAPIER,
  TICK_DT,
  TICK_RATE,
  eyeOf,
  punchRad,
  smokeBlocks,
  throwStart,
  type DecodedInput,
  type GrenadeArea,
  type GrenadeDef,
  type GrenadeSim,
  type GunDef,
  type LiveGrenade,
  type PlayerBody,
  type SpawnPoint,
  type WeaponDef,
  type WeaponState,
} from '@blockops/shared';
import { NAV_DROP, NAV_JUMP, type NavGrid, type NavPoint } from '@blockops/shared';
import { CLASS_USE, SHOTGUN_TO_PISTOL, SNIPER_TO_PISTOL, type BotProfile } from './profiles.ts';

/**
 * One bot's AI (docs/design/BOTS.md). A small port of the ideas in the CS 1.6 / CZ bot ("ZBot", ReGameDLL_CS
 * dlls/bot): it only ever produces the same input a human client sends, and the server simulates it like any player,
 * with the same movement, spread, recoil and lag-free hitscan. Nothing is aimbot-perfect:
 *
 * - **Seeing:** 120° view cone to notice someone, map + smoke rays to their head / chest / feet at 10 Hz, and a CS
 *   "noticing" roll (still or crouched players far away are easy to miss). Flashbangs blind bots too.
 * - **Reacting:** a reaction queue: a bot acts on what it saw `reaction` seconds ago, and waits `attackDelay` more
 *   before its first shot.
 * - **Aiming:** a spring-damped view (CS UpdateLookAngles: stiffness 300, damping 30) chasing an aim point with a
 *   random error of ±10 % of the distance × (1 − accuracy), which shrinks as the bot settles on the target (CS aim focus).
 *   It aims at the body (CS: skill < 0.8 never goes for the head) and only half-fights its recoil.
 * - **Firing:** CS burst rules: spray up close, burst at mid range, tap far away; never fires past the gun's useful
 *   range (CLASS_USE): it closes in instead. Snipers stop and scope; shotguns and snipers swap to the pistol out of
 *   their range; empty mags in a fight → pistol (skilled) or reload.
 * - **Moving:** nav grid paths (NavGrid.ts), hunts around the map, investigates gunfire, dodges / crouches in fights,
 *   retreats to cover when hurt (health regenerates), chases the last seen position, throws grenades around corners,
 *   and steps out of fire and away from live frags.
 *
 * Cost: perception and decisions run at 10 Hz, staggered across bots; aim and path steering are a few lines of math per
 * 60 Hz tick. No allocations in the per-tick path.
 */

/** What a bot can know about any player (ServerPlayer fits this). */
export interface BotActor {
  id: number;
  team: number;
  alive: boolean;
  hp: number;
  body: PlayerBody;
  yaw: number;
  pitch: number;
  weapon: WeaponState;
  loadout: WeaponDef[];
  protectedUntil: number;
  blindUntil: number;
  /** Tick of this player's last shot (and whether it was suppressed), for hearing / noticing. */
  lastShotTick: number;
}

/** The room as the bots see it. */
export interface BotHost {
  readonly tick: number;
  readonly world: RAPIER.World;
  readonly nav: NavGrid;
  readonly maxHp: number;
  players(): Iterable<BotActor>;
  areas(): readonly GrenadeArea[];
  nades(): readonly LiveGrenade[];
  spawns(): readonly SpawnPoint[];
  /** A private grenade simulation over the same world, for trying throws. */
  readonly predict: GrenadeSim;
  /** Night map: bots spot people much less far away (unless they shoot). */
  readonly dark: boolean;
  /** May this bot run an A* now? (Room-wide budget per tick.) */
  pathBudget(): boolean;
}

const DEG = Math.PI / 180;
const THINK_TICKS = 6; // 10 Hz
const REACTION_RING = 20;

const enum Mode {
  Hunt,
  Attack,
  Hold, // lost sight: wait / ambush, looking at where they were
  Chase,
  Investigate,
  Retreat,
}

const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
/** Map-only line of sight (and smoke) between two points. */
function clearLine(host: BotHost, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-3) return true;
  ray.origin.x = ax; ray.origin.y = ay; ray.origin.z = az;
  ray.dir.x = dx / len; ray.dir.y = dy / len; ray.dir.z = dz / len;
  if (host.world.castRay(ray, len, true, undefined, PLAYER_MOVE_FILTER)) return false;
  return !smokeBlocks(host.areas(), ax, ay, az, bx, by, bz);
}

const wrap = (a: number) => {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
};
const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export class BotBrain {
  readonly input: DecodedInput = {
    seq: 0,
    move: { forward: 0, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw: 0 },
    jumpPressed: false,
    pitch: 0,
    weapon: { fire: false, alt: false, reload: false, toggleMode: false, slot: 0, railOn: false },
    renderTick: 0,
    light: false,
    use: false,
  };

  private rand: () => number;
  private wasAlive = false;
  private mode = Mode.Hunt;

  // perception
  private ring = new Int32Array(REACTION_RING);
  private ringPos = 0;
  private enemy: BotActor | null = null;
  private enemyVisible = false;
  private seen = { x: 0, y: 0, z: 0 };
  private lastSeenTick = -99999;
  private lostTick = 0;
  private noise = { x: 0, y: 0, z: 0, tick: -99999 };
  private hurtBy: BotActor | null = null;
  private hurtTick = -99999;

  // view (spring-damped, CS UpdateLookAngles)
  private yaw = 0;
  private pitch = 0;
  private yawVel = 0;
  private pitchVel = 0;
  private wantYaw = 0;
  private wantPitch = 0;
  private combatLook = false;
  // aim error (CS SetAimOffset / UpdateAimOffset)
  private off = { x: 0, y: 0, z: 0 };
  private offGoal = { x: 0, y: 0, z: 0 };
  private offRerollTick = 0;
  private focusTick = 0;
  private baseAccuracy = 0;
  private glanceTick = 0;
  private glanceYaw = 0;

  // firing
  private nextShotTick = 0;
  private lastMag = -1;
  private lastSlot = -1;
  private fireOut = false;
  private sprayShots = 0;
  private scopedTick = -1;
  private lastSwitchTick = -99999;
  private wantSlot = 0;
  private reloadPulse = false;

  // fight movement
  private dodgeOn = false;
  private dodge = 0; // 0 steady, 1 left, 2 right, 3 jump
  private dodgeUntil = 0;
  private dodgeCount = 0;
  private crouchHold = false;
  private fightStartTick = 0;
  private pinnedAfter = 0;
  private coward = false;
  private retreatUntil = 0;
  private holdUntil = 0;
  private chaseNadeTried = false;

  // grenades
  private nade: { slot: number; yaw: number; pitch: number; phase: number; tick: number } | null = null;
  private nextNadeTick = 0;

  // navigation
  private path: NavPoint[] | null = null;
  private pathIdx = 0;
  private goal = { x: 0, y: 0, z: 0 };
  private hasGoal = false;
  private repathTick = 0;
  private jumpedFor = -1;
  private stuckX = 0;
  private stuckZ = 0;
  private stuckTick = 0;
  private stuckCount = 0;
  private flee = { x: 0, z: 0, until: 0 };
  private preferDist: number;
  private dark = false;

  constructor(
    private me: BotActor,
    private profile: BotProfile,
    private slotPhase: number,
    rand: () => number = Math.random,
  ) {
    this.rand = rand;
    // CS: every bot gets its own preferred fighting distance (325–425 u).
    this.preferDist = 8 + rand() * 2.5;
  }

  /** Took damage (room hook): remember who, for retaliation (CS: switch to whoever hit us within 3 s). */
  onDamaged(attacker: BotActor | null, tick: number) {
    if (!attacker || attacker === this.me) return;
    this.hurtBy = attacker;
    this.hurtTick = tick;
  }

  /** Heard a shot at (x, y, z) from `dist` metres (room hook; range checks done by the room). */
  onNoise(x: number, y: number, z: number, dist: number, tick: number) {
    // CS: position error 400 u per 2000 u of distance; investigate chance 1 − dist / 2000 u.
    if (this.rand() > 1 - dist / 50) return;
    const err = 0.2 * dist;
    this.noise.x = x + (this.rand() * 2 - 1) * err;
    this.noise.y = y;
    this.noise.z = z + (this.rand() * 2 - 1) * err;
    this.noise.tick = tick + Math.round(this.profile.reaction * TICK_RATE); // heard only after the reaction time
  }

  /** This tick's input (call once per server tick, before the room processes it). */
  update(host: BotHost): DecodedInput {
    const me = this.me;
    const inp = this.input;
    const tick = host.tick;
    inp.seq++;
    inp.renderTick = tick;
    inp.jumpPressed = false;
    inp.weapon.reload = false;
    if (!me.alive) {
      this.wasAlive = false;
      this.neutral();
      return inp;
    }
    if (!this.wasAlive) this.onSpawn(tick);
    this.wasAlive = true;

    this.dark = host.dark;
    if ((tick + this.slotPhase) % THINK_TICKS === 0) this.think(host);
    this.trackShots(tick);
    this.steerAim(host);
    this.aimTick(tick);
    this.weaponTick(host);
    this.moveTick(host);
    inp.move.yaw = this.yaw;
    inp.pitch = this.pitch;
    return inp;
  }

  private neutral() {
    const m = this.input.move;
    m.forward = m.right = 0;
    m.jump = m.crouch = m.sprint = m.ads = false;
    const w = this.input.weapon;
    w.fire = w.alt = w.reload = false;
  }

  private onSpawn(tick: number) {
    this.yaw = this.wantYaw = this.me.yaw;
    this.pitch = this.wantPitch = 0;
    this.yawVel = this.pitchVel = 0;
    this.mode = Mode.Hunt;
    this.enemy = null;
    this.enemyVisible = false;
    this.lastSeenTick = -99999;
    this.ring.fill(0);
    this.path = null;
    this.hasGoal = false;
    this.nade = null;
    this.wantSlot = 0;
    this.input.weapon.slot = this.me.weapon.slot;
    this.lastMag = -1;
    this.retreatUntil = 0;
    this.noise.tick = -99999;
    this.hurtBy = null;
    this.stuckTick = tick;
    this.stuckX = this.me.body.feet.x;
    this.stuckZ = this.me.body.feet.z;
    // Early game: grenades available after a short while (CS "safe time" idea, scaled for TDM).
    this.nextNadeTick = tick + Math.round((4 + this.rand() * 6) * TICK_RATE);
    this.neutral();
  }

  // ------------------------------------------------------------------ perception + decisions (10 Hz)

  private think(host: BotHost) {
    const me = this.me;
    const tick = host.tick;
    const f = me.body.feet;
    const eye = eyeOf(f.x, f.y, f.z, me.body.move.crouched);
    const p = this.profile;

    // ---- 1. who can I see? (CS: 120° cone to notice; once locked on, no cone)
    let threat: BotActor | null = null;
    let threatD = Infinity;
    let curVisible = false;
    const blind = me.blindUntil > tick;
    if (!blind) {
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      for (const o of host.players()) {
        if (o === me || !o.alive || o.team === me.team) continue;
        const of = o.body.feet;
        const dx = of.x - f.x, dz = of.z - f.z;
        const d = Math.hypot(dx, of.y - f.y, dz);
        if (d > 150) continue;
        const locked = o === this.enemy && tick - this.lastSeenTick < TICK_RATE;
        if (!locked && d > 2 && (dx * fx + dz * fz) / Math.max(1e-3, Math.hypot(dx, dz)) < 0.5) continue;
        const w = this.visibility(host, eye, o);
        if (w <= 0) continue;
        if (!locked && !this.notices(o, d, w, tick)) continue;
        // CS: keep the current target unless another is under 70 % of its distance.
        const eff = o === this.enemy ? d * 0.7 : d;
        if (o === this.enemy) curVisible = true;
        if (eff < threatD) {
          threat = o;
          threatD = eff;
        }
      }
    }

    // ---- 2. reaction queue: act on what was seen `reaction` s ago
    this.ring[this.ringPos] = threat ? threat.id : 0;
    const delay = Math.max(0, Math.min(REACTION_RING - 1, Math.round((p.reaction - 0.1) / 0.1)));
    const seenId = this.ring[(this.ringPos - delay + REACTION_RING) % REACTION_RING]!;
    this.ringPos = (this.ringPos + 1) % REACTION_RING;
    let reacted: BotActor | null = null;
    if (seenId) for (const o of host.players()) if (o.id === seenId && o.alive) reacted = o;
    // It must still be visible now to keep shooting it.
    if (reacted && reacted !== threat && !(reacted === this.enemy && curVisible)) {
      if (!this.visibility(host, eye, reacted)) reacted = null;
    }

    const prevEnemy = this.enemy;
    if (reacted) {
      if (reacted !== this.enemy || !this.enemyVisible) this.acquire(reacted, tick);
      this.enemy = reacted;
      this.enemyVisible = true;
      const ef = reacted.body.feet;
      this.seen.x = ef.x; this.seen.y = ef.y; this.seen.z = ef.z;
      this.lastSeenTick = tick;
    } else {
      if (this.enemyVisible) this.lostTick = tick;
      this.enemyVisible = false;
      if (this.enemy && !this.enemy.alive) {
        // CS: realises its target died after (1 − skill) s.
        if (tick - this.lastSeenTick > (1 - p.skill) * TICK_RATE) this.enemy = null;
      }
    }

    // ---- 3. retaliation: hit by someone I can't see while my target is out of sight
    if (!this.enemyVisible && this.hurtBy && this.hurtBy.alive && tick - this.hurtTick < 3 * TICK_RATE) {
      const hf = this.hurtBy.body.feet;
      this.enemy = this.hurtBy;
      this.seen.x = hf.x; this.seen.y = hf.y; this.seen.z = hf.z;
      if (this.lastSeenTick < this.hurtTick) this.lastSeenTick = this.hurtTick;
      this.lostTick = Math.max(this.lostTick, this.hurtTick);
      this.hurtBy = null;
      if (this.mode !== Mode.Retreat) this.mode = Mode.Hold;
      this.holdUntil = tick + Math.round(1.5 * TICK_RATE);
    }

    // ---- 4. danger: live frags and fire nearby → step away (overrides everything but a throw in progress)
    if (tick >= this.flee.until) this.checkDanger(host, f);

    // ---- 5. mode
    const hpLow = me.hp < host.maxHp * 0.35;
    if (this.mode === Mode.Retreat && tick < this.retreatUntil) {
      // Fight back only if they're right on us.
      if (this.enemyVisible && this.enemy && this.dist(this.enemy) < 10) this.mode = Mode.Attack;
    } else if (this.enemyVisible && this.enemy) {
      if (this.mode !== Mode.Attack) this.startFight(host, tick);
      this.mode = Mode.Attack;
      const fightSecs = (tick - this.fightStartTick) / TICK_RATE;
      // CS: pinned down after 7–10 s → maybe retreat; and ours: low health → find cover and let regen work.
      if ((fightSecs > this.pinnedAfter && this.coward) || (hpLow && this.rand() > p.aggression * 0.7)) this.startRetreat(host, tick);
      else if (this.magEmpty() && !this.otherSlotUsable() && this.rand() * 100 < 25 + 100 * p.skill) this.startRetreat(host, tick);
      else if (this.enemy && this.rand() < 0.04) {
        // Now and then, a grenade at someone holding a spot at mid range (CS: grenade in hand → throw at the enemy).
        const ev = this.enemy.body.move.vel;
        const d = this.dist(this.enemy);
        if (Math.hypot(ev.x, ev.z) < 1.5 && d > 9 && d < 28) this.tryGrenade(host, this.seen.x, this.seen.y, this.seen.z, false);
      }
    } else if (this.enemy && tick - this.lastSeenTick < 10 * TICK_RATE) {
      if (this.mode === Mode.Attack || this.mode === Mode.Retreat) {
        // CS: 33 % ambush for a while, then chase after 2 + 2·(1 − aggression) s (+3 with a sniper).
        this.mode = Mode.Hold;
        const sniper = this.heldGun()?.class === 'sniper';
        const wait = this.rand() < 0.33 ? 2 + this.rand() * 4 : 2 + 2 * (1 - p.aggression) + (sniper ? 3 : 0);
        this.holdUntil = tick + Math.round(wait * TICK_RATE);
        this.chaseNadeTried = false;
      }
      if (this.mode === Mode.Hold && tick >= this.holdUntil) {
        this.mode = Mode.Chase;
        this.setGoal(this.seen.x, this.seen.y, this.seen.z);
      }
      if (this.mode === Mode.Chase) {
        if (!this.chaseNadeTried) {
          this.chaseNadeTried = true;
          this.tryGrenade(host, this.seen.x, this.seen.y, this.seen.z, false);
        }
        if (this.near(this.seen.x, this.seen.z, 2)) {
          this.enemy = null;
          this.mode = Mode.Hunt;
          this.hasGoal = false;
        }
      }
    } else if (tick >= this.noise.tick && tick - this.noise.tick < 8 * TICK_RATE && this.mode !== Mode.Investigate) {
      this.mode = Mode.Investigate;
      this.setGoal(this.noise.x, this.noise.y, this.noise.z);
      // CS: a grenade 'around the corner' toward where the shooting is.
      if (this.rand() < 0.5) this.tryGrenade(host, this.noise.x, this.noise.y, this.noise.z, false);
    } else if (this.mode === Mode.Investigate && (!this.hasGoal || this.near(this.goal.x, this.goal.z, 2) || tick - this.noise.tick > 12 * TICK_RATE)) {
      this.mode = Mode.Hunt;
      this.hasGoal = false;
      this.noise.tick = -99999;
    } else if (this.mode !== Mode.Investigate) {
      if (this.mode !== Mode.Hunt) this.hasGoal = false;
      this.mode = Mode.Hunt;
      this.enemy = prevEnemy && prevEnemy.alive && tick - this.lastSeenTick < 10 * TICK_RATE ? prevEnemy : null;
    }

    if (this.mode === Mode.Hunt && (!this.hasGoal || this.near(this.goal.x, this.goal.z, 2))) this.pickHuntGoal(host);

    // ---- 6. weapon choice + reloading
    this.chooseWeapon(tick);

    // ---- 7. paths
    this.updatePath(host, tick);
    this.checkStuck(host, tick);
  }

  /** Visibility weight of a player's head (10) / chest (40) / feet (10) from my eye; 0 = hidden. */
  private visibility(host: BotHost, eye: { x: number; y: number; z: number }, o: BotActor): number {
    const of = o.body.feet;
    const c = o.body.move.crouched;
    let w = 0;
    if (clearLine(host, eye.x, eye.y, eye.z, of.x, of.y + (c ? 0.75 : 1.1), of.z)) w += 40;
    if (clearLine(host, eye.x, eye.y, eye.z, of.x, of.y + (c ? 1.05 : 1.55), of.z)) w += 10;
    if (w < 40 && clearLine(host, eye.x, eye.y, eye.z, of.x, of.y + 0.3, of.z)) w += 10;
    return w;
  }

  /**
   * CS IsNoticable: someone moving fast or shooting is always noticed; otherwise a chance per 0.25 s by posture and
   * distance (7.5 m "close" → 25 m "far"), times visibility and (0.5 + 0.5·skill).
   */
  private notices(o: BotActor, d: number, w: number, tick: number): boolean {
    const v = o.body.move.vel;
    const speed = Math.hypot(v.x, v.z);
    if (tick - o.lastShotTick < TICK_RATE / 2 || d < 4) return true; // muzzle flash / right next to us
    if (this.dark && d > 25) return false; // ours: in the dark, only shooters are seen far away
    if (speed > 5 && !this.dark) return true;
    const moving = speed > 0.5;
    const crouched = o.body.move.crouched;
    const [close, far] = moving ? (crouched ? [90, 60] : [100, 75]) : crouched ? [80, 5] : [100, 10];
    const k = clamp01((d - 7.5) / 17.5);
    const pct = lerp(close, far, k) * (this.dark ? 0.5 : 1) * (0.5 + 0.5 * this.profile.skill) * Math.min(1, w / 50);
    const per = Math.max(0.001, pct / 100);
    return this.rand() < 1 - Math.pow(1 - per, 0.1 / 0.25);
  }

  private acquire(o: BotActor, tick: number) {
    const of = o.body.feet, f = this.me.body.feet;
    // CS Attack(): turning to face them costs accuracy (skill / (1 + turn)), first re-roll after 0.25 + turn s.
    const turn = Math.abs(wrap(yawTo(of.x - f.x, of.z - f.z) - this.yaw)) / Math.PI;
    this.baseAccuracy = this.profile.skill / (1 + turn);
    this.focusTick = tick;
    this.offRerollTick = tick + Math.round((0.25 + turn + this.rand() * (1.25 - turn * 0.5)) * TICK_RATE);
    this.rollAimOffset(o, tick, true);
    // Firing waits for the attack delay (CS AttackDelay) on a fresh target.
    if (o !== this.enemy || tick - this.lastSeenTick > 0.25 * TICK_RATE) {
      this.nextShotTick = Math.max(this.nextShotTick, tick + Math.round(this.profile.attackDelay * TICK_RATE));
    }
  }

  private startFight(host: BotHost, tick: number) {
    const p = this.profile;
    this.fightStartTick = tick;
    this.pinnedAfter = 7 + this.rand() * 3;
    this.coward = this.rand() * 100 > 100 * p.aggression;
    this.dodgeOn = this.rand() * 100 < 80 * p.skill * (this.me.loadout[this.me.weapon.slot]?.kind === 'melee' ? 2 : 1);
    this.dodgeCount = 0;
    this.dodgeUntil = 0;
    this.path = null;
    this.hasGoal = false;
    // CS: crouch-and-hold with a sniper or far away (50 %), else 20·(1 − aggression) %, if crouching still sees them.
    const d = this.enemy ? this.dist(this.enemy) : 0;
    const sniper = this.heldGun()?.class === 'sniper';
    const chance = sniper || d > 18.75 ? 50 : 20 * (1 - p.aggression);
    this.crouchHold = false;
    if (this.enemy && this.rand() * 100 < chance) {
      const f = this.me.body.feet, of = this.enemy.body.feet;
      this.crouchHold = clearLine(host, f.x, f.y + 1.05, f.z, of.x, of.y + 1.1, of.z);
    }
  }

  private startRetreat(host: BotHost, tick: number) {
    const spot = this.findCover(host);
    if (!spot) return;
    this.mode = Mode.Retreat;
    this.retreatUntil = tick + Math.round((4 + this.rand() * 3) * TICK_RATE);
    this.setGoal(spot.x, spot.y, spot.z);
    this.crouchHold = false;
    // A smoke between us and them helps (only if they're not right here).
    if (this.enemy && this.dist(this.enemy) > 8 && this.rand() < 0.5) {
      const f = this.me.body.feet, e = this.seen;
      this.tryGrenade(host, (f.x + e.x) / 2, (f.y + e.y) / 2, (f.z + e.z) / 2, true);
    }
  }

  /** A nearby nav point the enemy can't see (map rays), preferring close ones away from them. */
  private findCover(host: BotHost): { x: number; y: number; z: number } | null {
    const nav = host.nav;
    const f = this.me.body.feet;
    const e = this.seen;
    let best = -1, bestScore = Infinity;
    for (let i = 0; i < 24; i++) {
      const a = this.rand() * Math.PI * 2, r = 3 + this.rand() * 11;
      const k = nav.nearest(f.x + Math.sin(a) * r, f.y, f.z + Math.cos(a) * r);
      if (k < 0 || nav.comp[k] !== nav.comp[nav.nearest(f.x, f.y, f.z)] ) continue;
      const x = nav.px[k]!, y = nav.py[k]!, z = nav.pz[k]!;
      if (clearLine(host, e.x, e.y + 1.6, e.z, x, y + 1.3, z)) continue;
      const dMe = Math.hypot(x - f.x, z - f.z);
      const dEnemy = Math.hypot(x - e.x, z - e.z);
      const score = dMe - dEnemy * 0.5;
      if (score < bestScore) { bestScore = score; best = k; }
    }
    return best < 0 ? null : { x: nav.px[best]!, y: nav.py[best]!, z: nav.pz[best]! };
  }

  private checkDanger(host: BotHost, f: { x: number; y: number; z: number }) {
    let ax = 0, az = 0, found = false;
    for (const g of host.nades()) {
      if (g.type !== 'frag' && g.type !== 'molotov') continue;
      if (g.team === this.me.team && g.owner !== this.me.id) continue; // teammates' frags can't hurt us
      const d = Math.hypot(g.x - f.x, g.z - f.z);
      if (d < 7 && (g.type === 'molotov' || g.fuseLeft < 2.3)) { ax += f.x - g.x; az += f.z - g.z; found = true; }
    }
    for (const a of host.areas()) {
      if (a.kind !== 'fire' || (a.team === this.me.team && a.owner !== this.me.id)) continue;
      const d = Math.hypot(a.x - f.x, a.z - f.z);
      if (d < a.radius + 1 && Math.abs(a.y - f.y) < 2) { ax += f.x - a.x; az += f.z - a.z; found = true; }
    }
    if (!found) return;
    const l = Math.hypot(ax, az) || 1;
    this.flee.x = ax / l;
    this.flee.z = az / l;
    this.flee.until = host.tick + Math.round(1.2 * TICK_RATE);
  }

  private pickHuntGoal(host: BotHost) {
    const nav = host.nav;
    // Half the time head for the enemy's side of the map (where the fights are), else anywhere.
    let k = nav.randomRoamNode(this.rand);
    if (this.rand() < 0.5) {
      let ex = 0, ez = 0, n = 0;
      for (const sp of host.spawns()) if (sp.team !== undefined && sp.team !== this.me.team) { ex += sp.p[0]; ez += sp.p[2]; n++; }
      if (n) {
        ex /= n; ez /= n;
        let bestD = Infinity;
        for (let i = 0; i < 4; i++) {
          const c = nav.randomRoamNode(this.rand);
          const d = c < 0 ? Infinity : Math.hypot(nav.px[c]! - ex, nav.pz[c]! - ez);
          if (d < bestD) { bestD = d; k = c; }
        }
      }
    }
    if (k >= 0) this.setGoal(nav.px[k]!, nav.py[k]!, nav.pz[k]!);
  }

  private setGoal(x: number, y: number, z: number) {
    this.goal.x = x; this.goal.y = y; this.goal.z = z;
    this.hasGoal = true;
    this.path = null;
    this.repathTick = 0;
  }

  private updatePath(host: BotHost, tick: number) {
    if (this.mode === Mode.Attack || this.mode === Mode.Hold) return;
    if (!this.hasGoal) return;
    if (this.path && tick < this.repathTick) return;
    if (!host.pathBudget()) return;
    const nav = host.nav;
    const f = this.me.body.feet;
    const a = nav.nearest(f.x, f.y, f.z);
    const b = nav.nearest(this.goal.x, this.goal.y, this.goal.z);
    const nodes = nav.findPath(a, b);
    this.repathTick = tick + Math.round((this.mode === Mode.Chase ? 1 : 3) * TICK_RATE);
    if (!nodes) {
      this.path = null;
      this.hasGoal = false; // unreachable: pick something else next think
      return;
    }
    this.path = nav.smooth(nodes);
    this.pathIdx = this.path.length > 1 ? 1 : 0;
    this.jumpedFor = -1;
  }

  private checkStuck(host: BotHost, tick: number) {
    const f = this.me.body.feet;
    if (tick - this.stuckTick < TICK_RATE) return;
    const moved = Math.hypot(f.x - this.stuckX, f.z - this.stuckZ);
    const wantsToMove = this.path !== null && this.mode !== Mode.Attack && this.mode !== Mode.Hold;
    if (wantsToMove && moved < 0.4) {
      this.stuckCount++;
      this.input.jumpPressed = true;
      if (this.stuckCount >= 2) {
        // Re-plan from where we are; after a few tries, give up on this goal.
        this.path = null;
        this.repathTick = 0;
        if (this.stuckCount >= 4) {
          this.hasGoal = false;
          this.stuckCount = 0;
          if (this.mode === Mode.Hunt || this.mode === Mode.Investigate) this.pickHuntGoal(host);
        }
      }
    } else this.stuckCount = 0;
    this.stuckX = f.x;
    this.stuckZ = f.z;
    this.stuckTick = tick;
  }

  // ------------------------------------------------------------------ weapons

  private heldGun(): GunDef | null {
    const d = this.me.loadout[this.me.weapon.slot];
    return d?.kind === 'gun' ? d : null;
  }

  private gunAt(slot: number): GunDef | null {
    const d = this.me.loadout[slot];
    return d?.kind === 'gun' ? d : null;
  }

  private magEmpty(): boolean {
    return (this.me.weapon.mags[this.me.weapon.slot] ?? 0) <= 0 && this.heldGun() !== null;
  }

  private otherSlotUsable(): boolean {
    const other = this.me.weapon.slot === 0 ? 1 : 0;
    return (this.me.weapon.mags[other] ?? 0) > 0;
  }

  private dist(o: BotActor): number {
    const a = this.me.body.feet, b = o.body.feet;
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }

  private near(x: number, z: number, r: number): boolean {
    const f = this.me.body.feet;
    return Math.hypot(f.x - x, f.z - z) < r;
  }

  /** CS weapon rules: pistol when the primary is wrong for the range or empty mid-fight; back to the primary later. */
  private chooseWeapon(tick: number) {
    if (this.nade) return;
    const st = this.me.weapon;
    const primary = this.gunAt(0);
    const secondary = this.gunAt(1);
    const mag = (s: number) => st.mags[s] ?? 0;
    const canSwitch = tick - this.lastSwitchTick > 5 * TICK_RATE; // CS: one voluntary switch per 5 s
    let want = this.wantSlot;
    const fighting = this.enemy && tick - this.lastSeenTick < 3 * TICK_RATE;
    const d = this.enemy ? Math.hypot(this.seen.x - this.me.body.feet.x, this.seen.z - this.me.body.feet.z) : Infinity;
    if (fighting && primary && secondary) {
      if (primary.class === 'sniper' && d < SNIPER_TO_PISTOL && mag(1) > 0) want = 1; // forced
      else if (primary.class === 'shotgun' && d > SHOTGUN_TO_PISTOL && mag(1) > 0 && (canSwitch || want === 1)) want = 1;
      else if (primary.class === 'shotgun' && d < SHOTGUN_TO_PISTOL * 0.6 && mag(0) > 0 && canSwitch) want = 0;
      else if (primary.class === 'sniper' && d > SNIPER_TO_PISTOL * 1.6 && mag(0) > 0 && canSwitch) want = 0;
      // Empty mid-fight: skilled bots draw the pistol instead of reloading (CS ReloadCheck).
      if (st.slot === 0 && mag(0) === 0 && st.reloading <= 0 && this.profile.skill > 0.4 && mag(1) > 0) want = 1;
      if (mag(0) === 0 && mag(1) === 0 && d < 2.5) want = 2; // nothing loaded, they're on us: knife
    } else if (tick - this.lastSeenTick > 5 * TICK_RATE && primary) {
      want = 0; // CS: back to the primary after 5 s without an enemy
    }
    if (want !== st.slot && want !== this.wantSlot) this.lastSwitchTick = tick;
    this.wantSlot = want;

    // Reload: empty, or ≤ 60 % with nobody seen for 3 s (snipers only when empty).
    const g = this.heldGun();
    if (g && st.reloading <= 0 && st.slot === want) {
      const m = mag(st.slot);
      const quiet = tick - this.lastSeenTick > 3 * TICK_RATE;
      if (m === 0 || (quiet && m < g.magSize && (g.class === 'sniper' ? m === 0 : m <= g.magSize * 0.6))) this.reloadPulse = true;
    }
  }

  private trackShots(tick: number) {
    const st = this.me.weapon;
    const mag = st.mags[st.slot] ?? 0;
    if (st.slot === this.lastSlot && mag < this.lastMag) this.onShotFired(tick);
    this.lastMag = mag;
    this.lastSlot = st.slot;
  }

  /** CS FireWeaponAtEnemy delays after each shot. */
  private onShotFired(tick: number) {
    const g = this.heldGun();
    if (!g || !this.enemy) return;
    const p = this.profile;
    const d = this.dist(this.enemy);
    let delay = 0;
    if (g.class === 'pistol') delay = p.skill > 0.75 ? 0 : 0.15 + this.rand() * 0.25;
    else if (g.class === 'sniper' || g.class === 'shotgun') delay = 0.1 + this.rand() * 0.2;
    else if (p.skill < 0.5 || d < 10) {
      // Spray, but let go after a long burst (our addition: easy bots shouldn't laser).
      this.sprayShots++;
      if (this.sprayShots >= 6 + Math.round(p.skill * 8)) {
        delay = 0.35 + this.rand() * 0.3;
        this.sprayShots = 0;
      }
    } else if (d > 20) delay = 0.3 + this.rand() * 0.4;
    else delay = 0.15 + this.rand() * 0.35;
    if (delay > 0) {
      this.nextShotTick = tick + Math.round(delay * TICK_RATE);
      this.sprayShots = 0;
    }
  }

  // ------------------------------------------------------------------ grenades

  /**
   * Try a throw at (x, y, z): simulate a few pitches with the real grenade physics and take the best landing within
   * 3 m (smoke 4 m). Frags / molotovs must land well away from me. Returns whether a throw started.
   */
  private tryGrenade(host: BotHost, tx: number, ty: number, tz: number, smoke: boolean): boolean {
    const tick = host.tick;
    if (this.nade || tick < this.nextNadeTick || this.heldGun()?.class === 'sniper') return false;
    const st = this.me.weapon;
    let slot = -1;
    let def: GrenadeDef | null = null;
    // Preference: smoke when asked; otherwise frag, then molotov, then flash.
    const order = smoke ? ['smoke'] : ['frag', 'molotov', 'flash'];
    for (const id of order) {
      for (let s = 3; s < this.me.loadout.length; s++) {
        const d = this.me.loadout[s];
        if (d?.kind === 'grenade' && d.id === id && (st.mags[s] ?? 0) > 0) { slot = s; def = d; break; }
      }
      if (def) break;
    }
    if (!def) return false;
    if (!smoke && this.rand() > 0.35 + this.profile.aggression * 0.4) {
      this.nextNadeTick = tick + 4 * TICK_RATE;
      return false;
    }
    const f = this.me.body.feet;
    const dist = Math.hypot(tx - f.x, tz - f.z);
    if (dist < (smoke ? 4 : 7) || dist > 32) return false;
    const eye = eyeOf(f.x, f.y, f.z, this.me.body.move.crouched);
    const yaw = yawTo(tx - f.x, tz - f.z);
    // Trying throws costs ~1 ms: it shares the room's per-tick planning budget with A*.
    if (!host.pathBudget()) return false;
    const sim = host.predict;
    const start = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    const still = { x: 0, y: 0, z: 0 };
    let bestPitch = 0, bestErr = Infinity;
    // 30 Hz steps (half the server's rate): close enough for a 3 m landing tolerance, half the cost.
    const dt = 2 * TICK_DT;
    for (const pitchDeg of [-10, 5, 20, 32, 45, 58]) {
      const pitch = pitchDeg * DEG;
      throwStart(def, eye, yaw, pitch, still, start);
      sim.clear();
      const g = sim.spawn(def, this.me.id, this.me.team, start, def.cook ? def.windup : 0);
      let lx = g.x, ly = g.y, lz = g.z, done = false;
      for (let t = 0; t < 3.5 && !done; t += dt) {
        sim.step(dt, (gg) => { lx = gg.x; ly = gg.y; lz = gg.z; done = true; });
        if (!done && g.resting) { lx = g.x; ly = g.y; lz = g.z; done = true; }
      }
      const err = Math.hypot(lx - tx, (ly - ty) * 0.5, lz - tz);
      const fromMe = Math.hypot(lx - f.x, lz - f.z);
      if (!smoke && fromMe < 6) continue;
      if (err < bestErr) { bestErr = err; bestPitch = pitch; }
    }
    sim.clear();
    if (bestErr > (smoke ? 4 : 3)) {
      this.nextNadeTick = tick + 2 * TICK_RATE;
      return false;
    }
    this.nade = { slot, yaw, pitch: bestPitch, phase: 0, tick };
    this.nextNadeTick = tick + Math.round((12 + this.rand() * 10) * TICK_RATE);
    return true;
  }

  // ------------------------------------------------------------------ per tick: aim, fire, move

  /** Where the view should point this tick. */
  private steerAim(host: BotHost) {
    const tick = host.tick;
    const f = this.me.body.feet;
    const eye = eyeOf(f.x, f.y, f.z, this.me.body.move.crouched);
    this.combatLook = false;
    if (this.nade) {
      this.wantYaw = this.nade.yaw;
      this.wantPitch = this.nade.pitch;
      this.combatLook = true;
      return;
    }
    const e = this.enemy;
    if (this.mode === Mode.Attack && e && e.alive && this.enemyVisible) {
      this.combatLook = true;
      const ef = e.body.feet;
      const c = e.body.move.crouched;
      // CS: below skill 0.8, aim at the body (a little low). Above: centre mass, higher.
      let ty = ef.y + (this.profile.skill >= 0.8 ? (c ? 0.85 : 1.2) : c ? 0.7 : 1.0);
      let tx = ef.x, tz = ef.z;
      if (this.profile.skill > 0.5) {
        // Lead the target (CS: relative velocity × 0.1 s).
        const v = e.body.move.vel, mv = this.me.body.move.vel;
        tx += (v.x - mv.x) * 0.1;
        tz += (v.z - mv.z) * 0.1;
      }
      if (tick >= this.offRerollTick) {
        this.rollAimOffset(e, tick, false);
        this.offRerollTick = tick + Math.round((0.25 + this.rand() * 0.75) * TICK_RATE);
      }
      tx += this.off.x; ty += this.off.y; tz += this.off.z;
      const dx = tx - eye.x, dy = ty - eye.y, dz = tz - eye.z;
      this.wantYaw = yawTo(dx, dz);
      this.wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
      // Fight the recoil a bit (bullets go where view + punch points; people pull down, bots only partly).
      const pr = punchRad(this.me.weapon);
      const comp = 0.5 * this.profile.skill;
      this.wantPitch -= pr.pitch * comp;
      this.wantYaw -= pr.yaw * comp;
      return;
    }
    if ((this.mode === Mode.Hold || this.mode === Mode.Retreat) && this.enemy) {
      // Watch where they were.
      const dx = this.seen.x - eye.x, dy = this.seen.y + 1.2 - eye.y, dz = this.seen.z - eye.z;
      if (this.mode === Mode.Hold || this.near(this.goal.x, this.goal.z, 1.5)) {
        this.wantYaw = yawTo(dx, dz);
        this.wantPitch = Math.atan2(dy, Math.hypot(dx, dz)) * 0.5;
        this.combatLook = true;
        return;
      }
    }
    // Walking: look where we're going, with an occasional glance around.
    const wp = this.path?.[this.pathIdx];
    if (tick >= this.glanceTick) {
      this.glanceYaw = this.rand() < 0.4 ? (this.rand() * 2 - 1) * 70 * DEG : 0;
      this.glanceTick = tick + Math.round((1 + this.rand() * 2) * TICK_RATE);
    }
    if (this.flee.until > tick) {
      this.wantYaw = yawTo(this.flee.x, this.flee.z);
    } else if (wp) {
      const dx = wp.x - f.x, dz = wp.z - f.z;
      if (Math.hypot(dx, dz) > 0.3) this.wantYaw = yawTo(dx, dz) + this.glanceYaw;
    } else if (this.mode === Mode.Investigate || this.mode === Mode.Chase) {
      this.wantYaw = yawTo(this.goal.x - f.x, this.goal.z - f.z);
    }
    this.wantPitch = 0;
  }

  /** CS SetAimOffset: error = ±range·0.1·(FOV / 90)·(1 − accuracy) per axis; accuracy grows while settled on target. */
  private rollAimOffset(e: BotActor, tick: number, snap: boolean) {
    const d = this.dist(e);
    const acc0 = this.baseAccuracy;
    const focusTime = Math.max(5 * (1 - acc0), 2);
    const focus = Math.min((tick - this.focusTick) / TICK_RATE / focusTime, 0.75);
    const acc = Math.max(acc0, focus);
    const g = this.heldGun();
    const fov = g && this.me.weapon.ads > 0.5 ? g.adsFov : 1;
    const err = d * fov * 0.1 * (1 - acc);
    this.offGoal.x = (this.rand() * 2 - 1) * err;
    this.offGoal.y = (this.rand() * 2 - 1) * err;
    this.offGoal.z = (this.rand() * 2 - 1) * err;
    if (snap) { this.off.x = this.offGoal.x; this.off.y = this.offGoal.y; this.off.z = this.offGoal.z; }
  }

  /** CS UpdateLookAngles: a spring-damper per axis (stiffness 300 / damping 30 in combat, 200 / 25 otherwise). */
  private aimTick(tick: number) {
    const k = this.combatLook ? 300 : 200;
    const d = this.combatLook ? 30 : 25;
    const maxAcc = 3000 * DEG;
    let ay = k * wrap(this.wantYaw - this.yaw) - d * this.yawVel;
    ay = Math.max(-maxAcc, Math.min(maxAcc, ay));
    this.yawVel += ay * TICK_DT;
    this.yaw = wrap(this.yaw + this.yawVel * TICK_DT);
    let ap = k * (this.wantPitch - this.pitch) - d * this.pitchVel;
    ap = Math.max(-maxAcc, Math.min(maxAcc, ap));
    this.pitchVel += ap * TICK_DT;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + this.pitchVel * TICK_DT));
    // CS: turning fast (> 100°/s) resets aim focus.
    if (Math.abs(this.yawVel) > 100 * DEG) this.focusTick = tick;
    // Aim error drifts toward its goal (CS: 10 % per 30 Hz tick).
    const kk = 0.0513;
    this.off.x += (this.offGoal.x - this.off.x) * kk;
    this.off.y += (this.offGoal.y - this.off.y) * kk;
    this.off.z += (this.offGoal.z - this.off.z) * kk;
  }

  private weaponTick(host: BotHost) {
    const tick = host.tick;
    const w = this.input.weapon;
    const st = this.me.weapon;
    w.fire = false;
    w.alt = false;
    w.reload = false;
    this.input.move.ads = false;

    // Grenade throw sequence: draw → pull the pin when aimed → release after the wind-up → back to the gun.
    if (this.nade) {
      const n = this.nade;
      w.slot = n.slot;
      const aimed = Math.abs(wrap(this.yaw - n.yaw)) < 2 * DEG && Math.abs(this.pitch - n.pitch) < 2 * DEG;
      if (n.phase === 0) {
        if (st.slot === n.slot && st.draw <= 0 && aimed) { n.phase = 1; n.tick = tick; }
        else if (tick - n.tick > 3 * TICK_RATE || (this.enemyVisible && this.enemy && this.dist(this.enemy) < 8)) this.nade = null;
      }
      if (n.phase === 1) {
        w.fire = tick - n.tick < Math.round(0.3 * TICK_RATE) || !aimed;
        if (st.cook < 0 && tick - n.tick > 2) { n.phase = 2; n.tick = tick; }
      } else if (n.phase === 2) {
        if (tick - n.tick > 0.3 * TICK_RATE) this.nade = null;
      }
      if (!this.nade) w.slot = this.wantSlot;
      this.fireOut = w.fire;
      return;
    }

    w.slot = this.wantSlot;
    if (this.reloadPulse) {
      w.reload = true;
      this.reloadPulse = false;
    }
    const e = this.enemy;
    if (this.mode !== Mode.Attack || !e || !e.alive || !this.enemyVisible || st.slot !== this.wantSlot || st.draw > 0) {
      this.fireOut = false;
      return;
    }
    const def = this.me.loadout[st.slot];
    const f = this.me.body.feet;
    const ef = e.body.feet;
    const d = Math.hypot(ef.x - f.x, ef.y - f.y, ef.z - f.z);

    if (def?.kind === 'melee') {
      if (d < 2.0) {
        // CS: stab a back-turned enemy, else 1 in 3 stab.
        const behind = Math.cos(e.yaw - this.yaw) > 0.8;
        if (behind || this.rand() < 0.33) w.alt = true;
        else w.fire = !this.fireOut;
      }
      this.fireOut = w.fire;
      return;
    }
    if (def?.kind !== 'gun') return;
    const use = CLASS_USE[def.class];
    // Never shoot past the gun's useful range (the bot closes in instead, see moveTick).
    if (d > use.max) { this.fireOut = false; return; }
    if (e.protectedUntil > tick) { this.fireOut = false; return; }

    // Aim: snipers scope beyond 7.5 m; rifles aim down sights far away while holding still.
    const sniper = def.class === 'sniper';
    if (sniper && d > 7.5) {
      w.alt = true;
      this.input.move.ads = true;
      if (st.ads > 0.95) { if (this.scopedTick < 0) this.scopedTick = tick; } else this.scopedTick = -1;
    } else if (def.class === 'rifle' && d > 20 && (this.crouchHold || !this.dodgeOn)) {
      w.alt = true;
      this.input.move.ads = true;
    }

    // On target? (CS: within atan(halfSize / range) of the aim spot; 16 u snipers, 32 u others → 0.4 / 0.6 m here.)
    const eye = eyeOf(f.x, f.y, f.z, this.me.body.move.crouched);
    const ty = ef.y + (e.body.move.crouched ? 0.75 : 1.05);
    const dx = ef.x - eye.x, dy = ty - eye.y, dz = ef.z - eye.z;
    const yErr = Math.abs(wrap(yawTo(dx, dz) - this.yaw));
    const pErr = Math.abs(Math.atan2(dy, Math.hypot(dx, dz)) - this.pitch);
    const tol = Math.atan((sniper ? 0.4 : 0.6) / Math.max(1, d));
    let ok = yErr < tol && pErr < tol * 1.5 && tick >= this.nextShotTick && st.reloading <= 0 && (st.mags[st.slot] ?? 0) > 0;
    if (sniper && d > 7.5) {
      const v = this.me.body.move.vel;
      ok &&= this.scopedTick >= 0 && tick - this.scopedTick > (0.2 + this.profile.reaction) * TICK_RATE && Math.hypot(v.x, v.z) < 0.4;
    }
    if (st.modes[st.slot] === 'auto') w.fire = ok;
    else w.fire = ok && !this.fireOut; // semi: one press per shot
    this.fireOut = w.fire;
  }

  private moveTick(host: BotHost) {
    const tick = host.tick;
    const m = this.input.move;
    const f = this.me.body.feet;
    m.forward = m.right = 0;
    m.jump = false;
    m.crouch = false;
    m.sprint = false;
    let wx = 0, wz = 0;

    if (this.flee.until > tick) {
      wx = this.flee.x; wz = this.flee.z;
      m.sprint = true;
    } else if (this.mode === Mode.Attack && this.enemy && this.enemyVisible) {
      const e = this.enemy;
      const ef = e.body.feet;
      const dx = ef.x - f.x, dz = ef.z - f.z;
      const d = Math.hypot(dx, dz);
      const tx = dx / (d || 1), tz = dz / (d || 1);
      const g = this.heldGun();
      const cls = g?.class;
      const sniping = cls === 'sniper' && d > 7.5;
      const melee = !g;
      // Out of this gun's range: walk toward them (on the path) instead of shooting.
      const outOfRange = g ? d > CLASS_USE[g.class].max : d > 2;
      if (outOfRange || melee) {
        this.followTowards(host, ef.x, ef.y, ef.z);
        wx = this.steerX; wz = this.steerZ;
        m.sprint = melee && d > 6;
      } else if (this.crouchHold || sniping) {
        m.crouch = this.crouchHold;
      } else {
        // Dodge: steady / left / right / jump, re-picked every 0.3–1.0 s (CS).
        if (this.dodgeOn && tick >= this.dodgeUntil) {
          const r = this.rand();
          this.dodge = this.dodgeCount === 0 && r < 0.33 && this.profile.skill > 0.5 ? 3 : r < 0.33 ? 0 : r < 0.66 ? 1 : 2;
          this.dodgeCount++;
          this.dodgeUntil = tick + Math.round((0.3 + this.rand() * 0.7) * TICK_RATE);
          if (this.dodge === 3) this.input.jumpPressed = true;
        }
        // Looking at them: right = (−tz, tx).
        if (this.dodgeOn && this.dodge === 1) { wx = tz; wz = -tx; }
        else if (this.dodgeOn && this.dodge === 2) { wx = -tz; wz = tx; }
        // Keep the preferred range (CS: low skill, or close-range guns always).
        const prefer = cls === 'shotgun' ? CLASS_USE.shotgun.prefer : cls === 'smg' ? Math.min(this.preferDist, CLASS_USE.smg.prefer) : this.preferDist;
        const keepRange = this.profile.skill < 0.66 || cls === 'shotgun' || cls === 'smg';
        if (keepRange && d > prefer + 3) { wx += tx; wz += tz; }
        else if (keepRange && d < prefer - 3 && cls !== 'shotgun') { wx -= tx; wz -= tz; }
      }
    } else if (this.mode !== Mode.Hold && this.path) {
      this.followPath(host);
      wx = this.steerX; wz = this.steerZ;
      // Run when nothing's been seen for a while; walk while hunting someone who was just here.
      m.sprint = tick - this.lastSeenTick > 5 * TICK_RATE && this.mode !== Mode.Chase && this.mode !== Mode.Investigate;
      if (this.mode === Mode.Retreat) m.sprint = true;
    } else if (this.mode === Mode.Hold) {
      m.crouch = this.crouchHold;
    }

    // World direction → forward / right relative to where we look.
    const l = Math.hypot(wx, wz);
    if (l > 1e-3) {
      wx /= l; wz /= l;
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      m.forward = -s * wx - c * wz;
      m.right = c * wx - s * wz;
    }
    // Sprinting only counts forward and never while aiming / firing.
    if (m.forward < 0.5 || this.input.weapon.fire || m.ads) m.sprint = false;
  }

  private steerX = 0;
  private steerZ = 0;

  /** Steer along the current path (sets steerX/Z); handles jumps and waypoint advancing. */
  private followPath(host: BotHost) {
    this.steerX = this.steerZ = 0;
    const path = this.path;
    if (!path) return;
    const f = this.me.body.feet;
    let wp = path[this.pathIdx];
    while (wp) {
      const dh = Math.hypot(wp.x - f.x, wp.z - f.z);
      const reach = wp.how === NAV_DROP ? 0.7 : 0.45;
      if (dh < reach && Math.abs(wp.y - f.y) < 1.4) {
        this.pathIdx++;
        wp = path[this.pathIdx];
      } else break;
    }
    if (!wp) {
      this.path = null;
      if (this.mode === Mode.Hunt) this.hasGoal = false;
      return;
    }
    const dx = wp.x - f.x, dz = wp.z - f.z;
    const dh = Math.hypot(dx, dz);
    if (wp.how === NAV_JUMP && dh < 1.3 && this.jumpedFor !== this.pathIdx && this.me.body.move.grounded) {
      this.input.jumpPressed = true;
      this.input.move.jump = true;
      this.jumpedFor = this.pathIdx;
    }
    this.steerX = dx / (dh || 1);
    this.steerZ = dz / (dh || 1);
    void host;
  }

  /** Move toward a point: straight if nothing's in the way at knee height, else along a (cached) path. */
  private followTowards(host: BotHost, x: number, y: number, z: number) {
    const f = this.me.body.feet;
    if (clearLine(host, f.x, f.y + 0.6, f.z, x, y + 0.6, z) && Math.abs(y - f.y) < 1) {
      const dx = x - f.x, dz = z - f.z, l = Math.hypot(dx, dz) || 1;
      this.steerX = dx / l;
      this.steerZ = dz / l;
      return;
    }
    if (!this.path || host.tick >= this.repathTick) {
      if (host.pathBudget()) {
        const nav = host.nav;
        const nodes = nav.findPath(nav.nearest(f.x, f.y, f.z), nav.nearest(x, y, z));
        this.path = nodes ? nav.smooth(nodes) : null;
        this.pathIdx = this.path && this.path.length > 1 ? 1 : 0;
        this.jumpedFor = -1;
        this.repathTick = host.tick + TICK_RATE;
      }
    }
    this.followPath(host);
  }
}
