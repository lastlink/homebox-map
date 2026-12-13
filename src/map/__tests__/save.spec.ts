// Saving an edit to HomeBox: what is written, what is checked first, and the map links in HomeBox descriptions.
import { multiAssert } from '@funktechno/multi-assert'
import { describe, expect, it } from 'vitest'
import { HomeBoxClient, type Entity } from '../../homebox/client.ts'
import { placementOf } from '../../homebox/placement.ts'
import { seed } from '../../homebox/seed.ts'
import { FakeHomeBox, ITEM } from '../../homebox/__tests__/fakeHomeBox.ts'
import * as D from '../draft.ts'
import { PLAN, readBack } from './plan.ts'
import { withMapLink, withoutMapLink } from '../../homebox/mapLink.ts'
import { preflight, save, type SaveContext } from '../save.ts'

const planA = { ...PLAN.racks.find((r) => r.id === 'A')!, name: 'Rack A' }

/** HomeBox with rack A seeded, and an edit of rack `id` begun: its bins read and kept as snapshots. */
async function editing(id = 'A') {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  await seed(api, [planA])
  const rack = (await readBack(api)).racks.find((r) => r.plan.id === id)!
  const snapshots = new Map<string, Entity>()
  const bins: D.DraftBin[] = []
  for (const l of rack.levels) {
    for (const b of l.bins) {
      const e = await api.entity(b.id)
      snapshots.set(e.id, e)
      bins.push({ id: e.id, name: e.name, level: l.n, placement: placementOf(e.fields) })
    }
  }
  const ctx: SaveContext = {
    api,
    rack,
    snapshots,
    // M stands for the map's id.
    mapLink: (r, b) => `http://map.test/#${['M', r, b].filter(Boolean).join('/')}`,
  }
  const binId = (name: string) => bins.find((b) => b.name === name)?.id ?? ''
  return { hb, api, ctx, start: D.draftFrom(bins), binId }
}

describe('saving a rack edit', () => {
  it('moves and renames a bin, writing its placement and map link and keeping the rest', async () => {
    const { hb, ctx, start, binId } = await editing()
    const id = binId('Bin A1-1')
    hb.entities.get(id)!.notes = 'Blue lid'
    ctx.snapshots.set(id, { ...hb.entities.get(id)! })
    let d = D.resize(D.move(planA, start, id, 2, 0), id, 40)
    d = D.update(d, id, { name: 'Glue and ties' })
    await save(ctx, D.changes(start, d))
    const e = hb.entities.get(id)!
    multiAssert([
      ['renamed', () => expect(e.name).toBe('Glue and ties')],
      ['on A2', () => expect(e.parent?.id).toBe(hb.byPath('Floorspace', 'Rack A', 'A2')!.id)],
      ['placed', () => expect(placementOf(e.fields)).toMatchObject({ level: 2, x: 0, w: 40 })],
      [
        'map link',
        () =>
          expect(e.description).toBe(
            `Added by the map's seed script.\n\nMap: http://map.test/#M/A/${id}`,
          ),
      ],
      ['notes kept', () => expect(e.notes).toBe('Blue lid')],
      [
        'items still in it',
        () => expect(hb.namesUnder(id)).toEqual(['Zip ties', 'Hot glue sticks']),
      ],
    ])
  })

  it('makes the level location a new bin needs when HomeBox has none for it', async () => {
    const { hb, ctx } = await editing('A')
    // Someone deleted the empty top shelf in HomeBox after the map was read.
    hb.entities.delete(hb.byPath('Floorspace', 'Rack A', 'A2')!.id)
    ctx.rack = {
      ...ctx.rack,
      levels: ctx.rack.levels.map((l) => (l.n === 2 ? { ...l, name: null, locationId: null } : l)),
    }
    const added = D.addBin(planA, {}, 2, 'Paint')!
    const ids = await save(ctx, D.changes({}, added.draft))
    const made = hb.entities.get(ids[added.id]!)!
    multiAssert([
      [
        'level made',
        () =>
          expect(hb.namesUnder(hb.byPath('Floorspace', 'Rack A')!.id)).toEqual(['A0', 'A1', 'A2']),
      ],
      [
        'bin on A2',
        () => expect(made.parent?.id).toBe(hb.byPath('Floorspace', 'Rack A', 'A2')!.id),
      ],
      ['placed', () => expect(placementOf(made.fields)?.level).toBe(2)],
      ['map link', () => expect(made.description).toBe(`Map: http://map.test/#M/A/${made.id}`)],
    ])
  })

  it('links the map, the rack and its shelves to the map from HomeBox, once', async () => {
    const { hb, ctx, start, binId } = await editing()
    const id = binId('Bin A1-2')
    await save(ctx, D.changes(start, D.update(start, id, { name: 'Tape' })))
    const writes = hb.writes().length
    await save(ctx, D.changes(start, D.resize(start, id, 80)))
    const description = (...path: string[]) => hb.byPath('Floorspace', ...path)!.description
    multiAssert([
      [
        'map',
        () =>
          expect(description()).toBe("Added by the map's seed script.\n\nMap: http://map.test/#M"),
      ],
      ['rack', () => expect(description('Rack A')).toMatch(/\n\nMap: http:\/\/map\.test\/#M\/A$/)],
      [
        'shelves',
        () =>
          expect(['A0', 'A1', 'A2'].map((l) => description('Rack A', l).split('Map: ')[1])).toEqual(
            ['http://map.test/#M/A', 'http://map.test/#M/A', 'http://map.test/#M/A'],
          ),
      ],
      ['the next save writes only the bin', () => expect(hb.writes().length - writes).toBe(1)],
    ])
  })

  it('finds a bin someone changed since the edit began, before writing anything', async () => {
    const { hb, api, ctx, start, binId } = await editing()
    const id = binId('Bin A1-2')
    await api.update(hb.entities.get(id)!, hb.entities.get(id)!.fields, {
      name: 'Renamed elsewhere',
    })
    const writes = hb.writes().length
    const list = D.changes(start, D.update(start, id, { name: 'Mine' }))
    const check = await preflight(ctx, list)
    multiAssert([
      ['conflict named', () => expect(check.conflicts).toEqual(['Mine'])],
      ['nothing written', () => expect(hb.writes()).toHaveLength(writes)],
    ])
  })

  it('deletes only empty bins', async () => {
    const { hb, ctx, start, binId } = await editing()
    const full = binId('Bin A1-1')
    const empty = binId('Bin A1-3')
    const list = D.changes(start, D.remove(D.remove(start, full), empty))
    const check = await preflight(ctx, list)
    await save(
      ctx,
      list.filter((c) => c.id === empty),
    )
    multiAssert([
      ['full refused', () => expect(check.notEmpty).toEqual(['Bin A1-1'])],
      ['empty deleted', () => expect(hb.entities.has(empty)).toBe(false)],
      ['full kept', () => expect(hb.entities.has(full)).toBe(true)],
    ])
  })

  it('takes a bin off the map, keeping it in HomeBox without its placement or map link', async () => {
    const { hb, ctx, start, binId } = await editing()
    const id = binId('Bin A1-2')
    hb.entities.get(id)!.description = 'Red bin\n\nMap: http://map.test/#A/x'
    hb.add('Tape', ITEM, id)
    await save(ctx, D.changes(start, D.update(start, id, { placement: null })))
    const e = hb.entities.get(id)!
    multiAssert([
      ['no placement', () => expect(placementOf(e.fields)).toBeNull()],
      ['no link', () => expect(e.description).toBe('Red bin')],
      ['still on A1', () => expect(e.parent?.id).toBe(hb.byPath('Floorspace', 'Rack A', 'A1')!.id)],
    ])
  })

  it('keeps one map line in a description, and leaves a description that would grow too long', () => {
    const long = 'x'.repeat(990)
    multiAssert([
      [
        'added',
        () => expect(withMapLink('Red bin', 'http://m/#A/1')).toBe('Red bin\n\nMap: http://m/#A/1'),
      ],
      [
        'replaced',
        () =>
          expect(withMapLink('Red bin\n\nMap: http://old/#A/1', 'http://m/#A/1')).toBe(
            'Red bin\n\nMap: http://m/#A/1',
          ),
      ],
      ['empty', () => expect(withMapLink('', 'http://m/#A/1')).toBe('Map: http://m/#A/1')],
      ['too long', () => expect(withMapLink(long, 'http://m/#A/1')).toBe(long)],
      ['removed', () => expect(withoutMapLink('Red bin\n\nMap: http://m/#A/1')).toBe('Red bin')],
    ])
  })
})
