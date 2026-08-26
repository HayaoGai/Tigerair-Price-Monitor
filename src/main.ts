import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { Dark, Dialog, Notify, Quasar } from 'quasar'
import '@quasar/extras/material-icons/material-icons.css'
import 'quasar/src/css/index.sass'
import './css/app.scss'

import App from './App.vue'
import { router } from './router'

const app = createApp(App)

app.use(Quasar, {
  plugins: { Notify, Dialog },
  config: {
    dark: true,
    notify: { position: 'top-right', timeout: 3000 },
  },
})

// 深色模式鎖定，不隨系統設定切換
Dark.set(true)

app.use(createPinia())
app.use(router)
app.mount('#app')
