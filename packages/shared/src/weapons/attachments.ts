/**
 * Weapon attachments (M4). Models: "Gun Attachments" by Pichuliru (CC0), see CREDITS.md.
 *
 * Bodycam-style customization: each gun has fixed attachment slots (`GunDef.slots`) listing which
 * attachments fit. Optics only change your own aim zoom (`adsFov`) and how the sight looks, so they
 * don't affect the server simulation; the server still validates them and shares them so other
 * players see your optic. The suppressor stays a toggle (F in game) on the R4 and Whisper.
 */
export type AttSlot = 'optic';
export const ATT_SLOTS: AttSlot[] = ['optic'];

export interface AttachmentDef {
  id: string;
  name: string;
  slot: AttSlot;
  /** dot / holo = 1× with a reticle; magnified = 2× inside the lens. */
  kind: 'dot' | 'holo' | 'magnified';
  /** FOV multiplier while aiming (replaces the gun's own adsFov). */
  adsFov: number;
  /** Zoom label for the UI ("1×", "2×" …). */
  zoom: string;
}

const A = (id: string, name: string, kind: AttachmentDef['kind'], adsFov: number, zoom: string): AttachmentDef => ({ id, name, slot: 'optic', kind, adsFov, zoom });

export const ATTACHMENTS: Record<string, AttachmentDef> = Object.fromEntries(
  [
    A('reflex-a', 'Box Reflex', 'dot', 0.72, '1×'),
    A('reflex-b', 'Tall Reflex', 'dot', 0.72, '1×'),
    A('reddot-a', 'Tube Red Dot', 'dot', 0.72, '1×'),
    A('reddot-b', 'Micro Dot', 'dot', 0.72, '1×'),
    A('holo-a', 'Holo Square', 'holo', 0.72, '1×'),
    A('holo-b', 'Holo Hood', 'holo', 0.72, '1×'),
    // 2× happens inside the lens (client shader); the view around it keeps the normal aim zoom.
    A('magnified-a', 'Prism 2×', 'magnified', 0.72, '2×'),
    A('magnified-b', 'Combat 2×', 'magnified', 0.72, '2×'),
  ].map((a) => [a.id, a]),
);

/**
 * Optics that fit rifles (owner pruning 2026-12-12: 1–2× only, no 4×/6× scopes; Micro Dot is too small for
 * rifles — kept for pistols later). Holo Hood first: the owner's favourite.
 */
export const RIFLE_OPTICS = ['holo-b', 'holo-a', 'reflex-a', 'reflex-b', 'reddot-a', 'magnified-a', 'magnified-b'];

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
