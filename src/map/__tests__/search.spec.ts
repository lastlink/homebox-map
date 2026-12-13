// Finding a thing and the bin that holds it, however deep it sits.
import { multiAssert } from '@funktechno/multi-assert'
import { describe, expect, it } from 'vitest'
import { HomeBoxClient } from '../../homebox/client.ts'
import { seed } from '../../homebox/seed.ts'
import { FakeHomeBox, ITEM, LOCATION } from '../../homebox/__tests__/fakeHomeBox.ts'
import { PLAN, readBack } from './plan.ts'
import { search } from '../search.ts'

async function setup() {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  await seed(
    api,
    PLAN.racks.filter((r) => r.id === 'A'),
  )
  const bin = hb.byPath('Floorspace', 'Rack A', 'A1', 'Bin A1-2')!
  const box = hb.add('Small parts box', LOCATION, bin.id)
  hb.add('M3 screws', ITEM, box.id)
  const kit = hb.add('Soldering kit', ITEM, bin.id)
  hb.add('Solder wick', ITEM, kit.id)
  const garage = hb.add('Garage', LOCATION)
  hb.add('Glue gun', ITEM, garage.id)
  const tree = await api.tree()
  const { maps, racks } = await readBack(api)
  const find = (q: string) => search(api, racks, tree, q, maps)
  return { hb, find, bin }
}

describe('finding a thing', () => {
  it('finds an item in a bin', async () => {
    const { hb, find } = await setup()
    const [hit] = await find('zip')
    multiAssert([
      ['name', () => expect(hit!.name).toBe('Zip ties')],
      [
        'its bin',
        () =>
          expect(hit!.bin).toEqual({
            mapId: hb.byPath('Floorspace')!.id,
            rackId: 'A',
            binId: hb.byPath('Floorspace', 'Rack A', 'A1', 'Bin A1-1')!.id,
            binName: 'Bin A1-1',
            level: 1,
          }),
      ],
      ['in words', () => expect(hit!.where).toBe('Rack A, shelf 1, Bin A1-1')],
    ])
  })

  it('finds the bin through a box in it, or an item it is inside', async () => {
    const { find, bin } = await setup()
    const [screws] = await find('m3')
    const [wick] = await find('wick')
    multiAssert([
      ['through a box', () => expect(screws!.bin?.binId).toBe(bin.id)],
      [
        'box named',
        () => expect(screws!.where).toBe('Rack A, shelf 1, Bin A1-2 (in Small parts box)'),
      ],
      ['through an item', () => expect(wick!.bin?.binId).toBe(bin.id)],
      [
        'item named',
        () => expect(wick!.where).toBe('Rack A, shelf 1, Bin A1-2 (in Soldering kit)'),
      ],
    ])
  })

  it('finds a bin by its name, first, and leaves the racks and shelves out', async () => {
    const { find, bin } = await setup()
    const hits = await find('a1')
    multiAssert([
      [
        'bins first',
        () =>
          expect(hits.slice(0, 3).map((h) => h.name)).toEqual(['Bin A1-1', 'Bin A1-2', 'Bin A1-3']),
      ],
      ['a bin is its own bin', () => expect(hits[1]!.bin?.binId).toBe(bin.id)],
      ['no shelf', () => expect(hits.some((h) => h.name === 'A1')).toBe(false)],
    ])
  })

  it('says where a thing off the map is, and waits for two letters', async () => {
    const { find } = await setup()
    const [gun] = await find('glue gun')
    const tooShort = await find('z')
    multiAssert([
      ['no bin', () => expect(gun!.bin).toBeNull()],
      ['where', () => expect(gun!.where).toBe('In Garage, not on the map')],
      ['one letter', () => expect(tooShort).toEqual([])],
    ])
  })
})
