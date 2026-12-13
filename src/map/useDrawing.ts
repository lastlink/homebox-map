// Drawing the current map's floor plan: walls, boxes, labels and pictures added, moved, resized, turned and deleted,
// with undo, saved to HomeBox together as the map's SVG source and a PNG of it as the map's picture (HomeBox shows a
// PNG but not an SVG). It starts from the map's SVG source; with none, from its picture, as one picture to draw over;
// with neither, from nothing. Only one edit at a time: a rack's bins, the map's racks or its floor plan.
import { computed, ref, shallowRef } from 'vue'
import type { HomeBoxClient } from '../homebox/client.ts'
import { MAP_SIZE, withNumbers } from '../homebox/mapFields.ts'
import { EditHistory } from './draft.ts'
import * as D from './drawing.ts'
import type { Furniture } from './furniture.ts'
import { aspectOf, dataUrl, pictureType } from './pictures.ts'
import type { useMap } from './useMap.ts'

type MapState = ReturnType<typeof useMap>

export function useDrawing(api: HomeBoxClient, m: MapState) {
  const drawing = shallowRef<D.Drawing | null>(null)
  const picked = ref<string | null>(null)
  const canUndo = ref(false)
  const saving = ref(false)
  const starting = ref(false)
  let history: EditHistory<D.Drawing> | null = null
  /** The shape a drag or a run of typed numbers last changed, so the next change to it replaces that step. */
  let last: string | null = null

  const changes = computed(() =>
    history && drawing.value ? D.drawingChanges(history.start, drawing.value) : [],
  )
  const shape = computed(() =>
    picked.value ? (drawing.value?.shapes.find((s) => s.id === picked.value) ?? null) : null,
  )

  /** The drawing the map has in HomeBox now. */
  async function current(): Promise<D.Drawing> {
    const map = m.map.value!
    if (map.source) {
      const file = await api.attachment(map.source.entityId, map.source.attachmentId)
      return D.parseDrawing(await file.text(), map.width, map.height)
    }
    if (map.backdrop) {
      const file = await api.attachment(map.backdrop.entityId, map.backdrop.attachmentId)
      const type = await pictureType(file)
      if (type === 'image/svg+xml') return D.parseDrawing(await file.text(), map.width, map.height)
      if (type) {
        const url = await dataUrl(file, type)
        return D.pictureDrawing(url, map.width, map.height, await aspectOf(file, type, url))
      }
    }
    return D.emptyDrawing(map.width, map.height)
  }

  async function begin(): Promise<void> {
    if (!m.map.value || m.editing.value || m.layoutEditing.value || starting.value) return
    starting.value = true
    m.error.value = ''
    try {
      const d = await current()
      history = new EditHistory(d)
      drawing.value = d
      canUndo.value = false
      picked.value = null
      last = null
      m.layoutEditing.value = true
    } catch (e) {
      m.error.value = `The floor plan could not be opened: ${e instanceof Error ? e.message : String(e)}`
    } finally {
      starting.value = false
    }
  }

  function apply(next: D.Drawing, step: 'push' | 'replace' = 'push'): void {
    if (!history) return
    if (step === 'replace') history.replace(next)
    else history.push(next)
    drawing.value = history.current
    canUndo.value = history.canUndo
  }
  const stepFor = (id: string, step: 'push' | 'replace') => {
    const out = step === 'replace' && last === id ? 'replace' : 'push'
    last = id
    return out
  }

  function pick(id: string | null): void {
    picked.value = id
    last = null
  }
  function change(id: string, patch: Partial<D.Shape>, step: 'push' | 'replace' = 'push'): void {
    if (drawing.value) apply(D.changeShape(drawing.value, id, patch), stepFor(id, step))
  }
  function add(what: D.NewShape): void {
    if (!drawing.value) return
    const out = D.addShape(drawing.value, what)
    apply(out.drawing)
    pick(out.id)
  }
  function addFurniture(piece: Furniture): void {
    if (!drawing.value) return
    const out = D.addFurniture(drawing.value, piece)
    apply(out.drawing)
    pick(out.id)
  }
  /** Gives an outline one more corner, or takes its last one away. */
  function corner(id: string, how: 'add' | 'remove'): void {
    last = null
    if (drawing.value)
      apply(how === 'add' ? D.addCorner(drawing.value, id) : D.removeCorner(drawing.value, id))
  }
  /** Adds a picture file (SVG, PNG, JPEG, GIF or WebP) in the middle of the map. */
  async function addPicture(file: Blob): Promise<void> {
    if (!drawing.value) return
    const type = await pictureType(file)
    if (!type) {
      m.error.value = 'That file is not a picture: use an SVG, PNG, JPEG, GIF or WebP.'
      return
    }
    m.error.value = ''
    const url = await dataUrl(file, type)
    const out = D.addPicture(drawing.value, url, await aspectOf(file, type, url))
    apply(out.drawing)
    pick(out.id)
  }
  function remove(id: string): void {
    if (!drawing.value) return
    apply(D.removeShape(drawing.value, id))
    if (picked.value === id) picked.value = null
    last = null
  }
  function reorder(id: string, to: 'front' | 'back'): void {
    last = null
    if (drawing.value) apply(D.reorder(drawing.value, id, to))
  }
  /** Changes the map's size (saved with the floor plan); it cannot go under the racks already on the map. */
  function resizeMap(width: number, height: number): void {
    const d = drawing.value
    if (!d) return
    const racks = m.racks.value
    const reach = {
      w: Math.max(0, ...racks.map((r) => r.plan.x + r.plan.w)),
      h: Math.max(0, ...racks.map((r) => r.plan.y + r.plan.h)),
    }
    last = null
    apply(D.resizeDrawing(d, width, height, reach))
  }
  function undo(): void {
    if (!history) return
    drawing.value = history.undo()
    canUndo.value = history.canUndo
    if (picked.value && !drawing.value.shapes.some((s) => s.id === picked.value))
      picked.value = null
    last = null
  }
  function cancel(): void {
    history = null
    drawing.value = null
    picked.value = null
    m.layoutEditing.value = false
  }

  /**
   * Writes the drawing to the map's location: the new PNG as its primary picture (HomeBox then stops calling the old
   * one primary) and the SVG beside it, then removes the floor plan files they replace. Pictures someone attached
   * themselves stay.
   */
  async function save(): Promise<boolean> {
    const map = m.map.value
    const d = drawing.value
    if (!map || !d || !history || !changes.value.length) return false
    const sized = d.width !== history.start.width || d.height !== history.start.height
    const render = m.env.renderPng
    if (!render) {
      m.error.value = 'This page cannot draw the floor plan as a picture, so it was not saved.'
      return false
    }
    saving.value = true
    m.error.value = ''
    try {
      const svg = D.drawingSvg(d)
      const png = await render(svg, d.width, d.height)
      if (sized) {
        const e = await api.entity(map.id)
        await api.update(e, withNumbers(e.fields, MAP_SIZE, { width: d.width, height: d.height }))
      }
      const before = (await api.entity(map.id)).attachments ?? []
      await api.attach(map.id, png, 'floor-plan.png', { title: D.PLAN_TITLE, primary: true })
      await api.attach(map.id, new Blob([svg], { type: 'image/svg+xml' }), 'floor-plan.svg', {
        title: D.SOURCE_TITLE,
        type: 'attachment',
      })
      for (const a of before)
        if (a.title === D.PLAN_TITLE || a.title === D.SOURCE_TITLE)
          await api.removeAttachment(map.id, a.id)
      cancel()
      await m.reload()
      return true
    } catch (e) {
      m.error.value = `The floor plan was not saved: ${e instanceof Error ? e.message : String(e)}`
      return false
    } finally {
      saving.value = false
    }
  }

  return {
    drawing,
    picked,
    shape,
    changes,
    canUndo,
    saving,
    starting,
    begin,
    pick,
    change,
    add,
    addFurniture,
    corner,
    addPicture,
    remove,
    reorder,
    resizeMap,
    undo,
    cancel,
    save,
  }
}
