// A map as the seed writes it into HomeBox, read from a floor plan file (dev/floorspace.yml, or a space's own): its
// name, size, racks, rooms, doors, open edges and benches. A room may name an area instead of a label; its name then
// comes from an areas.yml beside the file, and a room with neither is drawn with a small label (a restroom).
import fs from 'node:fs'
import path from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { parse } from 'yaml'
import type { Rack, SeedMap } from '../../src/homebox/seed.ts'
import { planSvg, type Door } from '../../src/map/backdrop.ts'

interface FloorPlanFile {
  name?: string
  width: number
  height: number
  rooms?: {
    id: string
    area?: string
    path: string
    lx: number
    ly: number
    label?: string
    small?: boolean
  }[]
  doors?: Door[]
  open?: Door[]
  benches?: Door[]
  racks?: Rack[]
}

/** The plan drawn at twice its size, so it stays sharp when the map is zoomed or shown on a fine screen. */
function pngOf(svg: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(new Resvg(svg, { fitTo: { mode: 'zoom', value: 2 } }).render().asPng())
}

/** The plan's racks and map; `name` overrides the name the file gives. */
export function floorPlanMap(
  floorplanPath: string,
  name?: string,
): { racks: Rack[]; map: SeedMap } {
  const plan = parse(fs.readFileSync(floorplanPath, 'utf8')) as FloorPlanFile
  const areasPath = path.join(path.dirname(floorplanPath), 'areas.yml')
  const hasAreas = fs.existsSync(areasPath)
  const areas = hasAreas
    ? (parse(fs.readFileSync(areasPath, 'utf8')) as Record<string, { name?: string }>)
    : {}
  const rooms = (plan.rooms ?? []).map((r) => {
    const label = r.label ?? (r.area ? areas[r.area]?.name : undefined)
    return {
      id: r.id,
      path: r.path,
      lx: r.lx,
      ly: r.ly,
      ...(label ? { label } : {}),
      small: r.small ?? (hasAreas && !r.area),
    }
  })
  const svg = planSvg({
    width: plan.width,
    height: plan.height,
    rooms,
    doors: plan.doors ?? [],
    open: plan.open ?? [],
    benches: plan.benches ?? [],
  })
  return {
    racks: plan.racks ?? [],
    map: {
      name: name || plan.name || 'Floorspace',
      width: plan.width,
      height: plan.height,
      backdrop: { title: 'Floor plan', svg, png: pngOf(svg) },
    },
  }
}
