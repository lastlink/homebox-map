// A floor plan file turned into the drawing the seed attaches and the app edits.
import { multiAssert } from '@funktechno/multi-assert'
import { describe, expect, it } from 'vitest'
import { outlineWalls, planDrawing, planSvg } from '../backdrop.ts'
import { parseDrawing, type Shape } from '../drawing.ts'

const of = <K extends Shape['kind']>(shapes: Shape[], kind: K) =>
  shapes.filter((s): s is Extract<Shape, { kind: K }> => s.kind === kind)

describe('the floor plan picture', () => {
  it("draws rooms as walls (a shared one once), their names, and doors; a path it can't split is kept", () => {
    const d = planDrawing({
      width: 300,
      height: 200,
      rooms: [
        { id: 'shop', path: 'M0 0H100V100H0Z', lx: 50, ly: 90, label: 'Wood & metal <shop>' },
        { id: 'wc', path: 'M100 0H150V100H100Z', lx: 125, ly: 40, label: 'Restroom', small: true },
        { id: 'hall', path: 'M150 0C200 0 300 100 300 200Z', lx: 0, ly: 0 },
      ],
      doors: [{ x: 98, y: 20, w: 4, h: 30 }],
    })
    const doc = new DOMParser().parseFromString(
      planSvg({ width: 300, height: 200, rooms: [], doors: [] }),
      'image/svg+xml',
    )
    multiAssert([
      ['walls, the shared one once', () => expect(of(d.shapes, 'wall')).toHaveLength(7)],
      ['curved room kept as drawn', () => expect(of(d.shapes, 'other')).toHaveLength(1)],
      [
        'names, unnamed room left out',
        () =>
          expect(of(d.shapes, 'label').map((l) => [l.text, l.small])).toEqual([
            ['Wood & metal <shop>', false],
            ['Restroom', true],
          ]),
      ],
      ['door', () => expect(of(d.shapes, 'box').map((b) => b.style)).toEqual(['door'])],
      ['labels on top', () => expect(d.shapes[d.shapes.length - 1]?.kind).toBe('label')],
      ['well formed', () => expect(doc.querySelector('parsererror')).toBeNull()],
      ['size', () => expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 300 200')],
    ])
  })

  it('draws an open edge as a gap with a dashed line the long way, and benches', () => {
    const d = planDrawing({
      width: 300,
      height: 200,
      rooms: [],
      doors: [],
      open: [
        { x: 0, y: 95, w: 100, h: 10 },
        { x: 145, y: 0, w: 10, h: 80 },
      ],
      benches: [{ x: 20, y: 20, w: 30, h: 50 }],
    })
    multiAssert([
      ['gaps', () => expect(of(d.shapes, 'box').filter((b) => b.style === 'door')).toHaveLength(2)],
      [
        'dashed lines along the middle',
        () =>
          expect(of(d.shapes, 'wall').map((w) => [w.x1, w.y1, w.x2, w.y2, w.dashed])).toEqual([
            [0, 100, 100, 100, true],
            [150, 0, 150, 80, true],
          ]),
      ],
      [
        'bench',
        () => expect(of(d.shapes, 'box').filter((b) => b.style === 'bench')).toHaveLength(1),
      ],
    ])
  })

  it('reads back the shapes it wrote, escaped names included', () => {
    const plan = {
      width: 300,
      height: 200,
      rooms: [{ id: 'a', path: 'M0 0H100V100H0Z', lx: 50, ly: 90, label: 'A & "B"' }],
      doors: [{ x: 98, y: 20, w: 4, h: 30 }],
      open: [{ x: 0, y: 95, w: 100, h: 10 }],
    }
    expect(parseDrawing(planSvg(plan), 300, 200)).toEqual(planDrawing(plan))
  })

  it('splits a room outline into walls, and only plain straight paths', () => {
    multiAssert([
      [
        'L shape',
        () =>
          expect(outlineWalls('M0 0H10V5H5V10H0Z')).toEqual([
            [0, 0, 10, 0],
            [10, 0, 10, 5],
            [10, 5, 5, 5],
            [5, 5, 5, 10],
            [5, 10, 0, 10],
            [0, 10, 0, 0],
          ]),
      ],
      ['a slanted line', () => expect(outlineWalls('M0 0L10 10')).toEqual([[0, 0, 10, 10]])],
      ['relative commands', () => expect(outlineWalls('m0 0h10')).toBeNull()],
    ])
  })
})
