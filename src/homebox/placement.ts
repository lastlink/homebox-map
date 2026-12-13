// Where a bin sits on the map, kept in HomeBox itself as number custom fields on the bin's entity, so HomeBox stays the
// only store and its exports carry the layout. HomeBox number fields hold whole numbers only. HomeBox's own pages show
// and edit only a field's text, so the number is written there too, and text someone typed in HomeBox wins.

/** A custom field as the HomeBox API sends it (`fields` on an entity). */
export interface EntityField {
  id?: string
  type: 'text' | 'number' | 'boolean' | 'time'
  name: string
  textValue: string
  numberValue: number
  booleanValue: boolean
}

/** A bin's shelf level and its box on that level's map, in map units. */
export interface Placement {
  level: number
  x: number
  y: number
  w: number
  h: number
}

/** A field's whole number: its text when that is one (what HomeBox's own edit form changes), else its number. */
export function fieldNumber(f: EntityField | undefined): number | null {
  if (!f) return null
  const text = f.textValue?.trim() ?? ''
  if (/^-?\d+$/.test(text)) return Number(text)
  return f.type === 'number' && Number.isInteger(f.numberValue) ? f.numberValue : null
}

/** A number field holding `n` (rounded), with the same number as its text so HomeBox's pages show it. */
export function numberField(name: string, n: number, id?: string): EntityField {
  const v = Math.round(n)
  return {
    ...(id ? { id } : {}),
    type: 'number',
    name,
    textValue: String(v),
    numberValue: v,
    booleanValue: false,
  }
}

/** Whether every named field there is shows its number as text; false means HomeBox shows some of them blank. */
export function numbersShown(fields: EntityField[], names: string[]): boolean {
  return fields
    .filter((f) => names.includes(f.name))
    .every((f) => f.textValue?.trim() === String(fieldNumber(f)))
}

const FIELD_NAMES: Record<keyof Placement, string> = {
  level: 'map_level',
  x: 'map_x',
  y: 'map_y',
  w: 'map_w',
  h: 'map_h',
}
const KEYS = Object.keys(FIELD_NAMES) as (keyof Placement)[]

/** The bin's placement, or null when it is not on the map (a field missing, not a number, or a size under 1). */
export function placementOf(fields: EntityField[]): Placement | null {
  const out = {} as Placement
  for (const key of KEYS) {
    const n = fieldNumber(fields.find((x) => x.name === FIELD_NAMES[key]))
    if (n === null) return null
    out[key] = n
  }
  return out.w >= 1 && out.h >= 1 ? out : null
}

/** The entity's fields with the placement written in (rounded to whole numbers), other fields and their ids kept. */
export function withPlacement(fields: EntityField[], p: Placement): EntityField[] {
  const names = new Set(Object.values(FIELD_NAMES))
  const kept = fields.filter((f) => !names.has(f.name))
  const byName = new Map(fields.map((f) => [f.name, f]))
  const written = KEYS.map((key) =>
    numberField(FIELD_NAMES[key], p[key], byName.get(FIELD_NAMES[key])?.id),
  )
  return [...kept, ...written]
}

/** The placement fields' names. */
export const PLACEMENT_FIELDS = Object.values(FIELD_NAMES)

/** The entity's fields without the placement: the bin is off the map, other fields kept. */
export function withoutPlacement(fields: EntityField[]): EntityField[] {
  const names = new Set(Object.values(FIELD_NAMES))
  return fields.filter((f) => !names.has(f.name))
}
