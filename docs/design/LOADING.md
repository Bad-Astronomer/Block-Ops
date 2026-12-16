# Loading: what loads when (2026-12-15)

Owner's brief: everything should be loaded, the tablet loader covers the waits, nothing pops in, reasonable load
times. Lightmaps go to WebP. Decision record: [ADR-0010](../adr/0010-asset-loading.md).

## Budget

The playtest build is served from the owner's PC through a tunnel, so the host's **upload** is shared by every
friend loading at once. We plan for **10 Mbps per player** (about 1.2 MB/s).

| Tier | When | What | Size (compressed) | At 10 Mbps, cold |
|---|---|---|---|---|
| **A. Boot** | behind the loading tablet, on page load | game code (app, three, Colyseus, Rapier), fonts, the menu backdrop (stormy Mudline: baked light, storm map, props, sound map, compiled shaders), PLAY tab mode art, every loadout card picture (all gun models) | ~3.4 MB | ~4 s |
| **B. Warm-up** | in the background once the menu is up; pauses in a match and while a match loads | physics engine started, footsteps, map thumbnails, every gun's suppressor and attachments, HUD / kill feed silhouettes, customize previews of your guns, **every map variant** (last picked first), every attachment card, the zombie voices | ~1.8 MB more | done ~9 s after page load |
| **C. Match gate** | the loading tablet again, with the map's card | whatever Tier B hasn't finished for this match, then build the map and physics, put the gun in your hands and compile every shader | usually 0 KB (all warm); worst case one map ~0.6 MB | 0.5 s warm, ~2 s cold |
| **D. Lazy** | when used | uploaded skins, dev tool pages | | |

Measured on the production build with a throttled 10 Mbps connection (headless Chrome, 2026-12-15): menu up at
4.2 s, everything warm at about 9 s (5.3 MB total), a cold Saffron-night practice started right after boot loads in
1.9 s, a warm one in 0.5 s.

## How it works

- **One download per file.** `src/assets/Cache.ts` (`fetchBytes`, `fetchJson`, `preloadImage`) and the model and
  texture caches in `render/WeaponModels.ts` (parsed GLB per file) and `render/MapBuilder.ts` (`bakedFiles`, props)
  share promises: preloading and real use never download a file twice, and a file asked for while on its way just
  waits for that download. Failed downloads aren't cached (the next use retries).
- **Progress and timeouts.** `src/assets/Preload.ts` `runJobs`: weighted jobs move the segmented bar and set its
  label. A gate never waits more than its timeout (15 s boot, 25 to 30 s match); anything late pops in as before.
- **The loader** is the plain HTML tablet in `index.html` (`window.blockopsLoading`): `step`, `done`, `close` and,
  for matches, `open({ mode, map, sub, art, tip })` / `info(...)`. Match tips are filtered by mode (no Zombies tips in
  TDM or Practice).
- **Boot gate** (`main.ts boot`): `Game.menuReady()` (map `ready` + gun + `compileAsync`), fonts, mode art, every
  `weaponIcon` / `grenadeIcon`.
- **Match gate**: `main.ts` runs `Game.matchJobs(where, zombies)` **before** joining the room (so you don't stand in the
  server while downloading), then `Game.startOnline/startPractice(…, progress)` waits for the built map
  (`MapGroup.ready`: baked light swapped in, storm map, props) and sound map, builds physics, and `settle()` waits for
  the viewmodel and compiles shaders. Joining by code: the room list gives the map; if it isn't listed, the card
  fills in once the server says where we are.
- **After a long load** the browser can refuse the mouse lock (the click is too old): the MATCH tablet comes up with
  RESUME, as after a map vote.
- **Icons** (`ui/WeaponIcons.ts`): renders still run one at a time, but the model files they need start downloading
  when the icon is asked for (not when its turn comes). PNGs are encoded off the main thread (`toBlob`).
  `showIcon(img, promise)` paints an icon in the same frame when it's ready, otherwise fades it in; the customize
  preview keeps the old picture while a new attachment combination renders.

## File formats

- **Lightmaps and storm maps: lossless WebP** (`npm run bake:maps` writes them with `sharp`). Same pixels as the
  PNGs, about 55 % smaller (saffron 616 → 278 KB). Lossy WebP is 3× smaller again but bleeds colour across the
  atlas (measured max error 70/255 at face edges), so it's opt-in: `LIGHTMAP_QUALITY=92 npm run bake:maps`.
- **Storm maps** (`<map>.sky.webp`) are only baked for maps with a storm (Saffron's two were never loaded).
- **Sound maps** (`<map>.sound.bin`) are stored gzipped (253 → 71 KB); the client unpacks gzip by its magic bytes, so
  it works whatever the server does.
- **Models** stay plain `.glb` on disk (tools read them); the playtest server gzips them on the fly (3.2 → 0.9 MB)
  in `vite.config.ts` `previewServing`. A real host (M5) should do the same.

## The match loading tablet and map art (2026-12-16)

- Same layout language as the tablet's own pages: the title bar (logo, a LOADING tab on the divider, signal and
  battery), the map's picture full width like the PLAY / MATCH heroes (mode chip, big name, its line, facts: time,
  storm, size; BETA on Zombies; a slow 16 s drift), then the progress and a tip as stat-style tiles. Boot keeps the
  big logo.
- **Map art** `public/maps/art/<variant>.webp` (1600 × 700, 15 to 40 KB): rendered from the real game (baked light,
  lamps, rain; the storm at a lightning flash), used by the loading tablet and every big hero (PLAY map / host /
  practice pages, MATCH tab). The card thumbnails `public/maps/thumbs/*.jpg` (640 × 400) are crops of the same renders.
  Mudline night is brightened (×2.7) so it reads. Views: Saffron from the north wall over the fountain
  (−8, 9, −38 → 2, 1, 0); Mudline from behind the wire by the east sap (12, 3, −22 → 23, 1, 0). To redo one: load the
  menu on the dev server, `setMap` the variant, override `updateMenuCamera` with the view, hide the DOM and screenshot
  the canvas at 1920 × 840.

## Caching

- Built code under `/assets/` has hashed names: `Cache-Control: immutable` for a year (playtest server).
- Libraries are split into their own files (`rapier`, `three`, `net`), so after a game update returning players
  only download the game's own code (~0.2 MB).
- `/public` files are revalidated each visit (ETag, 304s).

## Not done (ideas)

- Rapier's WASM ships base64 inside its JS (the `-compat` build): ~300 KB more than a raw `.wasm`. Switching to the
  non-compat package needs a WASM loader plugin and touches the server's physics setup.
- Persisting rendered icons across visits (IndexedDB). Rendering them all takes under 1.5 s on a real GPU, so not
  needed yet.
