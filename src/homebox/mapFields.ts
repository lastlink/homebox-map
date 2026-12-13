// A map and its racks, kept in HomeBox as number custom fields, like a bin's placement: a map is a top-level location
// with `map_width` and `map_height`; a rack is a location in it with `map_x`, `map_y`, `map_w` and `map_h`, its box on
// the map, and `map_rotate` when it is turned (degrees clockwise about its middle). HomeBox number fields hold whole
// numbers only; the number is also written as text, for HomeBox's own pages. A rack drawn as a picture rather than a
// plain box has that picture attached, titled "Map picture".
import { fieldNumber, numberField, type EntityField } from './placement.ts'

export const MAP_SIZE = { width: 'map_width', height: 'map_height' } as const
export const RACK_BOX = { x: 'map_x', y: 'map_y', w: 'map_w', h: 'map_h' } as const
export const RACK_TURN = { rotate: 'map_rotate' } as const
export const RACK_PICTURE = 'Map picture'

/** An angle as -179 to 180 degrees. */
export const turnOf = (deg: number) => {
  const a = Math.round(deg) % 360
  return a > 180 ? a - 360 : a <= -180 ? a + 360 : a
}

export interface Size {
  width: number
  height: number
}
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** The named number fields' values, or null when any is missing or not a whole number. */
export function numbersOf<K extends string>(
  fields: EntityField[],
  names: Record<K, string>,
): Record<K, number> | null {
  const out = {} as Record<K, number>
  for (const key of Object.keys(names) as K[]) {
    const n = fieldNumber(fields.find((x) => x.name === names[key]))
    if (n === null) return null
    out[key] = n
  }
  return out
}

/** The fields with these numbers written in (rounded), other fields and the written fields' ids kept. */
export function withNumbers<K extends string>(
  fields: EntityField[],
  names: Record<K, string>,
  values: Record<K, number>,
): EntityField[] {
  const written = new Set(Object.values<string>(names))
  const byName = new Map(fields.map((f) => [f.name, f]))
  return [
    ...fields.filter((f) => !written.has(f.name)),
    ...(Object.keys(names) as K[]).map((key) =>
      numberField(names[key], values[key], byName.get(names[key])?.id),
    ),
  ]
}

/** A map's size, or null when the location is not a map. */
export const mapSizeOf = (fields: EntityField[]): Size | null => {
  const s = numbersOf(fields, MAP_SIZE)
  return s && s.width >= 1 && s.height >= 1 ? s : null
}

/** A rack's box on its map, or null when the location is not a rack on it. */
export const rackBoxOf = (fields: EntityField[]): Box | null => {
  const b = numbersOf(fields, RACK_BOX)
  return b && b.w >= 1 && b.h >= 1 ? b : null
}

/** How far a rack is turned: its `map_rotate`, or 0 when it has none. */
export const rackTurnOf = (fields: EntityField[]): number =>
  turnOf(numbersOf(fields, RACK_TURN)?.rotate ?? 0)

/** The fields with the rack's turn written in; an unturned rack that never had the field is left without it. */
export function withTurn(fields: EntityField[], rotate: number): EntityField[] {
  if (!rotate && !fields.some((f) => f.name === RACK_TURN.rotate)) return fields
  return withNumbers(fields, RACK_TURN, { rotate: turnOf(rotate) })
}
