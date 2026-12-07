import { createApp } from 'vue'
import App from './App.vue'

// 👇 1. 全局样式（你 assets 里的全局样式）
import './assets/css/global.less' 

// 👇 2. Element Plus 全局注册
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
// 🔥 新增：引入 Element Plus 中文语言包
import zhCn from 'element-plus/dist/locale/zh-cn.mjs'

// 👇 3. Pinia 全局注册
import { createPinia } from 'pinia'

// 👇 4. 路由全局注册
import router from './router'
import { loadExternalResources } from './utils/potreeResources'

const app = createApp(App)

// 🔥 修改：使用 ElementPlus 并传入中文配置
app.use(ElementPlus, {
  locale: zhCn,
})
app.use(createPinia())
app.use(router)

app.mount('#app')

loadExternalResources()