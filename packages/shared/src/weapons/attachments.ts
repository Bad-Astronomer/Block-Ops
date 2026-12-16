/**
 * Weapon attachments (M4). Models: "Gun Attachments" by Pichuliru (CC0), see CREDITS.md.
 *
 * Bodycam-style customization: each gun has fixed attachment slots (`GunDef.slots`) listing which
 * attachments fit. Optics only change your own aim zoom (`adsFov`) and how the sight looks, so they
 * don't affect the server simulation; the server still validates them and shares them so other
 * players see your optic. Barrel: the suppressor (R4, Whisper) — it changes damage and spread, so like a gun swap it
 * applies within 10 s of spawning if you haven't fired, otherwise on your next respawn (server: MatchRoom 'attach').
 * Underbarrel: foregrips (R4); same rule as the barrel. Handling trade-offs (owner, 2026-12-12, Bodycam-style: big gains
 * cost something): Vertical Grip −20% recoil / 15% slower aim-in; Angled Grip 20% faster aim-in / +10% recoil; 2× optics
 * 10% slower aim-in (applied with the optic, at once — it can only slow you).
 * Rail (owner, 2026-12-12; R4 side rail, Whisper under the barrel): a laser OR a flashlight. Lasers: hip-fire spread −20%,
 * beam visible to everyone (the trade-off). Flashlights: a light, no stats. T switches either on / off (starts on; the
 * laser's bonus only counts while it's on). Spawn-grace rule like the barrel.
 */
export type AttSlot = 'optic' | 'barrel' | 'underbarrel' | 'rail';
export const ATT_SLOTS: AttSlot[] = ['optic', 'barrel', 'underbarrel', 'rail'];

export interface AttachmentDef {
  id: string;
  name: string;
  slot: AttSlot;
  /** dot / holo = 1× with a reticle; magnified = 2× inside the lens; suppressor = barrel (stats in GunDef.suppressor);
   *  grip = underbarrel; laser / light = rail. */
  kind: 'dot' | 'holo' | 'magnified' | 'suppressor' | 'grip' | 'laser' | 'light';
  /** Optics: FOV multiplier while aiming (replaces the gun's own adsFov). */
  adsFov?: number;
  /** Optics: zoom label for the UI ("1×", "2×" …). */
  zoom?: string;
  /** Handling: multiplies the view kick per shot (and its caps). < 1 = less recoil. */
  recoilMul?: number;
  /** Handling: multiplies aim-in/out speed. > 1 = faster. */
  adsSpeedMul?: number;
  /** Handling: multiplies hip-fire spread (fades out as you aim in). < 1 = tighter. */
  hipSpreadMul?: number;
  /** Lasers: beam colour (hex). */
  beam?: number;
  /**
   * The Twins' rail (owner, 2026-12-16): a pair, what sits under the left gun and the right one. One T switches them
   * together. `kind` is 'laser' when either is a laser (the hip-fire bonus), else 'light'.
   */
  pair?: { left?: 'light' | 'laser'; right?: 'light' | 'laser' };
}

const A = (id: string, name: string, kind: AttachmentDef['kind'], adsFov: number, zoom: string): AttachmentDef => ({ id, name, slot: 'optic', kind, adsFov, zoom });
/** The suppressor attachment id (each gun has its own model and stats: GunDef.suppressor + the client catalog). */
export const SUPPRESSOR = 'suppressor';

export const ATTACHMENTS: Record<string, AttachmentDef> = Object.fromEntries(
  [
    A('reflex-a', 'Box Reflex', 'dot', 0.72, '1×'),
    A('reflex-b', 'Tall Reflex', 'dot', 0.72, '1×'),
    A('reddot-b', 'Micro Dot', 'dot', 0.72, '1×'),
    A('holo-a', 'Holo Square', 'holo', 0.72, '1×'),
    A('holo-b', 'Holo Hood', 'holo', 0.72, '1×'),
    // 2× happens inside the lens (client shader); the view around it keeps the normal aim zoom.
    { ...A('magnified-a', 'Prism 2×', 'magnified', 0.72, '2×'), adsSpeedMul: 0.9 },
    { ...A('magnified-b', 'Combat 2×', 'magnified', 0.72, '2×'), adsSpeedMul: 0.9 },
    { id: SUPPRESSOR, name: 'Suppressor', slot: 'barrel', kind: 'suppressor' } as AttachmentDef,
    { id: 'foregrip-a', name: 'Vertical Grip', slot: 'underbarrel', kind: 'grip', recoilMul: 0.8, adsSpeedMul: 0.85 } as AttachmentDef,
    { id: 'foregrip-b', name: 'Angled Grip', slot: 'underbarrel', kind: 'grip', recoilMul: 1.1, adsSpeedMul: 1.2 } as AttachmentDef,
    { id: 'laser-a', name: 'Red Laser', slot: 'rail', kind: 'laser', hipSpreadMul: 0.8, beam: 0xff3b2f } as AttachmentDef,
    { id: 'laser-b', name: 'Blue Laser', slot: 'rail', kind: 'laser', hipSpreadMul: 0.8, beam: 0x3d8bff } as AttachmentDef,
    { id: 'flashlight-a', name: 'Flashlight', slot: 'rail', kind: 'light' } as AttachmentDef,
    { id: 'flashlight-b', name: 'Compact Light', slot: 'rail', kind: 'light' } as AttachmentDef,
    { id: 'pair-light-laser', name: 'Light + Laser', slot: 'rail', kind: 'laser', hipSpreadMul: 0.8, beam: 0xff3b2f, pair: { left: 'light', right: 'laser' } } as AttachmentDef,
    { id: 'pair-lasers', name: 'Twin Lasers', slot: 'rail', kind: 'laser', hipSpreadMul: 0.8, beam: 0xff3b2f, pair: { left: 'laser', right: 'laser' } } as AttachmentDef,
    { id: 'pair-light', name: 'Light', slot: 'rail', kind: 'light', pair: { left: 'light' } } as AttachmentDef,
  ].map((a) => [a.id, a]),
);

/** Does this rail attachment carry a light / a laser (either gun of a pair counts)? */
export function railHas(id: string | undefined, kind: 'light' | 'laser'): boolean {
  const a = id ? ATTACHMENTS[id] : undefined;
  if (!a || a.slot !== 'rail') return false;
  return a.pair ? a.pair.left === kind || a.pair.right === kind : a.kind === kind;
}

/** Combined handling of a gun's attachments (multiplies each attachment's recoilMul / adsSpeedMul). */
export function handlingOf(ids: readonly (string | undefined)[]): { recoilMul: number; adsSpeedMul: number; hipSpreadMul: number } {
  let recoilMul = 1, adsSpeedMul = 1, hipSpreadMul = 1;
  for (const id of ids) {
    const a = id ? ATTACHMENTS[id] : undefined;
    if (!a) continue;
    recoilMul *= a.recoilMul ?? 1;
    adsSpeedMul *= a.adsSpeedMul ?? 1;
    hipSpreadMul *= a.hipSpreadMul ?? 1;
  }
  return { recoilMul, adsSpeedMul, hipSpreadMul };
}

/**
 * The Twins' rail (owner, 2026-12-16): one slot holding a pair. Light + Laser (light under the left gun, laser under the
 * right), Twin Lasers, or a Light on the left gun only. No two lights: each is a real light (cost on the M4 Air).
 */
export const DUAL_RAIL = ['pair-light-laser', 'pair-lasers', 'pair-light'];

/** Rail slot: lasers and flashlights (one at a time). */
export const RAIL_SLOT = ['laser-a', 'laser-b', 'flashlight-a', 'flashlight-b'];

/** Secondaries' rail (owner, 2026-12-12): lasers + only the Compact Light (the full-size Flashlight is too big for a pistol). */
export const PISTOL_RAIL = ['laser-a', 'laser-b', 'flashlight-b'];

/** Shotgun rail (owner, 2026-12-12): flashlights only. A laser's hip-spread bonus would tighten the pellet spread, and
 *  shotguns are fired from the hip, so it would amount to a permanent range boost. */
export const LIGHT_SLOT = ['flashlight-a', 'flashlight-b'];

/** Underbarrel slot (foregrips). */
export const GRIP_SLOT = ['foregrip-a', 'foregrip-b'];

/**
 * Optics that fit rifles (owner pruning 2026-12-12: 1–2× only, no 4×/6× scopes; Micro Dot is too small for
 * rifles — kept for pistols later; Tube Red Dot removed, its mesh was too complex). Holo Hood first: the owner's favourite.
 */
export const RIFLE_OPTICS = ['holo-b', 'holo-a', 'reflex-a', 'reflex-b', 'magnified-a', 'magnified-b'];

/** Shotgun optics (2026-12-12): the 1× sights only. */
export const SHOTGUN_OPTICS = ['holo-b', 'holo-a', 'reflex-a', 'reflex-b'];

/** Optics that fit pistols (owner, 2026-12-12: Micro Dot on the Whisper). */
export const PISTOL_OPTICS = ['reddot-b'];

/** Barrel slot for guns that have a suppressor. */
export const SUPPRESSOR_SLOT = [SUPPRESSOR];

/**
 * Attachments that change the weapon simulation, per loadout slot [primary, secondary, melee]. Server and client build
 * them from the same validated attachments; they're applied at spawn (or within the spawn grace).
 */
export interface WeaponMods {
  suppressed: boolean[];
  /** Foregrip id per slot ('' = none). */
  grip: string[];
  /** Optic id per slot ('' = none) — only its handling (aim speed) matters to the sim; applied at once. */
  optic: string[];
  /** Rail id per slot ('' = none): laser (hip spread) or flashlight. */
  rail: string[];
}

export function modsFrom(att: [AttachmentSet, AttachmentSet]): WeaponMods {
  return {
    suppressed: [att[0].barrel === SUPPRESSOR, att[1].barrel === SUPPRESSOR, false],
    grip: [att[0].underbarrel ?? '', att[1].underbarrel ?? '', ''],
    optic: [att[0].optic ?? '', att[1].optic ?? '', ''],
    rail: [att[0].rail ?? '', att[1].rail ?? '', ''],
  };
}

/** Same suppressor + grip + rail (the spawn-grace attachments; optics apply at once and aren't compared). */
export function sameMods(a: WeaponMods, b: WeaponMods): boolean {
  return [0, 1, 2].every(
    (i) => !!a.suppressed[i] === !!b.suppressed[i] && (a.grip[i] ?? '') === (b.grip[i] ?? '') && (a.rail[i] ?? '') === (b.rail[i] ?? ''),
  );
}

/** Chosen attachment per slot (missing = none / iron sights). */
export type AttachmentSet = Partial<Record<AttSlot, string>>;

/** Keep only attachments that exist and fit that gun's slots. */
export function sanitizeAttachments(slots: Partial<Record<AttSlot, string[]>> | undefined, att: unknown): AttachmentSet {
  const out: AttachmentSet = {};
  if (!slots || !att || typeof att !== 'object') return out;
  for (const slot of ATT_SLOTS) {
    const id = (att as Record<string, unknown>)[slot];
    if (typeof id === 'string' && slots[slot]?.includes(id) && ATTACHMENTS[id]?.slot === slot) out[slot] = id;
  }
  return out;
}
