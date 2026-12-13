// Writes an edit to HomeBox. Everything is checked before anything is written: a bin someone changed in HomeBox since
// the edit began is a conflict the editor is asked about, and a bin to delete that still holds things is refused.
import type { Entity, HomeBoxClient } from '../homebox/client.ts'
import { linkEntity, withMapLink, withoutMapLink } from '../homebox/mapLink.ts'
import { withPlacement, withoutPlacement } from '../homebox/placement.ts'
import type { Change } from './draft.ts'
import { levelCode, type Rack } from './model.ts'

export type SaveApi = Pick<
  HomeBoxClient,
  'entity' | 'children' | 'create' | 'update' | 'remove' | 'entityTypes'
>

export interface SaveContext {
  api: SaveApi
  rack: Rack
  /** Each existing bin as it was read when the edit began. */
  snapshots: Map<string, Entity>
  /** The map's address for a rack or a bin on it (the map itself with neither), written into HomeBox descriptions. */
  mapLink: (rackId: string | null, binId: string | null) => string
}

export interface Preflight {
  /** Bins changed in HomeBox since the edit began. */
  conflicts: string[]
  /** Bins to delete that still hold things. */
  notEmpty: string[]
}

export async function preflight(ctx: SaveContext, list: Change[]): Promise<Preflight> {
  const out: Preflight = { conflicts: [], notEmpty: [] }
  for (const c of list) {
    if (c.kind === 'create') continue
    const was = ctx.snapshots.get(c.id)
    const now = await ctx.api.entity(c.id)
    if (was && now.updatedAt !== was.updatedAt) out.conflicts.push(c.name)
    if (c.kind === 'delete') {
      const [items, places] = await Promise.all([
        ctx.api.children(c.id),
        ctx.api.children(c.id, { locations: true }),
      ])
      if (items.length || places.length) out.notEmpty.push(c.name)
    }
  }
  return out
}

/** Writes the changes; returns the HomeBox id each added bin got. */
export async function save(ctx: SaveContext, list: Change[]): Promise<Record<string, string>> {
  const { api, rack } = ctx
  const created: Record<string, string> = {}
  let locationType: string | undefined
  const typeId = async () =>
    (locationType ??= (await api.entityTypes()).find((t) => t.isLocation)?.id ?? '')
  const levelIds = new Map(rack.levels.map((l) => [l.n, l.locationId]))

  // A level HomeBox has no location for yet gets one, named as the map orders them (A3 after A2).
  async function levelLocation(n: number): Promise<string> {
    const known = levelIds.get(n)
    if (known) return known
    const id = (
      await api.create({
        name: levelCode(rack, n),
        entityTypeId: await typeId(),
        parentId: rack.locationId,
      })
    ).id
    levelIds.set(n, id)
    return id
  }

  for (const c of list) {
    if (c.kind === 'delete') {
      await api.remove(c.id)
      continue
    }
    const b = c.bin
    let id = c.id
    if (c.kind === 'create') {
      id = (
        await api.create({
          name: b.name,
          entityTypeId: await typeId(),
          parentId: await levelLocation(b.level),
        })
      ).id
      created[c.id] = id
    }
    const e = await api.entity(id)
    const moved = c.kind === 'create' || c.what.includes('level') || c.what.includes('moved in')
    const link = ctx.mapLink(rack.plan.id, id)
    await api.update(
      e,
      b.placement ? withPlacement(e.fields, b.placement) : withoutPlacement(e.fields),
      {
        name: b.name,
        description: b.placement ? withMapLink(e.description, link) : withoutMapLink(e.description),
        ...(moved ? { parentId: await levelLocation(b.level) } : {}),
      },
    )
  }
  // The map, the rack and its shelves link to the map from their own HomeBox pages too. Most saves find them done.
  const rackLink = ctx.mapLink(rack.plan.id, null)
  const places: [string, string][] = [
    [rack.mapId, ctx.mapLink(null, null)],
    [rack.locationId, rackLink],
    ...[...levelIds.values()].flatMap((id): [string, string][] => (id ? [[id, rackLink]] : [])),
  ]
  for (const [id, link] of places) await linkEntity(api, await api.entity(id), link)
  return created
}
