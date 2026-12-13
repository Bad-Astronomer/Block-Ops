# Credits

## 3D models
| Asset | Author | Licence | Source | Used for |
|---|---|---|---|---|
| Ultimate Guns Pack (25 models) | Quaternius | CC0 1.0 (public domain) | https://quaternius.com/packs/ultimategun.html · https://poly.pizza/bundle/Ultimate-Guns-Pack-cpgUfI4t2F | Weapon models. Originals in `assets-src/weapons/quaternius/`, modified ("chunkified", scope glass recoloured) copies in `apps/client/public/models/weapons/quaternius/` |

| Ultimate Gun Pack, expanded (July 2019: 40 guns + accessories) | Quaternius | CC0 1.0 (public domain) | https://quaternius.com/packs/ultimategun.html (Patreon / Google Drive release) | Suppressors (Silencer 2 on pistols, Silencer 3 on everything else). Original OBJ/MTL in `assets-src/weapons/quaternius-ugp/`, converted to GLB and made 25% thicker by `scripts/convert-ugp.mjs` into `apps/client/public/models/weapons/attachments/ugp/` |

| Gun Attachments (18 models: suppressors, reflex / red-dot / holographic / magnified sights, scopes, lasers, flashlights, foregrips) | Pichuliru | CC0 1.0 (public domain) | https://poly.pizza/l/IdFEbWDKa8 (author: https://poly.pizza/u/Pichuliru) | Weapon attachments. Originals in `assets-src/weapons/pichuliru/`, fixed copies (`scripts/fix-attachments.mjs`) in `apps/client/public/models/weapons/attachments/`; its suppressors are no longer used |

CC0 does not require attribution, but we credit Quaternius and Pichuliru anyway. Thank you!

## Made in this repo
Map geometry, procedural pixel textures, sky shader, avatars, effects, UI, README banner, and all sound effects
(synthesised at runtime with WebAudio).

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
