import * as THREE from 'three';
import type { Surface } from '@blockops/shared';

/**
 * Procedural pixel-art textures (no asset files needed). Greyscale-ish so each
 * block's vertex colour tints them — one texture serves every colour of a surface.
 * Nearest-filtered for the crisp Krunker look, with mipmaps + anisotropy so the
 * floor doesn't shimmer at distance.
 */

const SIZE = 32;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

type Painter = (ctx: CanvasRenderingContext2D, r: () => number) => void;

const shade = (v: number) => {
  const c = Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${c},${c},${c})`;
};

function noise(ctx: CanvasRenderingContext2D, r: () => number, base: number, amp: number) {
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      ctx.fillStyle = shade(base + (r() - 0.5) * amp);
      ctx.fillRect(x, y, 1, 1);
    }
}

const painters: Record<Surface, Painter> = {
  tile(ctx, r) {
    noise(ctx, r, 236, 14);
    ctx.fillStyle = shade(196);
    ctx.fillRect(0, 0, SIZE, 1);
    ctx.fillRect(0, 0, 1, SIZE);
    ctx.fillRect(0, SIZE / 2, SIZE, 1);
    ctx.fillRect(SIZE / 2, 0, 1, SIZE);
  },
  brick(ctx, r) {
    noise(ctx, r, 200, 10);
    const bh = 8;
    for (let row = 0; row < SIZE / bh; row++) {
      const off = row % 2 ? 8 : 0;
      for (let col = -1; col < 2; col++) {
        const x0 = col * 16 + off;
        const v = 225 + (r() - 0.5) * 30;
        for (let y = row * bh + 1; y < row * bh + bh; y++)
          for (let x = x0 + 1; x < x0 + 16; x++) {
            if (x < 0 || x >= SIZE) continue;
            ctx.fillStyle = shade(v + (r() - 0.5) * 18);
            ctx.fillRect(x, y, 1, 1);
          }
      }
    }
  },
  concrete(ctx, r) {
    noise(ctx, r, 225, 22);
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = shade(195 + r() * 20);
      ctx.fillRect(Math.floor(r() * SIZE), Math.floor(r() * SIZE), 2, 1);
    }
  },
  crate(ctx, r) {
    // Planks
    for (let y = 0; y < SIZE; y++) {
      const plank = Math.floor(y / 6);
      for (let x = 0; x < SIZE; x++) {
        const v = 215 + ((plank * 37) % 20) - 10 + (r() - 0.5) * 16 + (y % 6 === 0 ? -40 : 0);
        ctx.fillStyle = shade(v);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    // Frame + diagonal brace
    ctx.fillStyle = shade(150);
    ctx.fillRect(0, 0, SIZE, 3);
    ctx.fillRect(0, SIZE - 3, SIZE, 3);
    ctx.fillRect(0, 0, 3, SIZE);
    ctx.fillRect(SIZE - 3, 0, 3, SIZE);
    for (let i = 3; i < SIZE - 3; i++) ctx.fillRect(i, i - 1, 1, 3);
    ctx.fillStyle = shade(110);
    for (const [x, y] of [[1, 1], [SIZE - 2, 1], [1, SIZE - 2], [SIZE - 2, SIZE - 2]]) ctx.fillRect(x!, y!, 1, 1);
  },
  metal(ctx, r) {
    noise(ctx, r, 225, 8);
    ctx.fillStyle = shade(180);
    ctx.fillRect(0, 0, SIZE, 1);
    ctx.fillRect(0, 0, 1, SIZE);
    for (let y = 4; y < SIZE; y += 8)
      for (let x = 4; x < SIZE; x += 8) {
        ctx.fillStyle = shade(250);
        ctx.fillRect(x, y, 2, 1);
        ctx.fillStyle = shade(185);
        ctx.fillRect(x, y + 1, 2, 1);
      }
  },
  grass(ctx, r) {
    noise(ctx, r, 220, 40);
  },
};

const cache = new Map<Surface, THREE.Texture>();

export function surfaceTexture(surface: Surface, anisotropy: number): THREE.Texture {
  const hit = cache.get(surface);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  painters[surface](ctx, rng(surface.length * 7919 + surface.charCodeAt(0)));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  cache.set(surface, tex);
  return tex;
}

/** Metres covered by one texture repeat, per surface. Crates map once per face instead. */
export const SURFACE_SCALE: Record<Surface, number | 'face'> = {
  tile: 2,
  brick: 2,
  concrete: 2,
  crate: 'face',
  metal: 1,
  grass: 4,
};
