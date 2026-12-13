// A floor plan file (rooms as outlines, doors, open edges, benches), as the seed reads it, turned into the drawing the
// app edits, as a space's own floor plan draws it: walls, room names, door gaps, dashed open edges and benches.
import { drawingSvg, emptyDrawing, type Drawing, type Shape } from './drawing.ts'

export interface Room {
  id: string
  path: string
  lx: number
  ly: number
  /** Shown in the room; a room without one is drawn unnamed. */
  label?: string
  /** A smaller label, for rooms nobody stores things in (a restroom). */
  small?: boolean
}

export interface Door {
  x: number
  y: number
  w: number
  h: number
}

export interface Plan {
  width: number
  height: number
  rooms: Room[]
  doors: Door[]
  /** Edges between two rooms with no wall: a gap, with a dashed line along its middle. */
  open?: Door[]
  benches?: Door[]
}

/** A room's outline as straight walls, or null when its path uses anything but absolute M, H, V, L and Z. */
export function outlineWalls(path: string): [number, number, number, number][] | null {
  const tokens = path.match(/[A-Za-z]|-?\d*\.?\d+/g) ?? []
  const out: [number, number, number, number][] = []
  let x = 0
  let y = 0
  let sx = 0
  let sy = 0
  let i = 0
  const next = () => Number(tokens[i++])
  while (i < tokens.length) {
    const c = tokens[i++]!
    if (c === 'M') [x, y] = [(sx = next()), (sy = next())]
    else if (c === 'L') {
      const [nx, ny] = [next(), next()]
      out.push([x, y, nx, ny])
      ;[x, y] = [nx, ny]
    } else if (c === 'H') {
      const nx = next()
      out.push([x, y, nx, y])
      x = nx
    } else if (c === 'V') {
      const ny = next()
      out.push([x, y, x, ny])
      y = ny
    } else if (c === 'Z' || c === 'z') {
      if (x !== sx || y !== sy) out.push([x, y, sx, sy])
      ;[x, y] = [sx, sy]
    } else return null
  }
  return out
}

/**
 * The plan as shapes the app can edit: each room's outline as walls (a wall two rooms share drawn once), its name as
 * a label, door gaps over the walls, an open edge as a gap with a dashed line along it, and benches.
 */
export function planDrawing(plan: Plan): Drawing {
  let d = emptyDrawing(plan.width, plan.height)
  const shapes: Shape[] = []
  const id = () => `s${d.next++}`
  const seen = new Set<string>()
  const labels: Shape[] = []
  for (const r of plan.rooms) {
    const walls = outlineWalls(r.path)
    if (!walls)
      shapes.push({
        kind: 'other',
        id: id(),
        markup: `<path d="${r.path.replace(/"/g, '')}" fill="none" stroke="#14202a" stroke-width="4"/>`,
      })
    for (const [x1, y1, x2, y2] of walls ?? []) {
      const key = [`${x1},${y1}`, `${x2},${y2}`].sort().join(' ')
      if (seen.has(key) || (x1 === x2 && y1 === y2)) continue
      seen.add(key)
      shapes.push({ kind: 'wall', id: id(), x1, y1, x2, y2, dashed: false })
    }
    if (r.label)
      labels.push({
        kind: 'label',
        id: '',
        x: r.lx,
        y: r.ly,
        text: r.label,
        small: !!r.small,
        rotate: 0,
      })
  }
  const gap = (g: Door, style: 'door' | 'bench'): Shape => ({
    kind: 'box',
    id: id(),
    ...g,
    rotate: 0,
    style,
  })
  for (const g of plan.doors) shapes.push(gap(g, 'door'))
  for (const o of plan.open ?? []) {
    shapes.push(gap(o, 'door'))
    const across =
      o.w >= o.h
        ? { x1: o.x, y1: o.y + o.h / 2, x2: o.x + o.w, y2: o.y + o.h / 2 }
        : { x1: o.x + o.w / 2, y1: o.y, x2: o.x + o.w / 2, y2: o.y + o.h }
    shapes.push({ kind: 'wall', id: id(), ...across, dashed: true })
  }
  for (const b of plan.benches ?? []) shapes.push(gap(b, 'bench'))
  for (const l of labels) shapes.push({ ...l, id: id() })
  d = { ...d, shapes }
  return d
}

/** The plan as a standalone SVG document, in the form the app's floor plan editor reads back. */
export function planSvg(plan: Plan): string {
  return drawingSvg(planDrawing(plan))
}
