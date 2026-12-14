/**
 * The horde on the wire ('zsnap', TRD-006 §4.4): a small binary record per zombie, sent per player at a rate by
 * distance (near every snap, mid every 2nd, far every 3rd) with a full list every 6th snap so the client can drop
 * zombies that are gone. About a quarter of the old JSON-number snapshot.
 *
 *   header  u8 flags (1 = full list)
 *   record  12 bytes: u8 slot · u8 kind << 4 | state · u16 seed · i16 x, y, z (cm) · u8 yaw (256 steps) · u8 speed (0.1 m/s)
 */
export const ZSNAP_REC = 12;
/** Every snap within this distance (m); every 2nd snap within MID; every 3rd beyond. */
export const ZSNAP_NEAR = 30;
export const ZSNAP_MID = 60;
/** A full list every this many snaps (also covers the far ones). */
export const ZSNAP_FULL_EVERY = 6;

export interface ZRec {
  slot: number;
  kind: number;
  state: number;
  seed: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
}

const TAU = Math.PI * 2;

/** Should snap number `n` carry a zombie this far (squared metres) from the player? */
export function zsnapWants(n: number, d2: number): boolean {
  if (n % ZSNAP_FULL_EVERY === 0 || d2 < ZSNAP_NEAR * ZSNAP_NEAR) return true;
  if (d2 < ZSNAP_MID * ZSNAP_MID) return n % 2 === 0;
  return n % 3 === 0;
}

/** Write one record at byte `o` of `dv`. */
export function writeZRec(dv: DataView, o: number, slot: number, kind: number, state: number, seed: number, x: number, y: number, z: number, yaw: number, speed: number) {
  dv.setUint8(o, slot);
  dv.setUint8(o + 1, ((kind & 15) << 4) | (state & 15));
  dv.setUint16(o + 2, seed & 0xffff, true);
  dv.setInt16(o + 4, Math.round(x * 100), true);
  dv.setInt16(o + 6, Math.round(y * 100), true);
  dv.setInt16(o + 8, Math.round(z * 100), true);
  dv.setUint8(o + 10, Math.round((((yaw % TAU) + TAU) % TAU) / TAU * 256) & 255);
  dv.setUint8(o + 11, Math.min(255, Math.round(speed * 10)));
}

/** Read a 'zsnap' message: returns whether it's a full list and calls `fn` per zombie (one reused record). */
export function readZSnap(bytes: Uint8Array, fn: (r: ZRec) => void): boolean {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const full = (dv.getUint8(0) & 1) === 1;
  const r: ZRec = { slot: 0, kind: 0, state: 0, seed: 0, x: 0, y: 0, z: 0, yaw: 0, speed: 0 };
  for (let o = 1; o + ZSNAP_REC <= bytes.byteLength; o += ZSNAP_REC) {
    r.slot = dv.getUint8(o);
    const ks = dv.getUint8(o + 1);
    r.kind = ks >> 4;
    r.state = ks & 15;
    r.seed = dv.getUint16(o + 2, true);
    r.x = dv.getInt16(o + 4, true) / 100;
    r.y = dv.getInt16(o + 6, true) / 100;
    r.z = dv.getInt16(o + 8, true) / 100;
    const a = (dv.getUint8(o + 10) / 256) * TAU;
    r.yaw = a > Math.PI ? a - TAU : a;
    r.speed = dv.getUint8(o + 11) / 10;
    fn(r);
  }
  return full;
}
