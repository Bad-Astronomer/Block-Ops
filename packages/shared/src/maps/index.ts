import type { MapDef, TimeOfDay, Weather } from '../map.ts';
import { MUDLINE } from './mudline.ts';
import { SAFFRON } from './saffron.ts';

// Arena is no longer playable (owner, 2026-12-13); its definition stays for the dev tools' studio lighting.
export { ARENA } from './arena.ts';
export { SAFFRON, SAFFRON_AREAS } from './saffron.ts';
export { MUDLINE, MUDLINE_AREAS } from './mudline.ts';

/** Every playable map. The id is what goes over the wire and into room options. */
export const MAPS: { id: string; def: MapDef }[] = [
  { id: 'saffron', def: SAFFRON },
  { id: 'mudline', def: MUDLINE },
];
export const DEFAULT_MAP_ID = 'saffron';

/** Times of day a map can be played at. */
export function timesOf(map: MapDef): TimeOfDay[] {
  if (map.night) return ['day', 'night'];
  return [map.time ?? 'day']; // night-only maps (Mudline) say so on themselves
}

/** Weathers a map can be played in. */
export function weathersOf(map: MapDef): Weather[] {
  return map.storm ? ['clear', 'rain'] : ['clear'];
}

const resolved = new Map<MapDef, Map<string, MapDef>>();
/**
 * The map as it is at a time of day and weather: same geometry, different sky / light / lightmap, lamps lit at
 * night, rain and lightning in a storm. Unknown values, or ones the map doesn't have, fall back to the plain map.
 * Results are cached, so identity is stable.
 */
export function mapAt(map: MapDef, time: unknown, weather?: unknown): MapDef {
  const night = time === 'night' && !!map.night;
  const rain = weather === 'rain' && !!map.storm;
  if (!night && !rain) return map;
  const key = `${night}|${rain}`;
  let byKey = resolved.get(map);
  if (!byKey) resolved.set(map, (byKey = new Map()));
  let hit = byKey.get(key);
  if (!hit) {
    hit = { ...map };
    if (night) {
      const { lightmapFile, ...mood } = map.night!;
      Object.assign(hit, mood, { time: 'night', lampsOn: true });
      if (map.lightmap) hit.lightmap = { file: lightmapFile, density: map.lightmap.density };
    }
    if (rain) {
      hit.weather = 'rain';
      hit.fog = { ...hit.fog, ...map.storm!.fog };
    }
    byKey.set(key, hit);
  }
  return hit;
}

/** Map for an id from the network or a form; anything unknown falls back to the default. */
export function mapById(id: unknown): { id: string; def: MapDef } {
  return MAPS.find((m) => m.id === id) ?? MAPS.find((m) => m.id === DEFAULT_MAP_ID)!;
}
