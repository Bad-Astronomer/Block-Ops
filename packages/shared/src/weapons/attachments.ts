/**
 * Weapon attachments (M4). Models: "Gun Attachments" by Pichuliru (CC0), see CREDITS.md.
 *
 * Bodycam-style customization: each gun has fixed attachment slots (`GunDef.slots`) listing which
 * attachments fit. Optics only change your own aim zoom (`adsFov`) and how the sight looks, so they
 * don't affect the server simulation; the server still validates them and shares them so other
 * players see your optic. Barrel: the suppressor (R4, Whisper) — it changes damage and spread, so like a gun swap it
 * applies within 10 s of spawning if you haven't fired, otherwise on your next respawn (server: MatchRoom 'attach').
 * Underbarrel: foregrips (R4) — vertical = less recoil, angled = faster aim-in (owner, 2026-12-12); same rule as the barrel.
 */
export type AttSlot = 'optic' | 'barrel' | 'underbarrel';
export const ATT_SLOTS: AttSlot[] = ['optic', 'barrel', 'underbarrel'];

export interface AttachmentDef {
  id: string;
  name: string;
  slot: AttSlot;
  /** dot / holo = 1× with a reticle; magnified = 2× inside the lens; suppressor = barrel (stats in GunDef.suppressor);
   *  grip = underbarrel (stats in GRIP_STATS). */
  kind: 'dot' | 'holo' | 'magnified' | 'suppressor' | 'grip';
  /** Optics: FOV multiplier while aiming (replaces the gun's own adsFov). */
  adsFov?: number;
  /** Optics: zoom label for the UI ("1×", "2×" …). */
  zoom?: string;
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
    A('magnified-a', 'Prism 2×', 'magnified', 0.72, '2×'),
    A('magnified-b', 'Combat 2×', 'magnified', 0.72, '2×'),
    { id: SUPPRESSOR, name: 'Suppressor', slot: 'barrel', kind: 'suppressor' } as AttachmentDef,
    { id: 'foregrip-a', name: 'Vertical Grip', slot: 'underbarrel', kind: 'grip' } as AttachmentDef,
    { id: 'foregrip-b', name: 'Angled Grip', slot: 'underbarrel', kind: 'grip' } as AttachmentDef,
  ].map((a) => [a.id, a]),
);

/**
 * Foregrip effects (owner, 2026-12-12: "two grips, two jobs"). `recoilMul` scales every view kick (punch) the gun
 * adds per shot; `adsSpeedMul` scales how fast you aim in/out.
 */
export interface GripStats {
  recoilMul: number;
  adsSpeedMul: number;
}
export const GRIP_STATS: Record<string, GripStats> = {
  'foregrip-a': { recoilMul: 0.8, adsSpeedMul: 1 }, // Vertical Grip: ~20% less recoil
  'foregrip-b': { recoilMul: 1, adsSpeedMul: 1.2 }, // Angled Grip: ~20% faster aim-in
};
const NO_GRIP: GripStats = { recoilMul: 1, adsSpeedMul: 1 };
export const gripStats = (id: string | undefined): GripStats => (id && GRIP_STATS[id]) || NO_GRIP;

/** Underbarrel slot (foregrips). */
export const GRIP_SLOT = ['foregrip-a', 'foregrip-b'];

/**
 * Optics that fit rifles (owner pruning 2026-12-12: 1–2× only, no 4×/6× scopes; Micro Dot is too small for
 * rifles — kept for pistols later; Tube Red Dot removed, its mesh was too complex). Holo Hood first: the owner's favourite.
 */
export const RIFLE_OPTICS = ['holo-b', 'holo-a', 'reflex-a', 'reflex-b', 'magnified-a', 'magnified-b'];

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
}

export function modsFrom(att: [AttachmentSet, AttachmentSet]): WeaponMods {
  return {
    suppressed: [att[0].barrel === SUPPRESSOR, att[1].barrel === SUPPRESSOR, false],
    grip: [att[0].underbarrel ?? '', att[1].underbarrel ?? '', ''],
  };
}

export function sameMods(a: WeaponMods, b: WeaponMods): boolean {
  return [0, 1, 2].every((i) => !!a.suppressed[i] === !!b.suppressed[i] && (a.grip[i] ?? '') === (b.grip[i] ?? ''));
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
