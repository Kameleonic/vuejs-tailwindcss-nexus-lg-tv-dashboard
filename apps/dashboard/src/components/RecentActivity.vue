<script setup lang="ts">
import type { DashboardSnapshot } from '../data/dashboard'

defineProps<{
  jobs: DashboardSnapshot['activeJobs']
  dataMode?: 'live' | 'sample'
}>()
</script>

<template>
  <section aria-labelledby="activity" class="support-section">
    <h2 id="activity" tabindex="-1">Recent activity</h2>
    <ul v-if="jobs.length > 0" class="activity-list">
      <li v-for="job in jobs" :key="job.id" class="activity-item">
        <span>{{ job.label }}</span>
        <template v-if="job.progress !== undefined">
          <progress :aria-label="job.label" :value="job.progress" max="100"></progress>
          <span>{{ job.progress }}%</span>
        </template>
      </li>
    </ul>
    <p v-else class="activity-empty">
      {{ dataMode === 'live' ? 'No recent live events yet.' : 'No recent activity.' }}
    </p>
  </section>
</template>
