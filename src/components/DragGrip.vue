<script setup lang="ts">
// A handle drawn on the map for dragging: a square with a two-headed arrow to resize (it turns with its shape, so the
// arrow shows which way the sides go), or a circle with a curved arrow to turn. Its lines stay two pixels thick on
// screen however the map is scaled. Listeners and data- attributes given to it go on its outer group.
defineProps<{ kind: 'resize' | 'turn'; cx: number; cy: number; size: number }>()

const RESIZE = 'M-.45 -.45L.45 .45M.45 0V.45H0M-.45 0V-.45H0'
const TURN = 'M.5 .05A.5 .5 0 1 1 .05 -.5M-.15 -.72L.08 -.5L-.15 -.28'
</script>

<template>
  <g class="grip-handle" :class="kind" :transform="`translate(${cx} ${cy})`">
    <rect
      v-if="kind === 'resize'"
      :x="-size / 2"
      :y="-size / 2"
      :width="size"
      :height="size"
      rx="2"
      vector-effect="non-scaling-stroke"
    />
    <circle v-else :r="size / 2" vector-effect="non-scaling-stroke" />
    <path
      :d="kind === 'resize' ? RESIZE : TURN"
      :transform="`scale(${size * 0.62})`"
      vector-effect="non-scaling-stroke"
    />
  </g>
</template>

<style scoped>
.grip-handle rect,
.grip-handle circle {
  fill: var(--paper);
  stroke: var(--ink);
  stroke-width: 2;
}
.grip-handle path {
  fill: none;
  stroke: var(--ink);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}
.resize {
  cursor: nwse-resize;
}
.turn {
  cursor: grab;
}
</style>
