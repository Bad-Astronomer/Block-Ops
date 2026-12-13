import * as THREE from 'three';
import type { Quality } from '../ui/settings.ts';

/**
 * Owns the WebGLRenderer, resolution scaling and quality presets.
 *
 * Perf budget (MacBook Air M4 @ 60 Hz is THE target — see docs/PERFORMANCE.md):
 *  - Retina is 2× DPR. Rendering at full 2× is the #1 cost, so we cap the pixel ratio.
 *  - "auto" quality adjusts render scale from measured frame times (dynamic resolution).
 */

interface Preset {
  maxPixelRatio: number;
  shadows: boolean;
  shadowSize: number;
}

const PRESETS: Record<Exclude<Quality, 'auto'>, Preset> = {
  high: { maxPixelRatio: 1.5, shadows: true, shadowSize: 2048 },
  medium: { maxPixelRatio: 1.25, shadows: true, shadowSize: 1024 },
  low: { maxPixelRatio: 1.0, shadows: false, shadowSize: 512 },
};

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  private quality: Quality = 'auto';
  private preset: Preset = PRESETS.high;
  /** Current pixel ratio actually used. */
  pixelRatio = 1;
  private autoScale = 1.5;
  private slowFrames = 0;
  private fastFrames = 0;
  private sampleFrames = 0;
  onShadowConfig: (enabled: boolean, size: number) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: true, // killcam: the killer's see-through silhouette skips pixels where their body is visible
    });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.autoClear = false;
    this.gl.info.autoReset = false;
    window.addEventListener('resize', () => this.resize());
  }

  get maxAnisotropy(): number {
    return Math.min(8, this.gl.capabilities.getMaxAnisotropy());
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.preset = q === 'auto' ? PRESETS.high : PRESETS[q];
    this.autoScale = Math.min(this.preset.maxPixelRatio, window.devicePixelRatio);
    this.gl.shadowMap.enabled = this.preset.shadows;
    this.onShadowConfig(this.preset.shadows, this.preset.shadowSize);
    this.resize();
  }

  resize() {
    const target = this.quality === 'auto' ? this.autoScale : this.preset.maxPixelRatio;
    this.pixelRatio = Math.min(window.devicePixelRatio, target);
    this.gl.setPixelRatio(this.pixelRatio);
    this.gl.setSize(window.innerWidth, window.innerHeight, false);
  }

  /**
   * Dynamic resolution for "auto": if >15% of the last ~2 s of frames missed the
   * 60 Hz budget, drop render scale by 0.125; if everything was smooth for ~4 s, raise it.
   */
  adapt(frameMs: number) {
    if (this.quality !== 'auto') return;
    this.sampleFrames++;
    if (frameMs > 20) this.slowFrames++;
    else this.fastFrames++;
    if (this.sampleFrames >= 120) {
      const maxScale = Math.min(this.preset.maxPixelRatio, window.devicePixelRatio);
      if (this.slowFrames / this.sampleFrames > 0.15 && this.autoScale > 0.75) {
        this.autoScale = Math.max(0.75, this.autoScale - 0.125);
        this.resize();
        this.fastFrames = 0;
      } else if (this.fastFrames >= 240 && this.autoScale < maxScale) {
        this.autoScale = Math.min(maxScale, this.autoScale + 0.125);
        this.resize();
        this.fastFrames = 0;
      }
      if (this.slowFrames > 0) this.fastFrames = 0;
      this.sampleFrames = 0;
      this.slowFrames = 0;
    }
  }
}
