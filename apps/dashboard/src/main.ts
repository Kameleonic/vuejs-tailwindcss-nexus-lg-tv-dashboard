import { createPinia } from 'pinia'
import { createApp, watchEffect } from 'vue'
import App from './App.vue'
import { appearance, currentTheme, wallpaperUrl } from './data/appearance'
import { installOkGuard } from './composables/okGuard'
import { installBackNavigation } from './composables/useBackLayer'
import { router } from './router'
import './styles.css'
import './home.css'
import './home-support.css'
import './screen.css'
import './appearance.css'

watchEffect(() => {
  const root = document.documentElement
  const [accent, secondary, tertiary] = currentTheme.value.colors
  root.dataset.appearanceTheme = currentTheme.value.id
  root.dataset.wallpaper = appearance.wallpaper
  root.dataset.appearanceMotion = appearance.motion ? 'on' : 'off'
  root.dataset.appearanceLiving = appearance.living ? 'on' : 'off'
  root.style.setProperty('--appearance-accent', accent)
  root.style.setProperty('--appearance-secondary', secondary)
  root.style.setProperty('--appearance-tertiary', tertiary)
  root.style.setProperty('--appearance-wallpaper', `url("${wallpaperUrl.value}")`)
})

installOkGuard()
installBackNavigation(router)

createApp(App).use(createPinia()).use(router).mount('#app')
