<template>
  <div class="page-head" :class="`theme-${theme}`">
    <div class="head-bg" aria-hidden="true">
      <img
        v-if="theme !== 'light'"
        class="head-bg-base"
        src="@/assets/img/head/nav-828/bg.svg"
        alt=""
      >
      <div class="head-bg-union-wrap">
        <img src="@/assets/img/head/nav-828/bg-union.svg" alt="">
      </div>
      <div class="head-bg-union-2-wrap">
        <img src="@/assets/img/head/nav-828/bg-union-2.svg" alt="">
      </div>
      <div class="head-bg-vector-wrap">
        <img src="@/assets/img/head/nav-828/bg-vector.svg" alt="">
      </div>
    </div>

    <div class="head-left">
      <button
        type="button"
        class="nav-toggle"
        aria-label="菜单"
        @click.stop="drawerOpen = true"
      >
        <i></i><i></i><i></i>
      </button>
      <img
        class="brand-logo"
        src="@/assets/img/head/nav-828/logo.png"
        alt="华电云南发电有限公司"
        role="button"
        tabindex="0"
        aria-label="返回首页"
        @click.stop="goHome()"
        @keydown.enter.stop.prevent="goHome()"
        @keydown.space.stop.prevent="goHome()"
      >
      <span class="brand-short">华电云南</span>
      <span class="system-name">{{ title }}</span>
    </div>
    <span class="mobile-title">{{ activeTitle }}</span>

    <div class="head-center">
      <div
        v-for="item in menuList"
        :key="item.path || item.key"
        class="head-menu-item"
        :class="{ active: activeMenu === (item.path || item.key) }"
        @click="handleMenuClick(item)"
      >
        <span class="menu-label">{{ item.name }}</span>
      </div>
    </div>

    <div class="head-right">
      <el-dropdown trigger="click" placement="bottom-end">
        <div class="user-info">
          <span class="username">{{ username }}</span>
          <img
            class="arrow-icon"
            src="@/assets/img/head/nav-828/dropdown.svg"
            alt=""
          >
        </div>
        <template #dropdown>
          <div class="user-dropdown">
            <div class="user-dropdown-row">
              <span class="label">用户信息</span>
            </div>
            <div class="user-dropdown-row">
              <span class="label">用户名：</span>
              <span>{{ username }}</span>
            </div>
            <div class="logout-btn" @click="handleLogout">退出登录</div>
          </div>
        </template>
      </el-dropdown>
    </div>
  </div>
  <Teleport to="body">
    <div v-if="drawerOpen" class="nav-mask" @click="drawerOpen = false"></div>
    <nav v-if="drawerOpen" class="nav-drawer" aria-label="菜单">
      <p class="nav-drawer-label">菜单</p>
      <button
        v-for="item in menuList"
        :key="item.path || item.key"
        type="button"
        class="nav-drawer-item"
        :class="{ active: activeMenu === (item.path || item.key) }"
        @click="handleMenuClick(item)"
      >
        {{ item.name }}
      </button>
    </nav>
  </Teleport>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMobileViewport } from '@/composables/useMobileViewport'
import { ElMessageBox, ElMessage } from 'element-plus'
import { logout } from '@/api/modules/login'

const props = defineProps({
  title: { type: String, default: '风电场施工数字孪生平台' },
  tagText: { type: String, default: '' },
  menus: {
    type: Array,
    default: () => [
      { name: '项目总览', path: '/projectOverview' },
      { name: '项目管理', path: '/projectManage' },
      { name: '报告生成', path: '/reportGenerate' },
    ],
  },
  activeKey: { type: String, default: '' },
  mode: { type: String, default: 'route' },
  /** dark：可视化分析蓝色玻璃风格；light：项目管理/报告生成白底风格 */
  theme: { type: String, default: 'dark' },
})

const emit = defineEmits(['menu-click', 'go-home'])
const route = useRoute()
const router = useRouter()
const { isMobile } = useMobileViewport()
const drawerOpen = ref(false)

const username = computed(() => {
  try {
    return JSON.parse(localStorage.getItem('userInfo') || '{}').username || '测试用户'
  } catch {
    return '测试用户'
  }
})

const menuList = computed(() => props.menus)
const activeMenu = computed(() => {
  const projectManageRoutes = [
    '/projectManage/projectManage',
    '/projectManage/createProject',
    '/projectManage/designData',
    '/projectManage/constructionData',
  ]
  if (props.activeKey) return props.activeKey
  if (route.query.from === '/projectOverview') return '/projectOverview'
   // 👇 核心修改：只要路径是以 /projectManage 开头（包括详细页、计算追踪、设计数据等），统统高亮项目管理
  if (route.path.startsWith('/projectManage')) {
    return '/projectManage'
  }
  return route.path
})

const activeTitle = computed(() => {
  const current = activeMenu.value
  const found = menuList.value.find((item) => (item.path || item.key) === current)
  return found?.name || ''
})

/**
 * 点击品牌区返回项目管理首页；自定义模式下交由父组件处理。
 *
 * @returns {void}
 */
const goHome = () => {
  if (props.mode === 'custom') {
    emit('go-home')
    return
  }
  router.push('/yn/projectManage')
}

/**
 * 点击顶部菜单项。自定义模式向外抛事件，否则按 path 跳转。
 *
 * @param {{name: string, path?: string, key?: string}} item - 菜单项
 * @returns {void}
 */
const handleMenuClick = (item) => {
  drawerOpen.value = false
  if (props.mode === 'custom') {
    emit('menu-click', item)
    return
  }
  if (route.path === item.path) return
  router.push(item.path)
}

watch(isMobile, (mobile) => {
  if (!mobile) drawerOpen.value = false
})

watch(() => route.fullPath, () => {
  drawerOpen.value = false
})

/**
 * 清除本地登录态。
 *
 * @returns {void}
 */
const clearLoginStorage = () => {
  sessionStorage.removeItem('accessToken')
  sessionStorage.removeItem('refreshToken')
  sessionStorage.removeItem('userId')
  sessionStorage.removeItem('userName')
  localStorage.removeItem('token')
  localStorage.removeItem('userInfo')
}

/**
 * 确认后调用退出接口并回到登录页。
 *
 * @returns {Promise<void>}
 */
const handleLogout = async () => {
  try {
    await ElMessageBox.confirm('确定要退出登录吗？', '提示', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    })
  } catch {
    return
  }
  try {
    await logout()
    ElMessage.success('已退出登录')
  } catch (err) {
    ElMessage.warning('退出接口异常，已清除本地登录信息')
  } finally {
    clearLoginStorage()
    router.replace('/login')
  }
}
</script>

<style scoped>
.page-head {
  position: relative;
  width: 100%;
  height: 72px;
  box-sizing: border-box;
  overflow: hidden;
  isolation: isolate;
  font-family: 'PingFang SC', 'PingFangSC', 'Microsoft YaHei', sans-serif;
}

.head-bg {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
}

.head-bg-base {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

.head-bg-union-wrap {
  position: absolute;
  top: -2.78%;
  right: -0.1%;
  bottom: -2.78%;
  left: -0.1%;
}

.head-bg-union-2-wrap {
  position: absolute;
  top: -4.17%;
  right: -0.16%;
  bottom: -4.17%;
  left: -0.16%;
}

.head-bg-union-wrap img,
.head-bg-union-2-wrap img {
  display: block;
  width: 100%;
  height: 100%;
}

.head-bg-vector-wrap {
  position: absolute;
  top: 1.39%;
  right: 88.44%;
  bottom: 48.61%;
  left: -8.18%;
  overflow: hidden;
  mix-blend-mode: overlay;
  opacity: 0.6;
}

.head-bg-vector-wrap img {
  display: block;
  width: 100%;
  height: 100%;
}

.head-left,
.head-center,
.head-right {
  position: relative;
  z-index: 1;
}

.head-left {
  box-sizing: border-box;
  height: 100%;
  max-width: 40%;
  display: flex;
  align-items: center;
  padding-left: 32px;
  gap: clamp(16px, 3.6vw, 69px);
  flex-shrink: 0;
}


.brand-logo {
  width: clamp(140px, 9.9vw, 190px);
  height: clamp(38px, 2.7vw, 52px);
  display: block;
  object-fit: contain;
  flex-shrink: 0;
  cursor: pointer;
}

.system-name {
  color: transparent;
  position: relative;
  top: 4px; /* 下移 4px，上移用负值 */
  font-family: Alimama, 'Alimama ShuHeiTi', 'PingFang SC', sans-serif !important;
  font-size: 18px;
  font-weight: 400;
  line-height: normal;
  white-space: nowrap;
  background: linear-gradient(180deg, #ffffff 34.091%, #9dd7fa 110.23%);
  -webkit-background-clip: text;
  background-clip: text;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.2));
}

.head-center {
  position: absolute;
  left: 40.47%;
  top: 24px;
  display: flex;
  align-items: flex-start;
  gap: 11px;
  white-space: nowrap;
  z-index: 1;
}

.head-menu-item {
  position: relative;
  box-sizing: border-box;
  width: 112px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 8px 24px;
  border-radius: 70px;
  background:
    radial-gradient(ellipse 55% 60% at 50% 100%,
      rgba(112, 215, 255, 0.8) 0%, rgba(112, 215, 255, 0) 100%),
    linear-gradient(180deg,
      rgba(82, 168, 255, 0.2) 0%,
      rgba(80, 165, 250, 0.24) 40%,
      rgba(55, 130, 240, 0.5) 75%,
      rgba(48, 128, 242, 0.66) 100%);
  box-shadow:
    inset 0 1px 0 rgba(118, 184, 253, 0.55),
    inset 0 -1px 0 rgba(150, 208, 254, 0.95),
    inset 0 0 0 1px rgba(90, 170, 255, 0.28);
  color: #f8f9fb;
  font-size: 16px;
  font-weight: 500;
  letter-spacing: 0.9065px;
  line-height: 24.27px;
  cursor: pointer;
  transition: filter 0.2s;
}

/* 底部 3px 立体托底 */
.head-menu-item::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -3px;
  height: 50%;
  border-radius: 0 0 70px 70px;
  background: rgba(18, 130, 255, 0.18);
  box-shadow: inset 0 -1px 0 rgba(42, 118, 248, 0.32);
  z-index: -1;
  pointer-events: none;
}

.head-menu-item:not(.active):hover {
  filter: brightness(1.15);
}

.head-menu-item.active {
  background:
    radial-gradient(ellipse 55% 60% at 50% 100%,
      rgba(120, 205, 255, 0.75) 0%, rgba(120, 205, 255, 0) 100%),
    linear-gradient(180deg,
      rgba(56, 143, 250, 0.62) 0%,
      rgba(40, 136, 250, 0.74) 50%,
      rgba(46, 145, 251, 0.94) 100%);
  box-shadow:
    inset 0 1px 0 rgba(110, 175, 252, 0.75),
    inset 0 -1px 0 rgba(150, 205, 252, 0.95),
    inset 0 0 0 1px rgba(60, 150, 252, 0.3);
  font-weight: 700;
}

.menu-label {
  position: relative;
  z-index: 1;
}

.head-right {
  position: absolute;
  top: 0;
  right: 20px;
  height: 100%;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  z-index: 1;
}

.user-info {
  display: flex;
  align-items: center;
  gap: 16px;
  cursor: pointer;
  color: rgba(0, 0, 0, 0.9);
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  outline: none;
}

.arrow-icon {
  width: 14px;
  height: 14px;
  display: block;
  flex-shrink: 0;
}

.user-dropdown {
  width: 220px;
  padding: 12px 0 8px;
  background: #fff;
  border-radius: 6px;
  box-sizing: border-box;
}

.user-dropdown-row {
  padding: 8px 16px;
  font-size: 14px;
  color: #303133;
  line-height: 22px;
}

.label { color: #606266; }

.logout-btn {
  margin-top: 8px;
  padding: 12px 16px;
  border-top: 1px solid #ebeef5;
  color: #f56c6c;
  font-size: 14px;
  cursor: pointer;
}

.logout-btn:hover { background: #fef0f0; }

/* ===== light 主题：项目管理 / 报告生成 ===== */
/* 由 head-bg 负责裁剪装饰层，根节点不裁剪才能显示底部阴影 */
.page-head.theme-light {
  z-index: 10;
  overflow: visible;
  background: #fff;
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.03),
    0 1px 6px rgba(0, 0, 0, 0.02),
    0 2px 4px rgba(0, 0, 0, 0.02);
}

.theme-light .head-bg {
  overflow: hidden;
}

.theme-light .system-name {
  color: #39434e;
  background: none;
  filter: none;
}

.theme-light .head-center {
  left: 41.04%;
  top: 30px;
  gap: 32px;
}

.theme-light .head-menu-item {
  width: 64px;
  height: 34px;
  padding: 0;
  align-items: flex-start;
  border-radius: 0;
  background: none;
  box-shadow: none;
  color: #6b727a;
  font-weight: 400;
  letter-spacing: 0;
  line-height: 22px;
  transition: color 0.2s;
}

.theme-light .head-menu-item::before {
  display: none;
  left: 50%;
  right: auto;
  bottom: 0;
  width: 13.33px;
  height: 3px;
  border-radius: 2px;
  background: #0052d9;
  box-shadow: none;
  transform: translateX(-50%);
}

.theme-light .head-menu-item:not(.active):hover {
  filter: none;
  color: #0052d9;
}

.theme-light .head-menu-item.active {
  background: none;
  box-shadow: none;
  color: #081422;
  font-weight: 500;
}

.theme-light .head-menu-item.active::before {
  display: block;
}

.nav-toggle,
.brand-short,
.mobile-title {
  display: none;
}

.nav-mask,
.nav-drawer {
  position: fixed;
  z-index: 3000;
}

.nav-mask {
  inset: 0;
  background: rgba(8, 20, 34, 0.45);
}

.nav-drawer {
  top: 0;
  bottom: 0;
  left: 0;
  width: 280px;
  padding: 18px 16px;
  background: #fff;
  box-shadow: 8px 0 24px rgba(0, 0, 0, 0.12);
}

.nav-drawer-label {
  margin: 8px 8px 16px;
  color: #6b727a;
  font-size: 13px;
}

.nav-drawer-item {
  display: flex;
  align-items: center;
  width: 100%;
  height: 48px;
  padding: 0 12px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #081422;
  font-size: 16px;
  text-align: left;
  cursor: pointer;
}

.nav-drawer-item.active {
  color: #0052d9;
  font-weight: 600;
  background: rgba(0, 82, 217, 0.08);
}

@media (max-width: 768px) {
  .page-head {
    height: 56px;
  }

  .theme-light .head-bg,
  .theme-dark .head-bg-union-wrap,
  .theme-dark .head-bg-union-2-wrap,
  .theme-dark .head-bg-vector-wrap {
    display: none;
  }

  .page-head.theme-dark {
    background: #0c4ea2;
  }

  .theme-dark .head-bg-base {
    object-fit: cover;
    object-position: center;
  }

  .theme-dark .user-info {
    color: #fff;
  }

  .theme-dark .arrow-icon {
    filter: brightness(0) invert(1);
  }

  .nav-toggle,
  .brand-short,
  .mobile-title {
    display: flex;
  }

  .brand-logo,
  .system-name,
  .head-center {
    display: none;
  }

  .head-left {
    max-width: none;
    padding-left: 8px;
    gap: 8px;
  }

  .nav-toggle {
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    background: transparent;
    color: #fff;
    cursor: pointer;
  }

  .theme-light .nav-toggle {
    color: #081422;
  }

  .nav-toggle i {
    display: block;
    width: 16px;
    height: 2px;
    border-radius: 1px;
    background: currentColor;
  }

  .brand-short {
    align-items: center;
    color: #fff;
    font-size: 14px;
    font-weight: 700;
    white-space: nowrap;
  }

  .theme-light .brand-short,
  .theme-light .mobile-title {
    color: #081422;
  }

  .mobile-title {
    position: absolute;
    left: 50%;
    top: 50%;
    z-index: 1;
    align-items: center;
    color: #fff;
    font-size: 16px;
    font-weight: 600;
    white-space: nowrap;
    transform: translate(-50%, -50%);
  }

  .head-right {
    right: 8px;
  }

  .user-info {
    gap: 4px;
  }
}
</style>
