// A rack's bins while someone edits them. Bins sit on a shelf in order (their `map_x` is the order), each as wide as
// its `map_w`, as many as the editor likes: the shelf scrolls sideways. Every change makes a new draft and the old
// ones are kept, so undo is a step back; nothing reaches HomeBox until the editor saves, and `changes` lists what a
// save has to write.
import type { Placement } from '../homebox/placement.ts'
import type { PlanRack } from './model.ts'

export interface DraftBin {
  /** A HomeBox id, or `new:<n>` for a bin the editor added. */
  id: string
  name: string
  level: number
  placement: Placement | null
  /** A HomeBox location from elsewhere that the editor moved onto this rack. */
  movedIn?: boolean
  removed?: boolean
}

export type Draft = Record<string, DraftBin>

export const isNew = (id: string) => id.startsWith('new:')

export function draftFrom(bins: DraftBin[]): Draft {
  return Object.fromEntries(bins.map((b) => [b.id, { ...b }]))
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(Math.round(n), lo), hi)

/** A bin's width, in the units the front view draws at 2 px each. */
export const MIN_W = 20
export const MAX_W = 2000
export const DEFAULT_W = 60

/** A shelf's bins on the map, in order along it. */
export function shelfOf(draft: Draft, level: number, except?: string): DraftBin[] {
  return Object.values(draft)
    .filter((b) => !b.removed && b.placement && b.level === level && b.id !== except)
    .sort((a, b) => a.placement!.x - b.placement!.x || a.name.localeCompare(b.name))
}

/** A bin's place: `x` is its position in the shelf's order; the rest is kept as HomeBox had it. */
const slot = (level: number, x: number, was: Placement | null): Placement => ({
  level,
  x,
  y: was?.y ?? 0,
  w: was?.w ?? DEFAULT_W,
  h: was?.h ?? 1,
})

export function update(draft: Draft, id: string, change: Partial<DraftBin>): Draft {
  const b = draft[id]
  if (!b) return draft
  return { ...draft, [id]: { ...b, ...change } }
}

/**
 * Puts a bin at `index` in a shelf's order (at the end when past it); the shelf's bins are numbered again, so their
 * order is their `x`. The shelf it left keeps its order with a gap, which needs no writes.
 */
export function move(
  rack: PlanRack,
  draft: Draft,
  id: string,
  level: number,
  index: number,
): Draft {
  const b = draft[id]
  if (!b) return draft
  const lvl = clamp(level, 0, Math.max(rack.levels - 1, 0))
  const row = shelfOf(draft, lvl, id)
  const at = clamp(index, 0, row.length)
  if (b.placement && b.level === lvl && shelfOf(draft, lvl).indexOf(b) === at) return draft
  row.splice(at, 0, b)
  const next = { ...draft }
  row.forEach((x, i) => {
    if (x.placement?.x !== i || x.level !== lvl)
      next[x.id] = { ...x, level: lvl, placement: slot(lvl, i, x.placement) }
  })
  return next
}

/** The place after the last bin on a shelf. */
function end(draft: Draft, level: number, except?: string): Placement {
  const row = shelfOf(draft, level, except)
  const last = row[row.length - 1]
  return slot(level, last ? last.placement!.x + 1 : 0, null)
}

let added = 0
/** A new bin at the end of a shelf: a shelf takes any number, and scrolls sideways when they do not fit. */
export function addBin(
  rack: PlanRack,
  draft: Draft,
  level: number,
  name: string,
): { draft: Draft; id: string } {
  const lvl = clamp(level, 0, Math.max(rack.levels - 1, 0))
  const id = `new:${++added}`
  return { draft: { ...draft, [id]: { id, name, level: lvl, placement: end(draft, lvl) } }, id }
}

/** Sets a placed bin's width. */
export function resize(draft: Draft, id: string, w: number): Draft {
  const b = draft[id]
  if (!b?.placement) return draft
  const width = clamp(w, MIN_W, MAX_W)
  return width === b.placement.w
    ? draft
    : update(draft, id, { placement: { ...b.placement, w: width } })
}

/** Puts a bin that has no place (or one moved in from elsewhere in HomeBox) at the end of a shelf. */
export function place(rack: PlanRack, draft: Draft, id: string, level: number): Draft {
  const lvl = clamp(level, 0, Math.max(rack.levels - 1, 0))
  return update(draft, id, { placement: end(draft, lvl, id), level: lvl })
}

/** Takes a bin off the map; a bin added in this edit just goes. */
export function remove(draft: Draft, id: string): Draft {
  if (isNew(id)) {
    const rest = { ...draft }
    delete rest[id]
    return rest
  }
  return update(draft, id, { removed: true })
}

export interface Change {
  id: string
  name: string
  kind: 'create' | 'update' | 'delete'
  /** For an update: what changed. */
  what: ('name' | 'placement' | 'width' | 'level' | 'moved in' | 'unplaced')[]
  bin: DraftBin
}

/** What a save writes: bins added, changed or deleted since the edit began. */
export function changes(before: Draft, after: Draft): Change[] {
  const out: Change[] = []
  for (const b of Object.values(after)) {
    const was = before[b.id]
    if (isNew(b.id)) {
      out.push({ id: b.id, name: b.name, kind: 'create', what: [], bin: b })
      continue
    }
    if (b.removed) {
      if (!was?.removed)
        out.push({ id: b.id, name: was?.name ?? b.name, kind: 'delete', what: [], bin: b })
      continue
    }
    const what: Change['what'] = []
    if (b.movedIn && !was) what.push('moved in')
    if (was && b.name !== was.name) what.push('name')
    if (was && b.level !== was.level) what.push('level')
    const from = was?.placement ?? null
    const to = b.placement
    if (!from !== !to) what.push(to ? 'placement' : 'unplaced')
    else if (from && to) {
      if (from.x !== to.x || from.level !== to.level) what.push('placement')
      if (from.w !== to.w) what.push('width')
    }
    if (what.length) out.push({ id: b.id, name: b.name, kind: 'update', what, bin: b })
  }
  return out
}

/** The history of an edit: the draft at the start, then one draft per change, for undo. */
/** The steps of an edit, for undo: a rack's bins here, a map's racks in layout.ts. */
export class EditHistory<T = Draft> {
  private readonly steps: T[]
  constructor(start: T) {
    this.steps = [start]
  }
  get start(): T {
    return this.steps[0]!
  }
  get current(): T {
    return this.steps[this.steps.length - 1]!
  }
  get canUndo(): boolean {
    return this.steps.length > 1
  }
  push(next: T): void {
    if (next !== this.current) this.steps.push(next)
  }
  /** Replaces the latest step, for a drag that reports many positions but is one change. */
  replace(next: T): void {
    if (this.steps.length > 1) this.steps[this.steps.length - 1] = next
    else this.push(next)
  }
  undo(): T {
    if (this.canUndo) this.steps.pop()
    return this.current
  }
}
