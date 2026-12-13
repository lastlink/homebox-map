// Starts, stops or resets the local HomeBox and its proxy (dev/docker-compose.yml). The first run writes dev/.env with a
// random API key pepper (HomeBox refuses to start without one of at least 32 bytes) and the Vite port; dev/.env is
// git-ignored and kept, since a new pepper invalidates every API key the local HomeBox issued.
// Usage: node scripts/dev/homebox.ts up|down|reset   (reset also deletes the local HomeBox's data)
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const envFile = path.join(root, 'dev/.env')
const command = process.argv[2]
const args: Record<string, string[]> = {
  up: ['up', '-d', '--wait'],
  down: ['down'],
  reset: ['down', '-v'],
}
if (!command || !args[command]) {
  console.error('Usage: node scripts/dev/homebox.ts up|down|reset')
  process.exit(2)
}
if (!fs.existsSync(envFile)) {
  fs.writeFileSync(
    envFile,
    `HBOX_AUTH_API_KEY_PEPPER=${randomBytes(48).toString('base64')}\nVITE_PORT=5180\n`,
  )
  console.log('Wrote dev/.env (a new API key pepper).')
}
execFileSync(
  'docker',
  [
    'compose',
    '--env-file',
    envFile,
    '-f',
    path.join(root, 'dev/docker-compose.yml'),
    ...args[command],
  ],
  { stdio: 'inherit' },
)
if (command === 'up')
  console.log(
    'HomeBox: http://localhost:3100   Map, with the API on the same origin: http://localhost:7790 (after npm run dev)',
  )
