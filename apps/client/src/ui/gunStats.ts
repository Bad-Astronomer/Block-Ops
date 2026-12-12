import {
  SUPPRESSOR,
  bulletDamage,
  createWeaponState,
  effectiveGun,
  handlingOf,
  shotRng,
  tickWeapon,
  type AttachmentSet,
  type GunDef,
} from '@blockops/shared';

/**
 * Gun stats for the loadout tablet, computed from the shared defs with a set of attachments applied (suppressor
 * damage/spread, grip + optic handling), so attachment trade-offs show up as bar changes (Bodycam-style).
 */
export type StatKey = 'damage' | 'rate' | 'accuracy' | 'mobility' | 'range' | 'recoil' | 'handling' | 'reload';

export interface GunStat {
  key: StatKey;
  label: string;
  /** 0..1 bar fill. */
  bar: number;
  /** Underlying value (for the % change). */
  raw: number;
  /** Is a higher raw value better? */
  higher: boolean;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Peak view kick (degrees) over the first 10 rounds, standing, without attachments — simulated with the real weapon
 * code. Attachments then scale it by their recoilMul, so the bar shows exactly what they do (e.g. −20%).
 */
const peakCache = new Map<string, number>();
function peakRecoil(g: GunDef): number {
  const hit = peakCache.get(g.id);
  if (hit !== undefined) return hit;
  const loadout = [g];
  const st = createWeaponState(loadout);
  st.draw = 0;
  const ctx = { speed: 0, grounded: true, crouched: false };
  const auto = g.modes[0] === 'auto';
  let shots = 0, peak = 0;
  const want = Math.min(10, g.magSize);
  for (let t = 0; t < 900 && shots < want; t++) {
    const r = tickWeapon(loadout, st, { fire: auto || t % 4 < 2, alt: false, reload: false, toggleMode: false, slot: 0 }, ctx, 1 / 60, (k) => shotRng(1, 7, k + t * 31));
    shots += r.shots.length;
    peak = Math.max(peak, Math.hypot(st.punchPitch, st.punchYaw));
  }
  peakCache.set(g.id, peak);
  return peak;
}

export function gunStats(base: GunDef, att: AttachmentSet = {}): GunStat[] {
  const g = effectiveGun(base, att.barrel === SUPPRESSOR);
  const body = Math.min(100, bulletDamage(g, 10, 'chest') * (g.pellets ?? 1));
  const a = g.accuracy;
  const st = g.spread.stand;
  const h0 = handlingOf([att.underbarrel, att.optic, att.rail]);
  // Hip-fire first-shot spread (a laser tightens it).
  const firstSpread = (a.type === 'shots' ? st[0] + st[1] * a.init : a.type === 'fixed' ? st[0] : st[0] + st[1] * (1 - a.init)) * h0.hipSpreadMul;
  const range = g.pellets ? clamp01(1 - 25 / (g.pelletRange ?? g.range)) : Math.pow(g.rangeMod, 40 / 12.5);
  const h = handlingOf([att.underbarrel, att.optic, att.rail]);
  const peak = peakRecoil(base) * h.recoilMul;
  return [
    { key: 'damage', label: 'Damage', bar: clamp01(body / 100), raw: body, higher: true },
    { key: 'rate', label: 'Fire rate', bar: clamp01(g.rpm / 950), raw: g.rpm, higher: true },
    { key: 'accuracy', label: 'Accuracy', bar: clamp01(1 - firstSpread / 0.045), raw: Math.max(firstSpread, 1e-4), higher: false },
    { key: 'recoil', label: 'Control', bar: clamp01(1 - peak / 8), raw: Math.max(peak, 1e-3), higher: false },
    { key: 'handling', label: 'Handling', bar: clamp01(0.55 * h.adsSpeedMul), raw: h.adsSpeedMul, higher: true },
    { key: 'mobility', label: 'Mobility', bar: clamp01((g.maxSpeed - 195) / 70), raw: g.maxSpeed, higher: true },
    { key: 'reload', label: 'Reload', bar: clamp01(1 - (g.reloadTime - 1) / 4.5), raw: g.reloadTime, higher: false },
    { key: 'range', label: 'Range', bar: clamp01(range), raw: Math.max(range, 1e-4), higher: true },
  ];
}

/** Relative change of a stat (+ = better), e.g. +0.2 = 20% better. */
export function statDelta(from: GunStat, to: GunStat): number {
  return from.higher ? to.raw / from.raw - 1 : 1 - to.raw / from.raw;
}
