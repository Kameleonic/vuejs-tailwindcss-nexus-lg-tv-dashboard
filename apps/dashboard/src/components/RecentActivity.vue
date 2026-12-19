<script setup lang="ts">
import type { DashboardSnapshot } from '../data/dashboard'
import HomeSupportIcon from './HomeSupportIcon.vue'

defineProps<{
  jobs: DashboardSnapshot['activeJobs']
  dataMode?: 'live' | 'sample'
}>()
</script>

<template>
  <section aria-labelledby="activity" class="support-section home-monitor home-activity">
    <h2 id="activity" tabindex="-1" data-spatial-focus>
      <HomeSupportIcon name="activity" /> Recent activity
    </h2>
    <ul v-if="jobs.length > 0" class="activity-list">
      <li v-for="job in jobs" :key="job.id" class="activity-item">
        <RouterLink v-if="job.to" :to="job.to" class="home-job-label home-job-link" data-spatial-focus>{{ job.label }}</RouterLink>
        <span v-else class="home-job-label">{{ job.label }}</span>
        <span v-if="job.detail" class="home-job-detail">{{ job.detail }}</span>
        <div v-if="job.progress !== undefined" class="home-job-progress">
          <progress :aria-label="job.label" :value="job.progress" max="100"></progress>
          <span>{{ job.progress }}%</span>
        </div>
      </li>
    </ul>
    <div v-else class="home-activity-empty">
      <p>{{ dataMode === 'live' ? 'No recent live events yet.' : 'No recent activity.' }}</p>
      <svg viewBox="0 0 480 64" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 41C60 41 59 13 119 13s61 37 121 37 60-28 120-28 60 19 120 19" />
        <path d="M0 41c60 0 60-18 119-18s61 24 121 24 60-32 120-32 60 20 120 20" />
        <path d="M0 43c60 0 60-10 119-10s61 21 121 21 60-22 120-22 60 8 120 8" />
      </svg>
    </div>
  </section>
</template>
