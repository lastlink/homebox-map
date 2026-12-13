<script setup lang="ts">
// Beside the floor plan while it is drawn: buttons that add a wall, a dashed line, a room, a bench, a round thing, a
// door gap, an odd shape, a label, furniture or a picture; then the picked shape's own settings typed in (ends,
// corners, place and size, turn, name), its order and deleting it. Nothing is written until the floor plan is saved.
import { computed } from 'vue'
import * as D from '../map/drawing.ts'
import { FURNITURE, type Furniture } from '../map/furniture.ts'

const props = defineProps<{ shape: D.Shape | null; width: number; height: number }>()
const emit = defineEmits<{
  add: [what: D.NewShape]
  furniture: [piece: Furniture]
  corner: [how: 'add' | 'remove']
  picture: [file: File]
  mapSize: [width: number, height: number]
  change: [patch: Partial<D.Shape>, step: 'push' | 'replace']
  reorder: [to: 'front' | 'back']
  remove: []
}>()

const ADD: [D.NewShape, string][] = [
  ['wall', 'Wall'],
  ['dashed', 'Dashed line'],
  ['room', 'Room'],
  ['bench', 'Bench'],
  ['round', 'Round'],
  ['door', 'Door gap'],
  ['outline', 'Odd shape'],
  ['label', 'Label'],
]
const PIECES = Object.entries(FURNITURE) as [Furniture, { name: string }][]
const STYLES: [D.BoxStyle, string][] = [
  ['room', 'Room (walls all round)'],
  ['bench', 'Bench or table'],
  ['round', 'Round (a column)'],
  ['door', 'Door gap (covers a wall)'],
]
const OUTLINE_STYLES: [D.OutlineStyle, string][] = [
  ['room', 'Room (walls all round)'],
  ['bench', 'Bench or counter'],
  ['wall', 'Walls only, not filled'],
]

const num = (e: Event) => Number((e.target as HTMLInputElement).value)
function set(field: string, e: Event, step: 'push' | 'replace' = 'push'): void {
  const v = num(e)
  if (Number.isFinite(v)) emit('change', { [field]: v } as Partial<D.Shape>, step)
}
/** One corner of an outline moved to a typed place. */
function setCorner(i: number, axis: 0 | 1, e: Event): void {
  const s = props.shape
  const v = num(e)
  if (s?.kind !== 'outline' || !Number.isFinite(v)) return
  const points = s.points.map((p, j) => (j === i ? (axis ? [p[0], v] : [v, p[1]]) : p))
  emit('change', { points } as Partial<D.Shape>, 'push')
}
function size(field: 'width' | 'height', e: Event): void {
  const v = num(e)
  if (Number.isFinite(v))
    emit('mapSize', field === 'width' ? v : props.width, field === 'height' ? v : props.height)
}
function pickFile(e: Event): void {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) emit('picture', file)
  input.value = ''
}
/** Fields for a box's or picture's place and size, or a wall's two ends. */
const fields = computed<[string, string, number][]>(() => {
  const s = props.shape
  if (!s) return []
  if (s.kind === 'wall')
    return [
      ['x1', 'Start, from left', s.x1],
      ['y1', 'Start, from top', s.y1],
      ['x2', 'End, from left', s.x2],
      ['y2', 'End, from top', s.y2],
    ]
  if (s.kind === 'label')
    return [
      ['x', 'Left', s.x],
      ['y', 'Top', s.y],
    ]
  if (s.kind === 'box' || s.kind === 'item' || s.kind === 'picture')
    return [
      ['x', 'Left', s.x],
      ['y', 'Top', s.y],
      ['w', 'Width', s.w],
      ['h', 'Height', s.h],
    ]
  return []
})
const turns = computed(() => {
  const s = props.shape
  return s && (s.kind === 'box' || s.kind === 'item' || s.kind === 'label' || s.kind === 'picture')
    ? s
    : null
})
</script>

<template>
  <aside class="panel drawing">
    <fieldset class="add">
      <legend>Add</legend>
      <button v-for="[what, label] in ADD" :key="what" :data-add="what" @click="emit('add', what)">
        {{ label }}
      </button>
      <label class="file">
        Picture…
        <input
          type="file"
          accept="image/svg+xml,image/png,image/jpeg,image/gif,image/webp,.svg"
          data-add="picture"
          @change="pickFile"
        />
      </label>
    </fieldset>
    <fieldset class="add furniture">
      <legend>Furniture</legend>
      <button
        v-for="[piece, f] in PIECES"
        :key="piece"
        :data-furniture="piece"
        @click="emit('furniture', piece)"
      >
        {{ f.name }}
      </button>
    </fieldset>

    <template v-if="shape && shape.kind !== 'other'">
      <h3 data-shape-name>{{ D.shapeName(shape) }}</h3>
      <label v-if="shape.kind === 'label'">
        Text
        <input
          :value="shape.text"
          data-field="text"
          @change="emit('change', { text: ($event.target as HTMLInputElement).value }, 'push')"
        />
      </label>
      <label v-if="shape.kind === 'label'" class="check">
        <input
          type="checkbox"
          :checked="shape.small"
          data-field="small"
          @change="emit('change', { small: ($event.target as HTMLInputElement).checked }, 'push')"
        />
        Small (a restroom, a cupboard)
      </label>
      <label v-if="shape.kind === 'wall'" class="check">
        <input
          type="checkbox"
          :checked="shape.dashed"
          data-field="dashed"
          @change="emit('change', { dashed: ($event.target as HTMLInputElement).checked }, 'push')"
        />
        Dashed (an open edge between rooms)
      </label>
      <label v-if="shape.kind === 'box'">
        Kind
        <select
          :value="shape.style"
          data-field="style"
          @change="
            emit(
              'change',
              { style: ($event.target as HTMLSelectElement).value as D.BoxStyle },
              'push',
            )
          "
        >
          <option v-for="[v, label] in STYLES" :key="v" :value="v">{{ label }}</option>
        </select>
      </label>
      <template v-if="shape.kind === 'outline'">
        <label>
          Kind
          <select
            :value="shape.style"
            data-field="outline-style"
            @change="
              emit(
                'change',
                { style: ($event.target as HTMLSelectElement).value as D.OutlineStyle },
                'push',
              )
            "
          >
            <option v-for="[v, label] in OUTLINE_STYLES" :key="v" :value="v">{{ label }}</option>
          </select>
        </label>
        <label class="check">
          <input
            type="checkbox"
            :checked="shape.closed"
            data-field="closed"
            @change="
              emit('change', { closed: ($event.target as HTMLInputElement).checked }, 'push')
            "
          />
          Closed (the last corner joins the first)
        </label>
        <fieldset class="box">
          <legend>Corners</legend>
          <template v-for="(p, i) in shape.points" :key="i">
            <label>
              {{ i + 1 }}, from left
              <input
                type="number"
                :value="p[0]"
                :data-corner="`${i}x`"
                @change="setCorner(i, 0, $event)"
              />
            </label>
            <label>
              {{ i + 1 }}, from top
              <input
                type="number"
                :value="p[1]"
                :data-corner="`${i}y`"
                @change="setCorner(i, 1, $event)"
              />
            </label>
          </template>
        </fieldset>
        <div class="actions corners">
          <button data-corner-add @click="emit('corner', 'add')">Add a corner</button>
          <button
            data-corner-remove
            :disabled="shape.points.length <= (shape.closed ? 3 : 2)"
            @click="emit('corner', 'remove')"
          >
            Remove the last corner
          </button>
        </div>
      </template>
      <fieldset v-else class="box">
        <legend>Place and size</legend>
        <label v-for="[field, label, value] in fields" :key="field">
          {{ label }}
          <input type="number" :value="value" :data-field="field" @change="set(field, $event)" />
        </label>
      </fieldset>
      <fieldset v-if="turns" class="turn">
        <legend>Turn, in degrees clockwise</legend>
        <input
          type="range"
          min="-180"
          max="180"
          step="1"
          :value="turns.rotate"
          data-turn="slider"
          aria-label="Turn"
          @input="set('rotate', $event, 'replace')"
          @change="set('rotate', $event, 'replace')"
        />
        <input
          type="number"
          min="-180"
          max="180"
          :value="turns.rotate"
          data-turn="number"
          aria-label="Turn, degrees"
          @change="set('rotate', $event)"
        />
        <button data-turn="90" @click="emit('change', { rotate: turns.rotate + 90 }, 'push')">
          Turn 90°
        </button>
      </fieldset>
      <div class="actions">
        <button data-order="front" @click="emit('reorder', 'front')">Bring to front</button>
        <button data-order="back" @click="emit('reorder', 'back')">Send to back</button>
        <button class="danger" data-shape-remove @click="emit('remove')">Delete</button>
      </div>
    </template>
    <p v-else-if="shape" class="hint">
      This part of the drawing came from another program: it is kept as it is.
    </p>
    <p v-else class="hint">Pick a shape on the map to change it, or add one.</p>
    <fieldset class="box map-size">
      <legend>Map size</legend>
      <label>
        Width
        <input
          type="number"
          min="100"
          max="10000"
          :value="width"
          data-map-size="width"
          @change="size('width', $event)"
        />
      </label>
      <label>
        Height
        <input
          type="number"
          min="100"
          max="10000"
          :value="height"
          data-map-size="height"
          @change="size('height', $event)"
        />
      </label>
      <p class="hint wide">Not smaller than the racks already on the map reach.</p>
    </fieldset>
  </aside>
</template>

<style scoped>
.panel {
  border: 3px solid var(--ink);
  border-radius: 14px;
  padding: 14px 16px;
}
fieldset {
  margin: 0 0 12px;
  padding: 0;
  border: 0;
}
legend {
  margin-bottom: 6px;
  font-weight: 700;
}
h3 {
  margin: 12px 0 8px;
  padding-top: 12px;
  border-top: 1px solid var(--hole);
  font-size: 18px;
}
label {
  display: block;
  font-weight: 700;
  margin-bottom: 8px;
}
input:not([type='checkbox']):not([type='range']):not([type='file']),
select {
  display: block;
  width: 100%;
  margin-top: 4px;
  padding: 7px 10px;
  font: inherit;
  border: 2px solid var(--ink);
  border-radius: 10px;
  background: var(--paper);
}
.check {
  display: flex;
  gap: 8px;
  align-items: center;
  font-weight: 600;
}
.add {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.add legend {
  width: 100%;
}
button,
.file {
  padding: 6px 12px;
  border: 2px solid var(--ink);
  border-radius: 999px;
  background: var(--paper);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
  margin: 0;
}
.file input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.file:focus-within {
  outline: 3px solid var(--bin);
}
/* Place and size: short numbers, two to a row. */
.box {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
}
.box legend {
  grid-column: 1 / -1;
}
.box label {
  font-weight: 600;
  font-size: 15px;
}
.turn {
  display: grid;
  grid-template-columns: 1fr 80px;
  gap: 8px;
  align-items: center;
}
.turn button {
  grid-column: 1 / -1;
  justify-self: start;
}
.turn input[type='number'] {
  margin: 0;
}
.map-size {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--hole);
}
.wide {
  grid-column: 1 / -1;
  margin: 0;
}
.corners {
  margin-bottom: 12px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.danger {
  border-color: var(--warn);
  color: var(--warn);
}
.hint {
  margin: 10px 0 0;
  color: var(--mute);
  font-size: 15px;
}
</style>
