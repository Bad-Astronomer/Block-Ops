# Performance — the 60 fps contract

**Target:** locked 60 fps (≤ 16.7 ms per frame, with no regular hitches) on a **MacBook Air M4, 16 GB**,
in Chrome, at the default "Auto" quality, while playing normally.

The Air's display is 2560×1664 at 60 Hz. The GPU is strong for its class, but it's passively cooled,
so we budget for **sustained** load, not just a fresh-boot benchmark.

## Budgets

| Item | Budget | M1 actual (Arena) |
|---|---|---|
| Draw calls (incl. shadow pass) | ≤ 300 | **28** |
| Triangles | ≤ 500k | **~4k** |
| CPU per frame (sim + render submit) | ≤ 4 ms | **~0.25 ms** (desktop) |
| Shader programs | ≤ 30 | 12 |
| Textures | ≤ 64 MB GPU | < 1 MB |
| Pixel ratio | ≤ 1.5 (High) | Auto: 0.75–1.5 |

Measured with the F3 overlay. Update the "actual" column when maps or features change.

## Rules of thumb

1. **Pixel ratio is the #1 cost.** Never render at the full Retina 2×. `Renderer.ts` caps it, and "Auto"
   quality lowers it in 0.125 steps when more than 15% of frames miss 20 ms.
2. **Merge static geometry** per material (MapBuilder does this). **Instance** anything repeated.
3. **One shadow-casting light.** Never toggle lights at runtime, because that recompiles shaders and causes a hitch.
   Muzzle flash is an additive sprite, not a light.
4. **No allocations in the hot loop.** Reuse `Vector3`/`Matrix4` instances.
5. **Lambert > Standard/Physical** for our look. Add post-processing only if it fits the budget, and keep it toggleable.
6. **Bake, don't compute.** Lightmaps and AO from Blender (M5) cost nothing at runtime.
7. **Compress textures** (KTX2/Basis) once we use real image assets.

## Verification checklist (run on the M4 Air)

- [ ] Chrome: `npm run dev`, open the game, press **F3**. FPS reads 60 and "worst" stays under 20 ms while
      strafing, sliding and spraying in the busiest spot (centre platform, looking across the map).
- [ ] The resolution shown in F3 stays at 1.5× in Auto (no down-scaling kicks in).
- [ ] Safari: same check. Note that Safari doesn't support raw mouse input (`unadjustedMovement`).
- [ ] 10-minute session on battery: no throttling drops below 60.
- [ ] A production build (`npm run build && npm run preview`) behaves the same.

Record the results in the TRD of the milestone you're closing.

## Profiling tips

- Chrome DevTools → Performance: record 5 s, then look for long tasks and GC.
- Disable the shadow map (Quality: Low) to see whether the bottleneck is fill-rate or shadows.
- `window.blockops.renderer.gl.info` in the console gives live renderer stats.
