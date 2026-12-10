<template>
  <div class="layout-page" :class="{ 'is-data-overview': isDataOverview }">
    <Head
      :theme="isDataOverview ? 'dark' : 'light'"
      :mode="isDataOverview ? 'custom' : 'route'"
      :menus="headMenus"
      :active-key="isDataOverview ? visualizationActiveKey : ''"
      @menu-click="handleVisualizationMenuClick"
      @go-home="handleVisualizationGoHome"
    />

    <main
      class="layout-main"
      :class="{
        'is-map-route': showSharedMap,
        'is-data-overview': isDataOverview,
        'is-overview': isOverview,
      }"
      :style="{ '--map-safe-left': `${mapSafeLeft}px` }"
    >
      <CesiumMap
        v-if="mapMounted"
        v-show="showSharedMap"
        ref="cesiumMapRef"
        class="layout-map"
        height="100%"
        :data-list="mapDataList"
        :road-center-lines="mapRoadCenterLines"
        :selected-id="mapSelectedId"
        :show-project-info-window="showProjectInfoWindow"
        :active="showSharedMap"
        @project-marker-click="onProjectMarkerClick"
        @map-blank-click="onMapBlankClick"
      />
      <div
        ref="overlayRef"
        class="layout-overlay"
        @transitionend="onOverlayTransitionEnd"
      >
        <router-view v-slot="{ Component, route }">
          <keep-alive :include="cachePages">
            <component :is="Component" :key="route.name" />
          </keep-alive>
        </router-view>
      </div>
    </main>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import Head from './components/Head.vue'
import CesiumMap from '@/components/cesiumMap/index.vue'
import {
  computeMapSidePanelInset,
  DEFAULT_MAP_SAFE_LEFT,
  isMapRouteName,
  MAP_SIDE_PANEL_SELECTOR,
  provideSharedCesiumMap,
} from '@/composables/useSharedCesiumMap'
import { useVisualizationNav } from '@/composables/useVisualizationNav'

const PROJECT_MENUS = [
  { name: '项目总览', path: '/projectOverview' },
  { name: '项目管理', path: '/projectManage' },
  { name: '报告生成', path: '/reportGenerate' },
]

const route = useRoute()
const cachePages = ['projectOverview', 'projectManage']
const overlayRef = ref(null)
const mapSafeLeft = ref(DEFAULT_MAP_SAFE_LEFT)
const {
  menus: visualizationMenus,
  activeKey: visualizationActiveKey,
  handleMenuClick: handleVisualizationMenuClick,
  handleGoHome: handleVisualizationGoHome,
} = useVisualizationNav()

const isDataOverview = computed(() => route.name === 'cesium')
const isOverview = computed(() => route.name === 'projectOverview')
const headMenus = computed(() => (
  isDataOverview.value ? visualizationMenus : PROJECT_MENUS
))
const showProjectInfoWindow = computed(() => (
  route.name !== 'projectOverview' && route.name !== 'cesium'
))

const {
  cesiumMapRef,
  mapMounted,
  mapDataList,
  mapRoadCenterLines,
  mapSelectedId,
  ensureMapMounted,
  onProjectMarkerClick,
  onMapBlankClick,
  resizeMapViewSoon,
  setMapSafeLeftSync,
} = provideSharedCesiumMap()

const showSharedMap = computed(() => isMapRouteName(route.name))

/**
 * 按当前左侧悬浮面板宽度，让地图只占右侧可视区域。
 * 数据总览没有侧栏，同一 Viewer 的容器铺满主区域，不重建、不移动相机。
 *
 * @returns {void}
 */
function syncMapSafeLeft() {
  if (!showSharedMap.value) return
  if (window.matchMedia('(max-width: 768px)').matches) {
    mapSafeLeft.value = 0
    return
  }
  if (route.name === 'cesium') {
    mapSafeLeft.value = 0
    return
  }
  const panel = overlayRef.value?.querySelector(MAP_SIDE_PANEL_SELECTOR)
  if (!panel) return
  mapSafeLeft.value = computeMapSidePanelInset(panel)
}

/**
 * 面板收起动画结束后再测一次，避免过渡中途宽度不准。
 *
 * @param {TransitionEvent} event CSS transition 事件
 * @returns {void}
 */
function onOverlayTransitionEnd(event) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  if (!target.classList.contains('map-side-panel')) return
  if (event.propertyName !== 'transform') return
  resizeMapViewSoon()
}

setMapSafeLeftSync(syncMapSafeLeft)

watch(
  showSharedMap,
  (show) => {
    if (!show) return
    ensureMapMounted()
    resizeMapViewSoon()
  },
  { immediate: true },
)

watch(
  () => route.name,
  () => {
    if (!showSharedMap.value) return
    if (route.name === 'cesium') mapSafeLeft.value = 0
    resizeMapViewSoon()
  },
)

onMounted(() => {
  window.addEventListener('resize', syncMapSafeLeft)
  syncMapSafeLeft()
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', syncMapSafeLeft)
  setMapSafeLeftSync(null)
})
</script>

<style scoped>
.layout-page {
  --app-header-height: 72px;
  --vis-header-height: var(--app-header-height);
  --vis-toolbar-offset: 12px;
  width: 100%;
  min-height: 100vh;
  background: #f5f7fb;
}

@media (max-width: 768px) {
  .layout-page {
    --app-header-height: 56px;
  }
}

.layout-main {
  position: relative;
  min-height: calc(100vh - var(--app-header-height, 56px));
}

.layout-main.is-map-route {
  height: calc(100vh - var(--app-header-height, 56px));
  overflow: clip;
}

/* 星空铺满主区域，品牌面板显示左侧裁切，地球外缘与面板共用同一张图 */
.layout-main.is-overview {
  background: #05070f url('@/assets/img/home/aiearth-starfield.jpg') center / cover
    no-repeat;
}

.layout-main.is-overview :deep(.cesium-map-container) {
  background: transparent;
}

.layout-map {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: var(--map-safe-left, 0px);
  z-index: 1;
  width: auto;
  height: auto;
  pointer-events: auto;
  transition: left 0.25s ease;
}

/* 数据总览顶栏是半透明的，地图铺满视口并垫在顶栏后面，才能透出地图 */
.layout-page.is-data-overview {
  position: relative;
  height: 100vh;
  overflow: hidden;
}

.layout-page.is-data-overview :deep(.page-head) {
  z-index: 1000;
}

.layout-main.is-map-route.is-data-overview {
  position: absolute;
  inset: 0;
  height: auto;
  min-height: 0;
}

.layout-main.is-data-overview .layout-map {
  --map-home-offset-top: calc(var(--app-header-height, 72px) + 17px);
  transition: none;
}

/* 数据总览页面不显示地图右上角的恢复全景（小房子）按钮 */
.layout-main.is-data-overview .layout-map :deep(.map-home-btn) {
  display: none;
}

.layout-overlay {
  position: relative;
  z-index: 2;
}

.layout-main.is-map-route .layout-overlay {
  position: absolute;
  inset: 0;
  overflow: clip;
  pointer-events: none;
}
</style>
