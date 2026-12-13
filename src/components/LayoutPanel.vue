<script setup lang="ts">
// The picked rack while the map is laid out: its name, how many shelves it has, its place and size typed in for when a
// drag is not exact enough, how far it is turned, and a picture to draw it as (for a rack that isn't a plain box);
// deleting it; adding a rack; and the map's own size. Nothing is written until the
// layout is saved.
import { ref, watch } from 'vue'
import { MAX_LEVELS, MIN_LEVELS, MIN_SIDE, isNewRack, type LayoutRack } from '../map/layout.ts'

const props = defineProps<{
  rack: LayoutRack | null
  width: number
  height: number
  /** Bins HomeBox holds on the picked rack. */
  bins: number
}>()
const emit = defineEmits<{
  rename: [id: string]
  levels: [n: number]
  move: [x: number, y: number]
  resize: [w: number, h: number]
  turn: [deg: number, step: 'push' | 'replace']
  picture: [file: File | null]
  remove: []
  add: []
  mapSize: [width: number, height: number]
}>()

const name = ref('')
watch(
  () => props.rack?.id,
  (n) => (name.value = n ?? ''),
  { immediate: true },
)
const num = (e: Event) => Number((e.target as HTMLInputElement).value)
function box(field: 'x' | 'y' | 'w' | 'h', e: Event): void {
  const r = props.rack
  const v = num(e)
  if (!r || !Number.isFinite(v)) return
  if (field === 'x' || field === 'y') emit('move', field === 'x' ? v : r.x, field === 'y' ? v : r.y)
  else emit('resize', field === 'w' ? v : r.w, field === 'h' ? v : r.h)
}
function turnTo(e: Event, step: 'push' | 'replace'): void {
  const v = num(e)
  if (Number.isFinite(v)) emit('turn', v, step)
}
function pickFile(e: Event): void {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) emit('picture', file)
  input.value = ''
}
function size(field: 'width' | 'height', e: Event): void {
  const v = num(e)
  if (Number.isFinite(v))
    emit('mapSize', field === 'width' ? v : props.width, field === 'height' ? v : props.height)
}
</script>

<template>
  <aside class="panel layout">
    <template v-if="rack">
      <label class="name">
        Rack
        <input
          v-model="name"
          data-rack-name
          @change="emit('rename', name)"
          @keydown.enter="emit('rename', name)"
        />
      </label>
      <label>
        Shelves, the floor included
        <input
          type="number"
          :min="MIN_LEVELS"
          :max="MAX_LEVELS"
          :value="rack.levels"
          data-rack-levels
          @change="emit('levels', num($event))"
        />
      </label>
      <fieldset class="box">
        <legend>Place and size on the map</legend>
        <label>
          Left
          <input
            type="number"
            min="0"
            :max="width"
            :value="rack.x"
            data-box="x"
            @change="box('x', $event)"
          />
        </label>
        <label>
          Top
          <input
            type="number"
            min="0"
            :max="height"
            :value="rack.y"
            data-box="y"
            @change="box('y', $event)"
          />
        </label>
        <label>
          Width
          <input
            type="number"
            :min="MIN_SIDE"
            :max="width"
            :value="rack.w"
            data-box="w"
            @change="box('w', $event)"
          />
        </label>
        <label>
          Height
          <input
            type="number"
            :min="MIN_SIDE"
            :max="height"
            :value="rack.h"
            data-box="h"
            @change="box('h', $event)"
          />
        </label>
      </fieldset>
      <fieldset class="turn">
        <legend>Turn, in degrees clockwise</legend>
        <input
          type="range"
          min="-180"
          max="180"
          step="1"
          :value="rack.rotate"
          data-rack-turn="slider"
          aria-label="Turn"
          @input="turnTo($event, 'replace')"
          @change="turnTo($event, 'replace')"
        />
        <input
          type="number"
          min="-180"
          max="180"
          :value="rack.rotate"
          data-rack-turn="number"
          aria-label="Turn, degrees"
          @change="turnTo($event, 'push')"
        />
        <button data-rack-turn="90" @click="emit('turn', rack.rotate + 90, 'push')">
          Turn 90°
        </button>
      </fieldset>
      <fieldset class="picture">
        <legend>Drawn as</legend>
        <p class="hint">
          {{ rack.picture ? "A picture, stretched to the rack's box." : 'A plain box.' }}
          A picture suits a rack that isn't a box: a corner unit, a round carousel.
        </p>
        <div class="actions">
          <label class="file">
            {{ rack.picture ? 'Another picture…' : 'Picture…' }}
            <input
              type="file"
              accept="image/svg+xml,image/png,image/jpeg,image/gif,image/webp,.svg"
              data-rack-picture
              @change="pickFile"
            />
          </label>
          <button v-if="rack.picture" data-rack-picture-remove @click="emit('picture', null)">
            Plain box
          </button>
        </div>
      </fieldset>
      <div class="actions">
        <button class="danger" data-layout="remove" @click="emit('remove')">
          {{ isNewRack(rack.key) ? 'Remove this new rack' : 'Delete the rack from HomeBox' }}
        </button>
      </div>
      <p v-if="!isNewRack(rack.key)" class="hint">
        {{
          bins
            ? `It holds ${bins} ${bins === 1 ? 'bin' : 'bins'}: move ${bins === 1 ? 'it' : 'them'} to another rack before deleting it.`
            : 'Only an empty rack can be deleted, with its shelves; saving checks.'
        }}
        Fewer shelves takes the top ones away, and they must be empty too.
      </p>
    </template>
    <p v-else class="hint">Pick a rack on the map to change it, or add one.</p>
    <div class="actions add">
      <button data-layout="add" @click="emit('add')">Add a rack</button>
    </div>

    <fieldset class="box map-size">
      <legend>Map size</legend>
      <label>
        Width
        <input
          type="number"
          min="100"
          :value="width"
          data-map="width"
          @change="size('width', $event)"
        />
      </label>
      <label>
        Height
        <input
          type="number"
          min="100"
          :value="height"
          data-map="height"
          @change="size('height', $event)"
        />
      </label>
    </fieldset>
  </aside>
</template>

<style scoped>
.panel {
  border: 3px solid var(--ink);
  border-radius: 14px;
  padding: 14px 16px;
}
label {
  display: block;
  font-weight: 700;
  margin-bottom: 8px;
}
input {
  display: block;
  width: 100%;
  margin-top: 4px;
  padding: 7px 10px;
  font: inherit;
  border: 2px solid var(--ink);
  border-radius: 10px;
  background: var(--paper);
}
.name input {
  font-size: 20px;
  font-weight: 800;
  font-stretch: 112%;
}
/* Place and size: four short numbers, two to a row. */
.box {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
  margin: 0 0 12px;
  padding: 0;
  border: 0;
}
.box legend {
  grid-column: 1 / -1;
  margin-bottom: 6px;
  font-weight: 700;
}
.box label {
  font-weight: 600;
  font-size: 15px;
}
/* Turn: a slider and its number side by side, then the quarter-turn button. */
.turn,
.picture {
  margin: 0 0 12px;
  padding: 0;
  border: 0;
}
.turn {
  display: grid;
  grid-template-columns: 1fr 80px;
  gap: 8px;
  align-items: center;
}
.turn legend,
.picture legend {
  margin-bottom: 6px;
  font-weight: 700;
}
.turn input {
  margin: 0;
}
.turn input[type='range'] {
  padding: 0;
  border: 0;
}
.turn button {
  grid-column: 1 / -1;
  justify-self: start;
  padding: 6px 14px;
  border: 2px solid var(--ink);
  border-radius: 999px;
  background: var(--paper);
  font-weight: 700;
  cursor: pointer;
}
.picture .hint {
  margin: 0 0 8px;
}
.file {
  margin: 0;
  padding: 6px 14px;
  border: 2px solid var(--ink);
  border-radius: 999px;
  background: var(--paper);
  cursor: pointer;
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
.map-size {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--hole);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.actions.add {
  margin-top: 12px;
}
.actions button {
  padding: 6px 14px;
  border: 2px solid var(--ink);
  border-radius: 999px;
  background: var(--paper);
  font-weight: 700;
  cursor: pointer;
}
.actions .danger {
  border-color: var(--warn);
  color: var(--warn);
}
.hint {
  margin: 10px 0 0;
  color: var(--mute);
  font-size: 15px;
}
</style>
