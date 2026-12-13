<script setup lang="ts">
// A map with every rack on it and how many bins HomeBox holds on each, over the map's backdrop picture (walls, rooms)
// when it has one. A rack is a box, or the picture it was given, turned as far as it was; its name and bin count stay
// upright. Picking a rack shows its front view. While the map is laid out, a rack drags to move, its corner handle
// drags to resize it (along its turned sides), the handle off its top-right corner turns it (with Shift, in 15 degree
// steps), and the arrow keys move the picked one (with Shift, ten at a time).
// While its floor plan is drawn, the drawing (the `under` slot) takes the picture's place and the racks are only
// shown, faded.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { isNewPicture, type LayoutRack } from '../map/layout.ts'
import type { MapPlan, Rack } from '../map/model.ts'
import DragGrip from './DragGrip.vue'

const props = defineProps<{
  map: MapPlan
  backdrop: string | null
  racks: Rack[]
  /** The picked rack: its short name, or while laying out, its key. */
  selected: string | null
  /** The racks being laid out, in place of `racks`' boxes. */
  layout?: LayoutRack[] | null
  /** The map's size while it is laid out. */
  size?: { width: number; height: number } | null
  /** The floor plan is being drawn: racks are shown faded and cannot be picked. */
  drawing?: boolean
  /** Racks' pictures as the page can show them, by attachment id. */
  pictures?: Record<string, string>
}>()
const emit = defineEmits<{
  pick: [id: string]
  move: [key: string, x: number, y: number, step: 'push' | 'replace']
  resize: [key: string, w: number, h: number, step: 'push' | 'replace']
  turn: [key: string, deg: number, step: 'push' | 'replace']
}>()

interface Shown {
  key: string
  id: string
  name: string
  x: number
  y: number
  w: number
  h: number
  rotate: number
  /** The picture to draw in place of the box. */
  href: string | null
  count: number
}
const editing = computed(() => !!props.layout)
const width = computed(() => props.size?.width ?? props.map.width)
const height = computed(() => props.size?.height ?? props.map.height)
const hrefOf = (p: string | null | undefined) =>
  !p ? null : isNewPicture(p) ? p : (props.pictures?.[p] ?? null)
const shown = computed<Shown[]>(() => {
  if (!props.layout)
    return props.racks.map((r) => ({
      key: r.plan.id,
      ...r.plan,
      rotate: r.plan.rotate ?? 0,
      href: hrefOf(r.plan.picture),
      count: r.binCount,
    }))
  const counts = new Map(props.racks.map((r) => [r.locationId, r.binCount]))
  return props.layout.map((r) => ({
    ...r,
    name: `Rack ${r.id}`,
    href: hrefOf(r.picture),
    count: counts.get(r.key) ?? 0,
  }))
})
const turn = (r: Shown) =>
  r.rotate ? `rotate(${r.rotate} ${r.x + r.w / 2} ${r.y + r.h / 2})` : undefined

const words = (n: number) => `${n} ${n === 1 ? 'bin' : 'bins'}`
const svg = ref<SVGSVGElement | null>(null)

interface Drag {
  key: string
  what: 'move' | 'resize' | 'turn'
  x: number
  y: number
  from: Shown
  /** Map units per screen pixel. */
  scale: number
  moved: boolean
}
let drag: Drag | null = null

/** A pointer's place in map units, through the map's own scaling; by the measured scale where the page can't say. */
function at(e: PointerEvent, scale: number): { x: number; y: number } {
  const ctm = svg.value?.getScreenCTM?.()
  if (!ctm || typeof DOMPoint === 'undefined') return { x: e.clientX * scale, y: e.clientY * scale }
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse())
  return { x: p.x, y: p.y }
}
let pressedAt = { x: 0, y: 0 }

function down(e: PointerEvent, r: Shown, what: 'move' | 'resize' | 'turn'): void {
  if (!editing.value || props.drawing) return
  emit('pick', r.key)
  const box = svg.value?.getBoundingClientRect()
  const scale = box && box.width ? width.value / box.width : 1
  drag = { key: r.key, what, x: e.clientX, y: e.clientY, from: { ...r }, scale, moved: false }
  pressedAt = at(e, scale)
  // Followed on the window, so a quick drag that leaves the rack still moves it.
  window.addEventListener('pointermove', drift)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}
function drift(e: PointerEvent): void {
  if (!drag) return
  const dx = e.clientX - drag.x
  const dy = e.clientY - drag.y
  // A press that barely moves is a click, which picks the rack.
  if (!drag.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return
  const step = drag.moved ? 'replace' : 'push'
  drag.moved = true
  const f = drag.from
  if (drag.what === 'move') {
    emit('move', drag.key, f.x + dx * drag.scale, f.y + dy * drag.scale, step)
    return
  }
  if (drag.what === 'turn') {
    // The turn the pointer has made about the rack's middle since the press.
    const p = at(e, drag.scale)
    const cx = f.x + f.w / 2
    const cy = f.y + f.h / 2
    const by = Math.atan2(p.y - cy, p.x - cx) - Math.atan2(pressedAt.y - cy, pressedAt.x - cx)
    const deg = f.rotate + (by * 180) / Math.PI
    emit('turn', drag.key, e.shiftKey ? Math.round(deg / 15) * 15 : deg, step)
    return
  }
  // The pointer's travel along the rack's own sides, for a turned rack.
  const a = (f.rotate * Math.PI) / 180
  const along = dx * Math.cos(a) + dy * Math.sin(a)
  const across = -dx * Math.sin(a) + dy * Math.cos(a)
  emit('resize', drag.key, f.w + along * drag.scale, f.h + across * drag.scale, step)
}
function up(): void {
  drag = null
  window.removeEventListener('pointermove', drift)
  window.removeEventListener('pointerup', up)
  window.removeEventListener('pointercancel', up)
}
onBeforeUnmount(up)

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
function onKey(e: KeyboardEvent, r: Shown) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    emit('pick', r.key)
    return
  }
  const arrow = ARROWS[e.key]
  if (!editing.value || !arrow) return
  e.preventDefault()
  const by = e.shiftKey ? 10 : 1
  emit('pick', r.key)
  emit('move', r.key, r.x + arrow[0] * by, r.y + arrow[1] * by, 'push')
}
/** Map units per screen pixel, as the plan is drawn now. */
const perPixel = ref(1)
let watching: ResizeObserver | null = null
onMounted(() => {
  const measure = () => {
    const w = svg.value?.getBoundingClientRect().width
    if (w) perPixel.value = width.value / w
  }
  measure()
  if (typeof ResizeObserver !== 'undefined' && svg.value) {
    watching = new ResizeObserver(measure)
    watching.observe(svg.value)
  }
})
onBeforeUnmount(() => watching?.disconnect())
/** The resize handle: about 22 pixels on screen, big enough to grab on a phone, whatever the map's scale. */
const grip = computed(() => Math.max(8, Math.round(22 * perPixel.value)))
</script>

<template>
  <svg
    ref="svg"
    class="plan"
    :class="{ editing, drawing }"
    :viewBox="`0 0 ${width} ${height}`"
    role="group"
    :aria-label="
      drawing
        ? `${map.name}: draw the floor plan`
        : editing
          ? `${map.name}: move and resize racks`
          : `${map.name}: pick a rack`
    "
  >
    <slot v-if="drawing" name="under" :grip="grip" />
    <image
      v-else-if="backdrop"
      class="backdrop"
      :href="backdrop"
      x="0"
      y="0"
      :width="width"
      :height="height"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    />
    <rect v-else class="outline" x="2" y="2" :width="width - 4" :height="height - 4" />
    <!-- The map's edge while drawing, so walls can be lined up with it. -->
    <rect
      v-if="drawing"
      class="edge"
      x="1"
      y="1"
      :width="width - 2"
      :height="height - 2"
      pointer-events="none"
    />
    <rect
      v-if="editing && backdrop"
      class="edge"
      x="1"
      y="1"
      :width="width - 2"
      :height="height - 2"
    />
    <g
      v-for="r in shown"
      :key="r.key"
      class="rack"
      :class="{ on: selected === r.key }"
      :data-rack="r.id"
      :data-key="r.key"
      :role="drawing ? undefined : 'button'"
      :tabindex="drawing ? -1 : 0"
      :aria-hidden="drawing ? 'true' : undefined"
      :aria-pressed="drawing ? undefined : selected === r.key"
      :aria-label="`${r.name}, ${words(r.count)}`"
      @click="!drawing && emit('pick', r.key)"
      @keydown="!drawing && onKey($event, r)"
      @pointerdown="down($event, r, 'move')"
    >
      <g :transform="turn(r)">
        <image
          v-if="r.href"
          class="picture"
          :href="r.href"
          :x="r.x"
          :y="r.y"
          :width="r.w"
          :height="r.h"
          preserveAspectRatio="none"
        />
        <rect
          class="frame"
          :class="{ pictured: r.href }"
          :x="r.x"
          :y="r.y"
          :width="r.w"
          :height="r.h"
          rx="3"
        />
      </g>
      <text class="id" :x="r.x + r.w / 2" :y="r.y + r.h / 2 + 6" text-anchor="middle">
        {{ r.id }}
      </text>
      <!-- A thin or turned rack has no fixed corner for its count: it goes just past the rack's end, or under its name. -->
      <text
        v-if="r.count && !editing"
        class="count"
        :x="r.rotate ? r.x + r.w / 2 : r.h < 30 ? r.x + r.w + 6 : r.x + r.w - 6"
        :y="r.rotate ? r.y + r.h / 2 + 24 : r.h < 30 ? r.y + r.h / 2 + 5 : r.y + 16"
        :text-anchor="r.rotate ? 'middle' : r.h < 30 ? 'start' : 'end'"
      >
        {{ words(r.count) }}
      </text>
      <g v-if="editing && selected === r.key" :transform="turn(r)" aria-hidden="true">
        <DragGrip
          kind="resize"
          data-grip
          :cx="r.x + r.w"
          :cy="r.y + r.h"
          :size="grip"
          @pointerdown.stop="down($event, r, 'resize')"
        />
        <DragGrip
          kind="turn"
          data-grip-turn
          :cx="r.x + r.w + grip * 0.8"
          :cy="r.y - grip * 0.8"
          :size="grip"
          @pointerdown.stop="down($event, r, 'turn')"
        />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.plan {
  display: block;
  width: 100%;
  height: auto;
}
.outline {
  fill: var(--paper);
  stroke: var(--hole);
  stroke-width: 4;
}
.rack {
  cursor: pointer;
  outline: none;
}
.rack .frame {
  fill: var(--board);
  stroke: var(--mute);
  stroke-width: 2;
}
.rack:hover .frame {
  stroke: var(--ink);
}
/* A rack drawn as a picture shows only the picture, with its box's edge when it is hovered, picked or laid out. */
.rack .frame.pictured {
  fill: transparent;
  stroke: transparent;
}
.rack:hover .frame.pictured,
.editing .rack .frame.pictured {
  stroke: var(--mute);
  stroke-dasharray: 6 4;
}
.rack.on .frame.pictured {
  fill: rgba(255, 246, 204, 0.45);
  stroke: var(--ink);
  stroke-dasharray: none;
}
.rack .id {
  paint-order: stroke;
  stroke: var(--paper);
  stroke-width: 4px;
  stroke-linejoin: round;
}
.rack.on .frame {
  fill: #fff6cc;
  stroke: var(--ink);
  stroke-width: 4;
}
.rack:focus-visible .frame {
  stroke: var(--bin);
  stroke-width: 5;
}
.rack .id {
  font:
    800 18px 'Archivo Variable',
    sans-serif;
  fill: var(--mute);
}
.edge {
  fill: none;
  stroke: var(--mute);
  stroke-width: 2;
  stroke-dasharray: 8 6;
}
.editing .rack {
  cursor: grab;
  touch-action: none;
}
.editing {
  user-select: none;
}
.drawing .rack {
  opacity: 0.35;
  pointer-events: none;
}
.rack .count {
  font:
    700 13px 'Archivo Variable',
    sans-serif;
  fill: var(--bin);
}
</style>
