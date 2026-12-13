// A map's racks while someone lays them out: where each sits on the map, its size, how far it is turned, the picture it
// is drawn as, its name and how many shelves it has, and the map's own size. Like the bin editor's draft, every change makes a new layout, so undo is a step back,
// and nothing reaches HomeBox until the editor saves; `layoutChanges` lists what a save has to write.
import { turnOf } from '../homebox/mapFields.ts'
import type { MapPlan, Rack } from './model.ts'

export interface LayoutRack {
  /** The rack's HomeBox location id, or `new:<n>` for a rack the editor added. */
  key: string
  /** Its short name on the map (A, G-J); HomeBox calls it "Rack A". */
  id: string
  x: number
  y: number
  w: number
  h: number
  /** Degrees clockwise about its middle. */
  rotate: number
  /** Its picture: the id of the one attached in HomeBox, a data: URL for one picked in this edit, or none. */
  picture: string | null
  levels: number
  removed?: boolean
}
export const isNewPicture = (p: string | null) => !!p?.startsWith('data:')

export interface Layout {
  width: number
  height: number
  racks: Record<string, LayoutRack>
}

export const isNewRack = (key: string) => key.startsWith('new:')

/** Shelves a rack can have: a floor at least, and more than anyone stacks. */
export const MIN_LEVELS = 1
export const MAX_LEVELS = 12
/** The smallest rack and map, in map units: small enough for a thin shelf seen from above, big enough to grab. */
export const MIN_SIDE = 10
export const MIN_MAP = 100
export const MAX_MAP = 10000

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(Math.round(n), lo), hi)

export function layoutFrom(map: MapPlan, racks: Rack[]): Layout {
  return {
    width: map.width,
    height: map.height,
    racks: Object.fromEntries(
      racks.map((r) => {
        const { id, x, y, w, h, levels, rotate = 0, picture = null } = r.plan
        return [
          r.locationId,
          { key: r.locationId, id, x, y, w, h, rotate, picture, levels: Math.max(levels, 1) },
        ]
      }),
    ),
  }
}

function change(layout: Layout, key: string, next: Partial<LayoutRack>): Layout {
  const r = layout.racks[key]
  if (!r) return layout
  const merged = { ...r, ...next }
  if ((Object.keys(next) as (keyof LayoutRack)[]).every((k) => merged[k] === r[k])) return layout
  return { ...layout, racks: { ...layout.racks, [key]: merged } }
}

/** Moves a rack, kept whole inside the map. */
export function moveRack(layout: Layout, key: string, x: number, y: number): Layout {
  const r = layout.racks[key]
  if (!r) return layout
  return change(layout, key, {
    x: clamp(x, 0, Math.max(layout.width - r.w, 0)),
    y: clamp(y, 0, Math.max(layout.height - r.h, 0)),
  })
}

/**
 * Resizes a rack from its top-left corner, kept inside the map. A turned rack keeps its turned top-left corner where
 * it is, so its middle (what it turns about) moves with the far corner being dragged.
 */
export function resizeRack(layout: Layout, key: string, w: number, h: number): Layout {
  const r = layout.racks[key]
  if (!r) return layout
  const nw = clamp(w, MIN_SIDE, Math.max(layout.width - r.x, MIN_SIDE))
  const nh = clamp(h, MIN_SIDE, Math.max(layout.height - r.y, MIN_SIDE))
  if (!r.rotate) return change(layout, key, { w: nw, h: nh })
  const a = (r.rotate * Math.PI) / 180
  const gx = (nw - r.w) / 2
  const gy = (nh - r.h) / 2
  const cx = r.x + r.w / 2 + gx * Math.cos(a) - gy * Math.sin(a)
  const cy = r.y + r.h / 2 + gx * Math.sin(a) + gy * Math.cos(a)
  return change(layout, key, {
    w: nw,
    h: nh,
    x: clamp(cx - nw / 2, 0, Math.max(layout.width - nw, 0)),
    y: clamp(cy - nh / 2, 0, Math.max(layout.height - nh, 0)),
  })
}

/** Turns a rack about its middle, to a whole number of degrees from -179 to 180. */
export function turnRack(layout: Layout, key: string, rotate: number): Layout {
  return change(layout, key, { rotate: turnOf(rotate) })
}

/**
 * Draws a rack as a picture (a data: URL), or as a plain box again (null). A new picture keeps the rack's width and
 * takes the picture's proportions, so it is not stretched.
 */
export function setRackPicture(
  layout: Layout,
  key: string,
  picture: string | null,
  aspect?: number,
): Layout {
  const r = layout.racks[key]
  if (!r) return layout
  const h =
    picture && aspect && aspect > 0
      ? clamp(r.w / aspect, MIN_SIDE, Math.max(layout.height - r.y, MIN_SIDE))
      : r.h
  return change(layout, key, { picture, h })
}

export function renameRack(layout: Layout, key: string, id: string): Layout {
  return change(layout, key, { id: id.trim() })
}

export function setLevels(layout: Layout, key: string, levels: number): Layout {
  return change(layout, key, { levels: clamp(levels, MIN_LEVELS, MAX_LEVELS) })
}

/** The map's size; never smaller than the racks on it reach. */
export function resizeMap(layout: Layout, width: number, height: number): Layout {
  const racks = Object.values(layout.racks).filter((r) => !r.removed)
  const w = clamp(width, Math.max(MIN_MAP, ...racks.map((r) => r.x + r.w)), MAX_MAP)
  const h = clamp(height, Math.max(MIN_MAP, ...racks.map((r) => r.y + r.h)), MAX_MAP)
  return w === layout.width && h === layout.height ? layout : { ...layout, width: w, height: h }
}

/** The first of A, B, ... Z, then R1, R2 ... that no rack on the map is called. */
export function freeName(layout: Layout): string {
  const used = new Set(Object.values(layout.racks).map((r) => r.id.toLowerCase()))
  for (let c = 65; c <= 90; c++) {
    const name = String.fromCharCode(c)
    if (!used.has(name.toLowerCase())) return name
  }
  let n = 1
  while (used.has(`r${n}`)) n++
  return `R${n}`
}

let added = 0
/** A new rack in the middle of the map, three shelves high. */
export function addRack(layout: Layout): { layout: Layout; key: string } {
  const key = `new:${++added}`
  const w = Math.min(120, layout.width)
  const h = Math.min(40, layout.height)
  const rack: LayoutRack = {
    key,
    id: freeName(layout),
    x: Math.round((layout.width - w) / 2),
    y: Math.round((layout.height - h) / 2),
    w,
    h,
    rotate: 0,
    picture: null,
    levels: 3,
  }
  return { layout: { ...layout, racks: { ...layout.racks, [key]: rack } }, key }
}

/** A rack added in this edit just goes; one HomeBox has is marked, and saving deletes it if it is empty. */
export function removeRack(layout: Layout, key: string): Layout {
  if (!layout.racks[key]) return layout
  if (isNewRack(key)) {
    const { [key]: _gone, ...rest } = layout.racks
    return { ...layout, racks: rest }
  }
  return change(layout, key, { removed: true })
}

/** What stops a save: a rack with no name, or two with the same one (a map's address names its rack). */
export function layoutProblems(layout: Layout): string[] {
  const out: string[] = []
  const seen = new Map<string, number>()
  for (const r of Object.values(layout.racks)) {
    if (r.removed) continue
    if (!r.id) out.push('A rack has no name.')
    else seen.set(r.id.toLowerCase(), (seen.get(r.id.toLowerCase()) ?? 0) + 1)
  }
  for (const r of Object.values(layout.racks)) {
    if (!r.removed && r.id && seen.get(r.id.toLowerCase())! > 1) {
      out.push(`Two racks are called ${r.id}.`)
      seen.set(r.id.toLowerCase(), 0)
    }
  }
  return out
}

export type LayoutWhat = 'moved' | 'resized' | 'turned' | 'picture' | 'renamed' | 'levels'

export type LayoutChange =
  | { kind: 'map'; key: 'map'; name: string; width: number; height: number }
  | { kind: 'create'; key: string; name: string; rack: LayoutRack }
  | { kind: 'delete'; key: string; name: string; rack: LayoutRack }
  | {
      kind: 'update'
      key: string
      name: string
      rack: LayoutRack
      was: LayoutRack
      what: LayoutWhat[]
    }

/** What a save writes: the map's size if it changed, then each added, changed or deleted rack. */
export function layoutChanges(start: Layout, now: Layout, mapName = 'The map'): LayoutChange[] {
  const out: LayoutChange[] = []
  if (start.width !== now.width || start.height !== now.height)
    out.push({ kind: 'map', key: 'map', name: mapName, width: now.width, height: now.height })
  for (const r of Object.values(now.racks)) {
    const was = start.racks[r.key]
    if (!was) {
      out.push({ kind: 'create', key: r.key, name: r.id, rack: r })
      continue
    }
    if (r.removed) {
      out.push({ kind: 'delete', key: r.key, name: was.id, rack: was })
      continue
    }
    const what: LayoutWhat[] = []
    if (r.x !== was.x || r.y !== was.y) what.push('moved')
    if (r.w !== was.w || r.h !== was.h) what.push('resized')
    if (r.rotate !== was.rotate) what.push('turned')
    if (r.picture !== was.picture) what.push('picture')
    if (r.id !== was.id) what.push('renamed')
    if (r.levels !== was.levels) what.push('levels')
    if (what.length) out.push({ kind: 'update', key: r.key, name: r.id, rack: r, was, what })
  }
  return out
}
