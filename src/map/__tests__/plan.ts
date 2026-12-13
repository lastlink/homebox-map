// A sample floor plan as test data, and the maps and racks the app reads back
// from a HomeBox the seed filled.
import type { HomeBoxClient } from '../../homebox/client.ts'
import type { Rack as SeedRack } from '../../homebox/seed.ts'
import { racksFrom, readMaps, type MapPlan, type Rack } from '../model.ts'
import floorplan from './floorplan.json'

export const PLAN = floorplan as { width: number; height: number; racks: SeedRack[] }

/** Every map and all their racks, read as the app reads them. */
export async function readBack(
  api: Pick<HomeBoxClient, 'tree' | 'entity'>,
): Promise<{ maps: MapPlan[]; racks: Rack[] }> {
  const tree = await api.tree()
  const maps = await readMaps(api, tree)
  return { maps, racks: maps.flatMap((m) => racksFrom(tree, m)) }
}
