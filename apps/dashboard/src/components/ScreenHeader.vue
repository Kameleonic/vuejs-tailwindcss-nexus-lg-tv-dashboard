<script setup lang="ts">
import HeaderWeather from './HeaderWeather.vue'
import HomeIcon from './HomeIcon.vue'
import LivingSky from './LivingSky.vue'

withDefaults(defineProps<{ title: string; icon: string; titleId?: string }>(), {
  titleId: 'screen-title',
})
</script>

<template>
  <header class="screen-header" :data-art="icon">
    <div class="screen-header-art" aria-hidden="true">
      <LivingSky />
      <span class="screen-header-stars"></span>
      <span class="screen-header-glints"></span>
    </div>
    <div class="screen-header-weather">
      <HeaderWeather />
    </div>
    <div class="screen-header-title">
      <HomeIcon :name="icon === 'settings' ? 'pair' : icon" />
      <h1 :id="titleId" tabindex="-1">{{ title }}</h1>
    </div>
  </header>
</template>
