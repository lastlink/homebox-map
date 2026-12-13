// The editor in the app against the in-memory HomeBox: moving, adding, renaming and saving bins, the questions it
// asks before saving, and live updates from HomeBox.
import { multiAssert } from '@funktechno/multi-assert'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../../App.vue'
import { HomeBoxClient } from '../../homebox/client.ts'
import { placementOf } from '../../homebox/placement.ts'
import { seed } from '../../homebox/seed.ts'
import { FakeHomeBox, LOCATION } from '../../homebox/__tests__/fakeHomeBox.ts'
import { DEFAULT_W } from '../draft.ts'
import { PLAN } from './plan.ts'
import { TOKEN_KEY, type MapEnv } from '../useMap.ts'

function env(hash: string): MapEnv & { fire: () => void } {
  let listener: (() => void) | null = null
  const store = new Map([[TOKEN_KEY, 'Bearer fake-session']])
  const e = {
    location: { hash },
    storage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    replaceHash: (h: string) => void (e.location.hash = h),
    mapBase: 'http://map.test/',
    openEvents: (_token: string, onChange: () => void) => {
      listener = onChange
      return () => (listener = null)
    },
    fire: () => listener?.(),
  }
  return e
}

// Mounted into the page so focus can be checked; unmounted after each test.
const mounted: VueWrapper[] = []
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))

async function setup(hash = '#A') {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  hb.add('Garage', LOCATION)
  await seed(
    api,
    PLAN.racks.filter((r) => r.id === 'A' || r.id === 'B'),
  )
  const e = env(hash)
  const w = mount(App, {
    props: { api: new HomeBoxClient('', hb.fetch), env: e, homeboxUi: '' },
    attachTo: document.body,
  })
  mounted.push(w)
  await flushPromises()
  return { hb, api, w, e }
}

const id = (hb: FakeHomeBox, ...path: string[]) => hb.byPath('Floorspace', 'Rack A', ...path)!.id
const click = async (w: VueWrapper, sel: string) => {
  await w.find(sel).trigger('click')
  await flushPromises()
}
const pending = (w: VueWrapper) => w.findAll('.pending li').map((l) => l.text())

describe('editing a rack', () => {
  it('moves a bin, adds and names another, undoes a step, and saves to HomeBox', async () => {
    const { hb, w } = await setup()
    const glue = id(hb, 'A1', 'Bin A1-1')
    await click(w, '[data-edit="begin"]')
    const chipsLocked = w.find('[data-rack-chip="B"]').attributes('disabled') !== undefined
    await click(w, `[data-bin="${glue}"]`)
    await w.find(`[data-bin="${glue}"]`).trigger('keydown', { key: 'ArrowUp' })
    await flushPromises()
    const width = w.find('[data-width="number"]')
    await width.setValue('100')
    await width.trigger('change')
    await click(w, '[data-edit="undo"]')
    await click(w, '[data-add="0"]')
    const name = w.find('.panel .name input')
    await name.setValue('Spare casters')
    await name.trigger('change')
    const before = pending(w)
    await click(w, '[data-edit="save"]')
    const moved = hb.entities.get(glue)!
    const added = hb.byPath('Floorspace', 'Rack A', 'A0', 'Spare casters')
    multiAssert([
      ['rack buttons locked', () => expect(chipsLocked).toBe(true)],
      [
        'listed before saving',
        () => expect(before).toEqual(['Bin A1-1: moved to A2', 'Spare casters: added on A0']),
      ],
      ['moved up a shelf', () => expect(moved.parent?.id).toBe(id(hb, 'A2'))],
      ['width undone', () => expect(placementOf(moved.fields)!.w).toBe(60)],
      ['first on A2', () => expect(placementOf(moved.fields)!.x).toBe(0)],
      ['new bin made', () => expect(added).toBeDefined()],
      [
        'new bin placed',
        () => expect(placementOf(added!.fields)).toMatchObject({ level: 0, x: 0, w: DEFAULT_W }),
      ],
      ['out of edit mode', () => expect(w.find('[data-edit="begin"]').exists()).toBe(true)],
      [
        'shown on A2',
        () => expect(w.find(`.shelf[data-level="2"] [data-bin="${glue}"]`).exists()).toBe(true),
      ],
      ['new bin picked', () => expect(w.find('.panel h2').text()).toBe('Spare casters')],
    ])
  })

  it('reorders a shelf, sets a width with the slider as one step, and takes any number of bins', async () => {
    const { hb, w } = await setup()
    const [b1, b2, b3] = ['Bin A1-1', 'Bin A1-2', 'Bin A1-3'].map((n) => id(hb, 'A1', n)) as [
      string,
      string,
      string,
    ]
    await click(w, '[data-edit="begin"]')
    await click(w, `[data-bin="${b2}"]`)
    await w.find(`[data-bin="${b2}"]`).trigger('keydown', { key: 'ArrowLeft' })
    await flushPromises()
    const slider = w.find('[data-width="slider"]')
    for (const v of ['70', '90', '120']) await slider.setValue(v)
    const wide = (w.find(`[data-bin="${b2}"]`).element as HTMLElement).style.getPropertyValue('--w')
    await click(w, '[data-edit="undo"]')
    const afterUndo = placementOf(hb.entities.get(b2)!.fields)!.w
    const draftWidth = (w.find(`[data-bin="${b2}"]`).element as HTMLElement).style.getPropertyValue(
      '--w',
    )
    for (let i = 0; i < 9; i++) await click(w, '[data-add="1"]')
    const row = w.findAll('.shelf[data-level="1"] .row .bin').map((b) => b.attributes('data-bin'))
    const before = pending(w)
    await click(w, '[data-edit="save"]')
    const order = [b1, b2, b3].map((b) => placementOf(hb.entities.get(b)!.fields)!.x)
    multiAssert([
      ['reordered on the page', () => expect(row.slice(0, 3)).toEqual([b2, b1, b3])],
      ['twelve on the shelf', () => expect(row).toHaveLength(12)],
      ['slider drawn live', () => expect(wide).toBe('120')],
      ['one undo for the slide', () => expect([draftWidth, afterUndo]).toEqual(['60', 60])],
      [
        'listed',
        () =>
          expect(before.slice(0, 2)).toEqual([
            'Bin A1-1: moved along the shelf',
            'Bin A1-2: moved along the shelf',
          ]),
      ],
      ['saved in the new order', () => expect(order).toEqual([1, 0, 2])],
      [
        'all made',
        () => expect(hb.namesUnder(id(hb, 'A1')).filter((n) => n === 'New bin')).toHaveLength(9),
      ],
    ])
  })

  it('keeps the keyboard on a bin moved to another shelf', async () => {
    const { hb, w } = await setup()
    const glue = id(hb, 'A1', 'Bin A1-1')
    await click(w, '[data-edit="begin"]')
    const el = () => w.find(`[data-bin="${glue}"]`).element as HTMLElement
    el().focus()
    await w.find(`[data-bin="${glue}"]`).trigger('keydown', { key: 'ArrowUp' })
    await flushPromises()
    multiAssert([
      [
        'on A2',
        () => expect(w.find(`.shelf[data-level="2"] [data-bin="${glue}"]`).exists()).toBe(true),
      ],
      ['focused', () => expect(document.activeElement).toBe(el())],
    ])
  })

  it('asks before saving over a change someone made meanwhile, and can save over it', async () => {
    const { hb, api, w } = await setup()
    const b2 = id(hb, 'A1', 'Bin A1-2')
    await click(w, '[data-edit="begin"]')
    await w.find(`[data-bin="${b2}"]`).trigger('keydown', { key: 'ArrowLeft' })
    await api.update(hb.entities.get(b2)!, hb.entities.get(b2)!.fields, {
      name: 'Renamed elsewhere',
    })
    const x = placementOf(hb.entities.get(b2)!.fields)!.x
    await click(w, '[data-edit="save"]')
    await flushPromises()
    const asked = w.find('.conflict').text()
    const unchanged = placementOf(hb.entities.get(b2)!.fields)!.x
    await click(w, '[data-edit="force"]')
    multiAssert([
      ['asked', () => expect(asked).toContain('Someone changed Bin A1-2 in HomeBox')],
      ['nothing written before the answer', () => expect(unchanged).toBe(x)],
      ['saved after it', () => expect(placementOf(hb.entities.get(b2)!.fields)!.x).toBe(0)],
    ])
  })

  it('refuses to delete a bin that still holds things, and keeps the edit', async () => {
    const { hb, w } = await setup()
    const glue = id(hb, 'A1', 'Bin A1-1')
    await click(w, '[data-edit="begin"]')
    await click(w, `[data-bin="${glue}"]`)
    await click(w, '[data-act="remove"]')
    await click(w, '[data-edit="save"]')
    multiAssert([
      [
        'explained',
        () => expect(w.find('.error').text()).toContain('Bin A1-1 still holds things in HomeBox'),
      ],
      ['still there', () => expect(hb.entities.has(glue)).toBe(true)],
      ['still editing', () => expect(w.find('[data-edit="save"]').exists()).toBe(true)],
    ])
  })

  it('brings a HomeBox location from elsewhere onto a shelf as a bin', async () => {
    const { hb, w } = await setup()
    const garage = hb.byPath('Garage')!.id
    await click(w, '[data-edit="begin"]')
    await w.find('.move-in select').setValue(garage)
    await w.findAll('.move-in select')[1]!.setValue('2')
    await w.find('.move-in').trigger('submit')
    await flushPromises()
    const listed = pending(w)
    await click(w, '[data-edit="save"]')
    multiAssert([
      ['listed', () => expect(listed).toEqual(['Garage: brought onto A2'])],
      ['moved under A2', () => expect(hb.entities.get(garage)!.parent?.id).toBe(id(hb, 'A2'))],
      ['placed', () => expect(placementOf(hb.entities.get(garage)!.fields)?.level).toBe(2)],
    ])
  })

  it("shows others' changes as they happen, and only notes them during an edit", async () => {
    const { hb, w, e } = await setup()
    hb.add('Late bin', LOCATION, id(hb, 'A0'))
    e.fire()
    await new Promise((r) => setTimeout(r, 450))
    await flushPromises()
    const shown = w.find('.front').text().includes('Late bin')
    await click(w, '[data-edit="begin"]')
    e.fire()
    await new Promise((r) => setTimeout(r, 450))
    await flushPromises()
    multiAssert([
      ['reloaded', () => expect(shown).toBe(true)],
      [
        'noted while editing',
        () =>
          expect(w.find('.edit-bar .note').text()).toContain(
            'HomeBox changed while you were editing',
          ),
      ],
    ])
  })
})
