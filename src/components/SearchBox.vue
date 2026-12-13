<script setup lang="ts">
// "Find a thing": asks HomeBox as you type (after a short pause) and lists each match with the bin it is in.
import { ref, watch } from 'vue'
import type { Hit } from '../map/search.ts'

const props = defineProps<{ run: (text: string) => Promise<Hit[]>; disabled?: boolean }>()
const emit = defineEmits<{ choose: [hit: Hit] }>()

const text = ref('')
const hits = ref<Hit[]>([])
const open = ref(false)
const busy = ref(false)
const active = ref(-1)
const failed = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let asked = 0

watch(text, (t) => {
  clearTimeout(timer)
  if (t.trim().length < 2) {
    hits.value = []
    open.value = false
    return
  }
  timer = setTimeout(() => void ask(t), 250)
})

async function ask(t: string) {
  const mine = ++asked
  busy.value = true
  failed.value = ''
  try {
    const out = await props.run(t)
    if (mine !== asked) return
    hits.value = out
    active.value = out.length ? 0 : -1
    open.value = true
  } catch (e) {
    if (mine === asked) {
      failed.value = e instanceof Error ? e.message : String(e)
      open.value = true
    }
  } finally {
    if (mine === asked) busy.value = false
  }
}

function choose(h: Hit) {
  open.value = false
  emit('choose', h)
}

function key(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    open.value = false
    return
  }
  if (!open.value || !hits.value.length) return
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const n = hits.value.length
    active.value = (active.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
  } else if (e.key === 'Enter' && active.value >= 0) {
    e.preventDefault()
    choose(hits.value[active.value]!)
  }
}
</script>

<template>
  <div class="find">
    <input
      v-model="text"
      type="search"
      role="combobox"
      aria-label="Find a thing"
      aria-controls="find-results"
      :aria-expanded="open"
      :aria-activedescendant="open && active >= 0 ? `find-${active}` : undefined"
      autocomplete="off"
      :placeholder="
        disabled ? 'Save or cancel the edit to search' : 'Find a thing: solder, M3, PLA'
      "
      :disabled="disabled"
      @keydown="key"
      @focus="open = hits.length > 0"
      @blur="open = false"
    />
    <ul v-if="open" id="find-results" role="listbox" class="results" aria-label="Matches">
      <li v-if="failed" class="none">Could not search HomeBox: {{ failed }}</li>
      <li v-else-if="!hits.length" class="none">Nothing in HomeBox matches “{{ text.trim() }}”.</li>
      <li
        v-for="(h, i) in hits"
        :id="`find-${i}`"
        :key="h.id"
        role="option"
        :aria-selected="i === active"
        :class="{ off: !h.bin }"
        :data-hit="h.id"
        @mousedown.prevent="choose(h)"
        @mouseenter="active = i"
      >
        <b>{{ h.name }}</b>
        <span>{{ h.where }}</span>
      </li>
    </ul>
    <span v-if="busy" class="busy" aria-live="polite">Searching…</span>
  </div>
</template>

<style scoped>
.find {
  position: relative;
  flex: 1 1 220px;
  max-width: 460px;
}
input {
  width: 100%;
  font: inherit;
  padding: 8px 12px;
  border: 2px solid var(--ink);
  border-radius: 10px;
  background: var(--paper);
}
input:disabled {
  border-color: var(--hole);
}
.results {
  position: absolute;
  z-index: 10;
  left: 0;
  right: 0;
  top: calc(100% + 4px);
  margin: 0;
  padding: 4px;
  list-style: none;
  background: var(--paper);
  border: 2px solid var(--ink);
  border-radius: 10px;
  max-height: 60vh;
  overflow: auto;
}
.results li {
  padding: 7px 10px;
  border-radius: 6px;
  cursor: pointer;
}
.results li[aria-selected='true'] {
  background: var(--pick);
}
.results b {
  display: block;
}
.results span {
  display: block;
  font-size: 14px;
  color: var(--mute);
}
.results li[aria-selected='true'] span {
  color: var(--ink);
}
.results .off b {
  font-weight: 600;
}
.results .none {
  color: var(--mute);
  cursor: default;
}
.busy {
  position: absolute;
  right: 12px;
  top: 10px;
  font-size: 13px;
  color: var(--mute);
}
</style>
