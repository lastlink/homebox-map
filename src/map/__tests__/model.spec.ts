// Maps, racks, levels and bins found in HomeBox, and the page address.
import { multiAssert } from '@funktechno/multi-assert'
import { describe, expect, it } from 'vitest'
import { HomeBoxClient } from '../../homebox/client.ts'
import { MAP_SIZE, RACK_BOX, withNumbers } from '../../homebox/mapFields.ts'
import { withPlacement } from '../../homebox/placement.ts'
import { FakeHomeBox, LOCATION } from '../../homebox/__tests__/fakeHomeBox.ts'
import { levelName, levelsOf, parseHash, racksFrom, readMaps, toHash, whereIs } from '../model.ts'
import { PLAN } from './plan.ts'

const size = (width: number, height: number) => withNumbers([], MAP_SIZE, { width, height })
const box = (x: number, y: number, w: number, h: number) =>
  withNumbers([], RACK_BOX, { x, y, w, h })

/** Two maps and a location that is not one; on Floorspace a rack, a location without a box, and a stray bin. */
async function homebox() {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  hb.add('Garage', LOCATION)
  const fam = hb.add('Floorspace', LOCATION, undefined, size(960, 650))
  const rack = hb.add('Rack A', LOCATION, fam.id, box(300, 10, 200, 60))
  for (const n of ['A10', 'A2', 'A0', 'A1']) hb.add(n, LOCATION, rack.id)
  const a1 = hb.byPath('Floorspace', 'Rack A', 'A1')!
  hb.add('Bin A1-1', LOCATION, a1.id)
  hb.add('Bin A1-2', LOCATION, a1.id)
  const shelf = hb.add('Old shelf', LOCATION, fam.id)
  hb.add('A1', LOCATION, shelf.id)
  hb.add('Lost bin', LOCATION, fam.id, withPlacement([], { level: 1, x: 1, y: 1, w: 9, h: 9 }))
  await api.attach(fam.id, new Blob(['<svg/>']), 'plan.svg', { title: 'Floor plan', primary: true })
  hb.add('Home', LOCATION, undefined, size(400, 300))
  return { hb, api }
}

describe('the maps read from HomeBox', () => {
  it('finds each map, its racks by their boxes, and its backdrop picture', async () => {
    const { hb, api } = await homebox()
    const maps = await readMaps(api, await api.tree())
    const fam = maps.find((m) => m.name === 'Floorspace')!
    multiAssert([
      ['two maps, by name', () => expect(maps.map((m) => m.name)).toEqual(['Floorspace', 'Home'])],
      ['size', () => expect([fam.width, fam.height]).toEqual([960, 650])],
      [
        'only the rack with a box',
        () =>
          expect(fam.racks).toEqual([
            {
              locationId: hb.byPath('Floorspace', 'Rack A')!.id,
              x: 300,
              y: 10,
              w: 200,
              h: 60,
              rotate: 0,
              picture: null,
            },
          ]),
      ],
      [
        'backdrop',
        () =>
          expect(fam.backdrop).toEqual({
            entityId: fam.id,
            attachmentId: hb.entities.get(fam.id)!.attachments![0]!.id,
          }),
      ],
      ['no backdrop', () => expect(maps[1]!.backdrop).toBeNull()],
    ])
  })

  it('lists a rack with its levels from the floor up and the bins on each', async () => {
    const { hb, api } = await homebox()
    const tree = await api.tree()
    const [fam] = await readMaps(api, tree)
    const racks = racksFrom(tree, fam!)
    const a = racks[0]!
    const bin = hb.byPath('Floorspace', 'Rack A', 'A1', 'Bin A1-2')!
    multiAssert([
      ['one rack', () => expect(racks).toHaveLength(1)],
      ['short name', () => expect([a.plan.id, a.plan.name]).toEqual(['A', 'Rack A'])],
      ['on its map', () => expect(a.mapId).toBe(fam!.id)],
      [
        'levels by their numbers',
        () => expect(a.levels.map((l) => l.name)).toEqual(['A0', 'A1', 'A2', 'A10']),
      ],
      ['as many levels', () => expect(a.plan.levels).toBe(4)],
      [
        'A1 bins',
        () => expect(a.levels[1]!.bins.map((x) => x.name)).toEqual(['Bin A1-1', 'Bin A1-2']),
      ],
      ['count', () => expect(a.binCount).toBe(2)],
      ['a bin found', () => expect(whereIs(racks, bin.id)?.level.n).toBe(1)],
      [
        'the stray A1 is not on the map',
        () => expect(whereIs(racks, hb.byPath('Floorspace', 'Old shelf', 'A1')!.id)).toBeNull(),
      ],
    ])
  })

  it('orders levels without a number after the numbered ones', () => {
    const n = (name: string) => ({ id: name, name, type: 'location', children: [] })
    expect(
      levelsOf({ ...n('Rack'), children: [n('Top'), n('Shelf 1'), n('Floor 0')] }).map(
        (l) => l.name,
      ),
    ).toEqual(['Floor 0', 'Shelf 1', 'Top'])
  })

  it('names levels from the floor up', () => {
    const a = { ...PLAN.racks.find((r) => r.id === 'A')!, name: 'Rack A' }
    multiAssert([
      ['floor', () => expect(levelName(a, 0)).toBe('Floor')],
      ['shelf', () => expect(levelName(a, 1)).toBe('Shelf 1')],
      ['top', () => expect(levelName(a, 2)).toBe('Top shelf')],
    ])
  })

  it('reads and writes the page address', () => {
    const maps = ['m1', 'm2']
    multiAssert([
      [
        'map, rack and bin',
        () =>
          expect(parseHash('#m2/G-J/abc', maps)).toEqual({ map: 'm2', rack: 'G-J', bin: 'abc' }),
      ],
      [
        'map only',
        () => expect(parseHash('#m1', maps)).toEqual({ map: 'm1', rack: null, bin: null }),
      ],
      [
        'an older link with no map',
        () => expect(parseHash('#A/abc', maps)).toEqual({ map: null, rack: 'A', bin: 'abc' }),
      ],
      ['nothing', () => expect(parseHash('', maps)).toEqual({ map: null, rack: null, bin: null })],
      [
        'round trip',
        () =>
          expect(parseHash(toHash('m1', 'G-J', 'x y'), maps)).toEqual({
            map: 'm1',
            rack: 'G-J',
            bin: 'x y',
          }),
      ],
      ['no map', () => expect(toHash(null, 'A', 'b')).toBe('')],
      ['map without rack', () => expect(toHash('m1', null, 'b')).toBe('#m1')],
    ])
  })
})
