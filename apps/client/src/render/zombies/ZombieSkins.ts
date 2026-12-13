import * as THREE from 'three';
import { SKIN_LAYOUT, SKIN_SIZE, faceRect, type FaceName, type SkinPart } from '@blockops/shared';
import { Painter } from '../character/DefaultSkins.ts';
import { skinFromCanvas, skinPalette, skinTexture } from '../character/SkinTexture.ts';
import { voxelHeadGeometry } from './VoxelHead.ts';

/**
 * Zombie skins (docs/design/ZOMBIES.md → The zombies): WW1 dead, close to the body-cam horror look. Original designs
 * painted in code into the 64 × 64 player-skin layout, so zombies use the same rig as players (ADR-0009). Each skin
 * also paints a **glow map** (same layout): eyes, lenses, a miner's lamp, gas leaking from cracks. It is the
 * material's emissive map, so eyes shine in the dark without a single light.
 */
export type ZombieSkinId =
  | 'tommy' | 'gasmask' | 'bandaged' | 'bare' | 'greatcoat' | 'stormer'
  | 'gasser' | 'gasserResp' | 'gasserBare' | 'brute' | 'butcher' | 'armoured' | 'sapper';

export interface ZombieSkinDef {
  id: ZombieSkinId;
  name: string;
  /** Emissive colour of the glow map (multiplied by its pixels). */
  glow: number;
  paint: (p: Painter, g: Painter) => void;
}

// ---- palette -----------------------------------------------------------------------------------------------------
const ROT = 0x5a5e4c; // grey-green dead skin
const ROT_DARK = 0x3f4134;
const ROT_PALE = 0x76776a;
const BRUISE = 0x3d3a3a;
const KHAKI = 0x4c4833; // British-style service dress, faded
const KHAKI_DARK = 0x35331f;
const FIELD_GREY = 0x55594c; // German-style field grey
const FIELD_DARK = 0x3c4036;
const MUD = 0x3b3127;
const MUD_WET = 0x2c241d;
const LEATHER = 0x3a2a1e;
const RUBBER = 0x22231f;
const STEEL = 0x4b4f4a;
const BANDAGE = 0x8c8370;
const BONE = 0xc9bfa2;
const BLOOD = 0x5a1010;
const BLOOD_DARK = 0x3a0909;
const BLOOD_FRESH = 0x7e1414;
const TEETH = 0xa89c74;

const SIDES = ['right', 'front', 'left', 'back'] as const;

// ---- shared bits -------------------------------------------------------------------------------------------------

/** Rotten face: sunken eyes (painted dark), a slack jaw with teeth, and the glowing pupils in the glow map. */
function deadFace(p: Painter, g: Painter, skin = ROT, eyeRow = 3, opts: { oneEye?: boolean; jaw?: boolean } = {}) {
  p.fill('head', 0, skin, 0.09);
  p.on('head', 0, 'front', 1, eyeRow, 2, 2, BRUISE, 0.06); // sockets
  p.on('head', 0, 'front', 5, eyeRow, 2, 2, BRUISE, 0.06);
  p.on('head', 0, 'front', 2, eyeRow + 1, 1, 1, 0xd8c890, 0);
  if (!opts.oneEye) p.on('head', 0, 'front', 5, eyeRow + 1, 1, 1, 0xd8c890, 0);
  g.on('head', 0, 'front', 2, eyeRow + 1, 1, 1, 0xffffff, 0);
  if (!opts.oneEye) g.on('head', 0, 'front', 5, eyeRow + 1, 1, 1, 0xffffff, 0);
  // Mouth: torn open, teeth, blood down the chin.
  if (opts.jaw !== false) {
    p.on('head', 0, 'front', 2, 6, 4, 2, BLOOD_DARK, 0.1);
    p.on('head', 0, 'front', 2, 6, 1, 1, TEETH, 0.05);
    p.on('head', 0, 'front', 4, 6, 1, 1, TEETH, 0.05);
    p.on('head', 0, 'front', 3, 7, 1, 1, BLOOD_FRESH, 0.05);
  }
  p.on('head', 0, 'bottom', 2, 0, 4, 3, BLOOD_DARK, 0.1);
}

/** Random rot patches / blood spots on a part (seeded by the Painter's noise, so every skin stays the same). */
function spots(p: Painter, part: SkinPart, layer: 0 | 1, hex: number, list: [typeof SIDES[number], number, number, number, number][]) {
  for (const [f, x, y, w, h] of list) p.on(part, layer, f, x, y, w, h, hex, 0.12);
}

/** Puttees (wrapped lower legs) caked in mud, boots. */
function trenchLegs(p: Painter, trouser: number) {
  p.limbs('leg', (l) => {
    p.fill(l, 0, trouser, 0.08);
    p.ring(l, 0, 6, 10, 0x4a4535, 0.08); // puttees
    for (const r of [6, 8]) p.ring(l, 0, r, r + 1, 0x3f3a2c, 0.05);
    p.ring(l, 0, 10, 12, LEATHER, 0.06); // boots
    p.on(l, 0, 'bottom', 0, 0, 4, 4, 0x1d1712, 0.03);
    p.ring(l, 1, 7, 12, MUD, 0.18); // mud on the overlay, broken up below
  });
  spots(p, 'legR', 1, MUD_WET, [['front', 0, 4, 2, 2], ['back', 1, 3, 3, 2]]);
  spots(p, 'legL', 1, MUD_WET, [['front', 2, 5, 2, 2], ['right', 0, 2, 2, 3]]);
}

function deadHands(p: Painter, skin = ROT) {
  p.limbs('arm', (a) => {
    p.ring(a, 0, 10, 12, skin, 0.1);
    p.on(a, 0, 'bottom', 0, 0, 4, 4, ROT_DARK, 0.08);
    p.on(a, 0, 'front', 0, 11, 4, 1, BLOOD_DARK, 0.1); // fingers dark with blood
  });
}

/** Tunic with a belt, pockets, torn and bloody. */
function tunic(p: Painter, cloth: number, dark: number) {
  p.fill('body', 0, cloth, 0.09);
  p.ring('body', 0, 8, 9, LEATHER, 0.05); // belt
  p.on('body', 0, 'front', 1, 2, 2, 2, dark, 0.05); // breast pockets
  p.on('body', 0, 'front', 5, 2, 2, 2, dark, 0.05);
  p.limbs('arm', (a) => p.fill(a, 0, cloth, 0.09));
  p.limbs('arm', (a) => p.ring(a, 0, 9, 10, dark, 0.05)); // cuffs
}

/** A brodie-style steel helmet on the hat layer (wide flat brim). */
function brodie(p: Painter) {
  p.top('head', 1, STEEL, 0.1);
  p.ring('head', 1, 0, 2, STEEL, 0.1);
  p.ring('head', 1, 1, 2, 0x3a3d38, 0.06); // brim shadow
  spots(p, 'head', 1, MUD, [['front', 1, 0, 2, 1], ['left', 4, 0, 2, 1]]);
}

/** A coal-scuttle style helmet: deeper, flared at the back and sides. */
function scuttle(p: Painter) {
  p.top('head', 1, FIELD_DARK, 0.08);
  p.ring('head', 1, 0, 3, FIELD_DARK, 0.08);
  p.on('head', 1, 'back', 0, 3, 8, 1, FIELD_DARK, 0.06);
  p.on('head', 1, 'left', 0, 3, 8, 1, FIELD_DARK, 0.06);
  p.on('head', 1, 'right', 0, 3, 8, 1, FIELD_DARK, 0.06);
}

/** Torn chest: ribs showing through a hole in the tunic, blood round it. */
function tornChest(p: Painter, x = 2, y = 4) {
  p.on('body', 0, 'front', x - 1, y - 1, 6, 6, BLOOD_DARK, 0.1);
  p.on('body', 0, 'front', x, y, 4, 4, 0x1e1413, 0.08);
  for (const r of [y, y + 2]) p.on('body', 0, 'front', x, r, 4, 1, BONE, 0.06);
  p.on('body', 0, 'front', x + 1, y + 1, 2, 1, BLOOD_FRESH, 0.1);
}

/** A gasser's body: swollen sick skin, the tunic split over the belly, blisters (a few glowing faintly), dark veins. */
function gasserBody(p: Painter, g: Painter, sick: number, tunic: number) {
  p.fill('body', 0, sick, 0.14);
  p.ring('body', 1, 6, 12, tunic, 0.1);
  for (const [x, y] of [[1, 2], [5, 3], [3, 5], [6, 6], [2, 8]] as const) p.on('body', 0, 'front', x, y, 1, 1, 0x8f9a62, 0.06);
  for (const [x, y] of [[5, 3], [2, 8]] as const) g.on('body', 0, 'front', x, y, 1, 1, 0x404040, 0);
  for (const x of [0, 4, 7]) p.on('body', 0, 'front', x, 1, 1, 4, 0x3a3a2c, 0.06); // veins
  p.limbs('arm', (a) => p.fill(a, 0, sick, 0.14));
  p.limbs('arm', (a) => p.on(a, 0, 'front', 1, 3, 2, 1, 0x8f9a62, 0.06));
  deadHands(p, sick);
  trenchLegs(p, FIELD_DARK);
}

// ---- the skins ---------------------------------------------------------------------------------------------------

export const ZOMBIE_SKINS: ZombieSkinDef[] = [
  {
    id: 'tommy',
    name: 'Rifleman (brodie)',
    glow: 0xffd98a,
    paint: (p, g) => {
      deadFace(p, g);
      brodie(p);
      tunic(p, KHAKI, KHAKI_DARK);
      tornChest(p, 2, 4);
      p.on('body', 0, 'back', 2, 6, 3, 4, BLOOD_DARK, 0.1); // exit wound
      deadHands(p);
      spots(p, 'armR', 0, BLOOD, [['front', 0, 4, 3, 3]]);
      spots(p, 'armL', 0, ROT_DARK, [['left', 1, 2, 2, 5]]); // sleeve torn off: rotten arm
      trenchLegs(p, KHAKI_DARK);
    },
  },
  {
    id: 'gasmask',
    name: 'Gas mask',
    glow: 0xff9a55,
    paint: (p, g) => {
      deadFace(p, g, ROT_DARK, 3, { jaw: false });
      // Rubber mask over the whole face: two round lenses that glow, a canister snout.
      p.on('head', 1, 'front', 0, 1, 8, 7, RUBBER, 0.06);
      p.on('head', 1, 'right', 4, 1, 4, 6, RUBBER, 0.06);
      p.on('head', 1, 'left', 0, 1, 4, 6, RUBBER, 0.06);
      p.on('head', 1, 'front', 1, 2, 2, 2, 0x6b5a33, 0.04);
      p.on('head', 1, 'front', 5, 2, 2, 2, 0x6b5a33, 0.04);
      g.on('head', 1, 'front', 1, 2, 2, 2, 0xffffff, 0);
      g.on('head', 1, 'front', 5, 2, 2, 2, 0xffffff, 0);
      p.on('head', 1, 'front', 3, 5, 2, 3, 0x3a3b34, 0.05);
      p.on('head', 1, 'front', 6, 4, 1, 1, 0x7a6a43, 0); // crack in a lens
      scuttle(p);
      tunic(p, FIELD_GREY, FIELD_DARK);
      p.on('body', 0, 'front', 3, 0, 2, 5, RUBBER, 0.05); // hose to the satchel
      p.on('body', 0, 'front', 2, 5, 4, 3, 0x4f4a36, 0.06);
      spots(p, 'body', 0, BLOOD, [['front', 5, 8, 3, 3], ['left', 1, 3, 2, 4]]);
      deadHands(p, ROT_DARK);
      trenchLegs(p, FIELD_DARK);
    },
  },
  {
    id: 'bandaged',
    name: 'Bandaged',
    glow: 0xffd98a,
    paint: (p, g) => {
      deadFace(p, g, ROT_PALE, 3, { oneEye: true });
      // Bandage wound round the head and over the right eye, soaked through.
      p.ring('head', 1, 1, 4, BANDAGE, 0.08);
      p.top('head', 1, BANDAGE, 0.08);
      p.on('head', 1, 'front', 4, 3, 3, 2, BANDAGE, 0.06);
      p.on('head', 1, 'front', 4, 3, 2, 1, BLOOD, 0.1);
      p.on('head', 1, 'left', 2, 1, 3, 2, BLOOD_DARK, 0.1);
      tunic(p, KHAKI, KHAKI_DARK);
      // Shirt-sleeve sling, white armband, bandaged chest.
      p.ring('body', 1, 3, 6, BANDAGE, 0.08);
      p.on('body', 1, 'front', 1, 3, 3, 3, BLOOD, 0.12);
      p.ring('armL', 1, 3, 5, 0xd7d2c0, 0.05);
      deadHands(p, ROT_PALE);
      trenchLegs(p, KHAKI_DARK);
    },
  },
  {
    id: 'bare',
    name: 'Bareheaded',
    glow: 0xfff0c0,
    paint: (p, g) => {
      deadFace(p, g, ROT_PALE, 3);
      // Bald, scalp torn: skull showing, missing ear.
      p.top('head', 0, ROT_PALE, 0.1);
      p.on('head', 0, 'top', 2, 2, 3, 3, BONE, 0.06);
      p.on('head', 0, 'right', 2, 0, 3, 2, BLOOD_DARK, 0.1);
      p.on('head', 0, 'left', 3, 3, 2, 2, BLOOD_DARK, 0.1);
      // Shirt sleeves and braces, no tunic.
      p.fill('body', 0, 0x8a8370, 0.1);
      p.on('body', 0, 'front', 1, 0, 1, 9, LEATHER, 0.03);
      p.on('body', 0, 'front', 6, 0, 1, 9, LEATHER, 0.03);
      tornChest(p, 3, 3);
      spots(p, 'body', 0, BLOOD, [['front', 0, 8, 8, 2], ['back', 2, 1, 4, 3]]);
      p.limbs('arm', (a) => p.fill(a, 0, 0x8a8370, 0.1));
      p.limbs('arm', (a) => p.ring(a, 0, 5, 12, ROT_PALE, 0.1)); // rolled sleeves
      spots(p, 'armR', 0, BLOOD_DARK, [['front', 0, 7, 4, 3]]);
      deadHands(p, ROT_PALE);
      trenchLegs(p, KHAKI_DARK);
    },
  },
  {
    id: 'greatcoat',
    name: 'Greatcoat',
    glow: 0xffcf73,
    paint: (p, g) => {
      deadFace(p, g, ROT, 3);
      // Peaked cap.
      p.top('head', 1, FIELD_DARK, 0.06);
      p.ring('head', 1, 0, 2, FIELD_DARK, 0.06);
      p.on('head', 1, 'front', 0, 2, 8, 1, 0x1c1c18, 0.03);
      // Long coat: body + jacket layer + down over the thighs on the leg overlay.
      const coat = 0x4e4c3d;
      p.fill('body', 0, coat, 0.08);
      p.ring('body', 1, 0, 12, coat, 0.08);
      for (const y of [2, 5, 8]) p.on('body', 1, 'front', 3, y, 1, 1, 0x7b6a3a, 0.03); // buttons
      p.on('body', 1, 'front', 4, 0, 1, 12, 0x3b3a2f, 0.04);
      p.limbs('arm', (a) => p.fill(a, 0, coat, 0.08));
      p.limbs('leg', (l) => p.ring(l, 1, 0, 6, coat, 0.08));
      spots(p, 'body', 1, BLOOD, [['front', 5, 6, 2, 4], ['right', 1, 5, 2, 4]]);
      spots(p, 'body', 1, MUD, [['back', 0, 8, 8, 4], ['front', 0, 10, 8, 2]]);
      deadHands(p);
      trenchLegs(p, FIELD_DARK);
    },
  },
  {
    id: 'stormer',
    name: 'Trench raider (sprinter)',
    glow: 0xdfe8ff,
    paint: (p, g) => {
      // Raider: blackened face, knitted cap, sleeves cut off, lots of blood (the fast one).
      deadFace(p, g, 0x45473a, 3);
      p.on('head', 0, 'front', 0, 0, 8, 3, 0x26261f, 0.1); // burnt cork camouflage
      p.top('head', 1, 0x2a2622, 0.06);
      p.ring('head', 1, 0, 2, 0x2a2622, 0.06);
      p.fill('body', 0, 0x3b3a30, 0.1);
      p.ring('body', 1, 2, 9, LEATHER, 0.08); // leather jerkin
      tornChest(p, 2, 5);
      p.limbs('arm', (a) => p.fill(a, 0, 0x45473a, 0.12)); // bare arms
      spots(p, 'armR', 0, BLOOD, [['front', 0, 2, 4, 5], ['right', 1, 6, 3, 4]]);
      spots(p, 'armL', 0, BLOOD_FRESH, [['front', 1, 8, 3, 4]]);
      deadHands(p, 0x45473a);
      trenchLegs(p, 0x302f27);
    },
  },
  {
    id: 'gasser',
    name: 'Gasser (hooded)',
    glow: 0xa8c46a,
    paint: (p, g) => {
      // Swollen under a canvas hood mask: small lenses, a canister, gas seeping from a torn cheek.
      const sick = 0x6a7350;
      deadFace(p, g, sick, 3, { jaw: false });
      p.on('head', 1, 'front', 0, 2, 8, 6, 0x413f30, 0.12);
      p.on('head', 1, 'front', 1, 3, 2, 2, 0x2e2416, 0.04);
      p.on('head', 1, 'front', 5, 3, 2, 2, 0x2e2416, 0.04);
      p.on('head', 1, 'front', 1, 3, 1, 1, 0x7f9455, 0.03);
      p.on('head', 1, 'front', 6, 4, 1, 1, 0x7f9455, 0.03);
      g.on('head', 1, 'front', 1, 3, 1, 1, 0xd0d0d0, 0);
      g.on('head', 1, 'front', 6, 4, 1, 1, 0xd0d0d0, 0);
      p.on('head', 1, 'front', 3, 6, 2, 2, 0x26251e, 0.05); // canister
      p.on('head', 1, 'front', 6, 6, 2, 2, sick, 0.14);
      p.on('head', 1, 'front', 7, 6, 1, 1, 0x7c9a52, 0.06);
      g.on('head', 1, 'front', 7, 6, 1, 1, 0x606060, 0);
      p.ring('head', 1, 2, 3, 0x26251e, 0.05); // strap
      gasserBody(p, g, sick, FIELD_GREY);
    },
  },
  {
    id: 'gasserResp',
    name: 'Gasser (respirator)',
    glow: 0xb8c878,
    paint: (p, g) => {
      // A box respirator: goggles, a mouthpiece and a hose down to a cracked canister on the chest, leaking.
      const sick = 0x646b4c;
      deadFace(p, g, sick, 3, { jaw: false });
      p.on('head', 1, 'front', 0, 2, 8, 3, 0x2a2822, 0.08); // goggle band
      p.on('head', 1, 'front', 1, 3, 2, 1, 0x56603a, 0.05);
      p.on('head', 1, 'front', 5, 3, 2, 1, 0x56603a, 0.05);
      g.on('head', 1, 'front', 1, 3, 2, 1, 0x9a9a9a, 0);
      g.on('head', 1, 'front', 5, 3, 2, 1, 0x9a9a9a, 0);
      p.on('head', 1, 'front', 2, 5, 4, 2, 0x1f1e1a, 0.06); // mouthpiece
      p.on('head', 1, 'front', 3, 7, 2, 1, 0x1f1e1a, 0.06);
      p.ring('head', 1, 3, 4, 0x2a2822, 0.06);
      p.on('body', 1, 'front', 3, 0, 2, 4, 0x1f1e1a, 0.06); // hose
      p.on('body', 1, 'front', 2, 4, 4, 3, 0x3c3a2a, 0.08); // canister box
      p.on('body', 1, 'front', 3, 5, 2, 1, 0x7c9a52, 0.06); // the crack
      g.on('body', 1, 'front', 3, 5, 2, 1, 0x808080, 0);
      gasserBody(p, g, sick, KHAKI);
    },
  },
  {
    id: 'gasserBare',
    name: 'Gasser (bare)',
    glow: 0x9ab860,
    paint: (p, g) => {
      // No mask at all: a face swollen shut, milky eyes, boils, the mouth hanging open and breathing gas.
      const sick = 0x707856, boil = 0x8a8a5a;
      deadFace(p, g, sick, 3, { jaw: false });
      p.on('head', 0, 'front', 1, 3, 2, 1, sick, 0.1); // lids swollen half shut
      p.on('head', 0, 'front', 5, 3, 2, 1, sick, 0.1);
      p.on('head', 0, 'front', 2, 6, 4, 2, 0x1e1a12, 0.06); // open mouth
      p.on('head', 0, 'front', 3, 6, 2, 1, 0x7c9a52, 0.08);
      g.on('head', 0, 'front', 3, 6, 2, 1, 0x707070, 0);
      // Boils and swellings stand out of the face (voxel layer).
      for (const [f, x, y] of [['front', 0, 2], ['front', 6, 1], ['front', 7, 5], ['right', 2, 4], ['left', 5, 2], ['top', 3, 3]] as const) {
        p.on('head', 1, f, x, y, 1, 1, boil, 0.1);
      }
      p.on('head', 1, 'front', 0, 5, 1, 2, sick, 0.12); // swollen jowl
      p.on('head', 1, 'right', 5, 5, 2, 2, sick, 0.12);
      gasserBody(p, g, sick, FIELD_DARK);
    },
  },
  {
    id: 'brute',
    name: 'Brute (plated)',
    glow: 0xd9dccf,
    paint: (p, g) => {
      // A rusted iron plate bolted over the upper face, the jaw below it torn open; stitched bare torso, iron collar.
      deadFace(p, g, 0x4b4d40, 3, { jaw: false });
      const iron = 0x3a352f, rust = 0x5a3a24;
      p.on('head', 1, 'front', 0, 0, 8, 5, iron, 0.12);
      p.on('head', 1, 'front', 1, 3, 6, 1, 0x0d0b0a, 0.02); // eye slit
      p.on('head', 1, 'front', 2, 3, 1, 1, 0x6e6a5a, 0.02);
      p.on('head', 1, 'front', 5, 3, 1, 1, 0x6e6a5a, 0.02);
      g.on('head', 1, 'front', 2, 3, 1, 1, 0xb0b0b0, 0);
      g.on('head', 1, 'front', 5, 3, 1, 1, 0xb0b0b0, 0);
      for (const [x, y] of [[0, 0], [7, 0], [0, 4], [7, 4]] as const) p.on('head', 1, 'front', x, y, 1, 1, 0x6a5a3e, 0.05); // rivets
      for (const x of [1, 4, 6]) p.on('head', 1, 'front', x, 1 + (x % 2), 1, 2, rust, 0.15); // rust runs
      p.on('head', 1, 'right', 2, 1, 4, 1, 0x2a2420, 0.05); // the strap round the back
      p.on('head', 1, 'left', 2, 1, 4, 1, 0x2a2420, 0.05);
      p.on('head', 1, 'back', 0, 1, 8, 1, 0x2a2420, 0.05);
      // Jaw: hanging open under the plate, teeth, old blood.
      p.on('head', 0, 'front', 1, 5, 6, 3, 0x2a0c0a, 0.12);
      for (let x = 1; x < 7; x += 2) p.on('head', 0, 'front', x, 5, 1, 1, 0x8a7f62, 0.05);
      p.on('head', 0, 'front', 3, 7, 2, 1, 0x4a1310, 0.1);
      // Torso: sutured grey flesh, an iron collar with a broken chain.
      p.fill('body', 0, 0x45473b, 0.12);
      for (const y of [2, 6, 9]) p.on('body', 0, 'front', 0, y, 8, 1, 0x1f1b18, 0.05);
      for (const x of [1, 3, 5, 7]) if (x !== 3) p.on('body', 0, 'front', x, 1, 1, 10, 0x1f1b18, 0.05);
      p.ring('body', 1, 0, 2, iron, 0.12);
      p.on('body', 1, 'front', 3, 2, 2, 5, 0x55554e, 0.12); // chain hanging down the chest
      spots(p, 'body', 0, BLOOD_DARK, [['front', 1, 3, 3, 2], ['front', 5, 7, 3, 3], ['back', 2, 2, 4, 6]]);
      p.limbs('arm', (a) => p.fill(a, 0, 0x45473b, 0.12));
      p.limbs('arm', (a) => p.ring(a, 1, 8, 10, iron, 0.12)); // shackles
      deadHands(p, 0x3d3f34);
      trenchLegs(p, 0x2a2923);
    },
  },
  {
    id: 'butcher',
    name: 'Brute (butcher)',
    glow: 0xffd28a,
    paint: (p, g) => {
      // Bald and bloated, heavy brow; a blood-soaked leather apron over a bare chest; bloody to the elbows.
      const flesh = 0x5e5c4c, fleshDark = 0x46463a;
      deadFace(p, g, flesh, 3);
      p.top('head', 0, flesh, 0.12);
      p.on('head', 0, 'front', 0, 2, 8, 1, fleshDark, 0.06); // brow
      p.on('head', 0, 'top', 2, 1, 4, 5, fleshDark, 0.14); // blotched scalp
      p.on('head', 1, 'front', 1, 2, 6, 1, 0x4a483b, 0.08); // the brow stands out (voxel layer)
      p.on('head', 1, 'right', 3, 3, 2, 3, 0x4a483b, 0.12); // swollen ear
      p.fill('body', 0, flesh, 0.13);
      p.on('body', 0, 'front', 2, 1, 4, 3, fleshDark, 0.1);
      // Apron: front of the jacket layer, down over the thighs, straps round the neck and back.
      const apron = 0x2f241a;
      p.on('body', 1, 'front', 1, 2, 6, 10, apron, 0.14);
      p.on('body', 1, 'front', 1, 0, 1, 2, apron, 0.08);
      p.on('body', 1, 'front', 6, 0, 1, 2, apron, 0.08);
      p.on('body', 1, 'back', 0, 6, 8, 1, apron, 0.08);
      p.limbs('leg', (l) => p.on(l, 1, 'front', 0, 0, 4, 5, apron, 0.14));
      spots(p, 'body', 1, BLOOD, [['front', 2, 4, 3, 4], ['front', 4, 8, 2, 3]]);
      spots(p, 'body', 1, BLOOD_FRESH, [['front', 3, 6, 2, 2]]);
      // Arms: bare, bloody from the hands to the elbows.
      p.limbs('arm', (a) => {
        p.fill(a, 0, flesh, 0.13);
        // Dried, patchy blood (dark brown-red, not paint): heavier toward the hands.
        p.ring(a, 0, 8, 12, 0x2e0d0b, 0.22);
        spots(p, a, 0, 0x3a100d, [['front', 0, 5, 2, 3], ['right', 1, 6, 3, 2], ['back', 2, 4, 2, 4], ['left', 0, 6, 2, 2]]);
        spots(p, a, 0, BLOOD, [['front', 1, 9, 2, 2]]);
      });
      trenchLegs(p, 0x2a2620);
    },
  },
  {
    id: 'armoured',
    name: 'Brute (armoured)',
    glow: 0xe4ecff,
    paint: (p, g) => {
      // Trench armour: a riveted steel breastplate and back plate over a coat, a visored helmet, leather gauntlets.
      deadFace(p, g, 0x4b4d40, 3);
      const steel = 0x3b3e3a, steelDark = 0x2c2e2b, rivet = 0x5c5a4c, coat = 0x3a382c;
      p.top('head', 1, steel, 0.1);
      p.ring('head', 1, 0, 3, steel, 0.1);
      p.on('head', 1, 'front', 0, 1, 8, 6, steelDark, 0.1); // visor
      p.on('head', 1, 'front', 1, 3, 6, 1, 0x0a0908, 0.02); // slit
      g.on('head', 1, 'front', 2, 3, 1, 1, 0xc0c0c0, 0);
      g.on('head', 1, 'front', 5, 3, 1, 1, 0xc0c0c0, 0);
      for (const x of [0, 7]) p.on('head', 1, 'front', x, 2, 1, 1, rivet, 0.04);
      p.on('head', 1, 'front', 3, 5, 2, 1, 0x1a1816, 0.04); // breathing holes
      p.fill('body', 0, coat, 0.1);
      // Breastplate: three overlapping plates, rivets down the edges, dents and scratches.
      for (const [y0, h] of [[0, 4], [4, 4], [8, 3]] as const) {
        p.on('body', 1, 'front', 0, y0, 8, h, steel, 0.12);
        p.on('body', 1, 'front', 0, y0 + h - 1, 8, 1, steelDark, 0.06);
        p.on('body', 1, 'back', 0, y0, 8, h, steel, 0.12);
      }
      for (const y of [1, 5, 9]) { p.on('body', 1, 'front', 0, y, 1, 1, rivet, 0.04); p.on('body', 1, 'front', 7, y, 1, 1, rivet, 0.04); }
      spots(p, 'body', 1, 0x5a3a24, [['front', 2, 2, 2, 1], ['front', 5, 6, 1, 2], ['back', 3, 4, 2, 2]]); // rust
      spots(p, 'body', 1, BLOOD_DARK, [['front', 3, 7, 3, 2]]);
      p.limbs('arm', (a) => p.fill(a, 0, coat, 0.1));
      p.limbs('arm', (a) => p.ring(a, 1, 0, 3, steel, 0.1)); // pauldrons
      p.limbs('arm', (a) => { p.ring(a, 0, 8, 12, 0x2c2017, 0.1); p.ring(a, 1, 8, 10, 0x2c2017, 0.1); }); // gauntlets
      trenchLegs(p, 0x2e2c24);
    },
  },
  {
    id: 'sapper',
    name: 'Sapper',
    glow: 0xffc070,
    paint: (p, g) => {
      // Tunneller: soaked in clay from head to boot, a miner's lamp on a soft cap, goggles.
      const clay = 0x5a4a37;
      deadFace(p, g, 0x5c5646, 3);
      p.top('head', 1, 0x3a3128, 0.08);
      p.ring('head', 1, 0, 2, 0x3a3128, 0.08);
      p.on('head', 1, 'front', 3, 0, 2, 2, 0x9a8a5a, 0.03); // the lamp
      g.on('head', 1, 'front', 3, 0, 2, 2, 0xffffff, 0);
      p.on('head', 1, 'front', 1, 3, 6, 2, 0x2a261e, 0.05); // goggles
      p.on('head', 1, 'front', 2, 3, 1, 1, 0x6a5a33, 0);
      p.on('head', 1, 'front', 5, 3, 1, 1, 0x6a5a33, 0);
      g.on('head', 1, 'front', 2, 3, 1, 1, 0x909090, 0);
      g.on('head', 1, 'front', 5, 3, 1, 1, 0x909090, 0);
      p.fill('body', 0, clay, 0.14);
      p.limbs('arm', (a) => p.fill(a, 0, clay, 0.14));
      p.ring('body', 1, 0, 12, MUD, 0.25);
      deadHands(p, 0x4a3f30);
      trenchLegs(p, clay);
      p.limbs('leg', (l) => p.ring(l, 1, 0, 12, MUD_WET, 0.25));
    },
  },
];

export interface ZombieSkinSet {
  map: THREE.Texture;
  glow: THREE.Texture;
  glowColor: number;
  /** Colours for blood / gib bursts: skin and cloth, plus blood. */
  palette: number[];
  /** Character geometry with this look's voxel head layer (VoxelHead.ts). */
  geometry: THREE.BufferGeometry;
}

/**
 * Dismemberment (owner, 2026-12-13): each zombie rolls its own injuries (Zombie.ts). Missing limbs are hidden through
 * the rig's bones; this paints what's left: a meat-and-bone stump where an arm or leg ends, a socket where a whole
 * arm is gone, half the face torn away to the skull, the jaw gone, the scalp open. Bit flags; textures are cached per
 * skin + mask, so a horde shares a handful of them.
 */
export const INJURY = {
  armRLower: 1,
  armLLower: 2,
  armR: 4,
  armL: 8,
  faceR: 16,
  faceL: 32,
  jaw: 64,
  scalp: 128,
  thighL: 256,
  thighR: 512,
} as const;

interface BaseSkin {
  canvas: HTMLCanvasElement;
  glow: HTMLCanvasElement;
  glowColor: number;
  palette: number[];
}
const bases = new Map<ZombieSkinId, BaseSkin>();

function base(id: ZombieSkinId): BaseSkin {
  let b = bases.get(id);
  if (b) return b;
  const def = ZOMBIE_SKINS.find((d) => d.id === id) ?? ZOMBIE_SKINS[0]!;
  const c = document.createElement('canvas');
  c.width = c.height = SKIN_SIZE;
  const gc = document.createElement('canvas');
  gc.width = gc.height = SKIN_SIZE;
  const gctx = gc.getContext('2d')!;
  gctx.fillStyle = '#000';
  gctx.fillRect(0, 0, SKIN_SIZE, SKIN_SIZE);
  const g2 = c.getContext('2d', { willReadFrequently: true })!;
  def.paint(new Painter(g2), new Painter(gctx));
  gore(new Painter(g2), id);
  grime(g2, id);
  b = { canvas: c, glow: gc, glowColor: def.glow, palette: [...skinPalette(skinFromCanvas(c, false)).slice(0, 3), BLOOD, BLOOD_DARK, BLOOD_FRESH] };
  bases.set(id, b);
  return b;
}

const cache = new Map<string, ZombieSkinSet>();

/**
 * Textures + geometry for a zombie skin with this headgear look and these injuries (shared by every zombie with the
 * same combination). `look` comes from `rollLook` (headgear + face details).
 */
export function zombieSkin(id: ZombieSkinId, injuries = 0, look = 0): ZombieSkinSet {
  const key = id + '|' + injuries + '|' + look;
  let s = cache.get(key);
  if (s) return s;
  const b = base(id);
  const c = document.createElement('canvas');
  c.width = c.height = SKIN_SIZE;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(b.canvas, 0, 0);
  const gc = document.createElement('canvas');
  gc.width = gc.height = SKIN_SIZE;
  const gg = gc.getContext('2d')!;
  gg.drawImage(b.glow, 0, 0);
  if (look) headLook(new Painter(g), g, gg, look);
  if (injuries) wounds(new Painter(g), g, gg, injuries);
  const glow = new THREE.CanvasTexture(gc);
  glow.magFilter = glow.minFilter = THREE.NearestFilter;
  glow.generateMipmaps = false;
  glow.colorSpace = THREE.SRGBColorSpace;
  s = { map: skinTexture(skinFromCanvas(c, false)), glow, glowColor: b.glowColor, palette: b.palette, geometry: voxelHeadGeometry(c) };
  cache.set(key, s);
  return s;
}

// ---- headgear + face details (the voxel head layer) -----------------------------------------------------------------

/**
 * Procedural head looks (owner: "most faces should have some sort of 3D skin layer"): one piece of headgear (or the
 * skin's own) plus one or two face details, painted on the head's overlay layer, which VoxelHead.ts turns into voxels.
 * Encoded as `hat + 8 × details`.
 */
export const HAT = { keep: 0, hood: 1, bandage: 2, knit: 3, aviator: 4, helmet: 5, cap: 6 } as const;
export const DETAIL = { flaps: 1, boils: 2, wire: 4, hair: 8, crust: 16, brow: 32 } as const;
/** Skins whose own headgear is their identity (masks, plates, lamps): they only get face details. */
const KEEP_HAT: ZombieSkinId[] = ['gasmask', 'gasser', 'gasserResp', 'gasserBare', 'brute', 'butcher', 'armoured', 'sapper', 'bandaged'];

/** Pick a look for a zombie wearing `skin`. Nearly everyone gets something on the head. */
export function rollLook(skin: ZombieSkinId, rand: () => number): number {
  let hat = 0;
  if (!KEEP_HAT.includes(skin) && rand() < 0.75) hat = 1 + Math.floor(rand() * 6);
  const pool: number[] = [DETAIL.flaps, DETAIL.boils, DETAIL.wire, DETAIL.crust, DETAIL.brow, DETAIL.flaps];
  if (hat === 0 || hat === HAT.bandage) pool.push(DETAIL.hair);
  let det = 0;
  const n = rand() < 0.92 ? (rand() < 0.4 ? 2 : 1) : 0;
  for (let k = 0; k < n; k++) det |= pool[Math.floor(rand() * pool.length)]!;
  if (!hat && !det) det = DETAIL.flaps; // never a plain head
  return hat + 8 * det;
}

const HSIDES: FaceName[] = ['right', 'front', 'left', 'back'];
function clearHead(g: CanvasRenderingContext2D) {
  for (const f of [...HSIDES, 'top', 'bottom'] as FaceName[]) clearFace(g, 'head', 1, f, 0, 0, 8, 8);
}

function headLook(p: Painter, g: CanvasRenderingContext2D, _glow: CanvasRenderingContext2D, look: number) {
  const hat = look % 8, det = Math.floor(look / 8);
  let seed = look * 7919 + 13;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  if (hat) clearHead(g);
  switch (hat) {
    case HAT.hood: {
      // Burlap sack over the head, rope at the neck, ragged eye holes: the eyes glow through.
      const burlap = 0x3e3626;
      p.ring('head', 1, 0, 8, burlap, 0.22);
      p.top('head', 1, burlap, 0.22);
      p.ring('head', 1, 7, 8, 0x231d14, 0.1);
      clearFace(g, 'head', 1, 'front', 1, 3, 2, 2);
      clearFace(g, 'head', 1, 'front', 5, 3, 2, 2);
      clearFace(g, 'head', 1, 'front', 3, 6, 2, 1);
      for (let y = 1; y < 7; y += 2) p.on('head', 1, 'back', 4, y, 1, 1, 0x15120c, 0.05); // stitches
      p.on('head', 1, 'front', 0, 5, 3, 2, BLOOD_DARK, 0.12);
      break;
    }
    case HAT.bandage: {
      // Two or three soaked strips wound round the head, leaving the eyes.
      const rows = [1, 6, rnd() < 0.5 ? 0 : 2];
      for (const r of rows) p.ring('head', 1, r, r + 1, 0x6f6756, 0.12);
      p.top('head', 1, 0x6f6756, 0.14);
      for (let k = 0; k < 5; k++) p.on('head', 1, HSIDES[Math.floor(rnd() * 4)]!, Math.floor(rnd() * 7), rows[Math.floor(rnd() * 3)]!, 2, 1, BLOOD, 0.12);
      break;
    }
    case HAT.knit: {
      // Knit balaclava, face opening torn wide.
      const wool = 0x24231f;
      p.ring('head', 1, 0, 8, wool, 0.15);
      p.top('head', 1, wool, 0.15);
      clearFace(g, 'head', 1, 'front', 1, 3, 6, 4);
      p.on('head', 1, 'front', 0, 7, 8, 1, wool, 0.15);
      break;
    }
    case HAT.aviator: {
      // Leather flying cap with ear flaps and goggles pushed up.
      const lea = 0x33251a;
      p.top('head', 1, lea, 0.12);
      p.ring('head', 1, 0, 3, lea, 0.12);
      p.on('head', 1, 'right', 2, 3, 4, 4, lea, 0.12);
      p.on('head', 1, 'left', 2, 3, 4, 4, lea, 0.12);
      p.on('head', 1, 'front', 0, 1, 8, 1, 0x1c1915, 0.05);
      p.on('head', 1, 'front', 1, 1, 2, 1, 0x4d4a33, 0.05);
      p.on('head', 1, 'front', 5, 1, 2, 1, 0x4d4a33, 0.05);
      break;
    }
    case HAT.helmet: {
      // Dented, rusted steel helmet with a torn chin strap.
      const steel = 0x3e413c;
      p.top('head', 1, steel, 0.14);
      p.ring('head', 1, 0, 2, steel, 0.14);
      p.ring('head', 1, 1, 2, 0x2f312d, 0.08);
      for (let k = 0; k < 4; k++) p.on('head', 1, HSIDES[Math.floor(rnd() * 4)]!, Math.floor(rnd() * 7), 0, 1, 1, 0x5a3a24, 0.1); // rust
      p.on('head', 1, 'right', 3, 2, 1, 5, 0x2a1f15, 0.05);
      break;
    }
    case HAT.cap: {
      const cloth = 0x2d2c22;
      p.top('head', 1, cloth, 0.1);
      p.ring('head', 1, 0, 2, cloth, 0.1);
      p.on('head', 1, 'front', 0, 2, 8, 1, 0x161510, 0.04); // peak
      break;
    }
  }
  // Face details.
  if (det & DETAIL.flaps) {
    // Skin hanging off the cheeks and jaw in loose flaps.
    const flesh = 0x3d3f33;
    for (const x of [0, 1, 6, 7]) if (rnd() < 0.7) p.on('head', 1, 'front', x, 4 + Math.floor(rnd() * 2), 1, 2 + Math.floor(rnd() * 2), flesh, 0.15);
    p.on('head', 1, 'front', 2 + Math.floor(rnd() * 3), 7, 2, 1, 0x4a1310, 0.12);
    p.on('head', 1, rnd() < 0.5 ? 'right' : 'left', 1 + Math.floor(rnd() * 4), 4, 2, 3, flesh, 0.15);
  }
  if (det & DETAIL.boils) {
    for (let k = 0; k < 7; k++) {
      const f = [...HSIDES, 'top'][Math.floor(rnd() * 5)] as FaceName;
      p.on('head', 1, f, Math.floor(rnd() * 8), Math.floor(rnd() * 7), 1, 1, 0x6d6b44, 0.12);
    }
  }
  if (det & DETAIL.wire) {
    // Barbed wire wound round the head, biting in.
    const r = 2 + Math.floor(rnd() * 3);
    for (const f of HSIDES) for (let x = 0; x < 8; x++) if (rnd() < 0.62) p.on('head', 1, f, x, r + (x % 3 === 0 ? 1 : 0), 1, 1, 0x5c5c55, 0.1);
    for (let k = 0; k < 4; k++) p.on('head', 0, HSIDES[Math.floor(rnd() * 4)]!, Math.floor(rnd() * 8), r + 1, 1, 1, BLOOD_DARK, 0.1);
  }
  if (det & DETAIL.hair) {
    // Matted hair in clumps, scalp showing between.
    const hair = 0x1d1813;
    p.top('head', 1, hair, 0.15);
    p.ring('head', 1, 0, 2, hair, 0.15);
    p.on('head', 1, 'back', 0, 2, 8, 2, hair, 0.15);
    for (let k = 0; k < 12; k++) clearFace(g, 'head', 1, [...HSIDES, 'top'][Math.floor(rnd() * 5)] as FaceName, Math.floor(rnd() * 8), Math.floor(rnd() * 3), 1, 1);
    clearFace(g, 'head', 1, 'front', 1, 1, 6, 1);
  }
  if (det & DETAIL.crust) {
    for (let k = 0; k < 5; k++) p.on('head', 1, [...HSIDES, 'top'][Math.floor(rnd() * 5)] as FaceName, Math.floor(rnd() * 7), Math.floor(rnd() * 7), 2, 1 + Math.floor(rnd() * 2), MUD_WET, 0.2);
  }
  if (det & DETAIL.brow) {
    // Bone pushing through: a heavy brow ridge and cheekbones.
    p.on('head', 1, 'front', 1, 2, 6, 1, 0x6f6852, 0.1);
    p.on('head', 1, 'front', 0, 5, 1, 1, 0x6f6852, 0.1);
    p.on('head', 1, 'front', 7, 5, 1, 1, 0x6f6852, 0.1);
  }
}

/** Clear a rect of one face (overlay layer: sleeves, helmets, masks that the wound tears away). */
function clearFace(g: CanvasRenderingContext2D, part: SkinPart, layer: 0 | 1, face: FaceName, x: number, y: number, w: number, h: number) {
  const l = SKIN_LAYOUT[part];
  const [u, v] = layer ? l.overlay : l.base;
  const [fx, fy] = faceRect(u, v, l.size[0], l.size[1], l.size[2], face);
  g.clearRect(fx + x, fy + y, w, h);
}

const MEAT = 0x4a1310;
const MEAT_DARK = 0x2c0a08;
const RAW = 0x6a1a14;
const SKULL = 0x8a8068;
const CAVITY = 0x0e0606;
const LIMB_SIDES: FaceName[] = ['right', 'front', 'left', 'back'];

function wounds(p: Painter, g: CanvasRenderingContext2D, glow: CanvasRenderingContext2D, m: number) {
  /** A stump at the elbow / knee: the end rows of the upper half (row 5 is what the end cap shows). */
  const stump = (part: SkinPart) => {
    p.ring(part, 0, 3, 6, MEAT, 0.18);
    p.ring(part, 0, 5, 6, RAW, 0.15);
    p.on(part, 0, 'front', 1, 5, 2, 1, SKULL, 0.06); // bone in the middle of the cap
    p.on(part, 0, 'front', 1, 1, 1, 2, MEAT_DARK, 0.1); // blood run
    for (const f of LIMB_SIDES) clearFace(g, part, 1, f, 0, 3, 4, 9);
  };
  if (m & INJURY.armRLower) stump('armR');
  if (m & INJURY.armLLower) stump('armL');
  if (m & INJURY.thighL) stump('legL');
  if (m & INJURY.thighR) stump('legR');
  /** Whole arm torn off at the shoulder: a socket on the side of the body. */
  const socket = (face: FaceName) => {
    p.on('body', 0, face, 0, 0, 4, 4, MEAT, 0.18);
    p.on('body', 0, face, 1, 1, 2, 2, RAW, 0.12);
    p.on('body', 0, face, 1, 1, 1, 1, SKULL, 0.05);
    p.on('body', 0, face, 2, 4, 1, 4, MEAT_DARK, 0.1);
    clearFace(g, 'body', 1, face, 0, 0, 4, 5);
  };
  if (m & INJURY.armR) socket('right');
  if (m & INJURY.armL) socket('left');
  /** Half the face gone to the skull: the eye still burns in its socket. Texture x 0–3 = the zombie's right. */
  const half = (right: boolean) => {
    const x0 = right ? 0 : 4;
    p.on('head', 0, 'front', x0, 1, 4, 7, SKULL, 0.1);
    p.on('head', 0, 'front', x0 + 1, 3, 2, 2, CAVITY, 0.04); // eye socket
    p.on('head', 0, 'front', x0 + (right ? 1 : 2), 4, 1, 1, 0xd8c890, 0); // the eye, deep in it
    p.on('head', 0, 'front', x0, 6, 4, 1, CAVITY, 0.04);
    for (let i = 0; i < 4; i += 2) p.on('head', 0, 'front', x0 + i, 6, 1, 1, 0x9a8f70, 0.04); // teeth
    p.on('head', 0, 'front', right ? 4 : 3, 1, 1, 7, MEAT, 0.15); // torn edge
    p.on('head', 0, right ? 'right' : 'left', 0, 3, 8, 5, MEAT_DARK, 0.18);
    clearFace(g, 'head', 1, 'front', x0, 1, 4, 7);
    clearFace(g, 'head', 1, right ? 'right' : 'left', 0, 1, 8, 7);
    // Re-light the eye in its new socket.
    const l = SKIN_LAYOUT.head;
    const [fx, fy] = faceRect(l.base[0], l.base[1], 8, 8, 8, 'front');
    glow.fillStyle = '#fff';
    glow.fillRect(fx + x0 + (right ? 1 : 2), fy + 4, 1, 1);
  };
  if (m & INJURY.faceR) half(true);
  if (m & INJURY.faceL) half(false);
  if (m & INJURY.jaw) {
    // Jaw gone: a hole under the upper teeth, the tongue hanging, blood down the chest.
    p.on('head', 0, 'front', 1, 5, 6, 1, 0x9a8f70, 0.05);
    for (let x = 1; x < 7; x += 2) p.on('head', 0, 'front', x, 5, 1, 1, CAVITY, 0.03);
    p.on('head', 0, 'front', 0, 6, 8, 2, CAVITY, 0.05);
    p.on('head', 0, 'front', 3, 6, 2, 2, RAW, 0.12);
    p.on('head', 0, 'bottom', 0, 0, 8, 8, MEAT, 0.18);
    p.on('body', 0, 'front', 1, 0, 6, 3, MEAT_DARK, 0.15);
    clearFace(g, 'head', 1, 'front', 0, 5, 8, 3);
  }
  if (m & INJURY.scalp) {
    // Skull cracked open on top.
    p.top('head', 0, 0x5c3e3c, 0.2);
    p.on('head', 0, 'top', 1, 1, 6, 6, 0x6e4a48, 0.2);
    p.on('head', 0, 'top', 0, 0, 8, 1, SKULL, 0.1);
    p.ring('head', 0, 0, 1, MEAT, 0.15);
    clearFace(g, 'head', 1, 'top', 0, 0, 8, 8);
    for (const f of LIMB_SIDES) clearFace(g, 'head', 1, f, 0, 0, 8, 2);
  }
}

/**
 * Wounds every zombie gets on top of its own paint (owner: "real brutal looking"): a bite out of the neck, a slash
 * across the body, a forearm torn down to the muscle, a cheek ripped open to the teeth. Positions vary by skin.
 */
function gore(p: Painter, id: ZombieSkinId) {
  const v = id.length % 3;
  const MUSCLE = 0x4a1612, MEAT = 0x5e1c16, DRIED = 0x2a0a08;
  // Cheek torn open: teeth showing through.
  const cx = v === 1 ? 5 : 0;
  p.on('head', 0, 'front', cx, 5, 3, 2, MUSCLE, 0.12);
  p.on('head', 0, 'front', cx + 1, 6, 2, 1, 0x8f8462, 0.08);
  // Bite out of the neck / under the jaw.
  p.on('head', 0, v === 2 ? 'left' : 'right', 3, 5, 4, 3, MEAT, 0.15);
  p.on('head', 0, 'bottom', 0, 2 + v, 5, 3, DRIED, 0.1);
  p.on('body', 0, 'front', v === 0 ? 0 : 5, 0, 3, 2, MEAT, 0.12);
  // Slash across the body (diagonal, three steps).
  for (let k = 0; k < 4; k++) p.on('body', 0, v === 1 ? 'back' : 'front', 1 + k * 2, 6 + k, 2, 1, MUSCLE, 0.15);
  // Forearm torn down to the muscle.
  const arm = v === 2 ? 'armL' : 'armR';
  p.on(arm, 0, 'front', 0, 6, 3, 3, MUSCLE, 0.15);
  p.on(arm, 0, 'right', 1, 7, 2, 2, 0xa89a78, 0.08); // bone
  // Blood run down from the mouth and dripped down the legs.
  p.on('body', 0, 'front', 3, 0, 1, 4, DRIED, 0.1);
  p.on('legR', 0, 'front', 1, 0, 1, 5, DRIED, 0.12);
  p.on('legL', 0, 'back', 2, 1, 1, 6, DRIED, 0.12);
}

/**
 * Grime pass: darken, drain the colour, and add per-pixel grit so nothing reads as a flat cartoon colour. Blood-red
 * pixels keep their saturation (they're darkened less), so wounds stand out on the rotten bodies.
 */
function grime(g: CanvasRenderingContext2D, id: ZombieSkinId) {
  const img = g.getImageData(0, 0, SKIN_SIZE, SKIN_SIZE);
  const d = img.data;
  let seed = 7 + id.length * 131;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i]!, gg = d[i + 1]!, b = d[i + 2]!;
    const blood = r > gg * 1.7 && r > b * 1.7;
    const lum = r * 0.3 + gg * 0.59 + b * 0.11;
    const desat = blood ? 0.1 : 0.4;
    r = r + (lum - r) * desat; gg = gg + (lum - gg) * desat; b = b + (lum - b) * desat;
    const grit = 1 + (rnd() - 0.5) * 0.26 - (rnd() < 0.06 ? 0.35 : 0); // speckle + the odd near-black pore
    const dark = (blood ? 0.85 : 0.66) * grit;
    d[i] = Math.max(0, Math.min(255, r * dark));
    d[i + 1] = Math.max(0, Math.min(255, gg * dark * (blood ? 0.9 : 1)));
    d[i + 2] = Math.max(0, Math.min(255, b * dark * (blood ? 0.9 : 1.02)));
  }
  g.putImageData(img, 0, 0);
}

/** Skins a plain Shambler / Crawler / Sprinter picks from. */
export const SHAMBLER_SKINS: ZombieSkinId[] = ['tommy', 'gasmask', 'bandaged', 'bare', 'greatcoat'];
