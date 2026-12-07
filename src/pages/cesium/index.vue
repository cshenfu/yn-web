<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getAllViewDataById, getConstructionData } from '@/api/modules/pointcloud'
import { useSharedCesiumMap } from '@/composables/useSharedCesiumMap'
import { useMobileViewport } from '@/composables/useMobileViewport'
import LayerControlPanel from '@/components/layerControlPanel/index.vue'
import { buildConstructionProgressRows } from './constructionProgress'

import EarthworkStatsCard from './components/EarthworkStatsCard.vue'
import ConstructionOverviewCard from './components/ConstructionOverviewCard.vue'
import ProgressTrendCard from './components/ProgressTrendCard.vue'
import RoadComparisonCard from './components/RoadComparisonCard.vue'
import TurbineHoistCard from './components/TurbineHoistCard.vue'
import SubstationCard from './components/SubstationCard.vue'
import ConstructionTimeline from './components/ConstructionTimeline.vue'

defineOptions({ name: 'cesiumPage' })

const route = useRoute()
const router = useRouter()
const { isMobile } = useMobileViewport()

const SUMMARY_TITLES = [
  '挖填方统计',
  '项目施工情况',
  '项目施工进度',
  '道路对比分析',
  '风机基础及吊装平台对比分析',
  '升压站对比分析',
]

const activeTab = ref('summary')
const summaryIndex = ref(0)
const summaryOpen = ref(false)
let summaryTouchX = 0
const overviewData = ref(null)
const constructionData = ref(null)
const overviewLoading = ref(false)
/** 施工进度汇总表，默认收起，由图层面板标题栏按钮打开 */
const progressSummaryOpen = ref(false)
const layerPanelRef = ref(null)

const { cesiumMapRef, focusProject, focusRoadLine, focusFanPoint } = useSharedCesiumMap()

/** 图层控制面板的地图适配器 */
const layerMapAdapter = {
  getViewer: () => cesiumMapRef.value?.getViewer() ?? null,
  focusProject,
  focusLine: focusRoadLine,
  focusPoint: focusFanPoint,
}

const projectId = computed(() => String(route.query.projectId || ''))

const progressTableRows = computed(() =>
  buildConstructionProgressRows(constructionData.value, overviewData.value?.constructionOverview),
)

/**
 * 拉取数据总览面板数据。不创建、不销毁、不操作地图。
 *
 * @returns {Promise<void>}
 */
async function fetchOverviewData() {
  if (!projectId.value) return
  overviewLoading.value = true
  try {
    await Promise.all([loadOverviewSummary(), loadConstructionProgress()])
  } finally {
    overviewLoading.value = false
  }
}

/**
 * 拉取数据概要六个窗口的数据。
 *
 * @returns {Promise<void>}
 */
async function loadOverviewSummary() {
  try {
    const res = await getAllViewDataById(projectId.value)
    if (res.code === 200) overviewData.value = res.data
    else console.warn('数据总览接口异常：', res.msg)
  } catch (error) {
    console.error('数据总览请求失败：', error)
  }
}

/**
 * 拉取施工明细，供右上角进度表按四类工程汇总。
 *
 * @returns {Promise<void>}
 */
async function loadConstructionProgress() {
  try {
    const res = await getConstructionData(projectId.value)
    if (res.code === 200) constructionData.value = res.data
    else console.warn('施工明细接口异常：', res.msg)
  } catch (error) {
    console.error('施工明细请求失败：', error)
  }
}

/**
 * 按进入来源返回。项目总览进来回项目总览，项目管理进来回项目管理。
 *
 * @returns {void}
 */
function goBack() {
  const from = String(route.query.from || '')
  const path = from === '/projectManage' ? '/projectManage' : '/projectOverview'
  router.push({ path })
}

/**
 * 切换当前统计卡，序号在 6 张之间循环。
 *
 * @param {number} step - 前进或后退的步数
 * @returns {void}
 */
function stepSummary(step) {
  const count = SUMMARY_TITLES.length
  summaryIndex.value = (summaryIndex.value + step + count) % count
}

/**
 * 记录滑动起点。
 *
 * @param {TouchEvent} event - 触摸事件
 * @returns {void}
 */
function onSummaryTouchStart(event) {
  summaryTouchX = event.changedTouches[0]?.clientX || 0
}

/**
 * 左右滑动超过 40px 时切换统计卡。
 *
 * @param {TouchEvent} event - 触摸事件
 * @returns {void}
 */
function onSummaryTouchEnd(event) {
  const endX = event.changedTouches[0]?.clientX || 0
  if (endX - summaryTouchX <= -40) stepSummary(1)
  if (endX - summaryTouchX >= 40) stepSummary(-1)
}

/**
 * 时间轴当前帧数据就绪。后续底图 / 进度表联动都在这里接。
 *
 * @param {{ date: string, dimensions: Array }} payload - 帧数据
 * @returns {void}
 */
function onSnapshotChange(payload) {
  layerPanelRef.value?.applySnapshot?.(payload?.dimensions)
}

watch(summaryIndex, async () => {
  if (!isMobile.value || !summaryOpen.value) return
  await nextTick()
  window.dispatchEvent(new Event('resize'))
})

watch(activeTab, (tab) => {
  // 进入施工进度页时默认展示右上角施工情况面板，用户仍可通过关闭按钮收起
  if (tab === 'progress') progressSummaryOpen.value = true
})

onMounted(() => {
  fetchOverviewData()
})
</script>

<template>
  <div class="data-overview" :class="{ 'is-mobile': isMobile }">
    <div class="top-bar">
      <div class="top-bar-left">
        <button type="button" class="back-btn" @click="goBack">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          <span>返回</span>
        </button>
      </div>
      <div class="main-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'summary'"
          :class="['tab-btn', activeTab === 'summary' ? 'tab-btn--active' : '']"
          @click="activeTab = 'summary'"
        >数据概要</button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'progress'"
          :class="['tab-btn', activeTab === 'progress' ? 'tab-btn--active' : '']"
          @click="activeTab = 'progress'"
        >施工进度</button>
      </div>
      <div class="top-bar-right"></div>
    </div>

    <div v-if="overviewLoading" class="hud-loading">
      <div class="hud-loading-inner">
        <div class="hud-spinner"></div>
        <span>数据加载中…</span>
      </div>
    </div>

    <transition name="fade">
      <div v-if="activeTab === 'summary' && !overviewLoading" class="summary-overlay">
        <div v-if="!isMobile" class="card-grid">
          <EarthworkStatsCard :earthwork-stats="overviewData?.earthworkStats" />
          <ConstructionOverviewCard
            :construction-overview="overviewData?.constructionOverview"
          />
          <ProgressTrendCard :progress-trend="overviewData?.progressTrend" />
          <RoadComparisonCard :road-comparison="overviewData?.roadComparison" />
          <TurbineHoistCard
            :turbine-hoist-comparison="overviewData?.turbineHoistComparison"
          />
          <SubstationCard :substation-comparison="overviewData?.substationComparison" />
        </div>
        <template v-else>
          <div
            v-if="!summaryOpen"
            class="summary-dock"
            @click="summaryOpen = true"
          >
            <b>{{ SUMMARY_TITLES[summaryIndex] }}</b>
            <em>{{ summaryIndex + 1 }}/{{ SUMMARY_TITLES.length }}</em>
            <span class="summary-arrows">
              <i @click.stop="stepSummary(-1)">‹</i>
              <i @click.stop="stepSummary(1)">›</i>
            </span>
          </div>
          <div v-else class="summary-mask" @click="summaryOpen = false"></div>
          <section
            v-if="summaryOpen"
            class="summary-sheet"
            @touchstart.passive="onSummaryTouchStart"
            @touchend.passive="onSummaryTouchEnd"
          >
            <header class="summary-sheet-head">
              <b>{{ SUMMARY_TITLES[summaryIndex] }}</b>
              <em>{{ summaryIndex + 1 }}/{{ SUMMARY_TITLES.length }}</em>
              <span class="summary-arrows">
                <i @click="stepSummary(-1)">‹</i>
                <i @click="stepSummary(1)">›</i>
              </span>
              <button type="button" @click="summaryOpen = false">收起</button>
            </header>
            <EarthworkStatsCard
              v-if="summaryIndex === 0"
              :earthwork-stats="overviewData?.earthworkStats"
            />
            <ConstructionOverviewCard
              v-else-if="summaryIndex === 1"
              :construction-overview="overviewData?.constructionOverview"
            />
            <ProgressTrendCard
              v-else-if="summaryIndex === 2"
              :progress-trend="overviewData?.progressTrend"
            />
            <RoadComparisonCard
              v-else-if="summaryIndex === 3"
              :road-comparison="overviewData?.roadComparison"
            />
            <TurbineHoistCard
              v-else-if="summaryIndex === 4"
              :turbine-hoist-comparison="overviewData?.turbineHoistComparison"
            />
            <SubstationCard
              v-else
              :substation-comparison="overviewData?.substationComparison"
            />
            <div class="summary-dots">
              <i
                v-for="(title, index) in SUMMARY_TITLES"
                :key="title"
                :class="{ on: index === summaryIndex }"
              ></i>
            </div>
          </section>
        </template>
      </div>
    </transition>

    <div v-show="activeTab === 'progress'" class="layer-panel-slot">
      <LayerControlPanel
        ref="layerPanelRef"
        :project-id="projectId"
        :active="activeTab === 'progress'"
        :map="layerMapAdapter"
        summary-toggle
        v-model:summary-open="progressSummaryOpen"
      />
    </div>

    <transition name="fade">
      <div v-if="activeTab === 'progress' && progressSummaryOpen" class="progress-overlay">
        <div class="progress-table-wrap">
          <button
            type="button"
            class="progress-close"
            title="关闭"
            @click="progressSummaryOpen = false"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="2.4" stroke-linecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
          <div class="progress-legend">
            <span class="legend-item">
              <span class="legend-mark legend-mark--pending"></span>
              <span>待启动</span>
            </span>
            <span class="legend-item">
              <span class="legend-mark legend-mark--doing"></span>
              <span>施工中</span>
            </span>
            <span class="legend-item">
              <span class="legend-mark legend-mark--done"></span>
              <span>已完工</span>
            </span>
          </div>
          <table class="progress-table">
            <thead>
              <tr>
                <th>工程</th>
                <th>施工开始</th>
                <th>施工完成</th>
                <th>目前进度</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in progressTableRows" :key="row.key">
                <td>{{ row.label }}</td>
                <td>{{ row.startDate }}</td>
                <td>{{ row.endDate }}</td>
                <td :class="['pct', `pct--${row.tone}`]">{{ row.progressText }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </transition>

    <!-- 施工进度时间轴播放条（内部自管理请求 / 播放 / 拖动 / popup） -->
    <ConstructionTimeline
      :project-id="projectId"
      :active="activeTab === 'progress'"
      :is-mobile="isMobile"
      @snapshot-change="onSnapshotChange"
    />
  </div>
</template>

<style scoped>
.data-overview {
  --overview-band: 64px;
  --top-bar-offset: var(--vis-toolbar-offset, 12px);
  --top-bar-height: 36px;
  --hud-left: 16px;
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.top-bar {
  position: fixed;
  top: calc(var(--vis-header-height, 56px) + var(--top-bar-offset));
  left: 0;
  right: 0;
  z-index: 600;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  height: var(--top-bar-height);
  padding: 0 var(--hud-left);
  box-sizing: border-box;
  pointer-events: none;
}

.top-bar-left {
  display: flex;
  justify-content: flex-start;
}

.back-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 14px 0 10px;
  border: 1px solid rgba(255, 255, 255, 0.55);
  border-radius: 16px;
  background: rgba(20, 40, 75, 0.35);
  color: #fff;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  backdrop-filter: blur(6px);
  box-shadow: 0 4px 12px rgba(10, 30, 70, 0.18);
  transition: background 0.15s, border-color 0.15s;
  pointer-events: auto;
}

.back-btn:hover {
  background: rgba(38, 111, 255, 0.55);
  border-color: rgba(255, 255, 255, 0.8);
}

.main-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  height: var(--top-bar-height);
  padding: 3px;
  border-radius: 18px;
  background: linear-gradient(
    180deg,
    rgba(225, 239, 255, 0.85) 0%,
    rgba(159, 202, 253, 0.92) 100%
  );
  border: 1px solid rgba(70, 140, 230, 0.28);
  box-shadow:
    inset 0 1px 0 rgba(118, 184, 253, 0.4),
    0 8px 20px rgba(18, 70, 150, 0.14);
  backdrop-filter: blur(2.5px);
  pointer-events: auto;
}

.tab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 104px;
  height: 28px;
  padding: 0 16px;
  border: none;
  border-radius: 14px;
  background: transparent;
  color: #3A4553;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
  box-sizing: border-box;
}

.tab-btn:hover { color: #1A56C4; }

.tab-btn--active {
  background: linear-gradient(180deg, #5aa4ff 0%, #2f78f2 100%);
  color: #fff;
  font-weight: 500;
  box-shadow: inset 0 1px 0 rgba(150, 205, 252, 0.55);
}

.tab-btn--active:hover { color: #fff; }

.hud-loading {
  position: fixed;
  inset: calc(var(--vis-header-height, 56px) + var(--overview-band)) 0 0 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 500;
}

.hud-loading-inner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 24px;
  background: rgba(20, 30, 55, 0.85);
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 14px;
  backdrop-filter: blur(8px);
}

.hud-spinner {
  width: 18px;
  height: 18px;
  border: 2px solid rgba(255, 255, 255, 0.2);
  border-top-color: #266FFF;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }

.summary-overlay {
  position: fixed;
  top: calc(var(--vis-header-height, 56px) + var(--overview-band));
  left: 0;
  right: 0;
  bottom: 0;
  padding: 0 var(--hud-left) var(--hud-left);
  box-sizing: border-box;
  pointer-events: none;
  z-index: 500;
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: repeat(2, minmax(0, 1fr));
  gap: 24px;
  height: 100%;
  pointer-events: auto;
}

.progress-overlay {
  position: fixed;
  top: calc(var(--vis-header-height, 56px) + var(--overview-band));
  left: 0;
  right: 0;
  bottom: 0;
  pointer-events: none;
  z-index: 500;
}

.layer-panel-slot {
  position: fixed;
  top: calc(var(--vis-header-height, 56px) + var(--overview-band));
  bottom: var(--hud-left);
  left: var(--hud-left);
  z-index: 560;
  display: flex;
  flex-direction: column;
  pointer-events: none;
}

.layer-panel-slot > :deep(.layer-panel:not(.is-collapsed)) {
  flex: 1;
  min-height: 0;
}

.progress-table-wrap {
  position: fixed;
  top: calc(var(--vis-header-height, 56px) + var(--overview-band));
  right: var(--hud-left);
  z-index: 560;
  box-sizing: border-box;
  width: 620px;
  height: 244px;
  padding: 20px 16px 10px;
  display: flex;
  flex-direction: column;
  pointer-events: auto;
  overflow: hidden;
  border-radius: 4px;
  color: #000;
  font-family: 'PingFang SC', 'PingFangSC', 'Microsoft YaHei', sans-serif;
  background: linear-gradient(
    180deg,
    rgba(225, 239, 255, 0.85) 0%,
    rgba(159, 202, 253, 0.92) 100%
  );
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.45);
  backdrop-filter: blur(13.59px);
}

.progress-close {
  position: absolute;
  top: 12px;
  right: 12px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #4A5563;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.progress-close:hover {
  background: rgba(255, 255, 255, 0.55);
  color: #1169F5;
}

.progress-legend {
  display: flex;
  align-items: center;
  gap: 18px;
  height: 16px;
  margin-bottom: 18px;
  flex-shrink: 0;
  color: #000;
  font-size: 12px;
  font-weight: 400;
  line-height: 16px;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}

.legend-mark {
  width: 10px;
  height: 3px;
  border-radius: 2px;
  flex-shrink: 0;
}

.legend-mark--pending { background: #c4c4c4; }
.legend-mark--doing { background: #FFBE0D; }
.legend-mark--done { background: #2FFC00; }

.progress-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 12px;
  line-height: 16px;
}

.progress-table th,
.progress-table td {
  box-sizing: border-box;
  padding: 0;
  text-align: left;
  font-weight: 400;
  vertical-align: middle;
}

.progress-table th {
  height: 18px;
  color: #3a4553;
}

.progress-table td {
  height: 32px;
  color: #39434e;
  border-bottom: 1px solid rgba(57, 67, 78, 0.12);
  font-variant-numeric: tabular-nums;
}

.progress-table td:first-child {
  color: #39434e;
  font-weight: 500;
}
.progress-table tbody tr:last-child td { border-bottom: none; }

.progress-table th:nth-child(1),
.progress-table td:nth-child(1) { width: 84px; }

.progress-table th:nth-child(2),
.progress-table td:nth-child(2) { width: 100px; }

.progress-table th:nth-child(3),
.progress-table td:nth-child(3) { width: 100px; }

.progress-table td:last-child { white-space: normal; line-height: 17px; }

.progress-table th:last-child,
.progress-table td:last-child { text-align: right; }

.progress-table td.pct { font-weight: 600; }
.progress-table td.pct--pending { color: #6b727a; }
.progress-table td.pct--doing { color: #FFBE0D; }
.progress-table td.pct--done { color: #2FFC00; }

.fade-enter-active,
.fade-leave-active { transition: opacity 0.2s; }
.fade-enter-from,
.fade-leave-to { opacity: 0; }

.summary-dock,
.summary-mask,
.summary-sheet,
.summary-dots {
  display: none;
}

.is-mobile .summary-overlay {
  top: auto;
  bottom: 0;
  height: auto;
  padding: 0;
}

.is-mobile .summary-dock,
.is-mobile .summary-sheet,
.is-mobile .summary-dots {
  display: flex;
}

.is-mobile .summary-mask {
  display: block;
}

.is-mobile .summary-dock,
.is-mobile .summary-sheet-head {
  align-items: center;
  gap: 8px;
  pointer-events: auto;
}

.is-mobile .summary-dock {
  width: calc(100% - 24px);
  height: 48px;
  margin: 0 12px 12px;
  padding: 0 14px;
  border: 0;
  border-radius: 14px;
  background: linear-gradient(180deg, rgba(225, 239, 255, 0.92), rgba(159, 202, 253, 0.96));
  box-shadow: 0 8px 20px rgba(18, 70, 150, 0.16);
  color: #081422;
  text-align: left;
  cursor: pointer;
}

.is-mobile .summary-dock b,
.is-mobile .summary-sheet-head b {
  min-width: 0;
  overflow: hidden;
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.is-mobile .summary-dock em,
.is-mobile .summary-sheet-head em {
  color: #3a4553;
  font-style: normal;
  font-size: 13px;
}

.is-mobile .summary-arrows {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.is-mobile .summary-arrows i {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.7);
  color: #266fff;
  font-style: normal;
}

.is-mobile .summary-mask {
  position: fixed;
  inset: 0;
  z-index: 540;
  background: rgba(8, 20, 34, 0.35);
  pointer-events: auto;
}

.is-mobile .summary-sheet {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 550;
  flex-direction: column;
  height: 70%;
  padding: 12px 12px 16px;
  border-radius: 16px 16px 0 0;
  background: rgba(236, 244, 255, 0.96);
  pointer-events: auto;
}

.is-mobile .summary-sheet-head {
  display: flex;
  flex-shrink: 0;
  height: 40px;
}

.is-mobile .summary-sheet-head button {
  border: 0;
  background: none;
  color: #266fff;
  font-size: 14px;
}

.is-mobile .summary-sheet :deep(.analysis-panel) {
  flex: 1;
  min-height: 0;
}

.is-mobile .summary-dots {
  justify-content: center;
  gap: 6px;
  margin-top: 10px;
}

.is-mobile .summary-dots i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgba(38, 111, 255, 0.28);
}

.is-mobile .summary-dots i.on {
  width: 16px;
  border-radius: 4px;
  background: #266fff;
}

.is-mobile .layer-panel-slot {
  top: auto;
  right: 0;
  bottom: 0;
  left: 0;
  max-height: 42vh;
}

.is-mobile .layer-panel-slot > :deep(.layer-panel) {
  width: 100%;
  max-height: 42vh;
  border-radius: 16px 16px 0 0;
}

.is-mobile .progress-table-wrap {
  top: auto;
  right: 12px;
  bottom: calc(42vh + 12px);
  left: 12px;
  width: auto;
  height: auto;
  max-height: 34vh;
  overflow: auto;
}

.is-mobile .tab-btn {
  min-width: 88px;
  padding: 0 10px;
}
</style>