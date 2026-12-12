<script setup lang="ts">
import { capabilityStatuses } from '../data/capabilities'
</script>

<template>
  <section aria-labelledby="capabilities-title" class="capability-section">
    <h2 id="capabilities-title" class="list-heading">Sample capabilities</h2>
    <p class="capability-intro">Static empty and unavailable states · no live data</p>
    <ul class="capability-grid">
      <li v-for="item in capabilityStatuses" :key="item.id" class="capability-card">
        <p class="capability-label">{{ item.label }}</p>
        <p class="capability-state">{{ item.state }}</p>
        <p class="capability-note">{{ item.note }}</p>
      </li>
    </ul>
  </section>
</template>
