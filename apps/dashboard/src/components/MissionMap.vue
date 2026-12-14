<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{ gateway: boolean; pc: boolean; browser: boolean; stale: boolean }>()
const hidden = ref(document.hidden)
const gatewayLive = computed(() => props.gateway && !props.stale)
const pcLive = computed(() => props.gateway && props.pc && !props.stale)
const tvArtwork = new URL('../assets/ambient.png', import.meta.url).href
const gridRows = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

function syncVisibility() { hidden.value = document.hidden }
onMounted(() => document.addEventListener('visibilitychange', syncVisibility))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', syncVisibility))
</script>

<template>
  <svg class="mission-map" viewBox="0 0 1000 490" role="img" aria-labelledby="mission-map-title" :data-hidden="hidden">
    <title id="mission-map-title">Illustrative Nexus network. Gateway {{ gatewayLive ? 'online' : 'status unknown' }}.
      PC stream {{ pcLive ? 'available' : 'status unknown' }}. Dashboard running on {{ browser ? 'a browser' : 'TV' }}.</title>
    <defs>
      <linearGradient id="mm-panel" x1="0" x2=".8" y1="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="#314d79"/><stop offset=".42" stop-color="#132c54"/><stop offset="1" stop-color="#0a1229"/>
      </linearGradient>
      <linearGradient id="mm-frame" x2="1" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="#d1e9ff"/><stop offset=".34" stop-color="#9fafff"/><stop offset=".72" stop-color="#f078e9"/><stop offset="1" stop-color="#317aa6"/>
      </linearGradient>
      <linearGradient id="mm-edge" x2="1" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="#e4fcff"/><stop offset=".47" stop-color="#53e7f5"/><stop offset="1" stop-color="#008baa"/>
      </linearGradient>
      <linearGradient id="mm-led" x2="1" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="#c7fbff"/><stop offset=".45" stop-color="#35f5ff"/><stop offset="1" stop-color="#008dbd"/>
      </linearGradient>
      <radialGradient id="mm-floor"><stop stop-color="#0e75a1" stop-opacity=".43"/><stop offset="1" stop-color="#06182e" stop-opacity="0"/></radialGradient>
      <radialGradient id="mm-pool"><stop stop-color="#05dfff" stop-opacity=".63"/><stop offset="1" stop-color="#06dbff" stop-opacity="0"/></radialGradient>
      <clipPath id="mm-tv-clip"><rect x="8" y="8" width="206" height="108" rx="2"/></clipPath>
      <g id="mm-rack-bay">
        <path d="M0 0 68-24v23L0 22Z" fill="#071326" stroke="#576991" stroke-width=".9"/>
        <path d="M4 3 64-18v14L4 16Z" fill="#112940"/>
        <path d="M8 5 25-1v8L8 13Z" fill="url(#mm-led)"/>
        <path d="M31 0 55-8m-24 12 24-8m-24 12 24-8" stroke="#000a16" stroke-width="1.3"/>
        <circle cx="60" cy="-9" r="2" fill="#ee79fa"/>
      </g>
    </defs>

    <ellipse cx="500" cy="360" rx="500" ry="164" fill="url(#mm-floor)"/>
    <g class="mm-grid" aria-hidden="true">
      <path v-for="row in gridRows" :key="row" :d="`M${-195 + row * 122} 474  L${444 + row * 36} 133`"/>
      <path v-for="row in gridRows" :key="`r${row}`" :d="`M${118 + row * 42} 159 L${826 + row * 70} 487`"/>
      <path v-for="row in gridRows" :key="`h${row}`" :d="`M0 ${196 + row * row * 3} H1000`" opacity=".32"/>
    </g>

    <g fill="none" aria-hidden="true">
      <path class="mm-trace" :class="{ 'mm-live': gatewayLive }" d="M231 332H459"/>
      <path class="mm-trace" :class="{ 'mm-live': gatewayLive }" d="M500 194V320"/>
      <path class="mm-trace" :class="{ 'mm-live': pcLive }" d="M545 332H789"/>
      <path v-if="gatewayLive" class="mm-flow" d="M231 332H459 M500 194V320"/>
      <path v-if="pcLive" class="mm-flow" d="M545 332H789"/>
      <circle cx="350" cy="332" r="5" class="mm-node" :class="{ 'mm-live': gatewayLive }"/>
      <circle cx="500" cy="202" r="5" class="mm-node" :class="{ 'mm-live': gatewayLive }"/>
      <circle cx="671" cy="332" r="5" class="mm-node" :class="{ 'mm-live': pcLive }"/>
    </g>

    <g transform="translate(161 243)" aria-hidden="true">
      <ellipse v-if="gatewayLive" cx="20" cy="151" rx="118" ry="37" fill="url(#mm-pool)" opacity=".8"/>
      <path class="mm-platform" :class="{ 'mm-live': gatewayLive }" d="M-76 138Q-83 134-76 130L20 94Q26 92 32 95L119 131Q127 135 120 140L30 172Q24 175 18 172Z"/>
      <path d="M-44 33v115l55 22V54Z" fill="#101b37" stroke="url(#mm-frame)" stroke-width="2"/>
      <path d="M11 54v116l69-26V30Z" fill="#09172d" stroke="url(#mm-frame)" stroke-width="2"/>
      <path d="M-44 33 24 7 80 30 11 55Z" fill="url(#mm-panel)" stroke="url(#mm-frame)" stroke-width="2"/>
      <path d="M-26 34 25 15m-46 22 51-19m-46 22 51-19m-46 22 51-19m-46 22 51-19" stroke="#050f20" stroke-width="2"/>
      <path d="M-38 49-1 63v90l-37-14Z" fill="#0a1226" stroke="#213552"/>
      <path d="M-34 67-6 78m-28-6 28 11m-28-6 28 11m-28-6 28 11m-28-6 28 11m-28 8 28 11m-28-6 28 11m-28-6 28 11m-28-6 28 11" stroke="#223853" stroke-width="1.4"/>
      <path d="M6 61v101M-40 42v103" fill="none" stroke="#f26cf1" stroke-opacity=".58" stroke-width="1.4"/>
      <use v-for="bay in 4" :key="bay" href="#mm-rack-bay" x="11" :y="33 + bay * 26"/>
    </g>

    <g transform="translate(500 319)" aria-hidden="true">
      <ellipse cx="0" cy="69" rx="140" ry="36" fill="url(#mm-pool)" opacity=".74"/>
      <path class="mm-platform mm-live" d="M-108 69Q-114 66-108 62L-4 27Q4 24 11 28L107 62Q114 65 108 70L7 107Q1 110-7 107Z"/>
      <path d="M-83 28v32q0 7 9 11l62 24q10 4 22 0l66-24q8-4 8-11V28Z" fill="#051c33" stroke="url(#mm-edge)" stroke-width="1.8"/>
      <path d="M-79 23-11-4q11-4 24 0l66 26q12 6 0 12L12 59q-12 5-24 0l-67-25q-12-6 0-11Z" fill="url(#mm-panel)" stroke="url(#mm-edge)" stroke-width="2"/>
      <path d="M-56 20v-45m110 45v-45" stroke="#36dcee" stroke-width="8" stroke-linecap="round"/>
      <path d="M-58 18v-43m110 43v-43" stroke="#062645" stroke-width="4" stroke-linecap="round"/>
      <path d="M-57-25h2m108 0h2" stroke="#d9fcff" stroke-linecap="round"/>
      <path d="M-24 22q24-19 48 0m-38 8q14-13 28 0m-22 8q8-6 16 0" fill="none" stroke="#35f5ff" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="0" cy="46" r="3.6" fill="#47f9ff"/>
      <path d="M-72 48-23 68m-49-14 49 20m-49-14 49 20" stroke="#2a6488" stroke-width="1.3" stroke-dasharray="2 2"/>
      <path d="M24 76l1-1m12-4 1-1m12-4 1-1m12-4 1-1" stroke="#44f4ef" stroke-width="4" stroke-linecap="round"/>
    </g>

    <g transform="translate(803 254)" aria-hidden="true">
      <ellipse v-if="pcLive" cx="18" cy="149" rx="110" ry="35" fill="url(#mm-pool)" opacity=".72"/>
      <path class="mm-platform" :class="{ 'mm-live': pcLive }" d="M-74 132Q-82 128-75 124L4 91Q12 88 20 90L110 124Q120 129 112 134L27 166Q18 170 9 166Z"/>
      <path d="M-55 42q0-6 7-10l65-27q5-2 11 0l47 16q7 2 8 10v105q0 7-8 11l-64 25q-6 3-13 0l-46-18q-7-3-7-11Z" fill="url(#mm-panel)" stroke="url(#mm-frame)" stroke-width="2"/>
      <path d="M-53 38q4-3 9-1L3 54q7 2 7 10v101q0 6-5 6l-53-19q-7-3-7-11Z" fill="#0b172b" stroke="#849aca" stroke-width="1.4"/>
      <path d="M9 62q2-5 7-7l66-28M15 67v96" fill="none" stroke="#e0c6fc" stroke-opacity=".58"/>
      <path d="M24 61 76 40v98l-52 21Z" fill="#142341" opacity=".77"/>
      <path d="M44 115 71 104m-27 16 27-11m-27 16 27-11m-27 16 27-11m-27 16 27-11m-27 16 27-11" stroke="#060e22" stroke-width="2"/>
      <path d="M-44 62-8 75m-36 1 36 13m-36 40 10 4m-10 5 10 4" stroke="#34486d" stroke-width="2"/>
      <path d="M-30 100v9m-5-7a8 8 0 1 0 10 2" fill="none" stroke="#b1badb" stroke-width="2" stroke-linecap="round"/>
    </g>

    <g transform="translate(392 37)" aria-hidden="true">
      <ellipse cx="108" cy="92" rx="158" ry="46" fill="url(#mm-pool)" opacity=".7"/>
      <path class="mm-platform mm-live" d="M-25 81 158 45q8-2 15 1l71 25q10 4 1 8L53 117q-10 2-18-1l-63-28q-5-4 3-7Z"/>
      <g transform="skewY(-10)">
        <path d="M35 116 23 137m165-21 14 22" stroke="#000918" stroke-width="6" stroke-linecap="round"/>
        <path d="M36 117 24 137m164-20 14 21" stroke="#6783a9" stroke-width="1.6" stroke-linecap="round"/>
        <rect x="1" y="1" width="222" height="123" rx="5" fill="#030714" stroke="url(#mm-frame)" stroke-width="2.7"/>
        <image :href="tvArtwork" x="8" y="8" width="206" height="108" clip-path="url(#mm-tv-clip)" preserveAspectRatio="xMidYMid slice"/>
        <path d="M8 9h206M8 9v106" stroke="#8ef9ff" stroke-opacity=".52" fill="none"/>
        <circle cx="110" cy="120" r="1.2" fill="#93f9ff"/>
      </g>
    </g>

    <g class="mm-labels" text-anchor="middle" aria-hidden="true">
      <text x="500" y="182">{{ browser ? 'Browser' : 'TV' }}</text>
      <text x="182" y="449">Gateway server</text>
      <text x="500" y="449">Router · schematic</text>
      <text x="818" y="449">PC</text>
      <text x="182" y="478" class="mm-status" :class="{ 'mm-ok': gatewayLive }">{{ gatewayLive ? 'Online' : 'Status unknown' }}</text>
      <text x="818" y="478" class="mm-status" :class="{ 'mm-ok': pcLive }">{{ pcLive ? 'Stream available' : 'Stream status unknown' }}</text>
    </g>
  </svg>
</template>

<style scoped>
.mission-map { display: block; width: 100%; height: auto; overflow: hidden; }
.mm-grid { fill: none; stroke: #2375bf; stroke-opacity: .31; stroke-width: 1.15; }
.mm-platform { fill: #111e3fbb; stroke: #7184ad; stroke-width: 1.8; }
.mm-platform.mm-live { fill: #063c559c; stroke: #35deed; }
.mm-trace { stroke: #9faed3; stroke-width: 2.4; stroke-linecap: round; stroke-dasharray: 1 7; }
.mm-trace.mm-live { stroke: #32edfd; stroke-dasharray: none; }
.mm-flow {
  stroke: #e0feff; stroke-width: 3.5; stroke-linecap: round; stroke-dasharray: 2 76;
  animation: mission-packets 7s linear infinite;
}
.mm-node { fill: #111f3e; stroke: #aebfdf; stroke-width: 2; }
.mm-node.mm-live { fill: #00748c; stroke: #c3fcff; filter: drop-shadow(0 0 5px #00e7ff); }
.mm-labels { fill: #f5f8ff; font-weight: 720; font-size: 27px; paint-order: stroke; stroke: #040d22; stroke-width: 4px; }
.mm-status { fill: #c4d1e8; font-weight: 550; font-size: 22px; }
.mm-status.mm-ok { fill: #96f6ea; }
@keyframes mission-packets { to { stroke-dashoffset: -156; } }
.mission-map[data-hidden='true'] .mm-flow { animation-play-state: paused; }
:global([data-appearance-motion='off']) .mm-flow { animation: none; opacity: 0; }
@media (prefers-reduced-motion: reduce) { .mm-flow { animation: none; opacity: 0; } }
</style>
