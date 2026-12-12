import type { MapDef } from '../map.ts';
import { ARENA } from './arena.ts';
import { SAFFRON } from './saffron.ts';

export { ARENA } from './arena.ts';
export { SAFFRON, SAFFRON_AREAS } from './saffron.ts';

/** Every playable map. The id is what goes over the wire and into room options. */
export const MAPS: { id: string; def: MapDef }[] = [
  { id: 'saffron', def: SAFFRON },
  { id: 'arena', def: ARENA },
];
export const DEFAULT_MAP_ID = 'saffron';

/** Map for an id from the network or a form; anything unknown falls back to the default. */
export function mapById(id: unknown): { id: string; def: MapDef } {
  return MAPS.find((m) => m.id === id) ?? MAPS.find((m) => m.id === DEFAULT_MAP_ID)!;
}
