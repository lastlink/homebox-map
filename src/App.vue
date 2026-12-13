<script setup lang="ts">
// The map: the floor plan, then the front of the rack picked on it, then what is in the picked bin; or, while editing
// a rack, its bins to move, add and change, saved to HomeBox together; or, while laying out the map, its racks to
// move, resize, add and change; or, while drawing the floor plan, its walls, rooms, labels and pictures. With several
// maps, a picker switches between them.
import { computed, nextTick, onMounted, ref, watchEffect } from 'vue'
import { HomeBoxClient } from './homebox/client.ts'
import type { Change } from './map/draft.ts'
import { levelCode, levelName } from './map/model.ts'
import type { LayoutChange } from './map/layout.ts'
import { useLayout } from './map/useLayout.ts'
import { useDrawing } from './map/useDrawing.ts'
import { useMap, type MapEnv } from './map/useMap.ts'
import FloorPlan from './components/FloorPlan.vue'
import RackFront from './components/RackFront.vue'
import BinPanel from './components/BinPanel.vue'
import EditPanel from './components/EditPanel.vue'
import SignIn from './components/SignIn.vue'
import SearchBox from './components/SearchBox.vue'
import LabelSheet from './components/LabelSheet.vue'
import LayoutPanel from './components/LayoutPanel.vue'
import NewMap from './components/NewMap.vue'
import DrawingLayer from './components/DrawingLayer.vue'
import DrawingPanel from './components/DrawingPanel.vue'
import type { Hit } from './map/search.ts'

const props = defineProps<{ api?: HomeBoxClient; env?: MapEnv; homeboxUi?: string }>()
// The API is on the page's own origin, behind the same proxy as HomeBox (HomeBox sends no CORS headers).
const api = props.api ?? new HomeBoxClient('')
const map = useMap(api, props.env)
const layout = useLayout(api, map)
const draw = useDrawing(api, map)
const laying = computed(() => !!layout.layout.value)
const drawing = computed(() => !!draw.drawing.value)
/** Either way of changing the map itself, which hides the rack and bin views. */
const shaping = computed(() => laying.value || drawing.value)
const ui = computed(() => props.homeboxUi ?? import.meta.env.VITE_HOMEBOX_UI ?? '')
const where = computed(() => {
  const r = map.rack.value
  const b = map.bin.value
  return r && b
    ? `${r.plan.name}, ${levelName(r.plan, b.level).toLowerCase()} (${levelCode(r, b.level)})`
    : ''
})
const title = computed(() => (map.map.value ? `${map.map.value.name} storage` : 'Storage map'))
watchEffect(() => {
  if (typeof document !== 'undefined') document.title = title.value
})
/** One line per change in the list shown before saving. */
function describe(c: Change): string {
  const shelf = map.rack.value ? levelCode(map.rack.value, c.bin.level) : String(c.bin.level)
  if (c.kind === 'create') return `${c.name}: added on ${shelf}`
  if (c.kind === 'delete') return `${c.name}: deleted from HomeBox`
  // A bin moved to another shelf, or brought in, has moved along it too; saying so again adds nothing.
  const shelfChanged = c.what.includes('level') || c.what.includes('moved in')
  const what = shelfChanged ? c.what.filter((w) => w !== 'placement') : c.what
  const words = what.map(
    (w) =>
      ({
        name: 'renamed',
        placement: 'moved along the shelf',
        width: 'width changed',
        level: `moved to ${shelf}`,
        'moved in': `brought onto ${shelf}`,
        unplaced: 'taken off the map',
      })[w],
  )
  return `${c.name}: ${[...new Set(words)].join(', ')}`
}
const saveLabel = computed(() => {
  const n = map.pending.value.length
  if (map.saving.value) return 'Saving…'
  return n ? `Save ${n} ${n === 1 ? 'change' : 'changes'}` : 'Nothing to save'
})
const labels = ref(false)

/** One line per change in the list shown before saving a layout. */
function describeLayout(c: LayoutChange): string {
  if (c.kind === 'map') return `${c.name}: size ${c.width} × ${c.height}`
  if (c.kind === 'create') return `Rack ${c.name}: added, ${c.rack.levels} shelves`
  if (c.kind === 'delete') return `Rack ${c.name}: deleted from HomeBox`
  const words = c.what.map(
    (w) =>
      ({
        moved: 'moved',
        resized: 'resized',
        turned: `turned to ${c.rack.rotate}°`,
        picture: c.rack.picture ? 'new picture' : 'picture taken away',
        renamed: `renamed from ${c.was.id}`,
        levels: `${c.rack.levels} shelves`,
      })[w],
  )
  return `Rack ${c.name}: ${words.join(', ')}`
}
const drawSaveLabel = computed(() => {
  if (draw.saving.value) return 'Saving…'
  return draw.changes.value.length ? 'Save the floor plan' : 'Nothing to save'
})
const layoutSaveLabel = computed(() => {
  const n = layout.changes.value.length
  if (layout.saving.value) return 'Saving…'
  return n ? `Save ${n} ${n === 1 ? 'change' : 'changes'}` : 'Nothing to save'
})
/** Bins HomeBox holds on the rack picked in the layout. */
const layoutBins = computed(
  () => map.racks.value.find((r) => r.locationId === layout.picked.value)?.binCount ?? 0,
)

/** Goes to what a search found and brings its bin into view. */
async function goTo(hit: Hit) {
  labels.value = false
  await map.goTo(hit)
  await nextTick()
  const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  document
    .querySelector(`.front [data-bin="${hit.bin?.binId}"]`)
    ?.scrollIntoView?.({ block: 'center', behavior: smooth ? 'smooth' : 'auto' })
}
onMounted(() => map.start())
</script>

<template>
  <header class="top">
    <h1>{{ title }}</h1>
    <label v-if="map.maps.value.length > 1" class="maps">
      Map
      <select
        :value="map.map.value?.id"
        :disabled="map.editing.value || shaping"
        @change="map.pickMap(($event.target as HTMLSelectElement).value)"
      >
        <option v-for="m in map.maps.value" :key="m.id" :value="m.id">{{ m.name }}</option>
      </select>
    </label>
    <SearchBox
      v-if="map.signedIn.value"
      :run="map.find"
      :disabled="map.editing.value || shaping"
      @choose="goTo"
    />
    <button v-if="map.signedIn.value" class="out" @click="map.signOut()">Sign out</button>
  </header>
  <SignIn
    v-if="!map.signedIn.value"
    :error="map.error.value"
    :busy="map.loading.value"
    @sign-in="(email, password) => map.signIn(email, password)"
  />
  <main v-else-if="labels && map.rack.value">
    <LabelSheet
      :rack="map.rack.value"
      :bins="map.bins.value"
      :link="(bin) => map.linkTo(map.rack.value!.plan.id, bin)"
      :map-name="map.map.value?.name ?? ''"
      @close="labels = false"
    />
  </main>
  <main v-else>
    <p v-if="map.error.value" class="error" role="alert">{{ map.error.value }}</p>
    <p v-if="map.notice.value" class="notice" role="status">
      {{ map.notice.value.name }}: {{ map.notice.value.where.toLowerCase() }}.
      <a :href="`${ui}/item/${map.notice.value.id}`">Open it in HomeBox</a>
    </p>
    <p v-if="!map.map.value && !map.loading.value" class="hint" data-no-map>
      Your HomeBox has no map yet. A map is a top-level HomeBox location with
      <code>map_width</code> and <code>map_height</code> number fields; the locations in it with
      <code>map_x</code>, <code>map_y</code>, <code>map_w</code> and <code>map_h</code> are its
      racks.
    </p>
    <div v-if="laying" class="edit-bar layout-bar">
      <button data-layout="undo" :disabled="!layout.canUndo.value" @click="layout.undo()">
        Undo
      </button>
      <button
        data-layout="save"
        class="save"
        :disabled="
          layout.saving.value || !layout.changes.value.length || !!layout.problems.value.length
        "
        @click="layout.save()"
      >
        {{ layoutSaveLabel }}
      </button>
      <button data-layout="cancel" @click="layout.cancel()">Cancel</button>
      <p class="how">
        Drag a rack to move it, or its corner to resize it; with the keyboard, the arrow keys move
        the picked rack (with Shift, ten at a time). Its name, shelves and exact size are in its
        panel.
      </p>
      <p v-for="p in layout.problems.value" :key="p" class="error">{{ p }}</p>
    </div>
    <div v-if="drawing" class="edit-bar layout-bar">
      <button data-draw="undo" :disabled="!draw.canUndo.value" @click="draw.undo()">Undo</button>
      <button
        data-draw="save"
        class="save"
        :disabled="draw.saving.value || !draw.changes.value.length"
        @click="draw.save()"
      >
        {{ drawSaveLabel }}
      </button>
      <button data-draw="cancel" @click="draw.cancel()">Cancel</button>
      <p class="how">
        Add shapes from the panel, drag them into place, and drag a picked shape's handles: a wall's
        ends or an odd shape's corners (with Shift, at 15° steps), or the far corner of anything
        else to resize it; the round arrow at a shape's top right turns it. The arrow keys move the
        picked shape (with Shift, ten at a time) and Delete removes it. Racks are shown faded, to
        draw around.
      </p>
    </div>
    <div v-if="map.map.value" class="plan" :class="{ laying: shaping }">
      <FloorPlan
        :map="map.map.value"
        :backdrop="map.backdrop.value"
        :racks="map.racks.value"
        :layout="laying ? layout.racks.value : null"
        :size="laying ? layout.layout.value : drawing ? draw.drawing.value : null"
        :selected="laying ? layout.picked.value : (map.rack.value?.plan.id ?? null)"
        :drawing="drawing"
        :pictures="map.rackPictures.value"
        @pick="(id) => (laying ? layout.pick(id) : map.pick(id))"
        @move="(key, x, y, step) => layout.move(key, x, y, step)"
        @resize="(key, w, h, step) => layout.resize(key, w, h, step)"
        @turn="(key, deg, step) => layout.turn(key, deg, step)"
      >
        <template #under="{ grip }">
          <DrawingLayer
            v-if="draw.drawing.value"
            :drawing="draw.drawing.value"
            :picked="draw.picked.value"
            :grip="grip"
            @pick="(id) => draw.pick(id)"
            @change="(id, patch, step) => draw.change(id, patch, step)"
            @remove="(id) => draw.remove(id)"
          />
        </template>
      </FloorPlan>
      <DrawingPanel
        v-if="draw.drawing.value"
        :shape="draw.shape.value"
        :width="draw.drawing.value.width"
        :height="draw.drawing.value.height"
        @add="(what) => draw.add(what)"
        @furniture="(piece) => draw.addFurniture(piece)"
        @corner="(how) => draw.corner(draw.picked.value!, how)"
        @picture="(file) => draw.addPicture(file)"
        @map-size="(w, h) => draw.resizeMap(w, h)"
        @change="(patch, step) => draw.change(draw.picked.value!, patch, step)"
        @reorder="(to) => draw.reorder(draw.picked.value!, to)"
        @remove="draw.remove(draw.picked.value!)"
      />
      <LayoutPanel
        v-if="laying && layout.layout.value"
        :rack="layout.rack.value"
        :width="layout.layout.value.width"
        :height="layout.layout.value.height"
        :bins="layoutBins"
        @rename="(id) => layout.rename(layout.picked.value!, id)"
        @levels="(n) => layout.setLevels(layout.picked.value!, n)"
        @move="(x, y) => layout.move(layout.picked.value!, x, y)"
        @resize="(w, h) => layout.resize(layout.picked.value!, w, h)"
        @turn="(deg, step) => layout.turn(layout.picked.value!, deg, step)"
        @picture="(file) => layout.picture(layout.picked.value!, file)"
        @remove="layout.remove(layout.picked.value!)"
        @add="layout.add()"
        @map-size="(w, h) => layout.resizeMap(w, h)"
      />
    </div>
    <section v-if="drawing && draw.changes.value.length" class="changes">
      <h3>Changes to save</h3>
      <ul class="pending">
        <li v-for="c in draw.changes.value" :key="c">{{ c }}</li>
      </ul>
    </section>
    <section v-if="laying && layout.changes.value.length" class="changes">
      <h3>Changes to save</h3>
      <ul class="pending">
        <li v-for="c in layout.changes.value" :key="c.key">{{ describeLayout(c) }}</li>
      </ul>
    </section>
    <!-- The same racks as buttons: the thin ones are too small to tap on a phone's plan. -->
    <nav v-if="!shaping" class="racks" aria-label="Racks">
      <button
        v-for="r in map.racks.value"
        :key="r.plan.id"
        class="chip"
        :aria-pressed="map.rack.value?.plan.id === r.plan.id"
        :disabled="map.editing.value && map.rack.value?.plan.id !== r.plan.id"
        :data-rack-chip="r.plan.id"
        @click="map.pick(r.plan.id)"
      >
        {{ r.plan.id }}
      </button>
      <button
        v-if="map.map.value && !map.editing.value"
        class="chip lay"
        data-layout="begin"
        @click="layout.begin()"
      >
        Lay out the map
      </button>
      <button
        v-if="map.map.value && !map.editing.value"
        class="chip lay"
        data-draw="begin"
        :disabled="draw.starting.value"
        @click="draw.begin()"
      >
        Draw the floor plan
      </button>
      <NewMap v-if="!map.editing.value" :create="map.createMap" />
    </nav>
    <p v-if="map.map.value && !map.rack.value && !shaping" class="hint">
      Pick a rack on the plan to see its shelves and bins.
    </p>
    <div v-else-if="map.rack.value && !shaping" class="edit-bar">
      <template v-if="!map.editing.value">
        <button data-edit="begin" @click="map.beginEdit()">
          Edit rack {{ map.rack.value.plan.id }}
        </button>
        <button data-labels @click="labels = true">Print bin labels</button>
      </template>
      <template v-else>
        <button data-edit="undo" :disabled="!map.canUndo.value" @click="map.undo()">Undo</button>
        <button
          data-edit="save"
          class="save"
          :disabled="map.saving.value || !map.pending.value.length"
          @click="map.saveEdit()"
        >
          {{ saveLabel }}
        </button>
        <button data-edit="cancel" @click="map.cancelEdit()">Cancel</button>
        <p class="how">
          Drag a bin to another place on its shelf or onto another shelf; set its width beside the
          rack. With the keyboard, left and right move the picked bin along its shelf, up and down
          to the shelf above or below.
        </p>
        <p v-if="map.editNote.value" class="note">{{ map.editNote.value }}</p>
        <div
          v-if="map.conflicts.value.length"
          class="conflict"
          role="alertdialog"
          aria-label="Changed in HomeBox"
        >
          <p>
            Someone changed {{ map.conflicts.value.join(', ') }} in HomeBox since you started
            editing. Saving now replaces their change.
          </p>
          <button data-edit="force" @click="map.saveEdit(true)">Save over their change</button>
          <button data-edit="reload" @click="map.reloadEdit()">Drop my changes and reload</button>
        </div>
      </template>
    </div>
    <div v-if="map.rack.value && !shaping" class="below">
      <RackFront
        :rack="map.rack.value"
        :bins="map.bins.value"
        :selected="map.bin.value?.id ?? null"
        :editing="map.editing.value"
        @pick="(id) => map.pick(map.rack.value!.plan.id, id)"
        @move="(id, level, index, step) => map.moveBin(id, level, index, step)"
        @add="(level) => map.addBin(level)"
      />
      <EditPanel
        v-if="map.editing.value"
        :bin="map.bin.value"
        :rack="map.rack.value"
        :outside="map.outside.value"
        @rename="(name) => map.renameBin(map.bin.value!.id, name)"
        @resize="(w) => map.resizeBin(map.bin.value!.id, w)"
        @place="(level) => map.placeBin(map.bin.value!.id, level)"
        @unplace="map.unplaceBin(map.bin.value!.id)"
        @remove="map.deleteBin(map.bin.value!.id)"
        @move-in="(loc, level) => map.moveIn(loc, level)"
      />
      <BinPanel
        v-else
        :name="map.bin.value?.name ?? null"
        :where="where"
        :bin-id="map.bin.value?.id ?? null"
        :items="map.items.value"
        :found="map.found.value"
        :homebox-ui="ui"
      />
    </div>
    <!-- Below the rack, so a list that grows while a bin is dragged does not move the shelves under the pointer. -->
    <section v-if="map.editing.value && map.pending.value.length" class="changes">
      <h3>Changes to save</h3>
      <ul class="pending">
        <li v-for="c in map.pending.value" :key="c.id">{{ describe(c) }}</li>
      </ul>
    </section>
  </main>
</template>

<style scoped>
.top {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 20px;
  border-bottom: 3px solid var(--ink);
}
.top {
  flex-wrap: wrap;
}
.top h1 {
  margin: 0;
  font-size: 22px;
}
.out {
  margin-left: auto;
}
.maps {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
}
.maps select {
  padding: 6px 10px;
  border: 2px solid var(--ink);
  border-radius: 10px;
  background: var(--paper);
  font: inherit;
}
/* Printing is for bin labels: the header and its search box stay off the page. */
@media print {
  .top {
    display: none;
  }
}
.notice {
  padding: 10px 14px;
  border: 2px solid var(--ink);
  border-radius: 10px;
  background: #fff6cc;
}
.out {
  padding: 6px 14px;
  border: 2px solid var(--hole);
  border-radius: 999px;
  background: var(--paper);
  font-weight: 600;
  cursor: pointer;
}
main {
  padding: 16px 20px;
  max-width: 1180px;
}
.plan {
  max-width: 980px;
}
/* Laying out: the map with the picked rack's panel beside it, or under it on a phone. */
.plan.laying {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 20px;
  align-items: start;
  max-width: none;
}
.layout-bar {
  margin: 0 0 12px;
}
.chip.lay {
  border-style: dashed;
}
.chip[data-layout='begin'] {
  margin-left: auto;
}
@media (max-width: 760px) {
  .plan.laying {
    grid-template-columns: 1fr;
  }
}
.hint {
  color: var(--mute);
}
.racks {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}
.chip {
  min-width: 44px;
  min-height: 40px;
  padding: 6px 12px;
  border: 2px solid var(--hole);
  border-radius: 999px;
  background: var(--paper);
  font-weight: 700;
  cursor: pointer;
}
.chip[aria-pressed='true'] {
  background: var(--pick);
  border-color: var(--ink);
}
.error {
  color: var(--warn);
  font-weight: 700;
}
.below {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(260px, 1fr);
  gap: 20px;
  margin-top: 16px;
  align-items: start;
}
@media (max-width: 760px) {
  main {
    padding: 12px;
  }
  .below {
    grid-template-columns: 1fr;
  }
}
.edit-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 16px;
}
.edit-bar button {
  padding: 7px 16px;
  border: 2px solid var(--ink);
  border-radius: 999px;
  background: var(--paper);
  font-weight: 700;
  cursor: pointer;
}
.edit-bar .save {
  background: var(--pick);
}
.edit-bar button:disabled,
.chip:disabled {
  opacity: 0.45;
  cursor: default;
}
.how,
.note,
.conflict {
  flex-basis: 100%;
  margin: 0;
}
.how {
  color: var(--mute);
  font-size: 15px;
}
.changes {
  margin-top: 16px;
}
.changes h3 {
  margin: 0 0 6px;
  font-size: 17px;
}
.pending {
  margin: 0;
  padding-left: 20px;
}
.note {
  color: var(--warn);
}
.conflict {
  padding: 12px 14px;
  border: 3px solid var(--warn);
  border-radius: 12px;
}
.conflict p {
  margin: 0 0 10px;
}
.conflict button + button {
  margin-left: 8px;
}
</style>
