// Laying out the current map: its racks moved, resized, turned, drawn as a picture, added, renamed, given more or fewer
// shelves or deleted, and the map's size, with undo, saved to HomeBox together. Only one edit at a time: a rack's bins or the map's racks.
import { computed, ref, shallowRef } from 'vue'
import type { HomeBoxClient } from '../homebox/client.ts'
import { EditHistory } from './draft.ts'
import * as L from './layout.ts'
import { readPicture } from './pictures.ts'
import { layoutPreflight, saveLayout } from './saveLayout.ts'
import type { useMap } from './useMap.ts'

type MapState = ReturnType<typeof useMap>

export function useLayout(api: HomeBoxClient, m: MapState) {
  const layout = shallowRef<L.Layout | null>(null)
  const picked = ref<string | null>(null)
  const canUndo = ref(false)
  const saving = ref(false)
  let history: EditHistory<L.Layout> | null = null
  /** The rack a drag or a run of typed numbers last changed, so the next change to it replaces that step. */
  let last: string | null = null

  const editing = computed(() => m.layoutEditing.value)
  const changes = computed(() =>
    history && layout.value ? L.layoutChanges(history.start, layout.value, m.map.value?.name) : [],
  )
  const problems = computed(() => (layout.value ? L.layoutProblems(layout.value) : []))
  const racks = computed(() => Object.values(layout.value?.racks ?? {}).filter((r) => !r.removed))
  const rack = computed(() => (picked.value ? (layout.value?.racks[picked.value] ?? null) : null))

  function begin(): void {
    const map = m.map.value
    if (!map || m.editing.value || m.layoutEditing.value) return
    history = new EditHistory(L.layoutFrom(map, m.racks.value))
    layout.value = history.current
    canUndo.value = false
    picked.value = m.rack.value?.locationId ?? null
    m.error.value = ''
    m.layoutEditing.value = true
  }

  function apply(next: L.Layout, step: 'push' | 'replace' = 'push'): void {
    if (!history) return
    if (step === 'replace') history.replace(next)
    else history.push(next)
    layout.value = history.current
    canUndo.value = history.canUndo
  }
  /** A drag reports many positions: the first is a step of undo and the rest replace it. */
  const stepFor = (key: string, step: 'push' | 'replace') => {
    const out = step === 'replace' && last === key ? 'replace' : 'push'
    last = key
    return out
  }

  function pick(key: string | null): void {
    picked.value = key
    last = null
  }
  function move(key: string, x: number, y: number, step: 'push' | 'replace' = 'push'): void {
    if (layout.value) apply(L.moveRack(layout.value, key, x, y), stepFor(key, step))
  }
  function resize(key: string, w: number, h: number, step: 'push' | 'replace' = 'push'): void {
    if (layout.value) apply(L.resizeRack(layout.value, key, w, h), stepFor(key, step))
  }
  function turn(key: string, rotate: number, step: 'push' | 'replace' = 'push'): void {
    if (layout.value) apply(L.turnRack(layout.value, key, rotate), stepFor(key, step))
  }
  /** Draws the rack as a picture file from the computer (SVG, PNG, JPEG, GIF or WebP), or as a box again (null). */
  async function picture(key: string, file: Blob | null): Promise<void> {
    last = null
    if (!file) {
      if (layout.value) apply(L.setRackPicture(layout.value, key, null))
      return
    }
    const got = await readPicture(file)
    if (!got) {
      m.error.value = 'That file is not a picture: use an SVG, PNG, JPEG, GIF or WebP.'
      return
    }
    m.error.value = ''
    if (layout.value) apply(L.setRackPicture(layout.value, key, got.url, got.aspect))
  }
  function rename(key: string, id: string): void {
    last = null
    if (layout.value) apply(L.renameRack(layout.value, key, id))
  }
  function setLevels(key: string, n: number): void {
    last = null
    if (layout.value) apply(L.setLevels(layout.value, key, n))
  }
  function resizeMap(width: number, height: number): void {
    last = null
    if (layout.value) apply(L.resizeMap(layout.value, width, height))
  }
  function add(): void {
    if (!layout.value) return
    const out = L.addRack(layout.value)
    apply(out.layout)
    picked.value = out.key
    last = null
  }
  function remove(key: string): void {
    if (!layout.value) return
    apply(L.removeRack(layout.value, key))
    if (picked.value === key) picked.value = null
    last = null
  }
  function undo(): void {
    if (!history) return
    layout.value = history.undo()
    canUndo.value = history.canUndo
    if (picked.value && !layout.value.racks[picked.value]) picked.value = null
    last = null
  }
  function cancel(): void {
    history = null
    layout.value = null
    picked.value = null
    m.layoutEditing.value = false
  }

  async function save(): Promise<boolean> {
    const map = m.map.value
    if (!map || !history || problems.value.length) return false
    saving.value = true
    m.error.value = ''
    try {
      const ctx = { api, map, racks: m.racks.value, mapLink: m.linkTo }
      const list = changes.value
      const full = await layoutPreflight(ctx, list)
      if (full.length) {
        m.error.value = `Not saved: ${full.join(', ')} still ${full.length === 1 ? 'holds' : 'hold'} things in HomeBox. Move them off first.`
        return false
      }
      await saveLayout(ctx, list)
      cancel()
      await m.reload()
      return true
    } catch (e) {
      m.error.value = e instanceof Error ? e.message : String(e)
      return false
    } finally {
      saving.value = false
    }
  }

  return {
    editing,
    layout,
    racks,
    rack,
    picked,
    changes,
    problems,
    canUndo,
    saving,
    begin,
    pick,
    move,
    resize,
    turn,
    picture,
    rename,
    setLevels,
    resizeMap,
    add,
    remove,
    undo,
    cancel,
    save,
  }
}
