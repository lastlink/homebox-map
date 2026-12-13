// The viewer against the in-memory HomeBox, filled by the real seed: sign-in, the plan, a rack's front, a bin's items.
import { multiAssert } from '@funktechno/multi-assert'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import App from '../../App.vue'
import { HomeBoxClient } from '../../homebox/client.ts'
import { seed } from '../../homebox/seed.ts'
import { FakeHomeBox, LOCATION } from '../../homebox/__tests__/fakeHomeBox.ts'
import { PLAN } from './plan.ts'
import { TOKEN_KEY, type MapEnv } from '../useMap.ts'

function memoryEnv(
  hash = '',
  token: string | null = 'Bearer fake-session',
): MapEnv & { hashes: string[]; store: Map<string, string> } {
  const store = new Map<string, string>(token ? [[TOKEN_KEY, token]] : [])
  const hashes: string[] = []
  const env = {
    store,
    hashes,
    location: { hash },
    storage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    replaceHash: (h: string) => {
      hashes.push(h)
      env.location.hash = h
    },
  }
  return env
}

async function seeded(racks = PLAN.racks) {
  const hb = new FakeHomeBox()
  const setup = new HomeBoxClient('', hb.fetch)
  await setup.login('member@example.test', 'not-a-real-password')
  await seed(setup, racks)
  return hb
}

async function open(hb: FakeHomeBox, env: MapEnv) {
  const w = mount(App, {
    props: { api: new HomeBoxClient('', hb.fetch), env, homeboxUi: 'http://hb.test' },
  })
  await flushPromises()
  return w
}

describe('the map viewer', () => {
  it('shows every rack with its bin count, then a rack front, then a bin and its items', async () => {
    const hb = await seeded()
    const env = memoryEnv()
    const w = await open(hb, env)
    const rackA = w.find('[data-rack="A"]')
    const countB = w.find('[data-rack="B"]').attributes('aria-label')
    await rackA.trigger('click')
    await flushPromises()
    const bins = w.findAll('.front .bin')
    const first = hb.byPath('Floorspace', 'Rack A', 'A1', 'Bin A1-1')!
    await w.find(`[data-bin="${first.id}"]`).trigger('click')
    await flushPromises()
    multiAssert([
      ['all racks', () => expect(w.findAll('[data-rack]')).toHaveLength(PLAN.racks.length)],
      ['A has 3 bins', () => expect(rackA.attributes('aria-label')).toBe('Rack A, 3 bins')],
      ['B none', () => expect(countB).toBe('Rack B, 0 bins')],
      [
        'three bins on the front',
        () => expect(bins.map((b) => b.text())).toEqual(['Bin A1-1', 'Bin A1-2', 'Bin A1-3']),
      ],
      ['first bin at its width', () => expect(bins[0]!.attributes('style')).toBe('--w: 60;')],
      [
        'levels top down',
        () => expect(w.findAll('.lvl b').map((b) => b.text())).toEqual(['A2', 'A1', 'A0']),
      ],
      ['bin title', () => expect(w.find('.panel h2').text()).toBe('Bin A1-1')],
      ['where', () => expect(w.find('.panel .where').text()).toBe('Rack A, shelf 1 (A1)')],
      [
        'items',
        () =>
          expect(w.findAll('.panel li').map((l) => l.text())).toEqual([
            'Zip ties',
            'Hot glue sticks',
          ]),
      ],
      [
        'item link',
        () =>
          expect(w.find('.panel li a').attributes('href')).toMatch(
            /^http:\/\/hb\.test\/item\/e\d+$/,
          ),
      ],
      [
        'bin link',
        () =>
          expect(w.find('.open a').attributes('href')).toBe(`http://hb.test/location/${first.id}`),
      ],
      [
        'address',
        () => expect(env.location.hash).toBe(`#${hb.byPath('Floorspace')!.id}/A/${first.id}`),
      ],
    ])
  })

  it('opens at the bin a link names, and lists bins not yet placed', async () => {
    const hb = await seeded()
    const level = hb.byPath('Floorspace', 'Rack A', 'A1')!
    const loose = hb.add('Loose bin', LOCATION, level.id)
    const glue = hb.byPath('Floorspace', 'Rack A', 'A1', 'Bin A1-1')!
    const w = await open(hb, memoryEnv(`#B/${glue.id}`))
    multiAssert([
      ['right rack', () => expect(w.find('.front h2').text()).toBe('Rack A')],
      ['bin open', () => expect(w.find('.panel h2').text()).toBe('Bin A1-1')],
      ['picked', () => expect(w.find(`[data-bin="${glue.id}"]`).classes()).toContain('on')],
      [
        'unplaced listed',
        () => expect(w.find(`.unplaced [data-bin="${loose.id}"]`).text()).toBe('Loose bin'),
      ],
    ])
  })

  it('asks to sign in without a session, and signs in with HomeBox', async () => {
    const hb = await seeded()
    const env = memoryEnv('', null)
    const w = await open(hb, env)
    const asked = w.find('form.sign-in').exists()
    await w.find('input[type="email"]').setValue('member@example.test')
    await w.find('input[type="password"]').setValue('not-a-real-password')
    await w.find('form').trigger('submit')
    await flushPromises()
    multiAssert([
      ['asked', () => expect(asked).toBe(true)],
      ['plan shown', () => expect(w.find('svg.plan').exists()).toBe(true)],
      ['token kept', () => expect(env.store.get(TOKEN_KEY)).toBe('Bearer fake-session')],
    ])
  })

  it('goes back to sign-in when HomeBox refuses the stored session', async () => {
    const hb = await seeded()
    const env = memoryEnv('', 'Bearer expired')
    const w = await open(hb, env)
    multiAssert([
      ['form', () => expect(w.find('form.sign-in').exists()).toBe(true)],
      ['token dropped', () => expect(env.store.has(TOKEN_KEY)).toBe(false)],
    ])
  })

  it('picks a rack from its button as well as on the plan', async () => {
    const hb = await seeded()
    const w = await open(hb, memoryEnv())
    await w.find('[data-rack-chip="K"]').trigger('click')
    await flushPromises()
    multiAssert([
      ['rack K shown', () => expect(w.find('.front h2').text()).toBe('Rack K')],
      [
        'button pressed',
        () => expect(w.find('[data-rack-chip="K"]').attributes('aria-pressed')).toBe('true'),
      ],
      [
        'levels',
        () => expect(w.findAll('.lvl b').map((b) => b.text())).toEqual(['K2', 'K1', 'K0']),
      ],
    ])
  })

  it('says when HomeBox has no map yet', async () => {
    const hb = new FakeHomeBox()
    hb.add('Garage', LOCATION)
    const w = await open(hb, memoryEnv())
    multiAssert([
      ['told', () => expect(w.find('[data-no-map]').text()).toContain('no map yet')],
      ['no plan', () => expect(w.find('.plan').exists()).toBe(false)],
      ['no picker', () => expect(w.find('.maps').exists()).toBe(false)],
    ])
  })

  it('switches between maps, and each person starts on the map they last picked', async () => {
    const hb = await seeded(PLAN.racks.filter((r) => r.id === 'A'))
    const setup = new HomeBoxClient('', hb.fetch)
    await setup.login('member@example.test', 'not-a-real-password')
    await seed(setup, [{ id: 'S', x: 20, y: 20, w: 200, h: 40, levels: 2 }], {
      map: { name: 'Home', width: 400, height: 300 },
    })
    const home = hb.byPath('Home')!
    hb.settings = { theme: 'dark' }
    const env = memoryEnv()
    const w = await open(hb, env)
    const before = {
      title: w.find('h1').text(),
      options: w.findAll('.maps option').map((o) => o.text()),
      chips: w.findAll('[data-rack-chip]').map((c) => c.text()),
    }
    await w.find('.maps select').setValue(home.id)
    await flushPromises()
    const after = {
      title: w.find('h1').text(),
      chips: w.findAll('[data-rack-chip]').map((c) => c.text()),
      hash: env.location.hash,
    }
    const again = await open(hb, memoryEnv())
    multiAssert([
      ['Floorspace first', () => expect(before.title).toBe('Floorspace storage')],
      ['both maps offered', () => expect(before.options).toEqual(['Floorspace', 'Home'])],
      ['Floorspace racks', () => expect(before.chips).toEqual(['A'])],
      ['switched', () => expect(after.title).toBe('Home storage')],
      ['Home racks', () => expect(after.chips).toEqual(['S'])],
      ['address names the map', () => expect(after.hash).toBe(`#${home.id}`)],
      [
        'remembered, other settings kept',
        () => expect(hb.settings).toEqual({ theme: 'dark', homeboxMap: { startMap: home.id } }),
      ],
      ['starts there next time', () => expect(again.find('h1').text()).toBe('Home storage')],
    ])
  })

  it("draws the map's floor plan picture under the racks", async () => {
    const hb = new FakeHomeBox()
    const setup = new HomeBoxClient('', hb.fetch)
    await setup.login('member@example.test', 'not-a-real-password')
    await seed(setup, PLAN.racks.slice(0, 1), {
      map: { name: 'Floorspace', width: PLAN.width, height: PLAN.height },
    })
    // An SVG someone attached in HomeBox as the map's picture.
    await setup.attach(
      hb.byPath('Floorspace')!.id,
      new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>']),
      'plan.svg',
      { title: 'Floor plan', primary: true },
    )
    const types: string[] = []
    const env = {
      ...memoryEnv(),
      pictureUrl: (b: Blob) => {
        types.push(b.type)
        return 'blob:plan'
      },
    }
    const w = await open(hb, env)
    multiAssert([
      ['drawn', () => expect(w.find('.plan image').attributes('href')).toBe('blob:plan')],
      [
        'as a picture, though HomeBox calls it text',
        () => expect(types).toEqual(['image/svg+xml']),
      ],
      [
        "the map's size",
        () =>
          expect(w.find('svg.plan').attributes('viewBox')).toBe(`0 0 ${PLAN.width} ${PLAN.height}`),
      ],
    ])
  })
})
