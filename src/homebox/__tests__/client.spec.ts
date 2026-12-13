// The HomeBox client against the in-memory fake: sign-in, listings and the full-replace PUT.
import { multiAssert } from '@funktechno/multi-assert'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeBoxClient, HomeBoxError, toUpdate } from '../client.ts'
import { withPlacement } from '../placement.ts'
import { FakeHomeBox, ITEM, LOCATION } from './fakeHomeBox.ts'

async function signedIn() {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  return { hb, api }
}

describe('HomeBox client', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('calls the global fetch the way a browser allows', async () => {
    // Browsers throw "Illegal invocation" when fetch runs with any this but the window.
    vi.stubGlobal('fetch', function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation')
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }))
    })
    expect(await new HomeBoxClient('').entityTypes()).toEqual([])
  })

  it('refuses calls before sign-in, and sends the session token after', async () => {
    const hb = new FakeHomeBox()
    const api = new HomeBoxClient('', hb.fetch)
    const before = await api.entityTypes().catch((e: unknown) => e)
    const token = await api.login('member@example.test', 'not-a-real-password')
    multiAssert([
      ['401 before', () => expect(before).toBeInstanceOf(HomeBoxError)],
      ['status kept', () => expect((before as HomeBoxError).status).toBe(401)],
      ['token as given', () => expect(token).toBe('Bearer fake-session')],
    ])
    expect(await api.entityTypes()).toEqual([LOCATION, ITEM])
  })

  it('lists child items by default and child locations when asked', async () => {
    const { hb, api } = await signedIn()
    const shelf = hb.add('A1', LOCATION)
    hb.add('Bin A1-1', LOCATION, shelf.id)
    hb.add('Tape', ITEM, shelf.id)
    const items = await api.children(shelf.id)
    const locations = await api.children(shelf.id, { locations: true })
    multiAssert([
      ['items', () => expect(items.map((e) => e.name)).toEqual(['Tape'])],
      ['locations', () => expect(locations.map((e) => e.name)).toEqual(['Bin A1-1'])],
    ])
  })

  it('writes fields with a PUT that sends every other property back unchanged', async () => {
    const { hb, api } = await signedIn()
    const shelf = hb.add('A1', LOCATION)
    const bin = hb.add('Bin A1-1', LOCATION, shelf.id)
    Object.assign(bin, {
      description: 'Red lid',
      notes: 'Top of the pile',
      quantity: 2,
      serialNumber: 'SN-1',
      tags: [{ id: 't1' }],
    })
    const before = await api.entity(bin.id)
    const placement = { level: 1, x: 310, y: 15, w: 55, h: 56 }
    await api.setFields(before, withPlacement(before.fields, placement))
    const after = await api.entity(bin.id)
    const [put] = hb.writes()
    const body = put!.body!
    multiAssert([
      [
        'one PUT',
        () =>
          expect(hb.writes().map((c) => `${c.method} ${c.path}`)).toEqual([
            `PUT /entities/${bin.id}`,
          ]),
      ],
      ['parent sent', () => expect(body.parentId).toBe(shelf.id)],
      ['tags sent', () => expect(body.tagIds).toEqual(['t1'])],
      ['type sent', () => expect(body.entityTypeId).toBe(LOCATION.id)],
      ['description kept', () => expect(after.description).toBe('Red lid')],
      ['notes kept', () => expect(after.notes).toBe('Top of the pile')],
      ['quantity kept', () => expect(after.quantity).toBe(2)],
      ['serial kept', () => expect(after.serialNumber).toBe('SN-1')],
      [
        'fields written',
        () =>
          expect(after.fields.map((f) => [f.name, f.numberValue])).toContainEqual(['map_x', 310]),
      ],
    ])
  })

  it('builds an update with every property HomeBox replaces, and no parent for a top-level entity', () => {
    const hb = new FakeHomeBox()
    const top = hb.add('Floorspace', LOCATION)
    const body = toUpdate(top, [])
    const replaced = Object.keys(top).filter(
      (k) => !['entityType', 'parent', 'tags', 'updatedAt'].includes(k),
    )
    multiAssert([
      ['no parentId', () => expect(body).not.toHaveProperty('parentId')],
      ['every property', () => expect(Object.keys(body)).toEqual(expect.arrayContaining(replaced))],
    ])
  })
})
