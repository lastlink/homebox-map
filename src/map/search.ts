// Finding a thing: HomeBox's search, then for each hit the bin on the map that holds it. A hit can sit in a box inside
// a bin, or in another item, so its parents are followed up to the first bin on the map.
import type { FoundEntity, HomeBoxClient, TreeNode } from '../homebox/client.ts'
import { levelName, whereIs, type Rack } from './model.ts'

export interface Hit {
  id: string
  name: string
  /** The bin holding it (or the bin itself), or null when it is not in a bin on the map. */
  bin: { mapId: string; rackId: string; binId: string; binName: string; level: number } | null
  /** Where it is, in words. */
  where: string
}

export type SearchApi = Pick<HomeBoxClient, 'search' | 'entity'>

/** Each location's parent, from the tree, so climbing through locations needs no requests. */
export function parentsOf(tree: TreeNode[]): Map<string, { id: string; name: string } | null> {
  const out = new Map<string, { id: string; name: string } | null>()
  const walk = (nodes: TreeNode[], parent: { id: string; name: string } | null) => {
    for (const n of nodes) {
      out.set(n.id, parent)
      walk(n.children, { id: n.id, name: n.name })
    }
  }
  walk(tree, null)
  return out
}

/** How many items-in-items to climb through by reading each from HomeBox. */
const ITEM_HOPS = 3

export async function search(
  api: SearchApi,
  racks: Rack[],
  tree: TreeNode[],
  text: string,
  /** The maps, so a place names its map when there is more than one, and maps are not found as places. */
  maps: { id: string; name: string }[] = [],
): Promise<Hit[]> {
  const q = text.trim()
  if (q.length < 2) return []
  const [items, places] = await Promise.all([api.search(q), api.search(q, { locations: true })])
  const parents = parentsOf(tree)

  async function resolve(hit: FoundEntity, isLocation: boolean): Promise<Hit> {
    let at: { id: string; name: string } | null | undefined = isLocation
      ? { id: hit.id, name: hit.name }
      : hit.parent
    let hops = 0
    const path: string[] = []
    while (at) {
      const found = whereIs(racks, at.id)
      if (found) {
        const binName = found.level.bins.find((b) => b.id === at!.id)!.name
        const r = found.rack.plan
        const mapName = maps.length > 1 ? maps.find((m) => m.id === found.rack.mapId)?.name : null
        return {
          id: hit.id,
          name: hit.name,
          bin: {
            mapId: found.rack.mapId,
            rackId: r.id,
            binId: at.id,
            binName,
            level: found.level.n,
          },
          where: `${mapName ? `${mapName}: ` : ''}${r.name}, ${levelName(r, found.level.n).toLowerCase()}, ${binName}${path.length ? ` (in ${path.join(', in ')})` : ''}`,
        }
      }
      path.push(at.name)
      if (parents.has(at.id)) at = parents.get(at.id)
      else if (hops++ < ITEM_HOPS) at = (await api.entity(at.id)).parent
      else break
    }
    const place = hit.parent?.name
    return {
      id: hit.id,
      name: hit.name,
      bin: null,
      where: place ? `In ${place}, not on the map` : 'Not on the map',
    }
  }

  // The maps, racks and shelves themselves are the map, not things on it.
  const frame = new Set([
    ...maps.map((m) => m.id),
    ...racks.flatMap((r) => [r.locationId, ...r.levels.map((l) => l.locationId)]),
  ])
  const bins = places.filter((p) => !frame.has(p.id))
  // Bins first (a search for a bin's name means the bin), then the things in them.
  const hits = await Promise.all([
    ...bins.map((p) => resolve(p, true)),
    ...items.map((i) => resolve(i, false)),
  ])
  return hits.sort((a, b) => Number(!!b.bin) - Number(!!a.bin))
}
