// Editing a rack's bins: their order on a shelf, any number of them, their widths, undo, and the list of changes to save.
import { multiAssert } from '@funktechno/multi-assert'
import { describe, expect, it } from 'vitest'
import * as D from '../draft.ts'
import type { PlanRack } from '../model.ts'

const rack: PlanRack = { id: 'A', name: 'Rack A', x: 300, y: 10, w: 200, h: 60, levels: 3 }
const p = (level: number, x: number, w: number) => ({ level, x, y: 14, w, h: 52 })
const start = D.draftFrom([
  { id: 'b1', name: 'Bin 1', level: 1, placement: p(1, 300, 50) },
  { id: 'b2', name: 'Bin 2', level: 1, placement: p(1, 400, 50) },
  { id: 'b3', name: 'Loose', level: 0, placement: null },
])

describe('a rack edit', () => {
  it('puts a bin anywhere in a shelf order, numbering that shelf again', () => {
    const first = D.move(rack, start, 'b2', 1, 0)
    const up = D.move(rack, start, 'b1', 2, 5)
    const order = (d: D.Draft, level: number) => D.shelfOf(d, level).map((b) => b.id)
    multiAssert([
      ['b2 first', () => expect(order(first, 1)).toEqual(['b2', 'b1'])],
      ['numbered', () => expect([first.b2!.placement!.x, first.b1!.placement!.x]).toEqual([0, 1])],
      ['width kept', () => expect(first.b2!.placement!.w).toBe(50)],
      ['onto the empty top shelf', () => expect(order(up, 2)).toEqual(['b1'])],
      ['the shelf it left keeps its order', () => expect(up.b2!.placement!.x).toBe(400)],
      ['no higher than the top', () => expect(D.move(rack, start, 'b1', 9, 0).b1!.level).toBe(2)],
      ['no lower than the floor', () => expect(D.move(rack, start, 'b1', -1, 0).b1!.level).toBe(0)],
      ['where it already is', () => expect(D.move(rack, start, 'b1', 1, 0)).toBe(start)],
    ])
  })

  it('adds as many bins as you like at the end of a shelf, each the usual width', () => {
    let d = start
    for (let i = 0; i < 12; i++) d = D.addBin(rack, d, 1, `New ${i}`).draft
    const row = D.shelfOf(d, 1)
    multiAssert([
      ['all there', () => expect(row).toHaveLength(14)],
      ['after the last', () => expect(row[2]!.placement!.x).toBe(401)],
      ['in the order added', () => expect(row[row.length - 1]!.name).toBe('New 11')],
      ['usual width', () => expect(row[row.length - 1]!.placement!.w).toBe(D.DEFAULT_W)],
    ])
  })

  it('sets a width in whole units within the limits', () => {
    multiAssert([
      ['set', () => expect(D.resize(start, 'b1', 87.4).b1!.placement!.w).toBe(87)],
      ['not below', () => expect(D.resize(start, 'b1', 1).b1!.placement!.w).toBe(D.MIN_W)],
      ['not above', () => expect(D.resize(start, 'b1', 1e6).b1!.placement!.w).toBe(D.MAX_W)],
      ['same width changes nothing', () => expect(D.resize(start, 'b1', 50)).toBe(start)],
      ['a bin off the map has none', () => expect(D.resize(start, 'b3', 80)).toBe(start)],
    ])
  })

  it('lists what a save writes, and nothing after undoing back to the start', () => {
    const h = new D.EditHistory(start)
    h.push(D.move(rack, h.current, 'b1', 2, 0))
    h.push(D.resize(h.current, 'b1', 80))
    h.push(D.update(h.current, 'b2', { name: 'Screws' }))
    const added = D.addBin(rack, h.current, 1, 'New bin')
    h.push(added.draft)
    h.push(D.place(rack, h.current, 'b3', 0))
    h.push(D.remove(h.current, 'b2'))
    const list = D.changes(h.start, h.current)
    const byId = Object.fromEntries(list.map((c) => [c.id, c]))
    const steps = [h.undo(), h.undo(), h.undo(), h.undo(), h.undo()].length
    const back = D.changes(h.start, h.undo())
    multiAssert([
      [
        'moved to another shelf and widened',
        () => expect(byId.b1!.what).toEqual(['level', 'placement', 'width']),
      ],
      ['deleted wins over renamed', () => expect(byId.b2!.kind).toBe('delete')],
      ['added', () => expect(byId[added.id]!.kind).toBe('create')],
      [
        'new bin after the last',
        () => expect(byId[added.id]!.bin.placement).toMatchObject({ level: 1, x: 401 }),
      ],
      ['loose bin placed', () => expect(byId.b3!.what).toEqual(['placement'])],
      ['four changes', () => expect(list).toHaveLength(4)],
      ['undone', () => expect([steps, back]).toEqual([5, []])],
      ['nothing left to undo', () => expect(h.canUndo).toBe(false)],
    ])
  })

  it('counts a drag as one step of undo', () => {
    const h = new D.EditHistory(start)
    h.push(D.move(rack, h.current, 'b1', 1, 1))
    h.replace(D.move(rack, h.current, 'b1', 2, 0))
    h.replace(D.move(rack, h.current, 'b1', 1, 0))
    const moved = h.current.b1!.placement!.x
    h.undo()
    multiAssert([
      ['last place', () => expect(moved).toBe(0)],
      ['one undo goes back to the start', () => expect(h.current.b1!.placement!.x).toBe(300)],
    ])
  })

  it('drops a new bin outright, and marks a HomeBox bin for deletion', () => {
    const added = D.addBin(rack, start, 2, 'New bin')
    const gone = D.remove(added.draft, added.id)
    multiAssert([
      ['new bin gone', () => expect(gone[added.id]).toBeUndefined()],
      ['no changes', () => expect(D.changes(start, gone)).toEqual([])],
      ['existing marked', () => expect(D.remove(start, 'b1').b1!.removed).toBe(true)],
    ])
  })
})
