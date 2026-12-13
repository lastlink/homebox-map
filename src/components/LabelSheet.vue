<script setup lang="ts">
// Printable labels for a rack's bins: each with a QR code that opens the map at that bin, the bin's name and shelf.
// Sized for 2 x 1.25 inch labels; the page prints without the map around it.
import { computed } from 'vue'
import { encode } from 'uqr'
import type { DraftBin } from '../map/draft.ts'
import { levelCode, type Rack } from '../map/model.ts'

const props = defineProps<{
  rack: Rack
  bins: DraftBin[]
  link: (binId: string) => string
  mapName: string
}>()
const emit = defineEmits<{ close: [] }>()
const print = () => window.print()

const labels = computed(() =>
  [...props.bins]
    .sort((a, b) => b.level - a.level || (a.placement?.x ?? 1e9) - (b.placement?.x ?? 1e9))
    .map((b) => {
      const url = props.link(b.id)
      const qr = encode(url, { ecc: 'M', border: 2 })
      // One path of unit squares, so the code stays sharp at any print size.
      let d = ''
      qr.data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)))
      return { ...b, url, size: qr.size, d }
    }),
)
</script>

<template>
  <section class="sheet" :aria-label="`Labels for ${rack.plan.name}`">
    <div class="bar">
      <h2>Labels for {{ rack.plan.name }}</h2>
      <button class="print" @click="print">Print</button>
      <button @click="emit('close')">Back to the map</button>
      <p>
        Each code opens this map at its bin. Print on 2 × 1¼ inch labels, or cut along the lines.
      </p>
    </div>
    <p v-if="!labels.length" class="none">{{ rack.plan.name }} has no bins to label yet.</p>
    <ul class="labels">
      <li v-for="l in labels" :key="l.id" class="label" :data-url="l.url">
        <svg
          :viewBox="`0 0 ${l.size} ${l.size}`"
          shape-rendering="crispEdges"
          role="img"
          :aria-label="`QR code for ${l.name}`"
        >
          <rect :width="l.size" :height="l.size" fill="#fff" />
          <path :d="l.d" fill="#000" />
        </svg>
        <div class="text">
          <b>{{ l.name }}</b>
          <span>{{ levelCode(rack, l.level) }}</span>
          <small>{{ mapName }} storage</small>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 16px;
}
.bar h2 {
  margin: 0 8px 0 0;
  font-size: 26px;
}
.bar p {
  flex-basis: 100%;
  margin: 0;
  color: var(--mute);
}
.bar button {
  padding: 7px 16px;
  border: 2px solid var(--ink);
  border-radius: 999px;
  background: var(--paper);
  font-weight: 700;
  cursor: pointer;
}
.bar .print {
  background: var(--pick);
}
.none {
  color: var(--mute);
}
.labels {
  display: flex;
  flex-wrap: wrap;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.label {
  display: flex;
  gap: 0.08in;
  align-items: center;
  width: 2in;
  height: 1.25in;
  padding: 0.08in;
  border: 1px dashed var(--hole);
  break-inside: avoid;
  color: #000;
}
.label svg {
  width: 1.05in;
  height: 1.05in;
  flex: none;
}
.text {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.text b {
  font-size: 13pt;
  font-weight: 800;
  font-stretch: 112%;
  line-height: 1.1;
  overflow-wrap: break-word;
}
.text span {
  font-size: 16pt;
  font-weight: 800;
  margin-top: 2pt;
}
.text small {
  font-size: 7pt;
  margin-top: 2pt;
}
@media print {
  .bar {
    display: none;
  }
}
</style>
