// Laying out a map's racks without HomeBox: moving and resizing inside the map, names, shelves, adding and deleting,
// the map's size, and the list of what a save writes.
import { multiAssert } from '@funktechno/multi-assert'
import { describe, expect, it } from 'vitest'
import * as L from '../layout.ts'

const start: L.Layout = {
  width: 500,
  height: 300,
  racks: {
    r1: { key: 'r1', id: 'A', x: 10, y: 10, w: 100, h: 30, rotate: 0, picture: null, levels: 3 },
    r2: { key: 'r2', id: 'B', x: 200, y: 100, w: 50, h: 50, rotate: 0, picture: null, levels: 2 },
  },
}

describe('laying out a map', () => {
  it('moves and resizes a rack, keeping it inside the map', () => {
    const moved = L.moveRack(start, 'r1', 450, -20)
    const grown = L.resizeRack(start, 'r2', 900, 3)
    multiAssert([
      ['moved to the edge', () => expect(moved.racks.r1).toMatchObject({ x: 400, y: 0 })],
      [
        'grown to the edge, not below the least',
        () => expect(grown.racks.r2).toMatchObject({ w: 300, h: 10 }),
      ],
      [
        'the same layout when nothing changes',
        () => expect(L.moveRack(start, 'r1', 10, 10)).toBe(start),
      ],
      ['others untouched', () => expect(moved.racks.r2).toBe(start.racks.r2)],
    ])
  })

  it('names, gives shelves to, adds and deletes racks', () => {
    const named = L.renameRack(start, 'r2', '  K ')
    const shelves = L.setLevels(L.setLevels(start, 'r1', 40), 'r2', 0)
    const { layout: added, key } = L.addRack(start)
    const gone = L.removeRack(added, key)
    const deleted = L.removeRack(start, 'r1')
    multiAssert([
      ['trimmed name', () => expect(named.racks.r2!.id).toBe('K')],
      [
        'shelves kept in range',
        () => expect([shelves.racks.r1!.levels, shelves.racks.r2!.levels]).toEqual([12, 1]),
      ],
      [
        'a new rack in the middle, named C',
        () =>
          expect(added.racks[key]).toMatchObject({
            id: 'C',
            x: 190,
            y: 130,
            w: 120,
            h: 40,
            levels: 3,
          }),
      ],
      ['a new rack removed is gone', () => expect(gone.racks[key]).toBeUndefined()],
      ['a rack HomeBox has is marked', () => expect(deleted.racks.r1!.removed).toBe(true)],
    ])
  })

  it('sizes the map, never smaller than its racks reach', () => {
    multiAssert([
      [
        'bigger',
        () => expect(L.resizeMap(start, 800, 600)).toMatchObject({ width: 800, height: 600 }),
      ],
      [
        'not past the racks',
        () => expect(L.resizeMap(start, 120, 20)).toMatchObject({ width: 250, height: 150 }),
      ],
    ])
  })

  it('finds names that stop a save', () => {
    const twice = L.renameRack(start, 'r2', 'a')
    const none = L.renameRack(start, 'r2', '')
    multiAssert([
      ['fine', () => expect(L.layoutProblems(start)).toEqual([])],
      ['same name', () => expect(L.layoutProblems(twice)).toEqual(['Two racks are called A.'])],
      ['no name', () => expect(L.layoutProblems(none)).toEqual(['A rack has no name.'])],
      [
        'a deleted rack does not count',
        () => expect(L.layoutProblems(L.removeRack(twice, 'r1'))).toEqual([]),
      ],
    ])
  })

  it('lists what a save writes', () => {
    let now = L.resizeMap(start, 600, 300)
    now = L.moveRack(now, 'r1', 20, 10)
    now = L.renameRack(now, 'r1', 'Z')
    now = L.setLevels(now, 'r1', 4)
    now = L.removeRack(now, 'r2')
    const { layout, key } = L.addRack(now)
    const list = L.layoutChanges(start, layout, 'Floorspace')
    multiAssert([
      [
        'kinds',
        () => expect(list.map((c) => c.kind)).toEqual(['map', 'update', 'delete', 'create']),
      ],
      [
        'map size',
        () => expect(list[0]).toMatchObject({ name: 'Floorspace', width: 600, height: 300 }),
      ],
      [
        'what changed on A',
        () => expect(list[1]).toMatchObject({ name: 'Z', what: ['moved', 'renamed', 'levels'] }),
      ],
      ['deleted under its old name', () => expect(list[2]!.name).toBe('B')],
      ['the new rack', () => expect(list[3]!.key).toBe(key)],
      ['nothing when nothing changed', () => expect(L.layoutChanges(start, start)).toEqual([])],
    ])
  })

  it('turns a rack, resizes a turned one along its own sides, and draws a rack as a picture', () => {
    const turned = L.turnRack(start, 'r2', 450)
    const quarter = L.turnRack(start, 'r2', 90)
    // Turned 90 degrees, growing its width moves its middle down the map.
    const grown = L.resizeRack(quarter, 'r2', 70, 50)
    const pic = L.setRackPicture(start, 'r1', 'data:image/png;base64,AAAA', 2)
    const list = L.layoutChanges(start, L.setRackPicture(turned, 'r2', null))
    multiAssert([
      ['turn kept in range', () => expect(turned.racks.r2!.rotate).toBe(90)],
      [
        'grown along its turned side',
        () => expect(grown.racks.r2).toMatchObject({ w: 70, x: 190, y: 110 }),
      ],
      [
        'picture keeps width, takes its proportions',
        () => expect(pic.racks.r1).toMatchObject({ w: 100, h: 50 }),
      ],
      ['a new picture is new', () => expect(L.isNewPicture(pic.racks.r1!.picture)).toBe(true)],
      [
        'listed',
        () => expect(list.map((c) => c.kind === 'update' && c.what)).toEqual([['turned']]),
      ],
    ])
  })
})
