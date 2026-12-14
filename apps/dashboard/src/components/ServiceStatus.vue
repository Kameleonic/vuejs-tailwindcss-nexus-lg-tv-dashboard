<script setup lang="ts">
import type { DashboardSnapshot } from '../data/dashboard'
import HomeSupportIcon from './HomeSupportIcon.vue'

defineProps<{ services: DashboardSnapshot['services'] }>()
</script>

<template>
  <section aria-labelledby="services" class="support-section home-monitor">
    <h2 id="services" tabindex="-1" data-spatial-focus>
      <HomeSupportIcon name="services" /> Service status
    </h2>
    <ul v-if="services.length" class="service-list">
      <li v-for="service in services" :key="service.id" class="service-item">
        <span>{{ service.label }}</span>
        <span class="service-state" :data-state="service.state">{{ service.state }}</span>
      </li>
    </ul>
    <p v-else class="home-monitor-empty">No service status available.</p>
  </section>
</template>
