<template>
  <div
    class="potree_container"
    style="position: absolute; width: 100%; height: 100%; left: 0; top: 0"
  >
    <ModuleFilterBar
      :entity-title="entityTitle"
      :entity-placeholder="entityPlaceholder"
      :entity-value="filterBar.entityValue"
      :entity-options="filterBar.entityOptions"
      :process-value="filterBar.processValue"
      :process-options="filterBar.processOptions"
      :process-disabled="filterBar.processDisabled"
      :indicator-value="filterBar.indicatorValue"
      :indicator-options="filterBar.indicatorOptions"
      :indicator-disabled="filterBar.indicatorDisabled"
      :before-cloud-active="filterBar.beforeCloudActive"
      :after-cloud-active="filterBar.afterCloudActive"
      :before-cloud-disabled="filterBar.beforeCloudDisabled"
      :after-cloud-disabled="filterBar.afterCloudDisabled"
      :split-compare-active="filterBar.splitCompareActive"
      :split-compare-disabled="filterBar.splitCompareDisabled"
      :module-name="moduleName"
      :point-pixel-size="pointPixelSize"
      :measure-mode="measureMode"
      :measure-disabled="measureDisabled"
      :has-measurements="hasMeasurements"
      @update:point-pixel-size="setPointPixelSize"
      @toggle-measure="toggleMeasure"
      @clear-measure="clearMeasurements"
      @back="backToProject"
      @exit-fullscreen="exitCloudFullscreen"
      @update:entity-value="onEntityChange"
      @update:process-value="onProcessChange"
      @update:indicator-value="onIndicatorChange"
      @process-view-change="onProcessViewTabChange"
    />

    <div v-if="cloudLoading" class="custom-loading">
      <span>点云加载中…</span>
    </div>
    <div v-else-if="cloudEmptyHint" class="cloud-empty-hint">
      <span>{{ cloudEmptyHint }}</span>
    </div>
    <div v-else-if="measureHint" class="measure-hint">
      <span>{{ measureHint }}</span>
    </div>

    <SurveyPointListPanel
      :visible="surveyPanelVisible"
      :indicator="surveyPanelIndicator"
      :comparison-indicator="surveyPanelComparisonIndicator"
      :features="surveyPanelFeatures"
      @row-click="onSurveyRowClick"
    />

    <SurveyMeasurementPopup
      :visible="measurePopup.visible && !isPouringTemplateEarthwork"
      :x="measurePopup.x"
      :y="measurePopup.y"
      :indicator="measurePopup.indicator"
      :stats="measurePopup.stats"
      :feature="measurePopup.feature"
      :placement="measurePopup.placement"
      :sample-name="measurePopup.sampleName"
      :process-code="selectedProcess"
      :process-name="selectedProcessName"
      :page-type="currentPageType"
      :hidden-rebar-groups="hiddenRebarGroups"
      :selected-rebar-spec="selectedRebarSpec"
      @close="closeMeasurePopup"
      @toggle-rebar-group="toggleRebarGroup"
      @locate-rebar-spec="locateRebarSpec"
    />

    <SurveyMeasurementPopup
      :visible="rebarBarPopup.visible"
      :x="rebarBarPopup.x"
      :y="rebarBarPopup.y"
      :indicator="rebarBarPopup.indicator"
      :feature="rebarBarPopup.feature"
      :placement="rebarBarPopup.placement"
      @close="closeRebarBarPopup"
    />

    <!-- 土石方填挖方气泡窗（复用 index2.vue 的 .zone-tag 结构与样式） -->
    <div
      v-if="earthworkZone.visible"
      class="zone-tag"
      :style="{ left: earthworkZone.x + 'px', top: earthworkZone.y + 'px', position: 'fixed' }"
    >
      <div
        class="zone-tag__bar"
        :style="{ background: earthworkZone.color || (earthworkZone.type === 'cut' ? '#266FFF' : '#FF4444') }"
      ></div>
      <div class="zone-tag__content">
        <div class="zone-tag__label">{{ earthworkZone.label }}</div>
        <div v-if="earthworkZone.valueText" class="zone-tag__area">{{ earthworkZone.valueText }}</div>
      </div>
    </div>

    <IndicatorLegend
      :visible="!!indicatorLegend"
      :title="indicatorLegend?.title"
      :items="indicatorLegend?.items ?? []"
    />

    <div class="potree-stage" :class="{ 'is-split': splitCompareActive }">
      <div class="potree-pane potree-pane--after">
        <div v-if="splitCompareActive" class="potree-pane__label">
          施工后
          <span
            v-if="splitCompareNames.after"
            class="potree-pane__file"
            :title="splitCompareNames.after"
          >
            {{ splitCompareNames.after }}
          </span>
        </div>
        <div
          id="potree_render_area"
          :style="{ backgroundImage: `url(${taikongBg})` }"
        ></div>
      </div>
      <div v-if="splitCompareActive" class="potree-pane potree-pane--before">
        <div class="potree-pane__label">
          施工前
          <span
            v-if="splitCompareNames.before"
            class="potree-pane__file"
            :title="splitCompareNames.before"
          >
            {{ splitCompareNames.before }}
          </span>
        </div>
        <div v-if="beforeCloudLoading" class="custom-loading custom-loading--pane">
          <span>点云加载中…</span>
        </div>
        <div
          id="potree_render_area_before"
          :style="{ backgroundImage: `url(${taikongBg})` }"
        ></div>
      </div>
    </div>
    <div v-if="rotatePrompt" class="rotate-mask">
      <p>请横握手机</p>
      <p class="rotate-mask__sub">当前浏览器不能自动横屏或进入全屏</p>
      <button type="button" @click="retryFullscreen">重试全屏</button>
      <button type="button" class="rotate-mask__ghost" @click="continuePortrait">竖屏继续</button>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import ModuleFilterBar from '@/components/module-filter-bar/index.vue'
import SurveyMeasurementPopup from '@/components/survey-measurement-popup/index.vue'
import SurveyPointListPanel from '@/components/survey-point-list-panel/index.vue'
import IndicatorLegend from '@/components/indicator-legend/index.vue'
import taikongBg from '@/assets/img/home/taikong.jpeg'
import { createMeasurePopupTracker } from './overlayInteraction.js'
import { usePotreeViewer } from './usePotreeViewer.js'
import { usePotreeMeasure } from './usePotreeMeasure.js'
import { useIndicatorLayers } from './useIndicatorLayers.js'
import { useModuleProcess } from './useModuleProcess.js'
import { computeRebarBounds } from '@/utils/potreeRebarUtils.js'
import { ensurePotreeReady } from '@/utils/potreeResources.js'
import { useMobileViewport } from '@/composables/useMobileViewport'
import {
  releasePointCloudStage,
  requestLandscapeFullscreen,
} from '@/composables/usePointCloudStage'

const MODULE_NAMES = {
  road: '道路工程',
  foundation: '风机基础',
  lifting: '吊装平台',
  booster: '升压站',
}

const route = useRoute()
const router = useRouter()
const { isCompact } = useMobileViewport()
const rotatePrompt = ref(false)
const allowPortrait = ref(false)
const suppressPrompt = ref(false)

const CUSTOM_PAGE_TYPES = new Set(['foundation', 'lifting', 'booster'])
const ENTITY_TITLES = {
  road: '路段名称',
  foundation: '风机基础',
  lifting: '吊装平台编号',
  booster: '建筑物名',
}

const currentPageType = computed(() => {
  const q = String(route.query.pageType ?? route.query.type ?? '')
  return CUSTOM_PAGE_TYPES.has(q) ? q : 'road'
})

const entityTitle = computed(
  () => ENTITY_TITLES[currentPageType.value] ?? '路段名称',
)
const moduleName = computed(() => MODULE_NAMES[currentPageType.value] || '道路工程')
const isPouringTemplateEarthwork = computed(() => {
  // “浇筑模板”是风机基础下的工序名称，不是风机实体名称。
  if (currentPageType.value !== 'foundation') return false

  const processOption = processApi.processOptions.value.find(
    (option) => String(option.value) === String(processApi.selectedProcess.value),
  )
  return String(processOption?.label || '').includes('浇筑模板')
    && processApi.selectedIndicator.value === 'earthwork'
})
const entityPlaceholder = computed(() => `请选择${entityTitle.value}`)

const dataGetters = {
  getRoadData: () => ({}),
  getGroupedData: () => null,
  getFoundationData: () => null,
  getEntityDisplayName: () => '',
  getSelectedIndicator: () => null,
  getCloudView: () => ({ before: false, after: false, split: false }),
}

const layersRef = { api: null }
const measureRef = { api: null }

/**
 * 重载点云前清理叠加层与当前测量。
 *
 * @returns {void}
 */
const clearBeforeCloudReload = () => {
  measureRef.api?.clearMeasurements()
  layersRef.api?.clearOverlaysForCloudReload()
}

const viewerApi = usePotreeViewer({
  getPageType: () => currentPageType.value,
  getClearLayers: () => clearBeforeCloudReload,
  getInitialFitBounds: () => computeRebarBounds(
    dataGetters.getFoundationData()?.rebar?.geometry,
  ),
})

const measureApi = usePotreeMeasure({
  getViewer: viewerApi.getViewer,
  hasPointCloud: viewerApi.hasPointCloud,
})
measureRef.api = measureApi

const popupApi = createMeasurePopupTracker(() => viewerApi.getViewer())

const layersApi = useIndicatorLayers({
  getViewer: viewerApi.getViewer,
  getSceneGroundZ: viewerApi.getSceneGroundZ,
  popupApi,
  getRoadData: () => dataGetters.getRoadData(),
  getGroupedData: () => dataGetters.getGroupedData(),
  getFoundationData: () => dataGetters.getFoundationData(),
  getEntityDisplayName: () => dataGetters.getEntityDisplayName(),
  getSelectedIndicator: () => dataGetters.getSelectedIndicator(),
  getCloudView: () => dataGetters.getCloudView(),
  getBeforeViewer: viewerApi.getBeforeViewer,
  driveMainCamera: viewerApi.driveMainCamera,
})
layersRef.api = layersApi

const processApi = useModuleProcess({
  currentPageType,
  route,
  viewerApi,
  layersApi,
  popupApi,
})

const selectedProcessName = computed(() => {
  const option = processApi.processOptions.value.find(
    (item) => String(item.value) === String(processApi.selectedProcess.value),
  )
  return option?.label || ''
})

dataGetters.getRoadData = processApi.getRoadData
dataGetters.getGroupedData = () => processApi.currentGroupedData.value
dataGetters.getFoundationData = () => processApi.foundationData.value
dataGetters.getEntityDisplayName = processApi.getEntityDisplayName
dataGetters.getSelectedIndicator = () => processApi.selectedIndicator.value
dataGetters.getCloudView = () => ({
  before: processApi.beforeCloudActive.value,
  after: processApi.afterCloudActive.value,
  split: processApi.splitCompareActive.value,
})

const {
  filterBar,
  selectedProcess,
  surveyPanelVisible,
  surveyPanelIndicator,
  surveyPanelComparisonIndicator,
  surveyPanelFeatures,
  onSurveyRowClick,
  onEntityChange,
  onProcessChange,
  onIndicatorChange,
  onProcessViewTabChange,
  enterCurrentModule,
  splitCompareActive,
  splitCompareNames,
} = processApi

const {
  cloudLoading,
  cloudReady,
  cloudEmptyHint,
  beforeCloudLoading,
  pointPixelSize,
  setPointPixelSize,
} = viewerApi
const {
  activeMode: measureMode,
  measureCount,
  getActiveHint,
  toggleMeasure,
  clearMeasurements,
} = measureApi
const measureDisabled = computed(() => !cloudReady.value || cloudLoading.value)
const hasMeasurements = computed(() => measureCount.value > 0)
const measureHint = computed(() => getActiveHint())
const { measurePopup } = popupApi
const {
  indicatorLegend,
  earthworkZone,
  hiddenRebarGroups,
  toggleRebarGroup,
  selectedRebarSpec,
  locateRebarSpec,
  clearRebarSelection,
  rebarBarPopup,
  closeRebarBarPopup,
} = layersApi

const closeMeasurePopup = () => {
  clearRebarSelection()
  popupApi.close()
}

const backToProject = () => {
  const { projectId, projectName, from } = route.query
  const query = {}
  if (projectId) query.projectId = projectId
  if (projectName) query.projectName = projectName
  if (from) query.from = from
  router.push({ path: '/cesium', query })
}

/**
 * 全屏且横屏时不提示。用户选择竖屏继续或主动退出后也不再提示。
 *
 * @returns {void}
 */
function showRotatePromptIfNeeded() {
  if (!isCompact.value || allowPortrait.value || suppressPrompt.value) return
  const landscape = window.innerWidth > window.innerHeight
  const ready = Boolean(document.fullscreenElement) && landscape
  rotatePrompt.value = !ready
}

/**
 * 全屏和横屏都成功后收起提示。
 *
 * @returns {void}
 */
function hideRotatePromptIfReady() {
  const landscape = window.innerWidth > window.innerHeight
  if (document.fullscreenElement && landscape) rotatePrompt.value = false
}

/**
 * 再次尝试全屏并锁横屏。
 *
 * @returns {void}
 */
function retryFullscreen() {
  suppressPrompt.value = false
  allowPortrait.value = false
  requestLandscapeFullscreen()
  window.setTimeout(showRotatePromptIfNeeded, 500)
}

/**
 * 放弃自动横屏，留在当前方向继续查看。
 *
 * @returns {void}
 */
function continuePortrait() {
  allowPortrait.value = true
  rotatePrompt.value = false
}

/**
 * 退出全屏，不再弹出横屏提示。
 *
 * @returns {void}
 */
function exitCloudFullscreen() {
  suppressPrompt.value = true
  rotatePrompt.value = false
  releasePointCloudStage()
}

let isUnmounted = false
let rotatePromptTimer = null
let viewerInitPromise = null

/**
 * 等待 Potree 外部引擎就绪并创建主 Viewer；并发调用复用同一次初始化。
 *
 * @returns {Promise<boolean>} 主 Viewer 创建成功或已存在时为 true
 */
const ensureViewerReady = () => {
  if (viewerApi.getViewer()) return Promise.resolve(true)
  if (viewerInitPromise) return viewerInitPromise
  viewerInitPromise = (async () => {
    viewerApi.cloudLoading.value = true
    try {
      await ensurePotreeReady()
      const el = document.getElementById('potree_render_area')
      if (isUnmounted || !el?.isConnected) return false
      viewerApi.createViewer(el)
      viewerApi.cloudEmptyHint.value = ''
      return true
    } catch (err) {
      console.error('[potree] 点云引擎加载失败', err)
      if (!isUnmounted) {
        viewerApi.cloudLoading.value = false
        viewerApi.cloudEmptyHint.value = '点云引擎加载失败，请切换模块或刷新重试'
        ElMessage.error('点云引擎加载失败，请重试')
      }
      return false
    } finally {
      viewerInitPromise = null
    }
  })()
  return viewerInitPromise
}

onMounted(async () => {
  rotatePromptTimer = window.setTimeout(showRotatePromptIfNeeded, 500)
  document.addEventListener('fullscreenchange', hideRotatePromptIfReady)
  const ready = await ensureViewerReady()
  if (!ready || isUnmounted) return
  await enterCurrentModule()
})

watch(
  () => [route.fullPath, currentPageType.value],
  async () => {
    if (viewerInitPromise) return
    if (!viewerApi.getViewer()) {
      const ready = await ensureViewerReady()
      if (!ready || isUnmounted) return
    }
    await enterCurrentModule()
  },
  { flush: 'post' },
)

onUnmounted(() => {
  isUnmounted = true
  if (rotatePromptTimer !== null) {
    window.clearTimeout(rotatePromptTimer)
    rotatePromptTimer = null
  }
  document.removeEventListener('fullscreenchange', hideRotatePromptIfReady)
  releasePointCloudStage()
  measureApi.dispose()
  layersApi.clearAllLayers()
  popupApi.stopTracking()
  viewerApi.destroy()
})
</script>

<style scoped>
.potree_container { width: 100%; height: 100%; }
.potree-stage {
  position: absolute;
  inset: 0;
  display: flex;
  width: 100%;
  height: 100%;
}
.potree-pane {
  position: relative;
  height: 100%;
  min-width: 0;
  overflow: hidden;
}
.potree-pane--after {
  flex: 1 1 auto;
  width: 100%;
}
.is-split .potree-pane--after,
.is-split .potree-pane--before {
  flex: 1 1 50%;
  width: 50%;
}
.potree-pane--before {
  border-left: 1px solid rgba(255, 255, 255, 0.35);
}

@media (max-width: 768px), (max-height: 500px) {
  .is-split {
    flex-direction: column;
  }

  .is-split .potree-pane--after,
  .is-split .potree-pane--before {
    width: 100%;
    height: 50%;
    flex: 1 1 50%;
  }

  .potree-pane--before {
    border-left: none;
    border-top: 1px solid rgba(255, 255, 255, 0.35);
  }
}
.potree-pane__label {
  position: absolute;
  left: 12px;
  bottom: 16px;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: calc(100% - 24px);
  height: 28px;
  padding: 0 10px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.65);
  backdrop-filter: blur(13.591px);
  color: #081422;
  font-size: 13px;
  line-height: 28px;
  pointer-events: none;
  box-sizing: border-box;
}
.potree-pane__file {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:deep(#potree_render_area),
:deep(#potree_render_area_before) {
  position: relative;
  width: 100%;
  height: 100%;
  background-color: transparent !important;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
}

.custom-loading,
.cloud-empty-hint,
.measure-hint {
  position: absolute;
  top: calc(var(--vis-header-height, 56px) + var(--vis-toolbar-offset, 12px) + 40px + 8px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 1000;
  padding: 6px 18px;
  background: rgba(15, 23, 42, 0.75);
  border-radius: 20px;
  color: #e2e8f0;
  font-size: 13px;
  backdrop-filter: blur(4px);
  pointer-events: none;
}
.custom-loading--pane {
  left: 50%;
}

/* ── 土石方气泡窗（原样搬自 index2.vue）────────────── */
.zone-tag {
  z-index: 2000;
  display: flex;
  align-items: stretch;
  background: rgba(15, 23, 42, 0.88);
  border-radius: 6px;
  overflow: hidden;
  backdrop-filter: blur(6px);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  pointer-events: none;
  min-width: 120px;
  transform: translateX(-50%);
  white-space: nowrap;
}
.zone-tag__bar     { width: 4px; flex-shrink: 0; }
.zone-tag__content { display: flex; flex-direction: column; gap: 2px; padding: 8px 12px; }
.zone-tag__label   { font-size: 13px; font-weight: 600; color: #f1f5f9; line-height: 1.2; }
.zone-tag__area    { font-size: 12px; color: #94a3b8; line-height: 1.2; }

.rotate-mask {
  position: absolute;
  inset: 0;
  z-index: 4500;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  background: rgba(7, 17, 31, 0.72);
  color: #fff;
  text-align: center;
}

.rotate-mask p {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}

.rotate-mask__sub {
  font-size: 13px !important;
  font-weight: 400 !important;
  color: rgba(255, 255, 255, 0.8);
}

.rotate-mask button {
  min-width: 160px;
  height: 40px;
  border: 0;
  border-radius: 6px;
  background: #0052d9;
  color: #fff;
  font-size: 14px;
}

.rotate-mask__ghost {
  background: #fff !important;
  color: #0052d9 !important;
}
</style>
