import { createRouter, createWebHashHistory } from 'vue-router'
import { desktopScreen, gamingScreen } from './data/pcHandoff'
import DashboardView from './views/DashboardView.vue'
import DoorbellView from './views/DoorbellView.vue'
import LibraryView from './views/LibraryView.vue'
import MusicView from './views/MusicView.vue'
import PairView from './views/PairView.vue'
import PcHandoffView from './views/PcHandoffView.vue'
import PcSettingsView from './views/PcSettingsView.vue'
import SettingsView from './views/SettingsView.vue'
import StudioView from './views/StudioView.vue'
import TvView from './views/TvView.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior(to, from, savedPosition) {
    if (to.hash) return false
    return to.path !== from.path ? { left: 0, top: 0 } : savedPosition ?? false
  },
  routes: [
    { path: '/', component: DashboardView },
    { path: '/library', component: LibraryView },
    { path: '/music', component: MusicView },
    { path: '/mission', component: () => import('./views/MissionView.vue') },
    { path: '/tv', component: TvView },
    { path: '/tv/guide', component: () => import('./views/IptvView.vue') },
    { path: '/settings/iptv', component: () => import('./views/IptvSettingsView.vue') },
    { path: '/doorbell', component: DoorbellView },
    { path: '/iot', component: () => import('./views/IotHomeView.vue') },
    { path: '/gaming', component: PcHandoffView, props: { screen: gamingScreen } },
    { path: '/desktop', component: PcHandoffView, props: { screen: desktopScreen } },
    { path: '/settings', component: SettingsView },
    { path: '/settings/gaming', component: PcSettingsView, props: { mode: 'gaming' } },
    { path: '/settings/desktop', component: PcSettingsView, props: { mode: 'desktop' } },
    { path: '/weather', component: () => import('./views/WeatherView.vue') },
    { path: '/studio', component: StudioView },
    { path: '/pair', component: PairView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
