import { OPEN_AIR, acousticsSignature, sampleAcoustics, type AcousticEnv, type AcousticsHeader, type MapDef } from '@blockops/shared';

/**
 * The current map's baked sound map (docs/design/ACOUSTICS.md): what a sound at any point sounds like (reverb,
 * decay, loudness boost). Loaded per map; until it arrives, or if it's missing / stale, everything is open air.
 */
export class Acoustics {
  private head: AcousticsHeader | null = null;
  private data: Uint8Array | null = null;
  private loading = 0;

  /** Load `/maps/<id>.sound.*` for this map (ignored if the bake is older than the map's geometry). */
  load(id: string, map: MapDef) {
    const token = ++this.loading;
    this.head = null;
    this.data = null;
    void Promise.all([
      fetch(`/maps/${id}.sound.json`).then((r) => (r.ok ? (r.json() as Promise<AcousticsHeader>) : null)),
      fetch(`/maps/${id}.sound.bin`).then((r) => (r.ok ? r.arrayBuffer() : null)),
    ])
      .then(([head, bin]) => {
        if (token !== this.loading || !head || !bin) return;
        if (head.signature !== acousticsSignature(map)) {
          console.warn(`${map.name}: sound map is stale; run "npm run bake:sound". Using open-air sound.`);
          return;
        }
        this.head = head;
        this.data = new Uint8Array(bin);
      })
      .catch(() => {});
  }

  /** What a sound at (x, y, z) sounds like. Writes into `out`. */
  sample(x: number, y: number, z: number, out: AcousticEnv): AcousticEnv {
    if (!this.head || !this.data) return Object.assign(out, OPEN_AIR);
    return sampleAcoustics(this.head, this.data, x, y, z, out);
  }
}
