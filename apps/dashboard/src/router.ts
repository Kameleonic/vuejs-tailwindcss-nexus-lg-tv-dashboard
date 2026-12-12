import { createRouter, createWebHashHistory } from 'vue-router'
import { desktopScreen, gamingScreen } from './data/pcHandoff'
import DashboardView from './views/DashboardView.vue'
import DoorbellView from './views/DoorbellView.vue'
import LibraryView from './views/LibraryView.vue'
import PcHandoffView from './views/PcHandoffView.vue'
import TvView from './views/TvView.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: DashboardView },
    { path: '/library', component: LibraryView },
    { path: '/tv', component: TvView },
    { path: '/doorbell', component: DoorbellView },
    { path: '/gaming', component: PcHandoffView, props: { screen: gamingScreen } },
    { path: '/desktop', component: PcHandoffView, props: { screen: desktopScreen } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
