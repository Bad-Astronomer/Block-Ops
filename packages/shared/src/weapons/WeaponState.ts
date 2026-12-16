import { effectiveGun, type FireMode, type GunDef, type Kick, type MeleeDef, type MoveCond, type WeaponDef } from './defs.ts';
import { handlingOf, type WeaponMods } from './attachments.ts';
import { COMBAT } from '../combat.ts';
import { GRENADES_READY, type GrenadeDef } from './grenades.ts';

/**
 * Deterministic weapon simulation, ticked at 60 Hz from the same inputs on the client
 * (prediction, feel) and the server (authority). Randomness comes only from the
 * caller-provided seeded RNG (see rng.ts), so both sides produce identical shots.
 *
 * Model: Counter-Strike 1.6 (owner decision). Per gun: spread = f(movement state, accuracy),
 * accuracy from shots fired (rifles) or time between shots (pistols), and a view "punch"
 * (KickBack) that offsets where bullets go and decays like HL's PM_DropPunchAngle.
 * See docs/design/CS16_REFERENCE.md for the source formulas.
 */

const DEG = Math.PI / 180;

export interface WeaponInput {
  fire: boolean;
  /** RMB: aim down sights (guns) or stab (melee). */
  alt: boolean;
  reload: boolean;
  toggleMode: boolean;
  /** Rail device (laser / flashlight) switched on — T toggles; a laser's hip-fire bonus only counts while it's on. */
  railOn?: boolean;
  /** Desired loadout slot (0 = primary, 1 = secondary, 2 = melee, 3 / 4 = grenades). */
  slot: number;
}

export interface MoveCtx {
  /** Horizontal speed, m/s. */
  speed: number;
  grounded: boolean;
  crouched: boolean;
  /** Sprinting this tick (drives the sprint accuracy penalty). */
  sprinting?: boolean;
  /** Cheats (host's ALLOW CHEATS): shots don't use up the magazine / throws don't use up grenades. */
  infAmmo?: boolean;
  infNades?: boolean;
}

export interface WeaponState {
  slot: number;
  /** 0..1 sprint accuracy penalty: rises while sprinting, fades after (COMBAT.sprint*). */
  sprintPenalty: number;
  draw: number;
  /** Rounds in the magazine, per loadout slot (melee 0; grenade slots: grenades left, 1 per life). */
  mags: number[];
  /**
   * Spare rounds per loadout slot; −1 = unlimited (TDM). Zombies has limited ammo (ZOMBIES.md): reloads take from it,
   * and with none left a gun can't be reloaded. Set by the server ('zammo'), then used up the same way on both sides.
   */
  reserve: number[];
  reloading: number;
  cooldown: number;
  /** Fire mode per loadout slot. */
  modes: FireMode[];
  /** Suppressor on, per loadout slot (barrel attachment, set at spawn — see `modsFrom`). */
  suppressed: boolean[];
  /** Foregrip id per loadout slot ('' = none). */
  grip: string[];
  /** Optic id per loadout slot ('' = none; its aim-speed handling). */
  optic: string[];
  /** Rail id per loadout slot ('' = none; laser = tighter hip fire, flashlight = no stats). */
  rail: string[];
  /** Rail device switched on (from the input; see WeaponInput.railOn). */
  railOn: boolean;
  /** Seconds of weapon time (for time-based pistol accuracy). */
  time: number;
  /** CS m_iShotsFired. */
  shots: number;
  /** CS m_flAccuracy. */
  accuracy: number;
  /** Time of the last shot (0 = none since deploy). */
  lastFire: number;
  /** Fired since the trigger went down (CS m_bDelayFire). */
  delayFire: boolean;
  decreaseShotsAt: number;
  /** KickBack lateral direction (0/1). */
  direction: number;
  /** View punch in degrees (pitch: + = up, yaw: + = left). Bullets go where view + punch points. */
  punchPitch: number;
  punchYaw: number;
  /** Reloading one round at a time (shotguns, Sixer); `reloading` counts down to the next round. */
  shellReloading: boolean;
  /** Burst rounds still to fire, and time until the next one. */
  burstLeft: number;
  burstTimer: number;
  ads: number;
  prevFire: boolean;
  prevAlt: boolean;
  /** Grenade in hand: seconds since the pin was pulled (−1 = pin in). */
  cook: number;
  /** Fire was released during the wind-up: throw as soon as the wind-up ends. */
  throwQueued: boolean;
}

export interface GunShot {
  /** Spread offsets (tangent, view space). */
  spreadX: number;
  spreadY: number;
  /** Punch at the moment of firing (radians) — add to the view angles for this bullet. */
  aimPitch: number;
  aimYaw: number;
}

export interface WeaponTickResult {
  shots: GunShot[];
  swing: 'slash' | 'stab' | null;
  reloadStarted: boolean;
  reloaded: boolean;
  dry: boolean;
  switched: boolean;
  modeChanged: boolean;
  /** Pin pulled this tick (wind-up starts). */
  pinPulled: boolean;
  /** A grenade left the hand this tick (`inHand`: overcooked, it goes off right here). `cooked` = fuse already spent. */
  thrown: { def: GrenadeDef; cooked: number; inHand: boolean } | null;
}

const initAccuracy = (def: WeaponDef | undefined) => (def?.kind === 'gun' ? def.accuracy.init : 0);

export function createWeaponState(loadout: WeaponDef[], mods?: WeaponMods): WeaponState {
  return {
    slot: 0,
    sprintPenalty: 0,
    draw: 0,
    mags: loadout.map((d) => (d.kind === 'gun' ? d.magSize : d.kind === 'grenade' && GRENADES_READY.includes(d.id) ? d.carry : 0)),
    reserve: loadout.map(() => -1),
    reloading: 0,
    cooldown: 0,
    modes: loadout.map((d) => (d.kind === 'gun' ? d.modes[0]! : 'semi')),
    ...modsFor(loadout, mods),
    railOn: true,
    time: 0,
    shots: 0,
    accuracy: initAccuracy(loadout[0]),
    lastFire: 0,
    delayFire: false,
    decreaseShotsAt: 0,
    direction: 0,
    punchPitch: 0,
    punchYaw: 0,
    shellReloading: false,
    burstLeft: 0,
    burstTimer: 0,
    ads: 0,
    prevFire: false,
    prevAlt: false,
    cook: -1,
    throwQueued: false,
  };
}

/** Current spread (CS vecSpread) for a gun in this state — also drives the crosshair. */
export function currentSpread(def: GunDef, st: WeaponState, ctx: MoveCtx): number {
  const s = def.spread;
  const t = def.accuracy.type;
  const sprintMul = 1 + (COMBAT.sprintSpreadMul - 1) * st.sprintPenalty;
  const f = t === 'shots' ? st.accuracy : t === 'fixed' ? 1 : 1 - st.accuracy;
  const term = !ctx.grounded
    ? s.air
    : ctx.speed > s.moveSpeed
      ? s.move
      : s.walk && ctx.speed > (s.walkSpeed ?? 0)
        ? s.walk
        : ctx.crouched && s.duck
          ? s.duck
          : s.stand;
  let spread = term[0] + term[1] * f;
  if (s.unscoped) spread += s.unscoped * (1 - st.ads);
  // Laser (rail): tighter hip fire, fading out as you aim in.
  const hip = st.railOn ? handlingOf([st.grip[st.slot], st.optic[st.slot], st.rail[st.slot]]).hipSpreadMul : 1;
  if (hip !== 1) spread *= 1 - (1 - hip) * (1 - st.ads);
  return spread * sprintMul * (1 - st.ads * (1 - def.adsSpreadMul));
}

/** HL PM_DropPunchAngle: shrink the punch vector by (10 + len/2) degrees per second. */
function dropPunch(st: WeaponState, dt: number) {
  const len = Math.hypot(st.punchPitch, st.punchYaw);
  if (len <= 0) return;
  const next = Math.max(0, len - (10 + len * 0.5) * dt);
  const k = next / len;
  st.punchPitch *= k;
  st.punchYaw *= k;
}

/** CS 1.6 CBasePlayerWeapon::KickBack (vanilla branch). */
function kickBack(st: WeaponState, k: Kick, rng: () => number, mul = 1) {
  const [upBase, latBase, upMod, latMod, upMax0, latMax0, dirChange] = k;
  // `mul` (foregrip) scales the kicks and their caps, so long sprays stay smaller too.
  const upMax = upMax0 * mul, latMax = latMax0 * mul;
  const up = (st.shots === 1 ? upBase : st.shots * upMod + upBase) * mul;
  const lat = (st.shots === 1 ? latBase : st.shots * latMod + latBase) * mul;
  st.punchPitch = Math.min(upMax, st.punchPitch + up);
  if (st.direction === 1) st.punchYaw = Math.min(latMax, st.punchYaw + lat);
  else st.punchYaw = Math.max(-latMax, st.punchYaw - lat);
  if (Math.floor(rng() * (dirChange + 1)) === 0) st.direction = 1 - st.direction;
}

function kickCond(order: MoveCond[], ctx: MoveCtx): MoveCond {
  for (const c of order) {
    if (c === 'move' && ctx.speed > 0.05) return c;
    if (c === 'air' && !ctx.grounded) return c;
    if (c === 'duck' && ctx.crouched) return c;
    if (c === 'stand') return c;
  }
  return 'stand';
}

/**
 * Advance one tick. `rngFor(k)` must return a seeded RNG for the k-th shot this tick
 * (client and server pass shotRng(playerId, inputSeq, k)).
 */
export function tickWeapon(
  loadout: WeaponDef[],
  st: WeaponState,
  inp: WeaponInput,
  ctx: MoveCtx,
  dt: number,
  rngFor: (k: number) => () => number,
): WeaponTickResult {
  st.railOn = inp.railOn ?? true;
  const out: WeaponTickResult = { shots: [], swing: null, reloadStarted: false, reloaded: false, dry: false, switched: false, modeChanged: false, pinPulled: false, thrown: null };
  const firePressed = inp.fire && !st.prevFire;
  const altPressed = inp.alt && !st.prevAlt;
  st.prevFire = inp.fire;
  st.prevAlt = inp.alt;
  st.time += dt;
  dropPunch(st, dt);
  st.sprintPenalty = ctx.sprinting
    ? Math.min(1, st.sprintPenalty + dt / COMBAT.sprintPenaltyRise)
    : Math.max(0, st.sprintPenalty - dt / COMBAT.sprintPenaltyDecay);

  // Slot switch (CS Deploy: accuracy and shot count start fresh).
  let slot = Math.max(0, Math.min(loadout.length - 1, inp.slot | 0));
  if (loadout[slot]!.kind === 'grenade' && st.mags[slot]! <= 0) slot = st.slot; // no grenade left in that slot
  if (slot !== st.slot) {
    // Switching away with the pin out puts it back (no live drop).
    st.cook = -1;
    st.throwQueued = false;
    st.slot = slot;
    st.draw = loadout[slot]!.drawTime;
    st.reloading = 0;
    st.ads = 0;
    st.cooldown = 0;
    st.shots = 0;
    st.accuracy = initAccuracy(loadout[slot]);
    st.lastFire = 0;
    st.delayFire = false;
    st.shellReloading = false;
    st.burstLeft = 0;
    out.switched = true;
  }
  const def = loadout[st.slot]!;
  st.draw = Math.max(0, st.draw - dt);
  st.cooldown = Math.max(0, st.cooldown - dt);

  if (def.kind === 'melee') return tickMelee(def, st, inp, altPressed, out);
  if (def.kind === 'grenade') return tickGrenade(def, st, inp, firePressed, dt, out, !!ctx.infNades);

  // ---- gun ----
  const s = st.slot;
  const g = effectiveGun(def, !!st.suppressed[s]);
  // Bolt snipers drop out of the scope until the next round is chambered (CS AWP/Scout).
  const scopeBlocked = !!g.unscopeOnShot && st.cooldown > 0 && st.lastFire > 0;
  // (The Twins never aim: right-click is their volley.)
  const adsTarget = !g.dual && inp.alt && st.reloading <= 0 && st.draw <= 0 && !scopeBlocked ? 1 : 0;
  st.ads = scopeBlocked ? 0 : st.ads + (adsTarget - st.ads) * Math.min(1, dt * 14 * handlingOf([st.grip[s], st.optic[s], st.rail[s]]).adsSpeedMul);

  // Trigger released (CS ItemPostFrame): pistols reset the shot count; others decay it.
  if (!inp.fire) {
    if (st.delayFire) {
      st.delayFire = false;
      if (st.shots > 15) st.shots = 15;
      st.decreaseShotsAt = st.time + 0.4;
    }
    if (g.class === 'pistol') st.shots = 0;
    else if (st.shots > 0 && st.decreaseShotsAt < st.time) {
      st.decreaseShotsAt = st.time + 0.0225;
      st.shots--;
      if (st.shots === 0 && g.accuracy.type === 'shots') st.accuracy = g.accuracy.init; // (ReGameDLL fix)
    }
  }

  if (inp.toggleMode && g.modes.length > 1) {
    st.modes[s] = g.modes[(g.modes.indexOf(st.modes[s]!) + 1) % g.modes.length]!;
    out.modeChanged = true;
  }
  const startReload = () => {
    if (st.reserve[s] === 0 || st.mags[s]! >= g.magSize) return; // nothing to load
    st.burstLeft = 0;
    if (g.shellReload) {
      st.shellReloading = true;
      st.reloading = g.shellReload.start + g.shellReload.perShell;
    } else st.reloading = g.reloadTime;
    if (g.accuracy.type === 'shots') {
      st.shots = 0;
      st.accuracy = g.accuracy.init;
    }
    out.reloadStarted = true;
  };
  const trigger = st.modes[s] === 'auto' ? inp.fire : firePressed;

  // Shell reloads: pressing fire with at least one round loaded cancels the reload (CS shotguns; owner's Sixer spec).
  if (st.shellReloading && st.reloading > 0 && firePressed && st.mags[s]! > 0) {
    st.shellReloading = false;
    st.reloading = 0;
  }
  if (inp.reload && st.reloading <= 0 && st.mags[s]! < g.magSize) startReload();
  if (st.reloading > 0) {
    st.reloading -= dt;
    if (st.reloading <= 0) {
      if (st.shellReloading) {
        st.mags[s]!++;
        if (st.reserve[s]! > 0) st.reserve[s]!--;
        if (st.mags[s]! < g.magSize && st.reserve[s] !== 0) st.reloading += g.shellReload!.perShell;
        else {
          st.reloading = 0;
          st.shellReloading = false;
          out.reloaded = true;
        }
      } else {
        st.reloading = 0;
        const need = g.magSize - st.mags[s]!;
        const take = st.reserve[s]! < 0 ? need : Math.min(need, st.reserve[s]!);
        st.mags[s]! += take;
        if (st.reserve[s]! >= 0) st.reserve[s]! -= take;
        out.reloaded = true;
      }
    }
    if (st.reloading > 0) return out;
  }

  // Remaining burst rounds (G-18).
  if (st.burstLeft > 0) {
    st.burstTimer -= dt;
    if (st.burstTimer <= 0) {
      if (st.mags[s]! > 0) fire(g, st, ctx, out, rngFor, g.burst!.spread);
      st.burstLeft = st.mags[s]! > 0 ? st.burstLeft - 1 : 0;
      st.burstTimer += g.burst!.interval;
      if (st.mags[s] === 0) startReload();
    }
    return out;
  }

  // The Twins' volley (owner, 2026-12-16): right-click fires both guns at once, then a pause.
  if (g.dual && altPressed && st.cooldown <= 0 && st.draw <= 0) {
    if (st.mags[s]! <= 0) {
      out.dry = true;
      st.cooldown = 0.25;
      startReload();
      return out;
    }
    fire(g, st, ctx, out, rngFor);
    if (st.mags[s]! > 0) fire(g, st, ctx, out, rngFor);
    st.cooldown = g.dual.volleyCycle;
    if (st.mags[s] === 0) startReload();
    return out;
  }
  if (trigger && st.cooldown <= 0 && st.draw <= 0) {
    if (st.mags[s]! <= 0) {
      out.dry = true;
      st.cooldown = 0.25;
      startReload();
      return out;
    }
    fire(g, st, ctx, out, rngFor);
    if (st.modes[s] === 'burst' && g.burst) {
      st.burstLeft = g.burst.count - 1;
      st.burstTimer = g.burst.interval;
      st.cooldown = g.burst.cycle;
    }
    if (st.mags[s] === 0) startReload();
  }
  return out;
}

/** One trigger pull: spread from the pre-shot accuracy, accuracy update, bullet/pellets, then the kick. */
function fire(g: GunDef, st: WeaponState, ctx: MoveCtx, out: WeaponTickResult, rngFor: (k: number) => () => number, fixedSpread?: number) {
  const s = st.slot;
  // Spread uses the accuracy from before this shot (CS computes it in PrimaryAttack, then Fire updates it).
  const spread = fixedSpread ?? currentSpread(g, st, ctx);
  if (!ctx.infAmmo) st.mags[s]!--;
  st.cooldown += 60 / g.rpm;
  st.shots++;
  st.delayFire = true;
  const a = g.accuracy;
  if (a.type === 'shots') {
    const p = Math.pow(st.shots, a.pow) / a.div;
    st.accuracy = Math.min(a.cap, (a.intDiv ? Math.floor(p) : p) + a.base);
  } else if (a.type === 'time') {
    if (st.lastFire !== 0) st.accuracy = Math.min(a.max, Math.max(a.min, st.accuracy - (a.recover - (st.time - st.lastFire)) * a.rate));
  } else if (a.type === 'recover') {
    st.accuracy = st.lastFire === 0 ? a.init : Math.min(a.cap, a.base + (st.time - st.lastFire) * a.rate);
  }
  st.lastFire = st.time;
  const aimPitch = st.punchPitch * DEG, aimYaw = st.punchYaw * DEG;
  const n = g.pellets ?? 1;
  for (let k = 0; k < n; k++) {
    const rng = rngFor(out.shots.length);
    // FireBullets3: x, y each the sum of two uniforms in [−0.5, 0.5] ("circular gaussian").
    const x = rng() - 0.5 + (rng() - 0.5);
    const y = rng() - 0.5 + (rng() - 0.5);
    out.shots.push({ spreadX: x * spread, spreadY: y * spread, aimPitch, aimYaw });
  }
  // Kick after the bullet (CS order), so it moves the NEXT shot. A foregrip scales what this shot adds.
  const kr = rngFor(1000 + out.shots.length);
  const kk = g.kick;
  const rm = handlingOf([st.grip[st.slot], st.optic[st.slot], st.rail[st.slot]]).recoilMul;
  const p0 = st.punchPitch, y0 = st.punchYaw;
  if (kk.type === 'kickback') kickBack(st, kk[kickCond(kk.order, ctx)], kr, rm);
  else if (kk.type === 'punch') st.punchPitch += kk.up;
  else {
    const [lo, hi] = ctx.grounded ? kk.up : kk.airUp;
    st.punchPitch += lo + (hi - lo) * kr();
    st.punchYaw += (kr() * 2 - 1) * kk.side;
  }
  if (rm !== 1 && kk.type !== 'kickback') {
    st.punchPitch = p0 + (st.punchPitch - p0) * rm;
    st.punchYaw = y0 + (st.punchYaw - y0) * rm;
  }
}

/** Per-slot attachment state for a loadout (only guns that can take each attachment get it). */
export function modsFor(loadout: WeaponDef[], mods?: Partial<WeaponMods>): WeaponMods {
  const fits = (slot: 'underbarrel' | 'optic' | 'rail', list: string[] | undefined) =>
    loadout.map((d, i) => (d.kind === 'gun' && list?.[i] && d.slots?.[slot]?.includes(list[i]!) ? list[i]! : ''));
  return {
    suppressed: loadout.map((d, i) => d.kind === 'gun' && !!d.suppressor && !!mods?.suppressed?.[i]),
    grip: fits('underbarrel', mods?.grip),
    optic: fits('optic', mods?.optic),
    rail: fits('rail', mods?.rail),
  };
}

function tickMelee(def: MeleeDef, st: WeaponState, inp: WeaponInput, altPressed: boolean, out: WeaponTickResult): WeaponTickResult {
  st.ads = 0;
  if (st.draw > 0 || st.cooldown > 0) return out;
  if (altPressed) {
    out.swing = 'stab';
    st.cooldown = def.stab.interval;
  } else if (inp.fire) {
    out.swing = 'slash';
    st.cooldown = def.slash.interval;
  }
  return out;
}

/** Degrees → radians for the current punch (camera offset). */
export function punchRad(st: WeaponState): { pitch: number; yaw: number } {
  return { pitch: st.punchPitch * DEG, yaw: st.punchYaw * DEG };
}

/** The gun in hand as currently configured (suppressor on/off) — for damage, spread and the crosshair. */
export function gunInHand(loadout: WeaponDef[], st: WeaponState): GunDef | null {
  const d = loadout[st.slot];
  return d?.kind === 'gun' ? effectiveGun(d, !!st.suppressed[st.slot]) : null;
}

/**
 * Grenade in hand: press = pull the pin (wind-up of `windup` s), hold = cook (cookable types: the fuse is running),
 * release = throw (a release during the wind-up throws when it ends). Holding a cookable past its fuse = it goes off in
 * your hand. One per slot per life.
 */
function tickGrenade(def: GrenadeDef, st: WeaponState, inp: WeaponInput, firePressed: boolean, dt: number, out: WeaponTickResult, infinite: boolean): WeaponTickResult {
  const s = st.slot;
  if (st.mags[s]! <= 0) return out;
  if (st.cook < 0) {
    if (firePressed && st.draw <= 0 && st.cooldown <= 0) {
      st.cook = 0;
      st.throwQueued = false;
      out.pinPulled = true;
    }
    return out;
  }
  st.cook += dt;
  if (!inp.fire) st.throwQueued = true;
  const overcooked = def.cook && st.cook >= def.fuse;
  if (overcooked || (st.throwQueued && st.cook >= def.windup)) {
    out.thrown = { def, cooked: def.cook ? Math.min(st.cook, def.fuse) : 0, inHand: overcooked };
    if (!infinite) st.mags[s]!--;
    st.cook = -1;
    st.throwQueued = false;
    st.cooldown = 0.4;
  }
  return out;
}
