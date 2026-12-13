// Drawing a map's floor plan in the app against the in-memory HomeBox: it opens the map's SVG source as shapes, adds,
// changes, turns and deletes shapes and a picture, undoes, and saves the SVG and a PNG in place of the old ones; a map
// with only a picture opens it as one picture to draw over.
import { multiAssert } from '@funktechno/multi-assert'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../../App.vue'
import { HomeBoxClient } from '../../homebox/client.ts'
import { seed } from '../../homebox/seed.ts'
import { FakeHomeBox } from '../../homebox/__tests__/fakeHomeBox.ts'
import { planDrawing, planSvg, type Plan } from '../backdrop.ts'
import { PLAN_TITLE, SOURCE_TITLE, parseDrawing, type Drawing } from '../drawing.ts'
import { TOKEN_KEY, type MapEnv } from '../useMap.ts'
import { headerSize } from '../pictures.ts'
import { PLAN } from './plan.ts'

/** A PNG's signature and header, 40 by 20 pixels: all the app reads of one. */
const PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 40, 0, 0, 0, 20,
])
const SMALL: Plan = {
  width: PLAN.width,
  height: PLAN.height,
  rooms: [{ id: 'shop', path: 'M0 0H300V200H0Z', lx: 150, ly: 180, label: 'Shop' }],
  doors: [{ x: 298, y: 50, w: 4, h: 40 }],
  open: [{ x: 0, y: 195, w: 100, h: 10 }],
}

function env(): MapEnv & { drawn: string[] } {
  const store = new Map([[TOKEN_KEY, 'Bearer fake-session']])
  const e = {
    location: { hash: '' },
    storage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    replaceHash: (h: string) => void (e.location.hash = h),
    mapBase: 'http://map.test/',
    drawn: [] as string[],
    // A canvas is not there in tests: the "PNG" is its first bytes, and the SVG it was drawn from is kept.
    renderPng: async (svg: string) => {
      e.drawn.push(svg)
      return new Blob([PNG], { type: 'image/png' })
    },
  }
  return e
}

const mounted: VueWrapper[] = []
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))

async function setup(backdrop: 'source' | 'png') {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  const map = { name: 'Floorspace', width: PLAN.width, height: PLAN.height }
  await seed(
    api,
    PLAN.racks.filter((r) => r.id === 'A'),
    backdrop === 'source'
      ? { map: { ...map, backdrop: { title: PLAN_TITLE, svg: planSvg(SMALL), png: PNG } } }
      : { map },
  )
  if (backdrop === 'png')
    await api.attach(hb.byPath('Floorspace')!.id, new Blob([PNG]), 'photo.png', {
      title: 'Photo of the floor',
      primary: true,
    })
  const e = env()
  const w = mount(App, {
    props: { api: new HomeBoxClient('', hb.fetch), env: e, homeboxUi: '' },
    attachTo: document.body,
  })
  mounted.push(w)
  await flushPromises()
  return { hb, api, w, e }
}

const click = async (w: VueWrapper, sel: string) => {
  await w.find(sel).trigger('click')
  await flushPromises()
}
const type = async (w: VueWrapper, sel: string, value: string) => {
  const input = w.find(sel)
  await input.setValue(value)
  await input.trigger('change')
  await flushPromises()
}
const shapes = (w: VueWrapper) => w.findAll('.drawing [data-shape]')

/** The floor plan files on the map's location, and the drawing its SVG source holds. */
async function saved(
  hb: FakeHomeBox,
  api: HomeBoxClient,
): Promise<{ titles: string[][]; drawing: Drawing }> {
  const root = hb.byPath('Floorspace')!
  const files = root.attachments ?? []
  const source = files.find((a) => a.title === SOURCE_TITLE)!
  const text = await (await api.attachment(root.id, source.id)).text()
  return {
    titles: files.map((a) => [a.title, a.type, String(a.primary), a.mimeType]),
    drawing: parseDrawing(text, PLAN.width, PLAN.height),
  }
}

describe('drawing the floor plan', () => {
  it('opens the source as shapes, edits them and a picture, and saves the SVG and a PNG in place of the old', async () => {
    const { hb, api, w, e } = await setup('source')
    await click(w, '[data-draw="begin"]')
    const opened = shapes(w).length
    await click(w, '[data-add="wall"]')
    const afterWall = shapes(w).length
    await type(w, '[data-field="x1"]', '10')
    await click(w, '[data-add="room"]')
    await type(w, '[data-turn="number"]', '30')
    await click(w, '[data-turn="90"]')
    await click(w, '[data-add="label"]')
    await type(w, '[data-field="text"]', 'Bookcases')
    // A picture from the computer.
    const file = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"/>'],
      'couch.svg',
      {
        type: 'image/svg+xml',
      },
    )
    const input = w.find('[data-add="picture"]')
    Object.defineProperty(input.element, 'files', { value: [file] })
    await input.trigger('change')
    await flushPromises()
    const name = w.find('[data-shape-name]').text()
    await click(w, '[data-add="bench"]')
    await click(w, '[data-draw="undo"]')
    const afterUndo = shapes(w).length
    const list = w.findAll('.pending li').map((li) => li.text())
    await click(w, '[data-draw="save"]')
    const after = await saved(hb, api)
    const last = after.drawing.shapes.slice(-4)
    multiAssert([
      ['opened every shape', () => expect(opened).toBe(planDrawing(SMALL).shapes.length)],
      ['a wall added', () => expect(afterWall).toBe(opened + 1)],
      ['picture picked', () => expect(name).toBe('Picture')],
      ['undone', () => expect(afterUndo).toBe(opened + 4)],
      ['listed', () => expect(list).toEqual(['4 shapes added'])],
      [
        'files replaced',
        () =>
          expect(after.titles).toEqual([
            [PLAN_TITLE, 'photo', 'true', 'image/png'],
            [SOURCE_TITLE, 'attachment', 'false', 'text/plain; charset=utf-8'],
          ]),
      ],
      ['PNG drawn from the SVG', () => expect(e.drawn[0]).toContain('Bookcases')],
      ['wall end typed', () => expect(last[0]).toMatchObject({ kind: 'wall', x1: 10 })],
      [
        'room turned',
        () => expect(last[1]).toMatchObject({ kind: 'box', style: 'room', rotate: 120 }),
      ],
      ['label', () => expect(last[2]).toMatchObject({ kind: 'label', text: 'Bookcases' })],
      [
        'picture, its proportions kept',
        () => {
          const p = last[3]!
          expect(p.kind === 'picture' && [p.href.slice(0, 26), p.w / p.h]).toEqual([
            'data:image/svg+xml;base64,',
            2,
          ])
        },
      ],
      ['editor closed', () => expect(w.find('.drawing').exists()).toBe(false)],
    ])
  })

  it('opens a map that has only a picture as that picture, and leaves the picture in HomeBox', async () => {
    const { hb, api, w } = await setup('png')
    await click(w, '[data-draw="begin"]')
    const kinds = shapes(w).map((s) => s.attributes('data-kind'))
    const picture = w.find('.drawing [data-kind="picture"] image')
    await click(w, '[data-add="dashed"]')
    await click(w, '[data-draw="save"]')
    const after = await saved(hb, api)
    multiAssert([
      ['one picture', () => expect(kinds).toEqual(['picture'])],
      [
        'as wide as the map, its proportions kept',
        () =>
          expect([picture.attributes('width'), picture.attributes('height')].map(Number)).toEqual([
            PLAN.width,
            PLAN.width / 2,
          ]),
      ],
      [
        'own picture kept, floor plan added',
        () =>
          expect(after.titles.map((t) => t[0])).toEqual([
            'Photo of the floor',
            PLAN_TITLE,
            SOURCE_TITLE,
          ]),
      ],
      [
        'saved shapes',
        () => expect(after.drawing.shapes.map((s) => s.kind)).toEqual(['picture', 'wall']),
      ],
    ])
  })

  it('keeps the other editors and the map picker out while drawing, and drops the drawing on cancel', async () => {
    const { w } = await setup('source')
    await click(w, '[data-draw="begin"]')
    const racksShown = w.find('nav.racks').exists()
    await click(w, '[data-add="wall"]')
    await click(w, '[data-draw="cancel"]')
    multiAssert([
      ['rack buttons hidden', () => expect(racksShown).toBe(false)],
      ['closed', () => expect(w.find('.drawing').exists()).toBe(false)],
      ['buttons back', () => expect(w.find('[data-layout="begin"]').exists()).toBe(true)],
    ])
  })

  it('adds furniture and an odd shape, bends the shape, and saves both', async () => {
    const { hb, api, w } = await setup('source')
    await click(w, '[data-draw="begin"]')
    await click(w, '[data-furniture="sofa"]')
    const sofa = w.find('.drawing [data-kind="item"] image').attributes('href') ?? ''
    const sofaName = w.find('[data-shape-name]').text()
    await type(w, '[data-turn="number"]', '90')
    await click(w, '[data-add="outline"]')
    const handles = w.findAll('.handles [data-handle^="p"]').length
    await type(w, '[data-corner="0x"]', '12')
    await click(w, '[data-corner-add]')
    await type(w, '[data-field="outline-style"]', 'wall')
    await click(w, '[data-add="round"]')
    await click(w, '[data-draw="save"]')
    const last = (await saved(hb, api)).drawing.shapes.slice(-3)
    multiAssert([
      ['sofa drawn for its size', () => expect(sofa.startsWith('data:image/svg+xml')).toBe(true)],
      ['sofa picked', () => expect(sofaName).toBe('Sofa')],
      ['a handle per corner', () => expect(handles).toBe(6)],
      [
        'sofa saved',
        () => expect(last[0]).toMatchObject({ kind: 'item', piece: 'sofa', rotate: 90 }),
      ],
      [
        'odd shape saved',
        () => {
          const o = last[1]!
          expect(o.kind === 'outline' && [o.points.length, o.points[0]![0], o.style]).toEqual([
            7,
            12,
            'wall',
          ])
        },
      ],
      ['round saved', () => expect(last[2]).toMatchObject({ kind: 'box', style: 'round' })],
    ])
  })

  it("reads a picture's size from its file header", () => {
    const gif = new Uint8Array([71, 73, 70, 56, 57, 97, 30, 0, 15, 0])
    // A JPEG: start, an APP0 segment of 4 bytes, then a start-of-frame giving 12 high and 34 wide.
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 12, 0, 34, 3,
    ])
    multiAssert([
      ['PNG', () => expect(headerSize(PNG)).toEqual({ w: 40, h: 20 })],
      ['GIF', () => expect(headerSize(gif)).toEqual({ w: 30, h: 15 })],
      ['JPEG', () => expect(headerSize(jpeg)).toEqual({ w: 34, h: 12 })],
      ['not a picture', () => expect(headerSize(new Uint8Array([1, 2, 3]))).toBeNull()],
    ])
  })

  it('changes the map size while drawing, not under the racks, and saves it', async () => {
    const { hb, w } = await setup('source')
    await click(w, '[data-draw="begin"]')
    await type(w, '[data-map-size="width"]', '30')
    const clamped = (w.find('[data-map-size="width"]').element as HTMLInputElement).value
    await type(w, '[data-map-size="width"]', '1200')
    await type(w, '[data-map-size="height"]', '700')
    const list = w.findAll('.pending li').map((li) => li.text())
    await click(w, '[data-draw="save"]')
    const root = hb.byPath('Floorspace')!
    const num = (n: string) => root.fields.find((f) => f.name === n)?.numberValue
    multiAssert([
      ['not under the racks', () => expect(Number(clamped)).toBeGreaterThanOrEqual(100)],
      ['listed', () => expect(list).toContain('Map size 1200 × 700')],
      ['saved', () => expect([num('map_width'), num('map_height')]).toEqual([1200, 700])],
    ])
  })
})
