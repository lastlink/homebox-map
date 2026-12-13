<script setup lang="ts">
// Makes a map: a name and a size, then HomeBox gets a top-level location with them and the app shows it, empty, ready
// to be drawn on and have racks laid out. Closed, it is one button.
import { ref } from 'vue'
import { MAX_MAP, MIN_MAP } from '../map/layout.ts'

const props = defineProps<{
  create: (name: string, width: number, height: number) => Promise<boolean>
}>()
const open = ref(false)
const name = ref('')
const width = ref(800)
const height = ref(500)
const busy = ref(false)

async function submit(): Promise<void> {
  busy.value = true
  try {
    if (await props.create(name.value, width.value, height.value)) {
      open.value = false
      name.value = ''
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button v-if="!open" class="chip new" data-map="new" @click="open = true">New map</button>
  <form v-else class="new-map" @submit.prevent="submit">
    <label>
      Name
      <input v-model="name" required data-map-name />
    </label>
    <label>
      Width
      <input v-model.number="width" type="number" :min="MIN_MAP" :max="MAX_MAP" data-map-width />
    </label>
    <label>
      Height
      <input v-model.number="height" type="number" :min="MIN_MAP" :max="MAX_MAP" data-map-height />
    </label>
    <button type="submit" class="go" data-map="create" :disabled="busy">
      {{ busy ? 'Making…' : 'Make the map' }}
    </button>
    <button type="button" data-map="cancel" @click="open = false">Cancel</button>
  </form>
</template>

<style scoped>
.new-map {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: end;
  padding: 10px 14px;
  border: 3px solid var(--ink);
  border-radius: 14px;
}
label {
  font-weight: 700;
}
input {
  display: block;
  margin-top: 4px;
  padding: 7px 10px;
  font: inherit;
  border: 2px solid var(--ink);
  border-radius: 10px;
  background: var(--paper);
}
input[type='number'] {
  width: 110px;
}
button {
  padding: 6px 14px;
  border: 2px solid var(--ink);
  border-radius: 999px;
  background: var(--paper);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.new {
  border-style: dashed;
}
.go {
  background: var(--bin);
}
</style>
