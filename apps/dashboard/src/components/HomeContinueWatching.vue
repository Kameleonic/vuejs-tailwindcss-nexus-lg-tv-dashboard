<script setup lang="ts">
const aurora = new URL('../assets/aurora.png', import.meta.url).href
const afterlight = new URL('../assets/afterlight.png', import.meta.url).href
const deep = new URL('../assets/deep.png', import.meta.url).href

const items = [
  { title: 'Aurora', artwork: aurora, progress: 60, remaining: '42m left' },
  { title: 'Afterlight', artwork: afterlight, progress: 72, remaining: '27m left' },
  { title: 'The Deep', artwork: deep, progress: 33, remaining: '58m left' },
]
</script>

<template>
  <section class="home-continue" aria-labelledby="continue-watching">
    <div class="home-media-heading">
      <h2 id="continue-watching">Continue watching</h2>
      <span class="home-sample-label">Sample media</span>
    </div>
    <ul class="home-continue-grid">
      <li v-for="item in items" :key="item.title" class="home-preview">
        <img :src="item.artwork" alt="" />
        <div class="home-preview-copy">
          <h3>{{ item.title }}</h3>
          <div class="home-preview-progress">
            <progress :value="item.progress" max="100" :aria-label="`${item.title} sample progress`" />
            <span>{{ item.remaining }}</span>
          </div>
        </div>
      </li>
    </ul>
  </section>
</template>
