// Laying out the map in the app against the in-memory HomeBox: moving and sizing a rack, adding and naming one, undo,
// a name that stops the save, saving, and a rack that cannot be deleted while it holds bins.
import { multiAssert } from '@funktechno/multi-assert'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../../App.vue'
import { HomeBoxClient } from '../../homebox/client.ts'
import { RACK_BOX, numbersOf } from '../../homebox/mapFields.ts'
import { seed } from '../../homebox/seed.ts'
import { FakeHomeBox } from '../../homebox/__tests__/fakeHomeBox.ts'
import { PLAN } from './plan.ts'
import { TOKEN_KEY, type MapEnv } from '../useMap.ts'

function env(hash: string): MapEnv {
  const store = new Map([[TOKEN_KEY, 'Bearer fake-session']])
  const e: MapEnv = {
    location: { hash },
    storage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    },
    replaceHash: (h) => void (e.location.hash = h),
    mapBase: 'http://map.test/',
  }
  return e
}

const mounted: VueWrapper[] = []
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))

async function setup() {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  await seed(
    api,
    PLAN.racks.filter((r) => r.id === 'A' || r.id === 'B'),
  )
  const w = mount(App, {
    props: { api: new HomeBoxClient('', hb.fetch), env: env('#A'), homeboxUi: '' },
    attachTo: document.body,
  })
  mounted.push(w)
  await flushPromises()
  return { hb, w }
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

describe('laying out the map', () => {
  it('moves and sizes a rack, adds and names one, undoes a step, and saves to HomeBox', async () => {
    const { hb, w } = await setup()
    const rackA = hb.byPath('Floorspace', 'Rack A')!
    const was = numbersOf(rackA.fields, RACK_BOX)!
    await click(w, '[data-layout="begin"]')
    const chipsHidden = !w.find('[data-rack-chip="A"]').exists()
    await w
      .find(`[data-key="${rackA.id}"]`)
      .trigger('keydown', { key: 'ArrowRight', shiftKey: true })
    await type(w, '[data-box="w"]', String(was.w - 20))
    await click(w, '[data-layout="add"]')
    await type(w, '[data-rack-name]', 'B')
    const clash = w.findAll('.layout-bar .error').map((p) => p.text())
    const saveBlocked = w.find('[data-layout="save"]').attributes('disabled') !== undefined
    await type(w, '[data-rack-name]', 'Q')
    await type(w, '[data-rack-levels]', '5')
    await click(w, '[data-layout="undo"]')
    const listed = w.findAll('.pending li').map((l) => l.text())
    await click(w, '[data-layout="save"]')
    const rackQ = hb.byPath('Floorspace', 'Rack Q')
    multiAssert([
      ['chips hidden while laying out', () => expect(chipsHidden).toBe(true)],
      ['clash named', () => expect(clash).toEqual(['Two racks are called B.'])],
      ['clash blocks the save', () => expect(saveBlocked).toBe(true)],
      [
        'listed',
        () => expect(listed).toEqual(['Rack A: moved, resized', 'Rack Q: added, 3 shelves']),
      ],
      [
        'A moved and narrower',
        () =>
          expect(numbersOf(hb.entities.get(rackA.id)!.fields, RACK_BOX)).toMatchObject({
            x: was.x + 10,
            w: was.w - 20,
          }),
      ],
      [
        'Q made with three shelves',
        () => expect(hb.namesUnder(rackQ?.id)).toEqual(['Q0', 'Q1', 'Q2']),
      ],
      ['done laying out', () => expect(w.find('[data-layout="save"]').exists()).toBe(false)],
      ['Q on the plan', () => expect(w.find('.plan [data-rack="Q"]').exists()).toBe(true)],
    ])
  })

  it('will not delete a rack that holds bins, and writes nothing', async () => {
    const { hb, w } = await setup()
    await click(w, '[data-layout="begin"]')
    await click(w, '[data-layout="remove"]')
    const writes = hb.writes().length
    await click(w, '[data-layout="save"]')
    multiAssert([
      ['said why', () => expect(w.find('.error').text()).toContain('A still holds things')],
      ['nothing written', () => expect(hb.writes()).toHaveLength(writes)],
      ['still laying out', () => expect(w.find('[data-layout="save"]').exists()).toBe(true)],
    ])
  })

  it('makes a new map from a name and a size, shows it, and will not repeat a name', async () => {
    const { hb, w } = await setup()
    await click(w, '[data-map="new"]')
    await type(w, '[data-map-name]', 'Garage')
    await type(w, '[data-map-width]', '50')
    await type(w, '[data-map-height]', '600')
    await w.find('form.new-map').trigger('submit')
    await flushPromises()
    const root = hb.byPath('Garage')!
    const num = (n: string) => root.fields.find((f) => f.name === n)
    const shown = w.find('h1').text()
    await click(w, '[data-map="new"]')
    await type(w, '[data-map-name]', 'garage')
    await w.find('form.new-map').trigger('submit')
    await flushPromises()
    multiAssert([
      [
        'made, size within limits',
        () =>
          expect([num('map_width')?.numberValue, num('map_height')?.numberValue]).toEqual([
            100, 600,
          ]),
      ],
      ['sizes shown as text for HomeBox', () => expect(num('map_width')?.textValue).toBe('100')],
      ['shown at once', () => expect(shown).toBe('Garage storage')],
      ['name not repeated', () => expect(w.find('.error').text()).toContain('already a map')],
    ])
  })
})
