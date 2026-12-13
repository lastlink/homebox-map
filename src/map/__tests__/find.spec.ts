// Search in the app, bin labels, and a label's link opening the map at its bin, signed in or not.
import { multiAssert } from '@funktechno/multi-assert'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { decode } from './qr.ts'
import App from '../../App.vue'
import { HomeBoxClient } from '../../homebox/client.ts'
import { seed } from '../../homebox/seed.ts'
import { FakeHomeBox, ITEM, LOCATION } from '../../homebox/__tests__/fakeHomeBox.ts'
import { PLAN } from './plan.ts'
import { TOKEN_KEY, type MapEnv } from '../useMap.ts'

function env(hash: string, signedIn = true): MapEnv {
  const store = new Map(signedIn ? [[TOKEN_KEY, 'Bearer fake-session']] : [])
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

async function setup(hash: string | ((hb: FakeHomeBox) => string) = '', signedIn = true) {
  const hb = new FakeHomeBox()
  const api = new HomeBoxClient('', hb.fetch)
  await api.login('member@example.test', 'not-a-real-password')
  await seed(
    api,
    PLAN.racks.filter((r) => r.id === 'A'),
  )
  hb.add('Glue gun', ITEM, hb.add('Garage', LOCATION).id)
  const e = env(typeof hash === 'string' ? hash : hash(hb), signedIn)
  const w = mount(App, {
    props: { api: new HomeBoxClient('', hb.fetch), env: e, homeboxUi: 'http://hb.test' },
  })
  await flushPromises()
  return { hb, w, e }
}

const pause = () => new Promise((r) => setTimeout(r, 300))

describe('finding a thing in the app', () => {
  it('lists matches as you type, and Enter opens the bin with the thing marked', async () => {
    const { hb, w, e } = await setup()
    const input = w.find('input[role="combobox"]')
    await input.setValue('hot glue')
    await pause()
    await flushPromises()
    const listed = w.findAll('[role="option"]').map((o) => o.text())
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    const bin = hb.byPath('Floorspace', 'Rack A', 'A1', 'Bin A1-1')!
    const sticks = hb.byPath('Floorspace', 'Rack A', 'A1', 'Bin A1-1', 'Hot glue sticks')!
    multiAssert([
      ['listed', () => expect(listed).toEqual(['Hot glue sticksRack A, shelf 1, Bin A1-1'])],
      ['rack open', () => expect(w.find('.front h2').text()).toBe('Rack A')],
      ['bin picked', () => expect(w.find(`[data-bin="${bin.id}"]`).classes()).toContain('on')],
      ['thing marked', () => expect(w.find('.panel li.found').text()).toBe('Hot glue sticks')],
      [
        'marked for screen readers',
        () => expect(w.find('.panel li.found').attributes('aria-current')).toBe('true'),
      ],
      [
        'address',
        () => expect(e.location.hash).toBe(`#${hb.byPath('Floorspace')!.id}/A/${bin.id}`),
      ],
      ['closed', () => expect(w.find('[role="listbox"]').exists()).toBe(false)],
      ['found the right one', () => expect(sticks).toBeDefined()],
    ])
  })

  it('finds a thing on another map, and goes to that map', async () => {
    const { hb, w, e } = await setup()
    const api = new HomeBoxClient('', hb.fetch)
    await api.login('member@example.test', 'not-a-real-password')
    await seed(api, [{ id: 'S', x: 20, y: 20, w: 200, h: 40, levels: 2 }], {
      map: { name: 'Home', width: 400, height: 300 },
    })
    const bin = hb.byPath('Home', 'Rack S', 'S1', 'Bin S1-1')!
    hb.add('Sewing pins', ITEM, bin.id)
    // The open page reads HomeBox again, as it does on a live update.
    w.unmount()
    const again = mount(App, {
      props: { api: new HomeBoxClient('', hb.fetch), env: e, homeboxUi: 'http://hb.test' },
    })
    await flushPromises()
    const input = again.find('input[role="combobox"]')
    await input.setValue('sewing')
    await pause()
    await flushPromises()
    const listed = again.findAll('[role="option"]').map((o) => o.text())
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    multiAssert([
      [
        'names the map',
        () => expect(listed).toEqual(['Sewing pinsHome: Rack S, top shelf, Bin S1-1']),
      ],
      ['on Home', () => expect(again.find('h1').text()).toBe('Home storage')],
      [
        'picked',
        () =>
          expect(again.find(`.front [data-bin="${bin.id}"]`).attributes('aria-pressed')).toBe(
            'true',
          ),
      ],
      ['address', () => expect(e.location.hash).toBe(`#${hb.byPath('Home')!.id}/S/${bin.id}`)],
    ])
  })

  it('says where a thing off the map is', async () => {
    const { hb, w } = await setup()
    await w.find('input[role="combobox"]').setValue('glue gun')
    await pause()
    await flushPromises()
    await w.find('[role="option"]').trigger('mousedown')
    await flushPromises()
    const gun = hb.byPath('Garage', 'Glue gun')!
    multiAssert([
      [
        'notice',
        () => expect(w.find('.notice').text()).toContain('Glue gun: in garage, not on the map.'),
      ],
      [
        'link',
        () => expect(w.find('.notice a').attributes('href')).toBe(`http://hb.test/item/${gun.id}`),
      ],
    ])
  })

  it('says when nothing matches', async () => {
    const { w } = await setup()
    await w.find('input[role="combobox"]').setValue('unobtainium')
    await pause()
    await flushPromises()
    expect(w.find('[role="listbox"]').text()).toBe('Nothing in HomeBox matches “unobtainium”.')
  })

  it("prints a label per bin whose code is the bin's map link", async () => {
    const { hb, w } = await setup('#A')
    await w.find('[data-labels]').trigger('click')
    await flushPromises()
    const labels = w.findAll('.label')
    const first = hb.byPath('Floorspace', 'Rack A', 'A1', 'Bin A1-1')!
    const svg = labels[0]!.find('svg')
    multiAssert([
      [
        'three labels',
        () =>
          expect(labels.map((l) => l.find('b').text())).toEqual([
            'Bin A1-1',
            'Bin A1-2',
            'Bin A1-3',
          ]),
      ],
      ['shelf', () => expect(labels[0]!.find('.text span').text()).toBe('A1')],
      [
        'link',
        () =>
          expect(labels[0]!.attributes('data-url')).toBe(
            `http://map.test/#${hb.byPath('Floorspace')!.id}/A/${first.id}`,
          ),
      ],
      [
        'code reads as the link',
        () =>
          expect(
            decode(
              svg.find('path').attributes('d')!,
              Number(svg.attributes('viewBox')!.split(' ')[2]),
            ),
          ).toBe(`http://map.test/#${hb.byPath('Floorspace')!.id}/A/${first.id}`),
      ],
    ])
    await w.find('.bar button:last-of-type').trigger('click')
    expect(w.find('svg.plan').exists()).toBe(true)
  })

  it("opens at a label's bin after signing in", async () => {
    const out = await setup(
      (hb) => `#A/${hb.byPath('Floorspace', 'Rack A', 'A1', 'Bin A1-3')!.id}`,
      false,
    )
    const asked = out.w.find('form.sign-in').exists()
    await out.w.find('input[type="email"]').setValue('member@example.test')
    await out.w.find('input[type="password"]').setValue('not-a-real-password')
    await out.w.find('form').trigger('submit')
    await flushPromises()
    multiAssert([
      ['asked first', () => expect(asked).toBe(true)],
      ['rack', () => expect(out.w.find('.front h2').text()).toBe('Rack A')],
      ['bin', () => expect(out.w.find('.panel h2').text()).toBe('Bin A1-3')],
    ])
  })
})
