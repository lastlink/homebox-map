// Fills a HomeBox with a map: the map's location with its size and floor plan picture, its racks with their
// boxes on the map, their shelf levels, and a few sample bins and items, so the map has something to draw. It only
// adds: an entity with the same name under the same parent is reused, fields already set are kept, so a second run
// changes nothing, and nothing it did not make is changed or removed. Given the map's address, it also writes a
// "Map: <link>" line into the description of the map, each rack and shelf, and every bin on a shelf. Numbers it finds
// set but not shown as text (written before the text was) are written again, unchanged, so HomeBox's pages show them.
import type { EntityField, Placement } from './placement.ts'
import { PLACEMENT_FIELDS, numbersShown, placementOf, withPlacement } from './placement.ts'
import type { Entity, HomeBoxClient } from './client.ts'
import { MAP_SIZE, RACK_BOX, numbersOf, withNumbers } from './mapFields.ts'
import { linkEntity, withMapLink } from './mapLink.ts'
import { toHash } from '../map/model.ts'
import { sourceTitle } from '../map/drawing.ts'

/** A rack as the floor plan lists it, in floor-plan units. */
export interface Rack {
  id: string
  x: number
  y: number
  w: number
  h: number
  levels: number
}

/**
 * The map itself: its name, size and an optional backdrop. The backdrop is attached twice: as a PNG, the primary
 * picture HomeBox shows and the map draws (HomeBox does not take an SVG for a picture), and as its SVG, a plain
 * attachment to download and edit.
 */
export interface SeedMap {
  name: string
  width: number
  height: number
  backdrop?: { title: string; png: Uint8Array<ArrayBuffer>; svg: string }
}

export { sourceTitle } from '../map/drawing.ts'

export interface SeedStep {
  action: 'create' | 'place' | 'show' | 'attach' | 'link' | 'keep'
  /** The entity's path from the root, e.g. "Floorspace / Rack A / A1". */
  path: string
}

export type SeedApi = Pick<
  HomeBoxClient,
  | 'entityTypes'
  | 'tree'
  | 'children'
  | 'entity'
  | 'create'
  | 'setFields'
  | 'attach'
  | 'removeAttachment'
  | 'update'
>

export const ROOT_NAME = 'Floorspace'
export const SEED_NOTE = "Added by the map's seed script."

interface SampleBin {
  name: string
  placement: Placement
  items: string[]
}

/** Three bins in a row on the rack's middle level, and two items in the first. */
export function sampleBins(rack: Rack): SampleBin[] {
  return [0, 1, 2].map((i) => ({
    name: `Bin ${rack.id}1-${i + 1}`,
    // x is a bin's place in its shelf's order and w its width; y and h are not used (h must be at least 1).
    placement: { level: 1, x: i, y: 0, w: 60, h: 1 },
    items: i === 0 ? ['Zip ties', 'Hot glue sticks'] : [],
  }))
}

/** A dry run makes no calls that write; entities it would create get a made-up id so their children can be listed. */
const DRY = 'dry-run:'

/** A map just big enough for its racks, when none is given. */
export function mapAround(racks: Rack[], name = ROOT_NAME): SeedMap {
  return {
    name,
    width: Math.max(100, ...racks.map((r) => r.x + r.w + 20)),
    height: Math.max(100, ...racks.map((r) => r.y + r.h + 20)),
  }
}

export async function seed(
  api: SeedApi,
  racks: Rack[],
  /** mapUrl: the map app's address (e.g. http://localhost:7790/), for the links in descriptions; none without it. */
  opts: { dryRun?: boolean; map?: SeedMap; mapUrl?: string } = {},
): Promise<SeedStep[]> {
  const map = opts.map ?? mapAround(racks)
  const steps: SeedStep[] = []
  const types = await api.entityTypes()
  const locationType = types.find((t) => t.isLocation)
  const itemType = types.find((t) => !t.isLocation)
  if (!locationType || !itemType) throw new Error('HomeBox has no location or item entity type')

  async function ensure(
    parentId: string | undefined,
    name: string,
    path: string,
    kind: 'location' | 'item',
  ): Promise<string> {
    const siblings =
      parentId === undefined
        ? (await api.tree()).map((n) => ({ id: n.id, name: n.name }))
        : parentId.startsWith(DRY)
          ? []
          : await api.children(parentId, { locations: kind === 'location' })
    const found = siblings.find((s) => s.name === name)
    if (found) {
      steps.push({ action: 'keep', path })
      return found.id
    }
    steps.push({ action: 'create', path })
    if (opts.dryRun) return `${DRY}${path}`
    const made = await api.create({
      name,
      entityTypeId: (kind === 'location' ? locationType : itemType)!.id,
      ...(parentId ? { parentId } : {}),
      description: SEED_NOTE,
      ...(kind === 'item' ? { quantity: 1 } : {}),
    })
    return made.id
  }

  async function place(id: string, p: Placement, path: string): Promise<void> {
    if (id.startsWith(DRY)) {
      steps.push({ action: 'place', path })
      return
    }
    // A bin already on the map keeps its place: someone may have moved it since.
    const e = await api.entity(id)
    const was = placementOf(e.fields)
    if (was) return show(e, PLACEMENT_FIELDS, withPlacement(e.fields, was), path)
    steps.push({ action: 'place', path })
    if (!opts.dryRun) await api.setFields(e, withPlacement(e.fields, p))
  }

  /** Writes the entity's number fields again, unchanged, when HomeBox would show some of them blank. */
  const shown = new Set<string>()
  async function show(
    e: Entity,
    names: string[],
    fields: EntityField[],
    path: string,
  ): Promise<void> {
    if (shown.has(e.id) || numbersShown(e.fields, names)) return
    shown.add(e.id)
    steps.push({ action: 'show', path })
    if (!opts.dryRun) await api.setFields(e, fields)
  }

  /** Writes number fields the entity lacks; ones already set stay, as someone may have changed them since. */
  async function setNumbers<K extends string>(
    id: string,
    names: Record<K, string>,
    values: Record<K, number>,
    path: string,
  ): Promise<void> {
    if (id.startsWith(DRY)) {
      steps.push({ action: 'place', path })
      return
    }
    const e = await api.entity(id)
    const was = numbersOf(e.fields, names)
    if (was) return show(e, Object.values(names), withNumbers(e.fields, names, was), path)
    steps.push({ action: 'place', path })
    if (!opts.dryRun) await api.setFields(e, withNumbers(e.fields, names, values))
  }

  async function attachBackdrop(id: string, path: string): Promise<void> {
    const b = map.backdrop
    if (!b) return
    const file = b.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const had = id.startsWith(DRY) ? [] : ((await api.entity(id)).attachments ?? [])
    // A picture HomeBox did not take for one (an SVG, kept as plain text) is replaced with the PNG.
    const picture = had.find((a) => a.title === b.title)
    if (!picture?.mimeType.startsWith('image/')) {
      steps.push({ action: 'attach', path: `${path} / ${b.title}` })
      if (!opts.dryRun) {
        if (picture) await api.removeAttachment(id, picture.id)
        await api.attach(id, new Blob([b.png], { type: 'image/png' }), `${file}.png`, {
          title: b.title,
          primary: true,
        })
      }
    }
    const source = sourceTitle(b.title)
    if (had.some((a) => a.title === source)) return
    steps.push({ action: 'attach', path: `${path} / ${source}` })
    if (!opts.dryRun)
      await api.attach(id, new Blob([b.svg], { type: 'image/svg+xml' }), `${file}.svg`, {
        title: source,
        type: 'attachment',
      })
  }

  /** Writes the map's address for a rack or bin (or the map itself) into an entity's description, once a run. */
  const linked = new Set<string>()
  async function link(
    id: string,
    rack: string | null,
    bin: string | null,
    path: string,
  ): Promise<void> {
    if (opts.mapUrl === undefined || linked.has(id)) return
    linked.add(id)
    if (id.startsWith(DRY)) {
      steps.push({ action: 'link', path })
      return
    }
    const e = await api.entity(id)
    const to = `${opts.mapUrl}${toHash(rootId, rack, bin)}`
    if (withMapLink(e.description, to) === e.description) return
    steps.push({ action: 'link', path })
    if (!opts.dryRun) await linkEntity(api, e, to)
  }

  const rootId = await ensure(undefined, map.name, map.name, 'location')
  await setNumbers(rootId, MAP_SIZE, { width: map.width, height: map.height }, map.name)
  await attachBackdrop(rootId, map.name)
  await link(rootId, null, null, map.name)
  for (const rack of racks) {
    const rackPath = `${map.name} / Rack ${rack.id}`
    const rackId = await ensure(rootId, `Rack ${rack.id}`, rackPath, 'location')
    await setNumbers(rackId, RACK_BOX, { x: rack.x, y: rack.y, w: rack.w, h: rack.h }, rackPath)
    await link(rackId, rack.id, null, rackPath)
    const levelIds: string[] = []
    for (let n = 0; n < rack.levels; n++) {
      const levelPath = `${rackPath} / ${rack.id}${n}`
      const levelId = await ensure(rackId, `${rack.id}${n}`, levelPath, 'location')
      await link(levelId, rack.id, null, levelPath)
      levelIds.push(levelId)
    }
    if (rack === racks[0]) {
      for (const bin of sampleBins(rack)) {
        const levelPath = `${rackPath} / ${rack.id}${bin.placement.level}`
        const binPath = `${levelPath} / ${bin.name}`
        const binId = await ensure(levelIds[bin.placement.level], bin.name, binPath, 'location')
        await place(binId, bin.placement, binPath)
        await link(binId, rack.id, binId, binPath)
        for (const item of bin.items) await ensure(binId, item, `${binPath} / ${item}`, 'item')
      }
    }
    // Every bin on the map, not only the samples, gets its link and its numbers shown: bins added in the app before
    // either was written too.
    for (const [n, levelId] of levelIds.entries()) {
      if (levelId.startsWith(DRY)) continue
      for (const b of await api.children(levelId, { locations: true })) {
        const e = await api.entity(b.id)
        const was = placementOf(e.fields)
        if (!was) continue
        const binPath = `${rackPath} / ${rack.id}${n} / ${e.name}`
        await show(e, PLACEMENT_FIELDS, withPlacement(e.fields, was), binPath)
        await link(b.id, rack.id, b.id, binPath)
      }
    }
  }
  return steps
}
