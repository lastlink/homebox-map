<script setup lang="ts">
// What HomeBox lists in the picked bin, each linking to its page in HomeBox.
import type { EntitySummary } from '../homebox/client.ts'

defineProps<{
  name: string | null
  where: string
  binId: string | null
  items: EntitySummary[] | null
  homeboxUi: string
  /** The item a search went to, highlighted. */
  found?: string | null
}>()
</script>

<template>
  <aside class="panel" aria-live="polite">
    <p v-if="!binId" class="hint">Pick a bin to see what is in it.</p>
    <template v-else>
      <h2>{{ name }}</h2>
      <p class="where">{{ where }}</p>
      <p v-if="items === null" class="hint">Reading the bin from HomeBox…</p>
      <p v-else-if="items.length === 0" class="hint">HomeBox lists nothing in this bin.</p>
      <ul v-else>
        <li
          v-for="i in items"
          :key="i.id"
          :class="{ found: found === i.id }"
          :aria-current="found === i.id ? 'true' : undefined"
        >
          <a :href="`${homeboxUi}/item/${i.id}`">{{ i.name }}</a>
        </li>
      </ul>
      <p class="open"><a :href="`${homeboxUi}/location/${binId}`">Open the bin in HomeBox</a></p>
    </template>
  </aside>
</template>

<style scoped>
.panel {
  border: 3px solid var(--ink);
  border-radius: 14px;
  padding: 14px 16px;
}
h2 {
  margin: 0 0 2px;
  font-size: 22px;
}
.where {
  margin: 0 0 10px;
  color: var(--mute);
  font-size: 15px;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  padding: 7px 0;
  border-top: 1px solid var(--hole);
}
.hint {
  margin: 0;
  color: var(--mute);
}
.open {
  margin: 12px 0 0;
}
.found {
  margin: 0 -8px;
  padding-left: 8px;
  padding-right: 8px;
  background: var(--pick);
  border-radius: 6px;
}
</style>
