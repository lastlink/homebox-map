// Saving a map's layout to HomeBox: rack boxes, names and shelves written, racks made and deleted, the map's size,
// and the check that keeps anything still holding things.
import { multiAssert } from '@funktechno/multi-assert'
import { describe, expect, it } from 'vitest'
import { HomeBoxClient } from '../../homebox/client.ts'
import { MAP_SIZE, RACK_BOX, numbersOf } from '../../homebox/mapFields.ts'
import { seed } from '../../homebox/seed.ts'
import { FakeHomeBox, ITEM } from '../../homebox/__tests__/fakeHomeBox.ts'
import * as L from '../layout.ts'
import { PLAN, readBack } from './plan.ts'
import { layoutPreflight, saveLayout, type LayoutSaveContext } from '../saveLayout.ts'

/** HomeBox with racks A and B seeded (A has the sample bins on A1), and a layout of their map begun. */
async function laying() {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  await seed(
    api,
    PLAN.racks.filter((r) => r.id === 'A' || r.id === 'B'),
  )
  const { maps, racks } = await readBack(api)
  const map = maps[0]!
  const ctx: LayoutSaveContext = {
    api,
    map,
    racks,
    mapLink: (r, b) => `http://map.test/#${['M', r, b].filter(Boolean).join('/')}`,
  }
  const start = L.layoutFrom(map, racks)
  const key = (id: string) => racks.find((r) => r.plan.id === id)!.locationId
  return { hb, api, ctx, start, key }
}

const run = async (ctx: LayoutSaveContext, start: L.Layout, now: L.Layout) => {
  const list = L.layoutChanges(start, now)
  const full = await layoutPreflight(ctx, list)
  if (!full.length) await saveLayout(ctx, list)
  return full
}

describe('saving a layout', () => {
  it("writes a rack's box, renames it and its shelves, and adds a shelf", async () => {
    const { hb, api, ctx, start, key } = await laying()
    let now = L.resizeRack(start, key('B'), 70, 20)
    now = L.moveRack(now, key('B'), 40, 50)
    now = L.renameRack(now, key('B'), 'Z')
    now = L.setLevels(now, key('B'), 4)
    await run(ctx, start, now)
    const rack = hb.entities.get(key('B'))!
    const readAgain = (await readBack(api)).racks.map((r) => r.plan.id)
    multiAssert([
      [
        'box',
        () => expect(numbersOf(rack.fields, RACK_BOX)).toEqual({ x: 40, y: 50, w: 70, h: 20 }),
      ],
      ['renamed', () => expect(rack.name).toBe('Rack Z')],
      [
        'shelves renamed and one added',
        () => expect(hb.namesUnder(rack.id)).toEqual(['Z0', 'Z1', 'Z2', 'Z3']),
      ],
      ['rack link', () => expect(rack.description).toMatch(/Map: http:\/\/map\.test\/#M\/Z$/)],
      [
        'new shelf link',
        () =>
          expect(hb.byPath('Floorspace', 'Rack Z', 'Z3')!.description).toBe(
            'Map: http://map.test/#M/Z',
          ),
      ],
      ['the map read back', () => expect(readAgain).toEqual(['A', 'Z'])],
    ])
  })

  it('adds a rack with its shelves, sets the map size, and deletes an empty rack', async () => {
    const { hb, ctx, start, key } = await laying()
    const { layout: added } = L.addRack(L.resizeMap(start, 1200, 800))
    const now = L.removeRack(added, key('B'))
    const full = await run(ctx, start, now)
    const root = hb.byPath('Floorspace')!
    const made = hb.byPath('Floorspace', 'Rack C')!
    multiAssert([
      ['nothing refused', () => expect(full).toEqual([])],
      [
        'map size',
        () => expect(numbersOf(root.fields, MAP_SIZE)).toEqual({ width: 1200, height: 800 }),
      ],
      ['racks', () => expect(hb.namesUnder(root.id)).toEqual(['Rack A', 'Rack C'])],
      [
        'box',
        () => expect(numbersOf(made.fields, RACK_BOX)).toEqual({ x: 540, y: 380, w: 120, h: 40 }),
      ],
      ['shelves', () => expect(hb.namesUnder(made.id)).toEqual(['C0', 'C1', 'C2'])],
      [
        'B and its shelves gone',
        () =>
          expect([...hb.entities.values()].filter((e) => /^(Rack B|B\d)$/.test(e.name))).toEqual(
            [],
          ),
      ],
    ])
  })

  it('keeps a rack or shelf that still holds things, and writes nothing', async () => {
    const { hb, ctx, start, key } = await laying()
    hb.add('Spare screws', ITEM, hb.byPath('Floorspace', 'Rack B', 'B2')!.id)
    const writes = hb.writes().length
    // A holds bins on A1, so it cannot go; B's top shelf holds screws, so B keeps three shelves.
    const now = L.setLevels(L.removeRack(start, key('A')), key('B'), 2)
    const full = await run(ctx, start, now)
    multiAssert([
      ['named', () => expect(full).toEqual(['A', 'B2'])],
      ['nothing written', () => expect(hb.writes()).toHaveLength(writes)],
    ])
  })

  it('takes away an empty top shelf', async () => {
    const { hb, ctx, start, key } = await laying()
    await run(ctx, start, L.setLevels(start, key('B'), 2))
    expect(hb.namesUnder(key('B'))).toEqual(['B0', 'B1'])
  })

  it("writes a rack's turn, and attaches, replaces and removes its picture", async () => {
    const { hb, api, ctx, start, key } = await laying()
    const a = key('A')
    const url = 'data:image/png;base64,iVBORw0KGgo='
    const withPic = L.setRackPicture(L.turnRack(start, a, 30), a, url, 2)
    await run(ctx, start, withPic)
    const e1 = await api.entity(a)
    const first = (e1.attachments ?? []).map((x) => [x.title, x.type])
    const turn = e1.fields.find((f) => f.name === 'map_rotate')
    const id1 = e1.attachments![0]!.id
    // A later edit that keeps the picture (it is now an attachment id) leaves it alone.
    const kept = {
      ...start,
      racks: { ...start.racks, [a]: { ...start.racks[a]!, rotate: 30, picture: id1 } },
    }
    await run(ctx, kept, L.turnRack(kept, a, 31))
    const same = ((await api.entity(a)).attachments ?? []).map((x) => x.id)
    await run(ctx, kept, L.setRackPicture(kept, a, null))
    const gone = (await api.entity(a)).attachments ?? []
    multiAssert([
      ['picture attached', () => expect(first).toEqual([['Map picture', 'photo']])],
      [
        'turn written as text too',
        () => expect([turn?.numberValue, turn?.textValue]).toEqual([30, '30']),
      ],
      ['picture kept', () => expect(same).toEqual([id1])],
      ['picture removed', () => expect(gone).toEqual([])],
      ['unrelated: box unchanged', () => expect(hb.byPath('Floorspace', 'Rack A')).toBeTruthy()],
    ])
  })
})
