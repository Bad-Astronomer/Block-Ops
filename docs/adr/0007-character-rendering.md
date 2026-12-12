# ADR-0007: Characters are one rigid-skinned mesh each

- Status: Proposed (2026-12-12)
- Context: [CHARACTERS](../design/CHARACTERS.md), [TRD-005](../trd/TRD-005-characters.md)

## Context

Players and dummies become blocky characters wearing per-player 64 × 64 skins, with a second (overlay) layer and limbs
split at the elbows and knees: about 10 parts × 2 layers = 20 boxes per character. Today's avatar is one `Mesh` per
part (≈ 9 draw calls, more with shadows). With 20 boxes that is 20+ draw calls per player, 40+ with the shadow pass:
16 players would blow the 300 draw-call budget in [PERFORMANCE.md](../PERFORMANCE.md) on its own.

## Decision

- Each character is **one `THREE.SkinnedMesh`**: all boxes (both layers) in one `BufferGeometry`, every vertex weighted
  100% to one bone (rigid skinning, no blending). About 13 bones: root, hips, body, head, and upper/lower for each arm
  and leg. Animation sets bone rotations; the GPU moves the boxes. **1 draw call per character (+1 in the shadow pass).**
- **Two shared geometries** (classic and slim arms), built once from the skin-layout tables. Characters only differ by
  texture and bones.
- **One material per character:** `MeshLambertMaterial` with the skin as a 64 × 64 `NearestFilter` texture, no mipmaps,
  `alphaTest` 0.5 for the overlay layer. The base-layer pixels are forced opaque when the skin is loaded, so one
  material covers both layers. Lambert keeps lamp `PointLight`s and the sun working as they do for today's avatars.
- **Team markings and skin fixes are baked into the per-player texture** on load (canvas), not extra meshes.
- First-person arms reuse the same box builder (two arms only) as a small `SkinnedMesh` in the viewmodel scene.
- Hitboxes stay **axis-aligned boxes in shared code** (`rayHitPlayer`), sized to the model; they don't follow limbs.

## Consequences

- 16 players ≈ 32 draw calls including shadows; bone updates ≈ 13 matrices per character per frame (cheap).
- Every character uses the same shader program (no per-player recompiles).
- Each skin costs one small texture upload (16 KB GPU).
- Hit zones don't follow animation (a leaning torso still uses the upright box). Accepted: matches today and keeps
  the server's lag compensation simple.
