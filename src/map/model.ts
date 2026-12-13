// Turns HomeBox's locations into maps, racks, levels and bins. A map is a top-level location with a size
// (`map_width`, `map_height`); its racks are the locations in it with a box on the map (`map_x`, `map_y`, `map_w`,
// `map_h`, and `map_rotate` when turned); a rack's levels are the locations in it, from the floor up in the order of the number their names end in
// (A0, A1, A2); a level's locations are its bins. Anything else in HomeBox is left off the maps.
import type { Entity, HomeBoxClient, TreeNode } from '../homebox/client.ts'
import { RACK_PICTURE, mapSizeOf, rackBoxOf, rackTurnOf } from '../homebox/mapFields.ts'

export interface PlanRack {
  /** What the map calls the rack: its HomeBox name without a leading "Rack " (A, G-J). */
  id: string
  /** Its HomeBox name. */
  name: string
  x: number
  y: number
  w: number
  h: number
  /** Degrees clockwise about its middle; none is 0. */
  rotate?: number
  /** The picture it is drawn as (its attachment's id), in place of a plain box; none is a plain box. */
  picture?: string | null
  levels: number
}

export interface MapPlan {
  /** The map's HomeBox location. */
  id: string
  name: string
  width: number
  height: number
  /** A picture attached to the map's location, drawn under the racks (walls, rooms, doors). */
  backdrop: { entityId: string; attachmentId: string } | null
  /** The floor plan's SVG source beside the picture, which the floor plan editor reads and writes. */
  source: { entityId: string; attachmentId: string } | null
  /** Each rack's HomeBox location and its box on the map. */
  racks: {
    locationId: string
    x: number
    y: number
    w: number
    h: number
    rotate: number
    /** The attachment id of its "Map picture". */
    picture: string | null
  }[]
}

export interface BinRef {
  id: string
  name: string
}

export interface Level {
  n: number
  /** The level's HomeBox name (A1), or null when HomeBox has no location for it yet. */
  name: string | null
  locationId: string | null
  bins: BinRef[]
}

export interface Rack {
  mapId: string
  plan: PlanRack
  locationId: string
  /** From the floor up. */
  levels: Level[]
  binCount: number
}

export type MapApi = Pick<HomeBoxClient, 'entity'>

/** The floor plan's SVG source: an attachment titled "... (SVG source)". */
function sourceOf(e: Entity): MapPlan['source'] {
  const a = (e.attachments ?? []).find(
    (x) => x.type !== 'photo' && x.title.endsWith('(SVG source)'),
  )
  return a ? { entityId: e.id, attachmentId: a.id } : null
}

/** The backdrop: the location's primary picture, else its first. */
function backdropOf(e: Entity): MapPlan['backdrop'] {
  const pictures = (e.attachments ?? []).filter((a) => a.type === 'photo')
  const a = pictures.find((p) => p.primary) ?? pictures[0]
  return a ? { entityId: e.id, attachmentId: a.id } : null
}

/** Every map HomeBox holds: its top-level locations with a size, read with their racks' boxes. */
export async function readMaps(api: MapApi, tree: TreeNode[]): Promise<MapPlan[]> {
  const roots = await Promise.all(tree.map((n) => api.entity(n.id)))
  const maps = await Promise.all(
    roots.map(async (root): Promise<MapPlan | null> => {
      const size = mapSizeOf(root.fields)
      if (!size) return null
      const node = tree.find((n) => n.id === root.id)!
      const children = await Promise.all(node.children.map((c) => api.entity(c.id)))
      const racks = children.flatMap((c) => {
        // A bin's placement has a level as well; only a rack's box has none.
        const box = c.fields.some((f) => f.name === 'map_level') ? null : rackBoxOf(c.fields)
        if (!box) return []
        const picture = (c.attachments ?? []).find((a) => a.title === RACK_PICTURE)?.id ?? null
        return [{ locationId: c.id, ...box, rotate: rackTurnOf(c.fields), picture }]
      })
      return {
        id: root.id,
        name: root.name,
        ...size,
        backdrop: backdropOf(root),
        source: sourceOf(root),
        racks,
      }
    }),
  )
  return maps.filter((m): m is MapPlan => m !== null).sort((a, b) => a.name.localeCompare(b.name))
}

export const rackLabel = (name: string) => name.replace(/^rack\s+/i, '') || name

/** A rack's levels from the floor up: by the number each name ends in, then by name. */
export function levelsOf(rack: TreeNode): TreeNode[] {
  const num = (n: TreeNode) => Number(/(\d+)\s*$/.exec(n.name)?.[1] ?? Infinity)
  return [...rack.children].sort((a, b) => num(a) - num(b) || a.name.localeCompare(b.name))
}

/** A map's racks, with the levels and bins HomeBox holds for each. */
export function racksFrom(tree: TreeNode[], map: MapPlan): Rack[] {
  const root = tree.find((n) => n.id === map.id)
  return map.racks.flatMap((box) => {
    const node = root?.children.find((n) => n.id === box.locationId)
    if (!node) return []
    const levels: Level[] = levelsOf(node).map((lvl, n) => ({
      n,
      name: lvl.name,
      locationId: lvl.id,
      bins: lvl.children.map(({ id, name }) => ({ id, name })),
    }))
    const plan: PlanRack = {
      id: rackLabel(node.name),
      name: node.name,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      rotate: box.rotate,
      picture: box.picture,
      levels: levels.length,
    }
    return [
      {
        mapId: map.id,
        plan,
        locationId: node.id,
        levels,
        binCount: levels.reduce((sum, l) => sum + l.bins.length, 0),
      },
    ]
  })
}

export function levelName(rack: PlanRack, n: number): string {
  if (n === 0) return 'Floor'
  if (n === rack.levels - 1) return 'Top shelf'
  return `Shelf ${n}`
}

/** The short name of a rack's level as HomeBox has it (A1), or made up the way the seed names levels. */
export const levelCode = (rack: Rack, n: number) => rack.levels[n]?.name ?? `${rack.plan.id}${n}`

export interface Address {
  map: string | null
  rack: string | null
  bin: string | null
}

/**
 * The page address names a map, a rack on it and a bin: `#<map id>/<rack>/<bin id>`. Links made before there were
 * several maps name no map (`#<rack>/<bin id>`); they are told apart by whether the first part is a map's id.
 */
export function parseHash(hash: string, mapIds: string[] = []): Address {
  const parts = hash
    .replace(/^#/, '')
    .split('/')
    .map((p) => decodeURIComponent(p))
  const [first, second, third] = parts
  if (first && mapIds.includes(first))
    return { map: first, rack: second || null, bin: third || null }
  return { map: null, rack: first || null, bin: second || null }
}

export function toHash(map: string | null, rack: string | null, bin: string | null): string {
  if (!map) return ''
  const parts = [map, ...(rack ? [rack, ...(bin ? [bin] : [])] : [])]
  return `#${parts.map(encodeURIComponent).join('/')}`
}

/** Finds the rack and level holding a bin. */
export function whereIs(racks: Rack[], binId: string): { rack: Rack; level: Level } | null {
  for (const rack of racks) {
    for (const level of rack.levels)
      if (level.bins.some((b) => b.id === binId)) return { rack, level }
  }
  return null
}
