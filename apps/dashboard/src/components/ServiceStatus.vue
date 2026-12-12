<script setup lang="ts">
import type { DashboardSnapshot } from '../data/dashboard'

defineProps<{ services: DashboardSnapshot['services'] }>()
</script>

<template>
  <section aria-labelledby="services" class="support-section">
    <h2 id="services" tabindex="-1">Service status</h2>
    <ul class="service-list">
      <li v-for="service in services" :key="service.id" class="service-item">
        <span>{{ service.label }}</span>
        <span class="service-state" :data-state="service.state">{{ service.state }}</span>
      </li>
    </ul>
  </section>
</template>
