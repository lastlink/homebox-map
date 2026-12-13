// The map's state: the session, the maps and racks read from HomeBox, which map, rack and bin are picked (kept in the
// page address so a link can open the map at a bin), each bin's placement and the picked bin's items, and an edit in
// progress. Which map a person starts on is kept in their HomeBox settings, so it follows them to other devices.
import { computed, reactive, ref, shallowRef } from 'vue'
import {
  HomeBoxError,
  type Entity,
  type EntitySummary,
  type HomeBoxClient,
  type TreeNode,
} from '../homebox/client.ts'
import { placementOf, type Placement } from '../homebox/placement.ts'
import * as D from './draft.ts'
import {
  parseHash,
  racksFrom,
  readMaps,
  toHash,
  whereIs,
  type MapPlan,
  type Rack,
} from './model.ts'
import { MAP_SIZE, withNumbers } from '../homebox/mapFields.ts'
import { MAX_MAP, MIN_MAP } from './layout.ts'
import { readPicture } from './pictures.ts'
import { preflight, save } from './save.ts'
import { search, type Hit } from './search.ts'

export const TOKEN_KEY = 'homebox-map:token'
/** This app's part of a person's HomeBox settings. */
export const SETTINGS_KEY = 'homeboxMap'

export interface MapSettings {
  /** The map the person starts on. */
  startMap?: string
}

export interface MapEnv {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  location: { hash: string }
  replaceHash: (hash: string) => void
  /** The map's own address without the `#` part, for the links written into HomeBox. */
  mapBase?: string
  /** Listens for HomeBox's change events; returns a function that stops listening. */
  openEvents?: (token: string, onChange: () => void) => () => void
  /** Makes a picture the page can show, and frees one no longer shown. Without them no backdrop is drawn. */
  pictureUrl?: (b: Blob) => string
  freePicture?: (url: string) => void
  /** Draws an SVG picture as a PNG, for HomeBox to show; without it the floor plan editor cannot save. */
  renderPng?: (svg: string, width: number, height: number) => Promise<Blob>
}

/** The SVG drawn on a canvas, at twice its size but at most 4096 pixels a side, as a PNG. */
async function browserPng(svg: string, width: number, height: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(2, 4096 / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise((ok, fail) =>
      canvas.toBlob(
        (b) => (b ? ok(b) : fail(new Error('The floor plan could not be drawn.'))),
        'image/png',
      ),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** HomeBox's live updates: one event per change, no detail, so the map reads again. Reconnects when dropped. */
function browserEvents(token: string, onChange: () => void): () => void {
  let ws: WebSocket | null = null
  let stopped = false
  const raw = token.replace(/^Bearer /, '')
  const open = () => {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
    ws = new WebSocket(
      `${proto}://${window.location.host}/api/v1/ws/events?access_token=${encodeURIComponent(raw)}`,
    )
    ws.onmessage = (m) => {
      if (String(m.data).includes('entity.mutation')) onChange()
    }
    ws.onclose = () => {
      if (!stopped) setTimeout(open, 5000)
    }
  }
  open()
  return () => {
    stopped = true
    ws?.close()
  }
}

const browserEnv = (): MapEnv => ({
  storage: localStorage,
  location: window.location,
  replaceHash: (hash) =>
    history.replaceState(null, '', hash || window.location.pathname + window.location.search),
  mapBase: window.location.origin + window.location.pathname,
  openEvents: browserEvents,
  pictureUrl: (b) => URL.createObjectURL(b),
  freePicture: (u) => URL.revokeObjectURL(u),
  renderPng: browserPng,
})

export interface OutsideLocation {
  id: string
  name: string
  path: string
}

export function useMap(api: HomeBoxClient, env: MapEnv = browserEnv()) {
  const signedIn = ref(false)
  const loading = ref(false)
  const error = ref('')
  const tree = shallowRef<TreeNode[]>([])
  const maps = ref<MapPlan[]>([])
  const mapId = ref<string | null>(null)
  /** The racks of every map; search looks across all of them. */
  const allRacks = ref<Rack[]>([])
  /** The current map's backdrop picture, as the page can show it. */
  const backdrop = ref<string | null>(null)
  /** The attachment the shown backdrop came from, so a new picture after a save is fetched. */
  let backdropFrom: string | null = null
  /** Racks' pictures as the page can show them, by their attachment's id. */
  const rackPictures = shallowRef<Record<string, string>>({})
  const rackId = ref<string | null>(null)
  const binId = ref<string | null>(null)
  /** Placement per bin id; null once read and found not placed. */
  const placements = reactive(new Map<string, Placement | null>())
  /** Each bin as last read, so a save can tell whether someone changed it since. */
  const entities = new Map<string, Entity>()
  const items = ref<EntitySummary[] | null>(null)
  /** The thing a search went to: highlighted in its bin's list. */
  const found = ref<string | null>(null)
  /** A thing a search found outside the map. */
  const notice = ref<Hit | null>(null)

  const editing = ref(false)
  const draft = shallowRef<D.Draft>({})
  const canUndo = ref(false)
  const saving = ref(false)
  /** Bins changed in HomeBox since the edit began: the editor chooses to save over them or to reload. */
  const conflicts = ref<string[]>([])
  const editNote = ref('')
  /** A map's racks being laid out (useLayout): live updates wait, and the map and its racks stay as they are. */
  const layoutEditing = ref(false)
  let history: D.EditHistory | null = null
  let stopEvents: (() => void) | null = null

  const map = computed(() => maps.value.find((m) => m.id === mapId.value) ?? null)
  const racks = computed(() => allRacks.value.filter((r) => r.mapId === mapId.value))
  const rack = computed(() => racks.value.find((r) => r.plan.id === rackId.value) ?? null)
  /** The rack's bins as shown: the draft while editing, else what HomeBox holds (once each is read). */
  const bins = computed<D.DraftBin[]>(() => {
    if (editing.value) return Object.values(draft.value).filter((b) => !b.removed)
    const r = rack.value
    if (!r) return []
    return r.levels.flatMap((l) =>
      l.bins
        .filter((b) => placements.has(b.id))
        .map((b) => ({ id: b.id, name: b.name, level: l.n, placement: placements.get(b.id)! })),
    )
  })
  const bin = computed(() => bins.value.find((b) => b.id === binId.value) ?? null)
  const pending = computed(() =>
    editing.value && history ? D.changes(history.start, draft.value) : [],
  )
  /** HomeBox locations off every map, which the editor can move onto a rack as bins. */
  const outside = computed<OutsideLocation[]>(() => {
    const out: OutsideLocation[] = []
    const mapIds = new Set(maps.value.map((m) => m.id))
    const walk = (nodes: TreeNode[], path: string[]) => {
      for (const n of nodes) {
        if (!path.length && mapIds.has(n.id)) continue
        out.push({ id: n.id, name: n.name, path: [...path, n.name].join(' / ') })
        walk(n.children, [...path, n.name])
      }
    }
    walk(tree.value, [])
    return out
  })

  /** A 401 means the session ended: back to the sign-in form. Anything else is shown as it is. */
  function failed(e: unknown): void {
    if (e instanceof HomeBoxError && e.status === 401) {
      env.storage.removeItem(TOKEN_KEY)
      api.signOut()
      const was = signedIn.value
      stop()
      error.value = was ? 'Your HomeBox session ended. Sign in again.' : ''
      return
    }
    if (e instanceof HomeBoxError && e.status === 403) {
      error.value = 'HomeBox does not let your account change this.'
      return
    }
    error.value = e instanceof Error ? e.message : String(e)
  }

  async function load(): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      tree.value = await api.tree()
      maps.value = await readMaps(api, tree.value)
      allRacks.value = maps.value.flatMap((m) => racksFrom(tree.value, m))
      signedIn.value = true
      const want = parseHash(
        env.location.hash,
        maps.value.map((m) => m.id),
      )
      // A link to a bin finds its map and rack even when the address names none, or the wrong one.
      const found = want.bin ? whereIs(allRacks.value, want.bin) : null
      const start = found?.rack.mapId ?? want.map ?? mapId.value ?? (await startMap())
      await showMap(start)
      await pick(found?.rack.plan.id ?? want.rack, want.bin)
      listen()
    } catch (e) {
      failed(e)
    } finally {
      loading.value = false
    }
  }

  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  function listen(): void {
    const token = env.storage.getItem(TOKEN_KEY)
    if (stopEvents || !token || !env.openEvents) return
    stopEvents = env.openEvents(token, () => {
      clearTimeout(refreshTimer)
      refreshTimer = setTimeout(() => void refresh(), 400)
    })
  }

  /** Reads HomeBox again after someone changed it; an edit in progress is kept, and its save checks each bin. */
  async function refresh(): Promise<void> {
    if (editing.value || layoutEditing.value) {
      editNote.value = 'HomeBox changed while you were editing. Saving checks each bin first.'
      return
    }
    entities.clear()
    placements.clear()
    await load()
  }

  async function start(): Promise<void> {
    const token = env.storage.getItem(TOKEN_KEY)
    if (!token) return
    api.useToken(token)
    await load()
  }

  async function signIn(email: string, password: string): Promise<void> {
    error.value = ''
    try {
      env.storage.setItem(TOKEN_KEY, await api.login(email, password))
    } catch (e) {
      error.value =
        e instanceof HomeBoxError && e.status === 401
          ? 'HomeBox did not accept that email and password.'
          : `Could not reach HomeBox: ${e instanceof Error ? e.message : String(e)}`
      return
    }
    await load()
  }

  function stop(): void {
    stopEvents?.()
    stopEvents = null
    signedIn.value = false
    editing.value = false
    history = null
  }

  function signOut(): void {
    env.storage.removeItem(TOKEN_KEY)
    api.signOut()
    stop()
    maps.value = []
    allRacks.value = []
    mapId.value = rackId.value = binId.value = null
    showBackdrop(null)
    items.value = null
  }

  /** The map this person starts on, from their HomeBox settings; unreadable settings just mean the first map. */
  async function startMap(): Promise<string | null> {
    try {
      const mine = (await api.settings())[SETTINGS_KEY] as MapSettings | undefined
      return mine?.startMap ?? null
    } catch {
      return null
    }
  }

  function showBackdrop(url: string | null): void {
    if (backdrop.value) env.freePicture?.(backdrop.value)
    backdrop.value = url
  }

  /** Switches to a map (the first, when there is no such map) and fetches its backdrop. */
  async function showMap(id: string | null): Promise<void> {
    const next = maps.value.find((m) => m.id === id) ?? maps.value[0] ?? null
    const changed = next?.id !== mapId.value
    mapId.value = next?.id ?? null
    if (next) void readRackPictures(next)
    const b = next?.backdrop
    if (!changed && backdrop.value && backdropFrom === (b?.attachmentId ?? null)) return
    showBackdrop(null)
    backdropFrom = b?.attachmentId ?? null
    if (!b || !env.pictureUrl) return
    try {
      const url = env.pictureUrl(await api.attachment(b.entityId, b.attachmentId))
      if (mapId.value === next!.id) showBackdrop(url)
      else env.freePicture?.(url)
    } catch {
      // The map works without its picture; the racks are drawn either way.
    }
  }

  /** Fetches the map's racks' pictures not fetched yet; a rack whose picture can't be had is drawn as a box. */
  async function readRackPictures(plan: MapPlan): Promise<void> {
    for (const r of plan.racks) {
      if (!r.picture || rackPictures.value[r.picture]) continue
      try {
        const got = await readPicture(await api.attachment(r.locationId, r.picture))
        if (got) rackPictures.value = { ...rackPictures.value, [r.picture]: got.url }
      } catch {
        // Drawn as a plain box instead.
      }
    }
  }

  /** A person switching maps: shows it, and makes it the one they start on next time. */
  async function pickMap(id: string): Promise<void> {
    if (editing.value || layoutEditing.value || id === mapId.value) return
    await showMap(id)
    await pick(null)
    try {
      await api.updateSetting<MapSettings>(SETTINGS_KEY, (was) => ({ ...was, startMap: id }))
    } catch {
      // Not remembered this time; the map still switched.
    }
  }

  async function pick(newRack: string | null, newBin: string | null = null): Promise<void> {
    if (editing.value && newRack !== rackId.value) return
    found.value = null
    notice.value = null
    rackId.value = racks.value.some((r) => r.plan.id === newRack) ? newRack : null
    binId.value = rackId.value ? newBin : null
    items.value = null
    try {
      await readPlacements()
      if (binId.value && !bin.value) binId.value = null
      env.replaceHash(
        toHash(
          mapId.value,
          rackId.value,
          binId.value && !D.isNew(binId.value) ? binId.value : null,
        ),
      )
      await readItems()
    } catch (e) {
      failed(e)
    }
  }

  async function readPlacements(): Promise<void> {
    const r = rack.value
    if (!r) return
    const unread = r.levels.flatMap((l) => l.bins).filter((b) => !placements.has(b.id))
    const read = await Promise.all(unread.map(async (b) => await api.entity(b.id)))
    for (const e of read) {
      entities.set(e.id, e)
      placements.set(e.id, placementOf(e.fields))
    }
  }

  async function readItems(): Promise<void> {
    const id = binId.value
    if (!id || D.isNew(id)) return
    const list = await api.children(id)
    if (binId.value === id) items.value = list
  }

  function find(text: string): Promise<Hit[]> {
    return search(api, allRacks.value, tree.value, text, maps.value)
  }

  /** Opens the map at the bin holding what a search found, or says where it is when that is off the map. */
  async function goTo(hit: Hit): Promise<void> {
    if (!hit.bin) {
      notice.value = hit
      return
    }
    if (hit.bin.mapId !== mapId.value) await showMap(hit.bin.mapId)
    await pick(hit.bin.rackId, hit.bin.binId)
    if (hit.id !== hit.bin.binId) found.value = hit.id
  }

  /** The map's address for a bin, a rack (no bin) or the map (neither), as written into HomeBox and onto labels. */
  function linkTo(rack: string | null, bin: string | null): string {
    return `${env.mapBase ?? ''}${toHash(mapId.value, rack, bin)}`
  }

  // Editing. Each action makes a new draft; a drag reports many positions and is one step of undo.

  /** The bin whose width the last step set, so the next width for it replaces that step. */
  let resizing: string | null = null
  function apply(next: D.Draft, step: 'push' | 'replace' = 'push'): void {
    if (!history) return
    resizing = null
    if (step === 'push') history.push(next)
    else history.replace(next)
    draft.value = history.current
    canUndo.value = history.canUndo
  }

  function beginEdit(): void {
    if (!rack.value || layoutEditing.value) return
    history = new D.EditHistory(D.draftFrom(bins.value))
    draft.value = history.current
    canUndo.value = false
    conflicts.value = []
    editNote.value = ''
    editing.value = true
  }

  const plan = () => rack.value!.plan
  /** Puts a bin at a place in a shelf's order; a drag reports many and is one step of undo. */
  function moveBin(
    id: string,
    level: number,
    index: number,
    step: 'push' | 'replace' = 'push',
  ): void {
    apply(D.move(plan(), draft.value, id, level, index), step)
  }
  /** Sets a bin's width; a slider reports many widths in a row, and they are one step of undo. */
  function resizeBin(id: string, w: number): void {
    apply(D.resize(draft.value, id, w), resizing === id ? 'replace' : 'push')
    resizing = id
  }
  function addBin(level: number): void {
    const out = D.addBin(plan(), draft.value, level, 'New bin')
    apply(out.draft)
    binId.value = out.id
    items.value = null
  }
  function placeBin(id: string, level: number): void {
    apply(D.place(plan(), draft.value, id, level))
  }
  function renameBin(id: string, name: string): void {
    const clean = name.trim()
    if (clean && clean !== draft.value[id]?.name) apply(D.update(draft.value, id, { name: clean }))
  }
  function unplaceBin(id: string): void {
    apply(D.update(draft.value, id, { placement: null }))
  }
  function deleteBin(id: string): void {
    apply(D.remove(draft.value, id))
    if (binId.value === id) binId.value = null
  }
  function moveIn(location: OutsideLocation, level: number): void {
    const next = {
      ...draft.value,
      [location.id]: {
        id: location.id,
        name: location.name,
        level,
        placement: null,
        movedIn: true,
      },
    }
    apply(D.place(plan(), next, location.id, level))
    binId.value = location.id
  }
  function undo(): void {
    if (!history) return
    resizing = null
    draft.value = history.undo()
    canUndo.value = history.canUndo
    if (binId.value && !draft.value[binId.value]) binId.value = null
  }
  function cancelEdit(): void {
    editing.value = false
    history = null
    conflicts.value = []
    if (binId.value && D.isNew(binId.value)) binId.value = null
  }

  async function saveEdit(force = false): Promise<boolean> {
    const r = rack.value
    if (!r || !history) return false
    const list = pending.value
    saving.value = true
    error.value = ''
    try {
      const ctx = {
        api,
        rack: r,
        snapshots: entities,
        mapLink: linkTo,
      }
      const check = await preflight(ctx, list)
      if (check.notEmpty.length) {
        error.value = `Not saved: ${check.notEmpty.join(', ')} still ${check.notEmpty.length === 1 ? 'holds' : 'hold'} things in HomeBox. Empty ${check.notEmpty.length === 1 ? 'it' : 'them'} there first, or take ${check.notEmpty.length === 1 ? 'it' : 'them'} off the map instead.`
        return false
      }
      if (check.conflicts.length && !force) {
        conflicts.value = check.conflicts
        return false
      }
      const created = await save(ctx, list)
      const picked = binId.value ? (created[binId.value] ?? binId.value) : null
      editing.value = false
      history = null
      conflicts.value = []
      editNote.value = ''
      entities.clear()
      placements.clear()
      tree.value = await api.tree()
      allRacks.value = maps.value.flatMap((m) => racksFrom(tree.value, m))
      await pick(r.plan.id, picked)
      return true
    } catch (e) {
      failed(e)
      return false
    } finally {
      saving.value = false
    }
  }

  /** Reads everything from HomeBox again, keeping the map and rack shown when they are still there. */
  async function reload(): Promise<void> {
    entities.clear()
    placements.clear()
    await load()
  }

  /**
   * Makes a map: a top-level location with a size, shown at once. The size is kept within the limits the layout editor
   * uses. Returns false, with the reason in `error`, when it was not made.
   */
  async function createMap(name: string, width: number, height: number): Promise<boolean> {
    const title = name.trim()
    if (!title) {
      error.value = 'Give the map a name.'
      return false
    }
    if (maps.value.some((x) => x.name.toLowerCase() === title.toLowerCase())) {
      error.value = `There is already a map called ${title}.`
      return false
    }
    error.value = ''
    try {
      const type = (await api.entityTypes()).find((t) => t.isLocation)
      if (!type) throw new Error('HomeBox has no location type.')
      const made = await api.create({ name: title, entityTypeId: type.id })
      const e = await api.entity(made.id)
      const clamp = (n: number) => Math.min(Math.max(Math.round(n) || 0, MIN_MAP), MAX_MAP)
      await api.update(
        e,
        withNumbers(e.fields, MAP_SIZE, { width: clamp(width), height: clamp(height) }),
      )
      // The page address names the map being shown, and wins over the one chosen here unless it is changed first.
      mapId.value = made.id
      env.replaceHash(toHash(made.id, null, null))
      await reload()
      return true
    } catch (e) {
      failed(e)
      return false
    }
  }

  /** Drops the edit and reads HomeBox again, after a conflict. */
  async function reloadEdit(): Promise<void> {
    cancelEdit()
    await reload()
  }

  return {
    env,
    signedIn,
    loading,
    error,
    maps,
    map,
    backdrop,
    rackPictures,
    pickMap,
    racks,
    rack,
    bins,
    bin,
    placements,
    items,
    found,
    notice,
    find,
    goTo,
    linkTo,
    outside,
    editing,
    canUndo,
    saving,
    conflicts,
    editNote,
    pending,
    start,
    signIn,
    signOut,
    pick,
    load,
    refresh,
    beginEdit,
    moveBin,
    resizeBin,
    addBin,
    placeBin,
    renameBin,
    unplaceBin,
    deleteBin,
    moveIn,
    undo,
    cancelEdit,
    saveEdit,
    reloadEdit,
    reload,
    createMap,
    layoutEditing,
  }
}
