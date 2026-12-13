<script setup lang="ts">
// One rack seen from the front: its levels stacked from the floor up, each a row of its bins in order, each as wide
// as its width, scrolling sideways when there are more than fit. Laid out in HTML rather than a scaled drawing, so
// the bin names stay readable on a phone. While editing, a bin drags to another place in its row or onto another
// shelf, and the arrow keys do the same.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { shelfOf, type DraftBin } from '../map/draft.ts'
import { levelCode, levelName, type Rack } from '../map/model.ts'

const props = defineProps<{
  rack: Rack
  bins: DraftBin[]
  selected: string | null
  editing: boolean
}>()
const emit = defineEmits<{
  pick: [binId: string]
  move: [binId: string, level: number, index: number, step: 'push' | 'replace']
  add: [level: number]
}>()

const root = ref<HTMLElement | null>(null)

const levels = computed(() => {
  const draft = Object.fromEntries(props.bins.map((b) => [b.id, b]))
  return Array.from(
    { length: props.rack.plan.levels },
    (_, i) => props.rack.plan.levels - 1 - i,
  ).map((n) => ({
    n,
    code: levelCode(props.rack, n),
    name: levelName(props.rack.plan, n),
    placed: shelfOf(draft, n),
    unplaced: props.bins.filter((b) => b.level === n && !b.placement),
  }))
})

/** Where a bin sits: its shelf and its place in the shelf's order. */
function whereOf(id: string): { level: number; index: number } | null {
  for (const l of levels.value) {
    const index = l.placed.findIndex((b) => b.id === id)
    if (index >= 0) return { level: l.n, index }
  }
  return null
}

interface Drag {
  id: string
  x: number
  y: number
  moved: boolean
}
let drag: Drag | null = null

function down(e: PointerEvent, b: DraftBin): void {
  if (!props.editing || !b.placement) return
  drag = { id: b.id, x: e.clientX, y: e.clientY, moved: false }
  // Followed on the window: moving the bin redraws its button, which drops any pointer capture on it.
  window.addEventListener('pointermove', drift)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  emit('pick', b.id)
}

/** The shelf under the pointer, or null between shelves. */
function shelfAt(y: number): HTMLElement | null {
  for (const el of root.value?.querySelectorAll<HTMLElement>('.shelf[data-level]') ?? []) {
    const r = el.getBoundingClientRect()
    if (y >= r.top && y <= r.bottom) return el
  }
  return null
}

function drift(e: PointerEvent): void {
  if (!drag) return
  // A press that barely moves is a click, which picks the bin.
  if (!drag.moved && Math.abs(e.clientX - drag.x) < 6 && Math.abs(e.clientY - drag.y) < 6) return
  const shelf = shelfAt(e.clientY)
  const now = whereOf(drag.id)
  if (!now) return
  const level = shelf ? Number(shelf.dataset.level) : now.level
  // Its place: after every other bin in that row whose middle is left of the pointer.
  const others = [...(shelf?.querySelectorAll<HTMLElement>('.row .bin') ?? [])].filter(
    (el) => el.dataset.bin !== drag!.id,
  )
  const index = shelf
    ? others.filter((el) => {
        const r = el.getBoundingClientRect()
        return r.left + r.width / 2 < e.clientX
      }).length
    : now.index
  if (level === now.level && index === now.index && drag.moved) return
  emit('move', drag.id, level, index, drag.moved ? 'replace' : 'push')
  drag.moved = true
}

function up(): void {
  drag = null
  window.removeEventListener('pointermove', drift)
  window.removeEventListener('pointerup', up)
  window.removeEventListener('pointercancel', up)
}
onBeforeUnmount(up)

/** Left and right move the picked bin along its shelf; up and down to the shelf above or below. */
function key(e: KeyboardEvent, b: DraftBin): void {
  if (!props.editing || !b.placement) return
  const at = whereOf(b.id)
  if (!at) return
  const to = { ...at }
  if (e.key === 'ArrowLeft') to.index -= 1
  else if (e.key === 'ArrowRight') to.index += 1
  else if (e.key === 'ArrowUp') to.level += 1
  else if (e.key === 'ArrowDown') to.level -= 1
  else return
  e.preventDefault()
  if (to.index < 0 || to.level < 0 || to.level >= props.rack.plan.levels) return
  emit('move', b.id, to.level, to.index, 'push')
  // A bin moved to another shelf is drawn again there; keep the keyboard on it.
  void nextTick(() => root.value?.querySelector<HTMLElement>(`[data-bin="${b.id}"]`)?.focus())
}

// A picked bin (one just added, or found by search) is scrolled into its row's view.
watch(
  () => [props.selected, props.bins.length],
  () =>
    void nextTick(() =>
      root.value
        ?.querySelector<HTMLElement>(`.row [data-bin="${props.selected}"]`)
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }),
    ),
)
</script>

<template>
  <section
    ref="root"
    class="front"
    :class="{ editing }"
    :aria-label="`${rack.plan.name} from the front`"
  >
    <h2>{{ rack.plan.name }}</h2>
    <p v-if="!rack.levels.length && !editing" class="note">
      {{ rack.plan.name }} has no shelves in HomeBox yet: add locations inside it, one per shelf.
    </p>
    <ol class="levels">
      <li v-for="l in levels" :key="l.n" class="level">
        <div class="lvl">
          <b>{{ l.code }}</b
          ><span>{{ l.name }}</span>
        </div>
        <div class="shelf" :data-level="l.n">
          <div class="row" :aria-label="`${l.code}, ${l.placed.length} bins`" role="group">
            <button
              v-for="b in l.placed"
              :key="b.id"
              class="bin"
              :class="{ on: selected === b.id }"
              :aria-pressed="selected === b.id"
              :data-bin="b.id"
              :style="{ '--w': b.placement!.w }"
              @click="emit('pick', b.id)"
              @pointerdown="down($event, b)"
              @keydown="key($event, b)"
            >
              <span class="label">{{ b.name }}</span>
            </button>
            <p v-if="!l.placed.length" class="empty">No bins on this shelf.</p>
          </div>
          <p v-if="l.unplaced.length" class="unplaced">
            <span>Not on the map yet:</span>
            <button
              v-for="b in l.unplaced"
              :key="b.id"
              class="chip"
              :class="{ on: selected === b.id }"
              :aria-pressed="selected === b.id"
              :data-bin="b.id"
              @click="emit('pick', b.id)"
            >
              {{ b.name }}
            </button>
          </p>
          <button v-if="editing" class="add" :data-add="l.n" @click="emit('add', l.n)">
            Add a bin on {{ l.code }}
          </button>
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
h2 {
  margin: 0 0 10px;
  font-size: 26px;
}
.note {
  color: var(--warn);
  margin: 0 0 10px;
}
.levels {
  list-style: none;
  margin: 0;
  padding: 0;
  border-left: 6px solid var(--mute);
  border-right: 6px solid var(--mute);
}
.level {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  border-bottom: 4px solid var(--mute);
}
.lvl {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 6px 8px;
  color: var(--mute);
  font-size: 13px;
  line-height: 1.2;
}
.lvl b {
  font-size: 16px;
  color: var(--ink);
}
.shelf {
  background: var(--board);
  padding: 10px 8px;
}
/* A shelf holds any number of bins: they keep their size and the row scrolls sideways. */
.row {
  display: flex;
  gap: 8px;
  min-height: 76px;
  /* The bins keep their height; a sideways scrollbar goes below them, not over them. */
  overflow: auto hidden;
  overscroll-behavior-x: contain;
  scroll-snap-type: x proximity;
}
.empty {
  margin: auto 0;
  color: var(--mute);
  font-size: 14px;
}
/* A bin's width is its HomeBox width at 2 px a unit (the edit panel sets it). */
.bin {
  flex: 0 0 calc(max(var(--w), 20) * 2px);
  height: 76px;
  scroll-snap-align: start;
  padding: 8px 6px;
  border: 2px solid var(--bin);
  border-radius: 6px;
  background: var(--bin-tint);
  cursor: pointer;
  display: flex;
  align-items: flex-start;
  justify-content: center;
}
.bin .label {
  width: 100%;
  padding: 3px 4px;
  background: var(--paper);
  border: 1.5px solid var(--bin);
  border-radius: 2px;
  font-weight: 700;
  font-size: 15px;
  line-height: 1.2;
  /* Narrow bins on a phone wrap the name onto up to three lines rather than cutting it. */
  overflow: hidden;
  overflow-wrap: break-word;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
}
.bin:hover {
  border-color: var(--ink);
}
/* The heavier edge is an inset shadow, so a picked bin keeps its size and its label does not rewrap. */
.bin.on {
  background: var(--pick);
  border-color: var(--ink);
  box-shadow: inset 0 0 0 1px var(--ink);
}
.unplaced {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin: 8px 0 0;
  font-size: 14px;
  color: var(--mute);
}
.chip {
  padding: 4px 10px;
  border: 2px dashed var(--bin);
  border-radius: 999px;
  background: var(--paper);
  font-weight: 600;
  cursor: pointer;
}
.chip.on {
  background: var(--pick);
  border: 2px solid var(--ink);
}
@media (prefers-reduced-motion: no-preference) {
  .bin {
    transition: background-color 0.12s;
  }
}
.editing .bin {
  cursor: grab;
  touch-action: none;
}
/* A drag would otherwise select the names it passes over. */
.editing .levels {
  user-select: none;
}
.add {
  margin-top: 8px;
  padding: 4px 12px;
  border: 2px dashed var(--mute);
  border-radius: 999px;
  background: var(--paper);
  font-weight: 600;
  cursor: pointer;
}
@media (max-width: 760px) {
  .level {
    grid-template-columns: 46px minmax(0, 1fr);
  }
  .lvl {
    padding: 6px 4px;
    font-size: 12px;
  }
  .shelf {
    padding: 10px 4px;
  }
  .row {
    min-height: 92px;
  }
  .bin {
    height: 92px;
    flex-basis: calc(max(var(--w), 20) * 1.6px);
    padding: 5px 3px;
  }
  .bin .label {
    padding: 2px 1px;
    font-size: 14px;
  }
}
</style>
