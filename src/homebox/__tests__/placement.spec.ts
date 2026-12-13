// A bin's map placement read from and written to HomeBox custom fields.
import { multiAssert } from '@funktechno/multi-assert'
import { describe, expect, it } from 'vitest'
import { placementOf, withPlacement, type EntityField } from '../placement.ts'

const num = (name: string, numberValue: number, id?: string): EntityField => ({
  ...(id ? { id } : {}),
  type: 'number',
  name,
  textValue: '',
  numberValue,
  booleanValue: false,
})
const text = (name: string, textValue: string): EntityField => ({
  type: 'text',
  name,
  textValue,
  numberValue: 0,
  booleanValue: false,
})
const placed = [
  num('map_level', 1, 'f1'),
  num('map_x', 40, 'f2'),
  num('map_y', 12),
  num('map_w', 30),
  num('map_h', 20),
  text('colour', 'blue'),
]

describe('a bin placement in HomeBox custom fields', () => {
  it('reads a placed bin, and nothing for a bin not on the map', () => {
    multiAssert([
      [
        'placed',
        () => expect(placementOf(placed)).toEqual({ level: 1, x: 40, y: 12, w: 30, h: 20 }),
      ],
      [
        'a field missing',
        () => expect(placementOf(placed.filter((f) => f.name !== 'map_h'))).toBeNull(),
      ],
      [
        'a field as text, as HomeBox makes one',
        () =>
          expect(
            placementOf([...placed.filter((f) => f.name !== 'map_x'), text('map_x', ' 41 ')])?.x,
          ).toBe(41),
      ],
      [
        'a field whose text is not a number',
        () =>
          expect(
            placementOf([...placed.filter((f) => f.name !== 'map_x'), text('map_x', 'forty')]),
          ).toBeNull(),
      ],
      [
        'no size',
        () =>
          expect(
            placementOf([...placed.filter((f) => f.name !== 'map_w'), num('map_w', 0)]),
          ).toBeNull(),
      ],
    ])
  })

  it('writes a placement as whole numbers, keeping other fields and the ids of fields it replaces', () => {
    const out = withPlacement(placed, { level: 2, x: 10.6, y: 5, w: 30, h: 20 })
    multiAssert([
      [
        'reads back',
        () => expect(placementOf(out)).toEqual({ level: 2, x: 11, y: 5, w: 30, h: 20 }),
      ],
      ['other field kept', () => expect(out).toContainEqual(text('colour', 'blue'))],
      [
        'ids kept',
        () =>
          expect(out.filter((f) => f.id).map((f) => [f.name, f.id])).toEqual([
            ['map_level', 'f1'],
            ['map_x', 'f2'],
          ]),
      ],
      [
        'onto an unplaced bin',
        () =>
          expect(placementOf(withPlacement([], { level: 0, x: 1, y: 2, w: 3, h: 4 }))).toEqual({
            level: 0,
            x: 1,
            y: 2,
            w: 3,
            h: 4,
          }),
      ],
    ])
  })
})
