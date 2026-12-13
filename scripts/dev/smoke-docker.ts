// Builds the map's Docker image and runs it beside a throwaway HomeBox (deploy/docker-compose.yml, its own project and
// volume), then checks through the map's container what a person needs: the map page, a new HomeBox account signing
// in, the seed's racks and bins written and read back, and live updates over the WebSocket. Everything is removed
// afterwards unless --keep. The test account's password is random and never shown; --token-file writes its session
// token to a file, for signing in a browser check without typing it.
// Usage: node scripts/dev/smoke-docker.ts [--keep] [--port 7792] [--token-file <path>]
//        node scripts/dev/smoke-docker.ts --down      (removes a stack left by --keep)
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { HomeBoxClient } from '../../src/homebox/client.ts'
import { seed } from '../../src/homebox/seed.ts'
import { readMaps } from '../../src/map/model.ts'
import { floorPlanMap } from './floorPlanMap.ts'

const root = path.resolve(import.meta.dirname, '../..')
const { values } = parseArgs({
  options: {
    keep: { type: 'boolean', default: false },
    down: { type: 'boolean', default: false },
    port: { type: 'string', default: '7792' },
    'token-file': { type: 'string' },
    floorplan: { type: 'string', default: path.join(root, 'dev/floorspace.yml') },
  },
})
const project = 'homebox-map-smoke'
const base = `http://127.0.0.1:${values.port}`
const compose = (...args: string[]) =>
  execFileSync(
    'docker',
    ['compose', '-p', project, '-f', path.join(root, 'deploy/docker-compose.yml'), ...args],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        HBOX_AUTH_API_KEY_PEPPER: randomBytes(48).toString('base64'),
        // Only this machine can reach the smoke stack.
        MAP_PORT: `127.0.0.1:${values.port}`,
      },
    },
  )

if (values.down) {
  compose('down', '-v')
  process.exit(0)
}

const failures: string[] = []
function check(ok: boolean, what: string) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`)
  if (!ok) failures.push(what)
}

async function waitFor(url: string, seconds: number) {
  for (let i = 0; i < seconds; i++) {
    try {
      if ((await fetch(url)).ok) return
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`${url} did not answer within ${seconds} s`)
}

/** Resolves with the first live-update event HomeBox sends after `act` runs. */
function nextEvent(raw: string, act: () => Promise<unknown>): Promise<string> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `${base.replace('http', 'ws')}/api/v1/ws/events?access_token=${encodeURIComponent(raw)}`,
    )
    const timer = setTimeout(() => {
      ws.close()
      reject(new Error('no live-update event within 10 s'))
    }, 10_000)
    ws.onopen = () => void act().catch(reject)
    ws.onmessage = (m) => {
      clearTimeout(timer)
      ws.close()
      resolve(String(m.data))
    }
    ws.onerror = () => reject(new Error('the WebSocket did not open'))
  })
}

compose('up', '-d', '--build', '--wait')
try {
  await waitFor(`${base}/api/v1/status`, 60)

  const page = await fetch(`${base}/map/`)
  const html = await page.text()
  check(page.ok && html.includes('<div id="app">'), 'the map page is served at /map/')
  const bundle = /src="\.\/(assets\/[^"]+\.js)"/.exec(html)?.[1]
  check(!!bundle && (await fetch(`${base}/map/${bundle}`)).ok, 'its script loads')
  const bare = await fetch(`${base}/map`, { redirect: 'manual' })
  check(
    bare.status === 301 && (bare.headers.get('location') ?? '').endsWith('/map/'),
    '/map goes to /map/',
  )
  check((await fetch(`${base}/`)).ok, "HomeBox's own pages are served at /")

  const email = `smoke-${randomBytes(4).toString('hex')}@example.com`
  const password = randomBytes(18).toString('base64url')
  const api = new HomeBoxClient(base)
  await api.register('Smoke test', email, password)
  const token = await api.login(email, password)
  check(token.startsWith('Bearer '), 'a new HomeBox account signs in through the map container')
  if (values['token-file']) fs.writeFileSync(values['token-file'], token, { mode: 0o600 })

  const { racks, map } = floorPlanMap(values.floorplan)
  const mapUrl = `${base}/map/`
  const steps = await seed(api, racks, { map, mapUrl })
  const again = await seed(api, racks, { map, mapUrl })
  check(
    steps.some((s) => s.action !== 'keep') && again.every((s) => s.action === 'keep'),
    `the seed makes ${steps.filter((s) => s.action !== 'keep').length} changes and a second run none`,
  )
  const [read] = await readMaps(api, await api.tree())
  check(
    read?.name === map.name && read.racks.length === racks.length && !!read.backdrop,
    'the map reads back from HomeBox with every rack and its floor plan picture',
  )
  const files = read ? ((await api.entity(read.id)).attachments ?? []) : []
  check(
    files.some((f) => f.primary && f.mimeType === 'image/png') &&
      files.some((f) => f.type === 'attachment' && f.title.endsWith('(SVG source)')),
    'HomeBox takes the floor plan as a PNG picture, with its SVG source attached beside it',
  )
  const rackA = read?.racks[0]
  const descriptions = read && rackA ? [read.id, rackA.locationId].map((id) => api.entity(id)) : []
  const [mapEntity, rackEntity] = await Promise.all(descriptions)
  check(
    !!mapEntity?.description.includes(`Map: ${mapUrl}#${read!.id}`) &&
      !!rackEntity?.description.includes(`Map: ${mapUrl}#${read!.id}/`),
    "the map's and a rack's HomeBox descriptions link to them on the map",
  )

  const raw = token.replace(/^Bearer /, '')
  const types = await api.entityTypes()
  const event = await nextEvent(raw, () =>
    api.create({ name: 'Smoke bin', entityTypeId: types.find((t) => t.isLocation)!.id }),
  )
  check(event.includes('mutation'), 'a change arrives as a live update over the WebSocket')
} finally {
  if (values.keep)
    console.log(`Left running at ${base}/map/ (remove it with npm run docker:smoke -- --down)`)
  else compose('down', '-v')
}
if (failures.length) {
  console.error(`${failures.length} check(s) failed.`)
  process.exit(1)
}
console.log('All checks passed.')
