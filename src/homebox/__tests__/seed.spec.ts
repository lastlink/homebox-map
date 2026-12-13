// The seed script's logic against the in-memory fake: what a first run makes, that a second run changes nothing, that
// a dry run writes nothing, that it leaves alone what it did not make, and the map links it writes.
import { multiAssert } from '@funktechno/multi-assert'
import { describe, expect, it } from 'vitest'
import { HomeBoxClient } from '../client.ts'
import { MAP_SIZE, RACK_BOX, numbersOf } from '../mapFields.ts'
import { placementOf, withPlacement } from '../placement.ts'
import {
  ROOT_NAME,
  SEED_NOTE,
  mapAround,
  sampleBins,
  seed,
  sourceTitle,
  type Rack,
} from '../seed.ts'
import { FakeHomeBox, ITEM, LOCATION } from './fakeHomeBox.ts'

const racks: Rack[] = [
  { id: 'A', x: 305, y: 10, w: 195, h: 66, levels: 3 },
  { id: 'G-J', x: 700, y: 349, w: 132, h: 22, levels: 4 },
]

/** The first bytes of a PNG, which is how HomeBox (and the fake) tell one. */
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

async function setup() {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  return { hb, api }
}

describe('seeding a HomeBox with the racks', () => {
  it('makes the racks, their levels, sample bins in a row on rack A, and two items', async () => {
    const { hb, api } = await setup()
    const steps = await seed(api, racks)
    const binA = hb.byPath(ROOT_NAME, 'Rack A', 'A1', 'Bin A1-1')!
    const p = placementOf(binA.fields)!
    multiAssert([
      [
        'racks',
        () => expect(hb.namesUnder(hb.byPath(ROOT_NAME)!.id)).toEqual(['Rack A', 'Rack G-J']),
      ],
      [
        'levels A',
        () => expect(hb.namesUnder(hb.byPath(ROOT_NAME, 'Rack A')!.id)).toEqual(['A0', 'A1', 'A2']),
      ],
      [
        'levels G-J',
        () =>
          expect(hb.namesUnder(hb.byPath(ROOT_NAME, 'Rack G-J')!.id)).toEqual([
            'G-J0',
            'G-J1',
            'G-J2',
            'G-J3',
          ]),
      ],
      [
        'bins',
        () =>
          expect(hb.namesUnder(hb.byPath(ROOT_NAME, 'Rack A', 'A1')!.id)).toEqual([
            'Bin A1-1',
            'Bin A1-2',
            'Bin A1-3',
          ]),
      ],
      ['items', () => expect(hb.namesUnder(binA.id)).toEqual(['Zip ties', 'Hot glue sticks'])],
      [
        'item type',
        () =>
          expect(hb.byPath(ROOT_NAME, 'Rack A', 'A1', 'Bin A1-1', 'Zip ties')!.entityType).toEqual(
            ITEM,
          ),
      ],
      ['noted', () => expect(binA.description).toBe(SEED_NOTE)],
      ['on level 1', () => expect(p.level).toBe(1)],
      ['first on its shelf, 60 wide', () => expect([p.x, p.w]).toEqual([0, 60])],
      [
        'map size, rack boxes and bins placed',
        () => expect(steps.filter((s) => s.action === 'place')).toHaveLength(1 + 2 + 3),
      ],
      [
        'created steps',
        () => expect(steps.filter((s) => s.action === 'create')).toHaveLength(1 + 2 + 7 + 3 + 2),
      ],
    ])
  })

  it('changes nothing on a second run', async () => {
    const { hb, api } = await setup()
    await seed(api, racks)
    const writes = hb.writes().length
    const again = await seed(api, racks)
    multiAssert([
      ['no writes', () => expect(hb.writes()).toHaveLength(writes)],
      ['all kept', () => expect(again.every((s) => s.action === 'keep')).toBe(true)],
    ])
  })

  it('writes nothing in a dry run, and lists what a real run would do', async () => {
    const { hb, api } = await setup()
    const dry = await seed(api, racks, { dryRun: true, mapUrl: 'http://map.test/' })
    const { api: other } = await setup()
    const real = await seed(other, racks, { mapUrl: 'http://map.test/' })
    multiAssert([
      ['no writes', () => expect(hb.writes()).toEqual([])],
      ['same steps', () => expect(dry).toEqual(real)],
    ])
  })

  it("writes the map's size, each rack's box and the floor plan picture, once", async () => {
    const { hb, api } = await setup()
    const map = {
      name: 'Floorspace',
      width: 960,
      height: 650,
      backdrop: { title: 'Floor plan', svg: '<svg/>', png: PNG },
    }
    const steps = await seed(api, racks, { map })
    const again = await seed(api, racks, { map })
    const root = hb.byPath(ROOT_NAME)!
    multiAssert([
      ['size', () => expect(numbersOf(root.fields, MAP_SIZE)).toEqual({ width: 960, height: 650 })],
      [
        'rack box',
        () =>
          expect(numbersOf(hb.byPath(ROOT_NAME, 'Rack G-J')!.fields, RACK_BOX)).toEqual({
            x: 700,
            y: 349,
            w: 132,
            h: 22,
          }),
      ],
      [
        'picture',
        () =>
          expect(root.attachments?.map((a) => [a.title, a.type, a.primary, a.mimeType])).toEqual([
            ['Floor plan', 'photo', true, 'image/png'],
            [sourceTitle('Floor plan'), 'attachment', false, 'text/plain; charset=utf-8'],
          ]),
      ],
      ['attach steps', () => expect(steps.filter((x) => x.action === 'attach')).toHaveLength(2)],
      ['nothing the second time', () => expect(again.every((x) => x.action === 'keep')).toBe(true)],
    ])
  })

  it('replaces a floor plan HomeBox kept as text with the PNG, keeping its SVG source', async () => {
    const { hb, api } = await setup()
    const map = { ...mapAround(racks), backdrop: { title: 'Floor plan', svg: '<svg/>', png: PNG } }
    await seed(api, racks, { map })
    const root = hb.byPath(ROOT_NAME)!
    // As an earlier seed left it: the SVG as the picture, which HomeBox can not show.
    for (const a of root.attachments!) await api.removeAttachment(root.id, a.id)
    await api.attach(root.id, new Blob(['<svg/>']), 'floor-plan.svg', {
      title: 'Floor plan',
      primary: true,
    })
    const steps = await seed(api, racks, { map })
    const pictures = hb.byPath(ROOT_NAME)!.attachments!.filter((a) => a.title === 'Floor plan')
    multiAssert([
      [
        'one picture',
        () => expect(pictures.map((a) => [a.mimeType, a.primary])).toEqual([['image/png', true]]),
      ],
      [
        'steps',
        () =>
          expect(steps.filter((x) => x.action === 'attach').map((x) => x.path)).toEqual([
            `${ROOT_NAME} / Floor plan`,
            `${ROOT_NAME} / ${sourceTitle('Floor plan')}`,
          ]),
      ],
    ])
  })

  it("leaves HomeBox's own rooms alone, and a bin someone moved stays where they put it", async () => {
    const { hb, api } = await setup()
    hb.add('Garage', LOCATION)
    await seed(api, racks)
    const bin = hb.byPath(ROOT_NAME, 'Rack A', 'A1', 'Bin A1-2')!
    await api.setFields(
      bin,
      bin.fields.map((f) =>
        f.name === 'map_x' ? { ...f, numberValue: 900, textValue: '900' } : f,
      ),
    )
    const again = await seed(api, racks)
    multiAssert([
      ['garage kept', () => expect(hb.namesUnder(undefined)).toEqual(['Garage', ROOT_NAME])],
      ['moved bin kept', () => expect(placementOf(hb.entities.get(bin.id)!.fields)!.x).toBe(900)],
      ['no new placement', () => expect(again.some((s) => s.action === 'place')).toBe(false)],
    ])
  })

  it('writes numbers HomeBox shows blank again as text, keeping their values', async () => {
    const { hb, api } = await setup()
    await seed(api, racks)
    // Numbers written before the map wrote them as text too: HomeBox's own pages show these blank.
    const blank = (path: string[]) => {
      const e = hb.byPath(...path)!
      return api.setFields(
        e,
        e.fields.map((f) => (f.name.startsWith('map_') ? { ...f, textValue: '' } : f)),
      )
    }
    await blank([ROOT_NAME])
    await blank([ROOT_NAME, 'Rack A'])
    await blank([ROOT_NAME, 'Rack A', 'A1', 'Bin A1-2'])
    const steps = await seed(api, racks)
    const again = await seed(api, racks)
    const texts = (path: string[]) =>
      hb
        .byPath(...path)!
        .fields.filter((f) => f.name.startsWith('map_'))
        .map((f) => [f.name, f.textValue])
    multiAssert([
      [
        'shown',
        () =>
          expect(steps.filter((s) => s.action === 'show').map((s) => s.path)).toEqual([
            ROOT_NAME,
            `${ROOT_NAME} / Rack A`,
            `${ROOT_NAME} / Rack A / A1 / Bin A1-2`,
          ]),
      ],
      [
        'map size text',
        () => {
          const size = numbersOf(hb.byPath(ROOT_NAME)!.fields, MAP_SIZE)!
          expect(texts([ROOT_NAME])).toEqual([
            ['map_width', String(size.width)],
            ['map_height', String(size.height)],
          ])
        },
      ],
      [
        'rack box kept',
        () =>
          expect(numbersOf(hb.byPath(ROOT_NAME, 'Rack A')!.fields, RACK_BOX)).toEqual({
            x: 305,
            y: 10,
            w: 195,
            h: 66,
          }),
      ],
      [
        'bin text',
        () => expect(texts([ROOT_NAME, 'Rack A', 'A1', 'Bin A1-2'])).toContainEqual(['map_x', '1']),
      ],
      ['nothing the second time', () => expect(again.every((s) => s.action === 'keep')).toBe(true)],
    ])
  })

  it('puts the three sample bins in order along their shelf', () => {
    expect(sampleBins(racks[0]!).map((b) => [b.placement.level, b.placement.x])).toEqual([
      [1, 0],
      [1, 1],
      [1, 2],
    ])
  })

  it('links the map, its racks and shelves and every bin on a shelf to the map, once', async () => {
    const { hb, api } = await setup()
    await seed(api, racks)
    // A bin someone added in the app before links were written, and one in HomeBox that is not on the map.
    const a2 = hb.byPath(ROOT_NAME, 'Rack A', 'A2')!
    const mine = hb.add('Paint', LOCATION, a2.id)
    await api.setFields(mine, withPlacement(mine.fields, { level: 2, x: 0, y: 0, w: 60, h: 1 }))
    hb.entities.get(mine.id)!.description = 'Red lid'
    const loose = hb.add('Loose box', LOCATION, a2.id)
    const steps = await seed(api, racks, { mapUrl: 'http://map.test/' })
    const again = await seed(api, racks, { mapUrl: 'http://map.test/' })
    const root = hb.byPath(ROOT_NAME)!
    const rackA = `http://map.test/#${root.id}/A`
    const linkOf = (id: string) => hb.entities.get(id)!.description.split('Map: ')[1]
    const binA = hb.byPath(ROOT_NAME, 'Rack A', 'A1', 'Bin A1-1')!
    multiAssert([
      ['map', () => expect(linkOf(root.id)).toBe(`http://map.test/#${root.id}`)],
      ['rack', () => expect(linkOf(hb.byPath(ROOT_NAME, 'Rack A')!.id)).toBe(rackA)],
      ['shelf', () => expect(linkOf(a2.id)).toBe(rackA)],
      [
        'rack G-J',
        () =>
          expect(linkOf(hb.byPath(ROOT_NAME, 'Rack G-J')!.id)).toBe(
            `http://map.test/#${root.id}/G-J`,
          ),
      ],
      [
        'sample bin',
        () => expect(binA.description).toBe(`${SEED_NOTE}\n\nMap: ${rackA}/${binA.id}`),
      ],
      [
        'bin added in the app',
        () =>
          expect(hb.entities.get(mine.id)!.description).toBe(`Red lid\n\nMap: ${rackA}/${mine.id}`),
      ],
      [
        'bin not on the map',
        () => expect(hb.entities.get(loose.id)!.description).not.toContain('Map:'),
      ],
      // The map, 2 racks, 7 shelves, 3 sample bins and the one added in the app.
      [
        'steps',
        () => expect(steps.filter((x) => x.action === 'link')).toHaveLength(1 + 2 + 7 + 3 + 1),
      ],
      ['nothing the second time', () => expect(again.every((x) => x.action === 'keep')).toBe(true)],
    ])
  })
})
