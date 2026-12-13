<script setup lang="ts">
// The picked bin while editing: rename it, set its width, put it on or take it off the map, delete it; or bring a
// HomeBox location from elsewhere onto this rack as a bin. Nothing is written until the edit is saved.
import { ref, watch } from 'vue'
import { MAX_W, MIN_W, isNew, type DraftBin } from '../map/draft.ts'
import { levelCode, type Rack } from '../map/model.ts'
import type { OutsideLocation } from '../map/useMap.ts'

const props = defineProps<{
  bin: DraftBin | null
  rack: Rack
  outside: OutsideLocation[]
}>()
const emit = defineEmits<{
  rename: [name: string]
  resize: [width: number]
  place: [level: number]
  unplace: []
  remove: []
  moveIn: [location: OutsideLocation, level: number]
}>()

const name = ref('')
watch(
  () => props.bin?.name,
  (n) => (name.value = n ?? ''),
  { immediate: true },
)
/** The slider covers usual bins; the box takes any width up to the most a bin can be. */
const SLIDER_MAX = 300
function resize(e: Event) {
  const w = Number((e.target as HTMLInputElement).value)
  if (Number.isFinite(w) && w >= MIN_W) emit('resize', Math.min(Math.round(w), MAX_W))
}
const chosen = ref('')
const level = ref(0)
function moveIn() {
  const loc = props.outside.find((l) => l.id === chosen.value)
  if (loc) emit('moveIn', loc, level.value)
  chosen.value = ''
}
</script>

<template>
  <aside class="panel">
    <template v-if="bin">
      <label class="name">
        Name
        <input
          v-model="name"
          @change="emit('rename', name)"
          @keydown.enter="emit('rename', name)"
        />
      </label>
      <p class="where">
        On {{ levelCode(rack, bin.level) }}{{ bin.placement ? '' : ', not on the map' }}
      </p>
      <fieldset v-if="bin.placement" class="width">
        <legend>Width</legend>
        <input
          type="range"
          :min="MIN_W"
          :max="Math.max(SLIDER_MAX, bin.placement.w)"
          :value="bin.placement.w"
          aria-label="Width"
          data-width="slider"
          @input="resize"
        />
        <input
          type="number"
          :min="MIN_W"
          :max="MAX_W"
          :value="bin.placement.w"
          aria-label="Width, as a number"
          data-width="number"
          @change="resize"
        />
      </fieldset>
      <div class="actions">
        <button v-if="!bin.placement" data-act="place" @click="emit('place', bin.level)">
          Put on the map
        </button>
        <button v-else-if="!isNew(bin.id)" data-act="unplace" @click="emit('unplace')">
          Take off the map
        </button>
        <button class="danger" data-act="remove" @click="emit('remove')">
          {{ isNew(bin.id) ? 'Remove this new bin' : 'Delete the bin from HomeBox' }}
        </button>
      </div>
      <p v-if="!isNew(bin.id)" class="hint">
        Taking a bin off the map keeps it in HomeBox. Only an empty bin can be deleted; saving
        checks.
      </p>
    </template>
    <p v-else class="hint">Pick a bin to change it, or add one on a shelf.</p>

    <form v-if="outside.length" class="move-in" @submit.prevent="moveIn">
      <h3>Bring a HomeBox location onto {{ rack.plan.name }}</h3>
      <label>
        Location
        <select v-model="chosen" required>
          <option value="" disabled>Choose one</option>
          <option v-for="l in outside" :key="l.id" :value="l.id">{{ l.path }}</option>
        </select>
      </label>
      <label>
        Shelf
        <select v-model.number="level">
          <option v-for="l in rack.levels" :key="l.n" :value="l.n">
            {{ levelCode(rack, l.n) }}
          </option>
        </select>
      </label>
      <button type="submit" :disabled="!chosen">Move it here</button>
    </form>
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
input,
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
.name input {
  font-size: 20px;
  font-weight: 800;
  font-stretch: 112%;
}
.width {
  display: flex;
  gap: 10px;
  align-items: center;
  margin: 0 0 12px;
  padding: 0;
  border: 0;
}
.width legend {
  float: left;
  margin-right: 4px;
  font-weight: 700;
}
.width input[type='range'] {
  flex: 1;
  margin: 0;
  padding: 0;
  border: 0;
  accent-color: var(--bin);
}
.width input[type='number'] {
  width: 6em;
  margin: 0;
}
.where {
  margin: 0 0 10px;
  color: var(--mute);
  font-size: 15px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.actions button,
.move-in button {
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
.move-in {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--hole);
}
h3 {
  margin: 0 0 8px;
  font-size: 17px;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
