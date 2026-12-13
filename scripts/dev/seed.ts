// Fills the local Docker HomeBox with a map from a floor plan file (made-up dev/floorspace.yml unless --floorplan names
// another): its size and floor plan picture, the racks with their boxes and levels, and a few sample bins
// (src/homebox/seed.ts). --name names the map, in place of the name the file gives.
// Signs in with HOMEBOX_DEV_EMAIL and HOMEBOX_DEV_PASSWORD from dev/.env, making that account on first use. Running it
// again changes nothing. Only for the local HomeBox: it refuses any other address. --map-url is the map app's address
// for the "Map: <link>" lines it writes into descriptions (an empty value writes none).
// Usage: node scripts/dev/seed.ts [--dry-run] [--floorplan <path>] [--name <map>] [--map-url http://localhost:7790/]
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { HomeBoxClient, HomeBoxError } from '../../src/homebox/client.ts'
import { seed } from '../../src/homebox/seed.ts'
import { floorPlanMap } from './floorPlanMap.ts'

const root = path.resolve(import.meta.dirname, '../..')
const { values } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    floorplan: { type: 'string', default: path.join(root, 'dev/floorspace.yml') },
    name: { type: 'string' },
    'map-url': { type: 'string', default: 'http://localhost:7790/' },
  },
})
const base = process.env.HOMEBOX_URL ?? 'http://localhost:3100'
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) {
  console.error(`Refusing to seed ${base}: the seed is for the local Docker HomeBox only.`)
  process.exit(2)
}
const envFile = path.join(root, 'dev/.env')
if (!fs.existsSync(envFile)) {
  console.error('dev/.env is missing: run npm run homebox:up first.')
  process.exit(2)
}
process.loadEnvFile(envFile)
const email = process.env.HOMEBOX_DEV_EMAIL
const password = process.env.HOMEBOX_DEV_PASSWORD
if (!email || !password) {
  console.error(
    'Add HOMEBOX_DEV_EMAIL and HOMEBOX_DEV_PASSWORD (any values) to dev/.env for the local account.',
  )
  process.exit(2)
}
if (!fs.existsSync(values.floorplan)) {
  console.error(`No floor plan at ${values.floorplan}; pass --floorplan <path>.`)
  process.exit(2)
}
const { racks, map } = floorPlanMap(values.floorplan, values.name)

const api = new HomeBoxClient(base)
try {
  await api.login(email, password)
} catch (e) {
  if (!(e instanceof HomeBoxError) || e.status !== 401) throw e
  await api.register('Map developer', email, password)
  await api.login(email, password)
  console.log(`Made the local account ${email}.`)
}

const dryRun = values['dry-run']
const steps = await seed(api, racks, { dryRun, map, mapUrl: values['map-url'] || undefined })
const changes = steps.filter((s) => s.action !== 'keep')
for (const s of changes) console.log(`${dryRun ? 'would ' : ''}${s.action}  ${s.path}`)
console.log(
  changes.length === 0
    ? `Nothing to do: all ${steps.length} entities are there.`
    : `${dryRun ? 'Dry run: would make' : 'Made'} ${changes.length} changes (${steps.length - changes.length} already there).`,
)
