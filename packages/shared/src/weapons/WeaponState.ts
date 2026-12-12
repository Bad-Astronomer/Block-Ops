import type { FireMode, GunDef, MeleeDef, WeaponDef } from './defs.ts';

/**
 * Deterministic weapon simulation, ticked at 60 Hz from the same inputs on the client
 * (prediction, feel) and the server (authority). Randomness comes only from the
 * caller-provided seeded RNG (see rng.ts), so both sides produce identical shots.
 */

export interface WeaponInput {
  fire: boolean;
  /** RMB: aim down sights (guns) or stab (melee). */
  alt: boolean;
  reload: boolean;
  toggleMode: boolean;
  /** Desired loadout slot (0 = primary, 1 = secondary, 2 = melee). */
  slot: number;
}

export interface MoveCtx {
  speed: number;
  grounded: boolean;
  crouched: boolean;
}

export interface WeaponState {
  slot: number;
  draw: number;
  /** Rounds in the magazine, per loadout slot (melee slots stay 0). */
  mags: number[];
  reloading: number;
  cooldown: number;
  /** Fire mode per loadout slot. */
  modes: FireMode[];
  sprayIndex: number;
  sinceShot: number;
  bloom: number;
  ads: number;
  prevFire: boolean;
  prevAlt: boolean;
}

export interface GunShot {
  spreadX: number;
  spreadY: number;
  kickPitch: number;
  kickYaw: number;
}

export interface WeaponTickResult {
  shots: GunShot[];
  swing: 'slash' | 'stab' | null;
  reloadStarted: boolean;
  reloaded: boolean;
  dry: boolean;
  switched: boolean;
  modeChanged: boolean;
}

export function createWeaponState(loadout: WeaponDef[]): WeaponState {
  return {
    slot: 0,
    draw: 0,
    mags: loadout.map((d) => (d.kind === 'gun' ? d.magSize : 0)),
    reloading: 0,
    cooldown: 0,
    modes: loadout.map((d) => (d.kind === 'gun' ? d.modes[0]! : 'semi')),
    sprayIndex: 0,
    sinceShot: 10,
    bloom: 0,
    ads: 0,
    prevFire: false,
    prevAlt: false,
  };
}

export function currentSpread(def: GunDef, st: WeaponState, ctx: MoveCtx): number {
  const s = def.spread;
  let spread = s.base + st.bloom;
  spread += Math.min(1, ctx.speed / 7) * s.move;
  if (!ctx.grounded) spread += s.air;
  if (ctx.crouched && ctx.grounded) spread *= s.crouchMul;
  spread *= 1 - st.ads * (1 - s.adsMul);
  return spread;
}

function patternStep(def: GunDef, i: number): [number, number] {
  const p = def.recoil.pattern;
  if (i < p.length) return p[i]!;
  const tail = Math.min(8, p.length);
  return p[p.length - tail + ((i - p.length) % tail)]!;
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
  const out: WeaponTickResult = { shots: [], swing: null, reloadStarted: false, reloaded: false, dry: false, switched: false, modeChanged: false };
  const firePressed = inp.fire && !st.prevFire;
  const altPressed = inp.alt && !st.prevAlt;
  st.prevFire = inp.fire;
  st.prevAlt = inp.alt;

  // Slot switch.
  const slot = Math.max(0, Math.min(loadout.length - 1, inp.slot | 0));
  if (slot !== st.slot) {
    st.slot = slot;
    st.draw = loadout[slot]!.drawTime;
    st.reloading = 0;
    st.sprayIndex = 0;
    st.ads = 0;
    st.cooldown = 0;
    out.switched = true;
  }
  const def = loadout[st.slot]!;
  st.draw = Math.max(0, st.draw - dt);
  st.cooldown = Math.max(0, st.cooldown - dt);
  st.sinceShot += dt;

  if (def.kind === 'melee') return tickMelee(def, st, inp, altPressed, out);

  // ---- gun ----
  const g = def;
  const s = st.slot;
  st.bloom = Math.max(0, st.bloom - g.spread.bloomDecay * dt);
  const adsTarget = inp.alt && st.reloading <= 0 && st.draw <= 0 ? 1 : 0;
  st.ads += (adsTarget - st.ads) * Math.min(1, dt * 14);
  if (st.sinceShot > 0.35) st.sprayIndex = 0;

  if (inp.toggleMode && g.modes.length > 1) {
    st.modes[s] = g.modes[(g.modes.indexOf(st.modes[s]!) + 1) % g.modes.length]!;
    out.modeChanged = true;
  }
  if (inp.reload && st.reloading <= 0 && st.mags[s]! < g.magSize) {
    st.reloading = g.reloadTime;
    out.reloadStarted = true;
  }
  if (st.reloading > 0) {
    st.reloading -= dt;
    if (st.reloading <= 0) {
      st.reloading = 0;
      st.mags[s] = g.magSize;
      out.reloaded = true;
    }
    return out;
  }

  const trigger = st.modes[s] === 'semi' ? firePressed : inp.fire;
  if (trigger && st.cooldown <= 0 && st.draw <= 0) {
    if (st.mags[s]! <= 0) {
      out.dry = true;
      st.cooldown = 0.25;
      st.reloading = g.reloadTime;
      out.reloadStarted = true;
      return out;
    }
    st.mags[s]!--;
    st.cooldown += 60 / g.rpm;
    const rng = rngFor(out.shots.length);
    const firstShot = st.sprayIndex === 0 && ctx.speed < 0.5 && ctx.grounded;
    const spread = firstShot ? g.spread.base * (1 - st.ads) : currentSpread(g, st, ctx);
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * spread;
    const [kp, ky] = patternStep(g, st.sprayIndex);
    const scale = g.recoil.scale * (1 - st.ads * (1 - g.recoil.adsMul));
    const j = g.recoil.jitter;
    out.shots.push({
      spreadX: Math.cos(a) * r,
      spreadY: Math.sin(a) * r,
      kickPitch: kp * scale * (1 + (rng() * 2 - 1) * j),
      kickYaw: ky * scale * (1 + (rng() * 2 - 1) * j) + (rng() * 2 - 1) * 0.0008 * scale,
    });
    st.sprayIndex++;
    st.sinceShot = 0;
    st.bloom = Math.min(g.spread.maxBloom, st.bloom + g.spread.perShot);
    if (st.mags[s] === 0) {
      st.reloading = g.reloadTime;
      out.reloadStarted = true;
    }
  }
  return out;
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
