# Credits

## 3D models
| Asset | Author | Licence | Source | Used for |
|---|---|---|---|---|
| Ultimate Guns Pack (25 models) | Quaternius | CC0 1.0 (public domain) | https://quaternius.com/packs/ultimategun.html · https://poly.pizza/bundle/Ultimate-Guns-Pack-cpgUfI4t2F | Weapon models. Originals in `assets-src/weapons/quaternius/`, modified ("chunkified", scope glass recoloured) copies in `apps/client/public/models/weapons/quaternius/` |

| Ultimate Gun Pack, expanded (July 2019: 40 guns + accessories) | Quaternius | CC0 1.0 (public domain) | https://quaternius.com/packs/ultimategun.html (Patreon / Google Drive release) | Suppressors (Silencer 2 on pistols, Silencer 3 on everything else). Original OBJ/MTL in `assets-src/weapons/quaternius-ugp/`, converted to GLB and made 25% thicker by `scripts/convert-ugp.mjs` into `apps/client/public/models/weapons/attachments/ugp/` |

| Gun Attachments (18 models: suppressors, reflex / red-dot / holographic / magnified sights, scopes, lasers, flashlights, foregrips) | Pichuliru | CC0 1.0 (public domain) | https://poly.pizza/l/IdFEbWDKa8 (author: https://poly.pizza/u/Pichuliru) | Weapon attachments. Originals in `assets-src/weapons/pichuliru/`, fixed copies (`scripts/fix-attachments.mjs`) in `apps/client/public/models/weapons/attachments/`; its suppressors are no longer used |

| Pirate Kit, Survival Kit, Graveyard Kit | Kenney | CC0 1.0 (public domain) | https://kenney.nl/assets/pirate-kit · https://kenney.nl/assets/survival-kit · https://kenney.nl/assets/graveyard-kit | Map props on Saffron and Mudline (palms, boats, barrels, crates, stalls, lamps, dead trunks, rocks). Originals in `assets-src/props/kenney/`, copies in `apps/client/public/models/props/` |

CC0 does not require attribution, but we credit Quaternius, Pichuliru and Kenney anyway. Thank you!

## Sounds
| Asset | Author | Licence | Source | Used for |
|---|---|---|---|---|
| Impact Sounds | Kenney | CC0 1.0 | https://kenney.nl/assets/impact-sounds | Footsteps (`apps/client/public/audio/steps/`) |
| Hungry Ghoul, Zombie Moans | Darsycho | CC0 1.0 | https://opengameart.org/content/hungry-ghoul · https://opengameart.org/content/zombie-moans | Zombie voices (`apps/client/public/audio/zombies/`, processed at runtime) |
| Undead Moans | Stendhal | CC0 1.0 | https://opengameart.org/content/undead-moans | Zombie voices |
| Zombies Sound Pack | artisticdude | CC0 1.0 | https://opengameart.org/content/zombies-sound-pack | Zombie voices, deaths |
| Zomby SFX Pack | saturn91 | CC0 1.0 | https://opengameart.org/content/zomby-sfx-pack | Zombie voices |
| Zombie Noises and Moans | ianzazz | CC0 1.0 | https://opengameart.org/content/zombie-noises-and-moans | Zombie voices |
| Monster Sound Pack | Ogrebane | CC0 1.0 | https://opengameart.org/content/monster-sound-pack-volume-1 | Sprinter / Lunger screams |

## Made in this repo
Map geometry, procedural pixel textures, sky shader, characters, zombies, effects, UI, and the rest of the sound effects
(synthesised at runtime with WebAudio; the recordings above are processed at runtime too).

## Code libraries
| Library | Licence |
|---|---|
| three.js | MIT |
| Rapier (`@dimforge/rapier3d-compat`) | Apache-2.0 |
| Colyseus (`colyseus`, `@colyseus/sdk`, `@colyseus/schema`) | MIT |
| Vite | MIT |
| TypeScript | Apache-2.0 |
| tsx | MIT |
| concurrently | MIT |

## Reference data

| Source | Used for |
|---|---|
| [ReGameDLL_CS](https://github.com/rehlds/ReGameDLL_CS) (reverse-engineered Counter-Strike 1.6 game logic) and the [Half-Life SDK](https://github.com/ValveSoftware/halflife) | Weapon numbers and the recoil / spread / damage formulas we re-implemented for the CS 1.6 feel (values only, no code copied). See `docs/design/CS16_REFERENCE.md`. Counter-Strike is a trademark of Valve; BlockOps isn't affiliated with Valve. |
