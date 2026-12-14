<script setup lang="ts">
defineProps<{kind:string; night?:boolean}>()
</script>
<template>
  <svg viewBox="0 0 80 72" class="wx-symbol" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
    <g v-if="kind==='clear' || kind==='cloud'" :transform="kind==='cloud'?'translate(28,-1) scale(.7)':''">
      <path v-if="night" d="M45 12a24 24 0 1 0 18 32A25 25 0 0 1 45 12Z"/>
      <g v-else stroke="#ff8ecf"><circle cx="40" cy="35" r="15"/><path v-for="i in 8" :key="i" d="M40 7v6" :transform="'rotate('+45*i+' 40 35)'"/></g>
    </g>
    <path v-if="kind!=='clear'" fill="#0d2441" stroke="#e0f9ff" d="M20 48a11 11 0 1 1 2-22 18 18 0 0 1 34 2A10 10 0 1 1 59 48Z"/>
    <path v-if="kind==='storm'" stroke="#ff65cb" d="M43 38 31 54h10l-4 13 15-19H41Z"/>
    <path v-if="kind==='fog'" d="M13 55H65M20 62H58"/>
    <path v-if="kind==='rain'" class="wx-drops" d="M26 54l-5 9m19-9-5 9m19-9-5 9"/>
    <path v-if="kind==='snow'" class="wx-drops" d="M26 54v9m-4-5h8m19-4v9m-4-5h8"/>
  </svg>
</template>
