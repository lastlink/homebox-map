// Writes a map's layout to HomeBox: the map's size, each rack's box, turn, picture, name and shelves. A rack or shelf that goes must
// be empty: the check runs before anything is written, and HomeBox keeps anything that still holds things.
import type { HomeBoxClient } from '../homebox/client.ts'
import { MAP_SIZE, RACK_BOX, RACK_PICTURE, withNumbers, withTurn } from '../homebox/mapFields.ts'
import { withMapLink } from '../homebox/mapLink.ts'
import { isNewPicture, type LayoutChange, type LayoutRack } from './layout.ts'
import { blobOf } from './pictures.ts'
import type { MapPlan, Rack } from './model.ts'

export type LayoutSaveApi = Pick<
  HomeBoxClient,
  | 'entity'
  | 'children'
  | 'create'
  | 'update'
  | 'remove'
  | 'entityTypes'
  | 'attach'
  | 'removeAttachment'
>

const EXTENSIONS: Record<string, string> = {
  'image/svg+xml': 'svg',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

/**
 * Puts the rack's picture on its location in place of the one there (or just takes that away). An SVG goes in as a
 * plain attachment: HomeBox can make no thumbnail of one.
 */
async function writePicture(api: LayoutSaveApi, id: string, r: LayoutRack): Promise<void> {
  const before = ((await api.entity(id)).attachments ?? []).filter((a) => a.title === RACK_PICTURE)
  if (r.picture && isNewPicture(r.picture)) {
    const file = blobOf(r.picture)
    await api.attach(id, file, `map-picture.${EXTENSIONS[file.type] ?? 'bin'}`, {
      title: RACK_PICTURE,
      type: file.type === 'image/svg+xml' ? 'attachment' : 'photo',
    })
  }
  for (const a of before) if (a.id !== r.picture) await api.removeAttachment(id, a.id)
}

export interface LayoutSaveContext {
  api: LayoutSaveApi
  map: MapPlan
  /** The map's racks as read when the edit began. */
  racks: Rack[]
  /** The map's address for a rack (the map itself with none), written into HomeBox descriptions. */
  mapLink: (rack: string | null, bin: string | null) => string
}

/** The racks and shelves a save would delete that still hold something; the save stops if there are any. */
export async function layoutPreflight(
  ctx: LayoutSaveContext,
  list: LayoutChange[],
): Promise<string[]> {
  const { api } = ctx
  const holds = async (id: string, locations = true) => {
    const [items, places] = await Promise.all([
      api.children(id),
      locations ? api.children(id, { locations: true }) : Promise.resolve([]),
    ])
    return items.length + places.length > 0
  }
  const full: string[] = []
  for (const c of list) {
    if (c.kind !== 'delete' && c.kind !== 'update') continue
    const rack = ctx.racks.find((r) => r.locationId === c.key)
    if (!rack) continue
    if (c.kind === 'delete') {
      // The rack's own locations are its shelves, deleted with it; things directly in it would be lost too.
      const shelves = await Promise.all(
        rack.levels.map((l) => (l.locationId ? holds(l.locationId) : false)),
      )
      if (shelves.some(Boolean) || (await holds(rack.locationId, false))) full.push(c.name)
    } else if (c.rack.levels < c.was.levels) {
      for (const l of rack.levels.slice(c.rack.levels))
        if (l.locationId && (await holds(l.locationId))) full.push(l.name ?? `${c.was.id}${l.n}`)
    }
  }
  return full
}

/** "Rack A" becomes "Rack B"; a rack HomeBox names without "Rack " takes the new name as it is. */
const rackName = (was: string, id: string) => (/^rack\s+/i.exec(was)?.[0] ?? '') + id
/** A shelf named after its rack (A1) follows the rack's new name (B1); any other name stays. */
function shelfName(was: string, oldId: string, id: string): string {
  const rest = was.startsWith(oldId) ? was.slice(oldId.length) : null
  return rest !== null && /^\d+$/.test(rest) ? id + rest : was
}

export async function saveLayout(ctx: LayoutSaveContext, list: LayoutChange[]): Promise<void> {
  const { api, map } = ctx
  let locationType: string | undefined
  const typeId = async () =>
    (locationType ??= (await api.entityTypes()).find((t) => t.isLocation)?.id ?? '')
  const makeLocation = async (name: string, parentId: string, link: string) =>
    (
      await api.create({
        name,
        entityTypeId: await typeId(),
        parentId,
        description: `Map: ${link}`,
      })
    ).id

  for (const c of list) {
    if (c.kind === 'map') {
      const e = await api.entity(map.id)
      await api.update(e, withNumbers(e.fields, MAP_SIZE, { width: c.width, height: c.height }))
      continue
    }
    const r = c.rack
    const box = { x: r.x, y: r.y, w: r.w, h: r.h }
    const link = ctx.mapLink(r.id, null)
    if (c.kind === 'create') {
      const id = await makeLocation(`Rack ${r.id}`, map.id, link)
      const e = await api.entity(id)
      await api.update(e, withTurn(withNumbers(e.fields, RACK_BOX, box), r.rotate))
      if (r.picture) await writePicture(api, id, r)
      for (let n = 0; n < r.levels; n++) await makeLocation(`${r.id}${n}`, id, link)
      continue
    }
    const rack = ctx.racks.find((x) => x.locationId === c.key)
    if (!rack) continue
    if (c.kind === 'delete') {
      for (const l of rack.levels) if (l.locationId) await api.remove(l.locationId)
      await api.remove(rack.locationId)
      continue
    }
    const renamed = c.what.includes('renamed')
    if (c.what.includes('picture')) await writePicture(api, rack.locationId, r)
    const e = await api.entity(rack.locationId)
    let fields = e.fields
    if (c.what.includes('moved') || c.what.includes('resized'))
      fields = withNumbers(fields, RACK_BOX, box)
    if (c.what.includes('turned')) fields = withTurn(fields, r.rotate)
    await api.update(
      e,
      fields,
      renamed
        ? { name: rackName(e.name, r.id), description: withMapLink(e.description, link) }
        : {},
    )
    for (const l of rack.levels) {
      if (!l.locationId) continue
      if (l.n >= r.levels) {
        await api.remove(l.locationId)
      } else if (renamed) {
        const le = await api.entity(l.locationId)
        await api.update(le, le.fields, {
          name: shelfName(le.name, c.was.id, r.id),
          description: withMapLink(le.description, link),
        })
      }
    }
    for (let n = rack.levels.length; n < r.levels; n++)
      await makeLocation(`${r.id}${n}`, rack.locationId, link)
  }
}
