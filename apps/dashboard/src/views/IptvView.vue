<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HomeIcon from '../components/HomeIcon.vue'
import HomeSupportIcon from '../components/HomeSupportIcon.vue'
import IptvPlayer from '../components/IptvPlayer.vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import { type Channel, categories, programmeLine, refitPage, useIptv } from '../composables/useIptv'
import { useIptvSchedule } from '../composables/useIptvSchedule'
import { useChannelLogos } from '../composables/useChannelLogos'
import { recordRecentChannel, resumeTarget, withoutQueryKey } from '../composables/useIptvRecent'
import './iptv-guide.css'

const { channels, groups, busy, error, refresh, isFavourite, toggleFavourite, favouriteError } = useIptv()
const route = useRoute()
const router = useRouter()
const resumeMessage = ref('')
const rowsPerPage = ref(6)
const rowsList = ref<HTMLElement>()
let rowsObserver: ResizeObserver | undefined
const guide = ref<HTMLElement>()
const categoryButton = ref<HTMLButtonElement>()
const categoryPanel = ref<HTMLElement>()
const favouritesButton = ref<HTMLButtonElement>()
const search = ref('')
const categoryQuery = ref('')
const category = ref<string | null>(null)
const favouritesOnly = ref(false)
const schedulesOnly = ref(false)
const playableOnly = ref(false)
const choosingCategory = ref(false)
const page = ref(0)
const selectedId = ref<string>()
const selectedChannel = computed(() => channels.value.find(({ id, playable }) => id === selectedId.value && playable === true))
const clock = ref(Date.now())
const detailsPanel = ref<HTMLElement>()
const detailsId = ref<string>()
const detailsChannel = computed(() => channels.value.find(({ id, hasGuide }) => id === detailsId.value && hasGuide))
const { schedule, busy: scheduleBusy, error: scheduleError, load: loadSchedule, clear: clearSchedule } = useIptvSchedule()
let clockTimer: ReturnType<typeof setInterval> | undefined

const matchingGroups = computed(() => {
  const term = categoryQuery.value.trim().toLocaleLowerCase()
  return [null, ...groups.value].filter((group) => (group ?? 'All categories').toLocaleLowerCase().includes(term))
})
const filtered = computed(() => {
  const term = search.value.trim().toLocaleLowerCase()
  return channels.value.filter((channel) =>
    (category.value === null || categories(channel.group).includes(category.value)) &&
    (!favouritesOnly.value || isFavourite(channel.id)) &&
    (!schedulesOnly.value || channel.hasGuide) &&
    (!playableOnly.value || channel.playable === true) &&
    (!term || channel.name.toLocaleLowerCase().includes(term)),
  )
})
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / rowsPerPage.value)))
const pageRows = computed(() => filtered.value.slice(page.value * rowsPerPage.value, (page.value + 1) * rowsPerPage.value))

// Fit as many rows as the table has room for, so a page never needs scrolling.
// Rows stay readable: about 62 px each at 1080p, 54 px while a preview is playing.
function fitRows() {
  const height = rowsList.value?.clientHeight ?? 0
  if (!height) return
  const minimum = window.innerHeight * (selectedChannel.value ? 0.05 : 0.057)
  rowsPerPage.value = Math.min(14, Math.max(3, Math.floor(height / Math.max(40, minimum))))
}
watch(rowsList, (element, previous) => {
  if (previous) rowsObserver?.unobserve(previous)
  if (element) { rowsObserver?.observe(element); fitRows() }
})
// Keep the first channel on screen in view when the page size changes.
// Keep the focused row (or else the playing channel) on screen when the page size changes, and put focus back on the same control
// if its row was re-rendered. Without this, closing the player could move the row to another page
// and leave focus on the page body.
const rowControls = ['.guide-favourite', '.guide-channel-preview', '.guide-programme']
watch(rowsPerPage, async (size, previous) => {
  const active = document.activeElement as HTMLElement | null
  const row = active?.closest('.guide-row')
  const id = row?.querySelector<HTMLElement>('.guide-channel-preview')?.dataset.channelId
  const control = rowControls.find((selector) => active?.matches(selector))
  const anchor = id ?? selectedId.value
  page.value = refitPage(page.value, previous, size, anchor ? filtered.value.findIndex((channel) => channel.id === anchor) : -1)
  if (!id || !control) return
  await nextTick()
  if (document.activeElement && document.activeElement !== document.body) return
  previewButton(id)?.closest('.guide-row')?.querySelector<HTMLElement>(control)?.focus({ preventScroll: true })
})

watch([search, category, favouritesOnly, schedulesOnly, playableOnly], () => { page.value = 0 })
watch(pages, (count) => { page.value = Math.min(page.value, count - 1) })
watch(page, async () => {
  await nextTick()
  guide.value?.querySelector('.guide-rows')?.scrollTo(0, 0)
})
watch(channels, async () => {
  const active = document.activeElement
  const hadFocus = !!active && guide.value?.contains(active)
  if (!selectedChannel.value) selectedId.value = undefined
  if (detailsId.value && !detailsChannel.value) {
    detailsId.value = undefined
    clearSchedule()
  }
  if (category.value !== null && !groups.value.includes(category.value)) category.value = null
  await nextTick()
  if (hadFocus && document.activeElement === document.body) {
    (choosingCategory.value ? categoryPanel.value?.querySelector('input') : categoryButton.value)?.focus()
  }
})

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })
const programmeTime = (value: number) => Math.abs(value) <= 8.64e15 ? timeFormat.format(value) : '—'
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const programmeDay = (value: number) => new Date(value).toDateString() === new Date(clock.value).toDateString()
  ? '' : dayFormat.format(value)
const onAir = (start: number, end: number) => start <= clock.value && clock.value < end
const detailsLabel = (channel: Channel) => `${channel.name} programme details`

function progress(start: number, end: number) {
  if (end <= start || clock.value < start || clock.value > end) return undefined
  return Math.round((clock.value - start) / (end - start) * 100)
}

async function openCategories() {
  choosingCategory.value = true
  categoryQuery.value = ''
  await nextTick()
  const selected = categoryPanel.value?.querySelector<HTMLElement>('[aria-pressed="true"]')
    ?? categoryPanel.value?.querySelector<HTMLElement>('.guide-category-choice')
  selected?.focus()
}

function resetCategoryScroll() {
  categoryPanel.value?.querySelector('.guide-category-grid')?.scrollTo(0, 0)
}

async function closeCategories() {
  choosingCategory.value = false
  await nextTick()
  categoryButton.value?.focus()
}

function selectCategory(group: string | null) {
  category.value = group
  void closeCategories()
}

function handleCategoryBack(event: KeyboardEvent) {
  const back = ['Escape', 'BrowserBack', 'GoBack'].includes(event.key) || event.keyCode === 461
  if (event.defaultPrevented || !back) return
  event.preventDefault()
  event.stopPropagation()
  void closeCategories()
}

async function openDetails(id: string) {
  detailsId.value = id
  void loadSchedule(id)
  await nextTick()
  detailsPanel.value?.querySelector<HTMLElement>('.guide-control')?.focus()
}

async function closeDetails() {
  const previous = detailsId.value
  detailsId.value = undefined
  clearSchedule()
  await nextTick()
  const opener = Array.from(guide.value?.querySelectorAll<HTMLElement>('[data-details-id]') ?? [])
    .find((element) => element.dataset.detailsId === previous)
  ;(opener ?? categoryButton.value)?.focus()
}

// Retry unmounts its own button while loading, so focus moves to Back first and the panel keeps Back handling.
function retryDetails(id: string) {
  detailsPanel.value?.querySelector<HTMLElement>('.guide-control')?.focus()
  void loadSchedule(id)
}

function handleDetailsBack(event: KeyboardEvent) {
  const back = ['Escape', 'Backspace', 'BrowserBack', 'GoBack'].includes(event.key) || event.keyCode === 461
  if (event.defaultPrevented || !back) return
  event.preventDefault()
  event.stopPropagation()
  void closeDetails()
}

function handleSearchKey(event: KeyboardEvent, inCategories = false) {
  if (event.isComposing) return
  if (event.key === 'ArrowDown') {
    if (inCategories) categoryPanel.value?.querySelector<HTMLElement>('.guide-category-choice')?.focus()
    else (guide.value?.querySelector<HTMLElement>('.guide-channel-preview') ?? categoryButton.value)?.focus()
  } else if (event.key === 'Escape') {
    if (inCategories) void closeCategories()
    else document.querySelector<HTMLElement>('[data-nav-focus][aria-current], [data-nav-focus][href$="/tv"]')?.focus()
  } else return
  event.preventDefault()
  event.stopPropagation()
}

async function changeFavourite(id: string, index: number) {
  toggleFavourite(id)
  if (!favouritesOnly.value || isFavourite(id)) return
  await nextTick()
  const buttons = guide.value?.querySelectorAll<HTMLButtonElement>('.guide-favourite')
  const next = buttons?.[Math.min(index, buttons.length - 1)]
  const target = next ?? favouritesButton.value
  target?.focus()
}

function previewButton(id: string | undefined) {
  const buttons = guide.value?.querySelectorAll<HTMLButtonElement>('.guide-channel-preview')
  return Array.from(buttons ?? []).find((button) => button.dataset.channelId === id)
}

async function openPreview(id: string) {
  if (!channels.value.some((channel) => channel.id === id && channel.playable)) return
  const switching = Boolean(selectedChannel.value)
  resumeMessage.value = ''
  selectedId.value = id
  await nextTick()
  if (switching) previewButton(id)?.scrollIntoView({ block: 'nearest' })
}

// Home links here with ?channel=<id> to carry on with a recently watched channel.
// It waits for a loaded guide, then is cleared, so Back or a refresh does not reopen the player.
// A channel the viewer picks while the link is being cleared wins over the resumed one.
watch([channels, () => route.query.channel], async ([list, wanted]) => {
  const target = resumeTarget(list, wanted)
  if (target.kind === 'wait') return
  const before = selectedId.value
  resumeMessage.value = target.kind === 'missing' ? 'That channel is no longer available to play.' : ''
  await router.replace({ path: route.path, query: withoutQueryKey(route.query, 'channel') })
  if (target.kind !== 'play' || selectedId.value !== before) return
  // Show the channel's row, so closing the player returns focus to it.
  const index = filtered.value.findIndex(({ id }) => id === target.id)
  if (index >= 0) page.value = Math.floor(index / rowsPerPage.value)
  await openPreview(target.id)
}, { immediate: true })

function rememberChannel(id: string) {
  const channel = channels.value.find((item) => item.id === id)
  if (channel) recordRecentChannel(channel)
}

async function closePreview() {
  const previous = selectedId.value
  selectedId.value = undefined
  await nextTick()
  const target = previewButton(previous)
    ?? categoryButton.value
    ?? categoryPanel.value?.querySelector<HTMLElement>('input')
  target?.focus()
}

onMounted(() => {
  if (typeof ResizeObserver === 'function') rowsObserver = new ResizeObserver(fitRows)
  if (rowsList.value) { rowsObserver?.observe(rowsList.value); fitRows() }
  clockTimer = setInterval(() => { clock.value = Date.now() }, 15_000)
  guide.value?.querySelector<HTMLElement>('#iptv-guide-title')?.focus({ preventScroll: true })
})
onBeforeUnmount(() => {
  clearInterval(clockTimer)
  rowsObserver?.disconnect()
})
const { urls: logoUrls, load: loadLogo } = useChannelLogos()
watch(pageRows, (rows) => {
  for (const channel of rows) if (channel.logo) void loadLogo(channel.id)
}, { immediate: true })
</script>

<template>
  <main ref="guide" class="dashboard nexus-screen iptv-guide" :class="{ 'guide-previewing': selectedChannel, 'picking-group': choosingCategory }" aria-labelledby="iptv-guide-title">
    <ScreenHeader title="TV Guide" icon="tv" title-id="iptv-guide-title" />
    <nav class="guide-links" aria-label="TV guide links">
      <RouterLink to="/tv" data-spatial-focus><HomeIcon name="tv" /> Apps &amp; Inputs</RouterLink>
      <RouterLink to="/settings/iptv" data-spatial-focus><HomeIcon name="pair" /> IPTV Settings</RouterLink>
      <button type="button" :aria-disabled="busy" data-spatial-focus @click="!busy && refresh()">
        <HomeSupportIcon name="refresh" /> {{ busy ? 'Refreshing…' : 'Refresh' }}
      </button>
    </nav>

    <IptvPlayer v-if="selectedChannel" :channel="selectedChannel" @close="closePreview" @started="rememberChannel" />

    <section v-if="detailsChannel" ref="detailsPanel" class="guide-details" aria-labelledby="guide-details-title" @keydown="handleDetailsBack">
      <div class="guide-picker-heading">
        <h2 id="guide-details-title">{{ detailsChannel.name }}</h2>
        <button type="button" class="guide-control" data-spatial-focus @click="closeDetails">Back to guide</button>
      </div>
      <p v-if="schedule?.guideMatch" class="guide-details-note">
        Listings from {{ schedule.guideName || 'a related channel' }}. Times may differ on this channel.
      </p>
      <p v-if="scheduleBusy" class="guide-details-status" role="status">Loading programme details…</p>
      <p v-else-if="scheduleError" class="guide-details-status" role="status">
        {{ scheduleError }}
        <button type="button" class="guide-control" data-spatial-focus @click="retryDetails(detailsChannel.id)">Retry</button>
      </p>
      <p v-else-if="schedule && !schedule.programmes.length" class="guide-details-status" role="status">
        No programmes are listed for the next 24 hours.
      </p>
      <ol v-else-if="schedule" class="guide-schedule" aria-label="Schedule for the next 24 hours">
        <li v-for="item in schedule.programmes" :key="`${item.start}:${item.title}`" tabindex="0" data-spatial-focus
          :aria-current="onAir(item.start, item.end) ? 'true' : undefined">
          <p class="guide-schedule-time">
            <strong>{{ programmeDay(item.start) }} {{ programmeTime(item.start) }}–{{ programmeTime(item.end) }}</strong>
            <span v-if="onAir(item.start, item.end)" class="guide-schedule-live">On now</span>
          </p>
          <h3>{{ item.title }}</h3>
          <p v-if="programmeLine(item)" class="guide-schedule-line">{{ programmeLine(item) }}</p>
          <p v-if="item.categories?.length" class="guide-schedule-tags">{{ item.categories.join(' · ') }}</p>
          <p v-if="item.desc" class="guide-schedule-desc">{{ item.desc }}</p>
        </li>
      </ol>
    </section>

    <section v-else-if="choosingCategory" ref="categoryPanel" class="guide-picker" aria-labelledby="guide-picker-title" @keydown="handleCategoryBack">
      <div class="guide-picker-heading">
        <h2 id="guide-picker-title">Channel categories</h2>
        <button type="button" class="guide-control" data-spatial-focus @click="closeCategories">Back to guide</button>
      </div>
      <label class="guide-search">
        <span class="sr-only">Search categories</span>
        <input v-model="categoryQuery" type="search" placeholder="Search categories" data-spatial-focus @input="resetCategoryScroll"
          @keydown="handleSearchKey($event, true)" />
      </label>
      <div v-if="matchingGroups.length" class="guide-category-grid">
        <button v-for="group in matchingGroups" :key="group === null ? 'all' : `group:${group}`" class="guide-category-choice"
          type="button" :aria-pressed="category === group" :title="group ?? 'All categories'" data-spatial-focus @click="selectCategory(group)">
          <HomeIcon name="library" /> <span>{{ group ?? 'All categories' }}</span>
        </button>
      </div>
      <p v-else class="guide-category-empty">No matching categories.</p>
    </section>

    <section v-else class="guide-listing" aria-label="Channel listings" :aria-busy="busy">
      <div class="guide-filters">
        <label class="guide-search">
          <span class="sr-only">Search channels</span>
          <input v-model="search" type="search" placeholder="Search channels" data-spatial-focus @keydown="handleSearchKey($event)" />
        </label>
        <button ref="categoryButton" type="button" class="guide-control" data-spatial-focus @click="openCategories">
          <HomeIcon name="library" /> <span>{{ category ?? 'All categories' }}</span> <span aria-hidden="true">⌄</span>
        </button>
        <button ref="favouritesButton" type="button" class="guide-control" :aria-pressed="favouritesOnly" data-spatial-focus
          @click="favouritesOnly = !favouritesOnly">
          <span class="guide-star" aria-hidden="true">☆</span> Favourites
        </button>
        <button type="button" class="guide-control" :aria-pressed="schedulesOnly" data-spatial-focus
          @click="schedulesOnly = !schedulesOnly"><HomeSupportIcon name="clock" /> With guide</button>
        <button type="button" class="guide-control" :aria-pressed="playableOnly" data-spatial-focus
          @click="playableOnly = !playableOnly"><HomeIcon name="play" /> HLS only</button>
        <p v-if="filtered.length" class="guide-count">{{ filtered.length }} {{ filtered.length === 1 ? 'channel' : 'channels' }}</p>
      </div>
      <p v-if="error && channels.length" class="guide-message" role="status">{{ error }}</p>
      <p v-if="favouriteError" class="guide-message" role="status">{{ favouriteError }}</p>
      <p v-if="resumeMessage" class="guide-message" role="status">{{ resumeMessage }}</p>

      <div v-if="pageRows.length" class="guide-table">
        <div class="guide-table-head" aria-hidden="true"><span>Channel</span><span>Now</span><span>Next</span></div>
        <ul ref="rowsList" class="guide-rows" :style="{ '--guide-page-rows': rowsPerPage }">
          <li v-for="(channel, index) in pageRows" :key="channel.id" class="guide-row">
            <div class="guide-channel">
              <button type="button" class="guide-favourite" data-spatial-focus :aria-pressed="isFavourite(channel.id)"
                :aria-label="`Favourite ${channel.name}`" @click="changeFavourite(channel.id, index)">
                <span aria-hidden="true">{{ isFavourite(channel.id) ? '★' : '☆' }}</span>
              </button>
              <button type="button" class="guide-channel-preview" :data-channel-id="channel.id" data-spatial-focus
                :aria-label="channel.playable ? `Preview ${channel.name}` : `${channel.name}, preview unavailable`"
                :aria-disabled="!channel.playable" :aria-current="selectedId === channel.id ? 'true' : undefined"
                @click="openPreview(channel.id)">
                <img v-if="logoUrls[channel.id]" class="guide-logo" :src="logoUrls[channel.id]" alt="" />
                <HomeIcon v-else :name="channel.playable ? 'play' : 'tv'" />
                <span class="guide-channel-copy">
                  <strong>{{ channel.name }}</strong>
                  <small>{{ !channel.playable ? 'Preview unavailable · ' : '' }}{{ categories(channel.group).join(' · ') }}{{
                    channel.guideMatch ? ` · ≈ ${channel.guideName || 'shared'} listings` : '' }}</small>
                </span>
              </button>
            </div>
            <component :is="channel.hasGuide ? 'button' : 'div'" class="guide-programme"
              v-bind="channel.hasGuide ? { type: 'button', 'data-spatial-focus': '', 'data-details-id': channel.id, title: detailsLabel(channel) } : {}"
              @click="channel.hasGuide && openDetails(channel.id)">
              <span class="sr-only">Now</span>
              <template v-if="channel.now">
                <strong>{{ channel.now.title }}</strong>
                <small>{{ programmeTime(channel.now.start) }}–{{ programmeTime(channel.now.end) }}{{
                  programmeLine(channel.now) ? ` · ${programmeLine(channel.now)}` : '' }}</small>
                <progress v-if="progress(channel.now.start, channel.now.end) !== undefined"
                  :aria-label="`${channel.now.title} on-air progress`" :value="progress(channel.now.start, channel.now.end)" max="100" />
              </template>
              <small v-else>{{ channel.hasGuide ? 'No programme listed' : 'Guide unavailable' }}</small>
              <span v-if="channel.hasGuide" class="sr-only">, open {{ detailsLabel(channel) }}</span>
            </component>
            <div class="guide-programme">
              <span class="sr-only">Next</span>
              <template v-if="channel.next">
                <strong>{{ channel.next.title }}</strong>
                <small>{{ programmeTime(channel.next.start) }}–{{ programmeTime(channel.next.end) }}{{
                  programmeLine(channel.next) ? ` · ${programmeLine(channel.next)}` : '' }}</small>
              </template>
              <small v-else>{{ channel.hasGuide ? 'No programme listed' : 'Guide unavailable' }}</small>
            </div>
          </li>
        </ul>
      </div>

      <div v-else class="guide-empty" role="status">
        <HomeIcon name="tv" />
        <p v-if="busy">Loading channels…</p>
        <p v-else-if="error && !channels.length">{{ error }}</p>
        <p v-else-if="!channels.length">Import a playlist on the gateway, then refresh this guide.</p>
        <p v-else-if="favouritesOnly && !search && category === null && !schedulesOnly && !playableOnly">No favourite channels yet.</p>
        <p v-else>No channels match these filters.</p>
      </div>
      <footer v-if="pages > 1" class="guide-pagination" aria-label="Channel pages">
        <button type="button" data-spatial-focus :aria-disabled="page === 0" @click="page = Math.max(0, page - 1)">‹ Previous</button>
        <p>Page {{ page + 1 }} of {{ pages }}</p>
        <button type="button" data-spatial-focus :aria-disabled="page + 1 === pages" @click="page = Math.min(pages - 1, page + 1)">Next ›</button>
      </footer>
    </section>
  </main>
</template>
