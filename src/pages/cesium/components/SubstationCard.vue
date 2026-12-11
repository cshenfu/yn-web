<script setup>
import { computed } from 'vue'
import AnalysisStatPanel from './AnalysisStatPanel.vue'

const props = defineProps({
  substationComparison: { type: Object, default: null },
})

/** 升压站建筑类型：附属用房 */
const AUXILIARY_ROOM_TYPE = 3
/** 升压站建筑类型：站内道路 */
const STATION_ROAD_TYPE = 4

const buildingDetail = computed(() => findBuildingDetail(
  props.substationComparison,
  AUXILIARY_ROOM_TYPE,
))
const roadDetail = computed(() => findBuildingDetail(
  props.substationComparison,
  STATION_ROAD_TYPE,
))
const buildingEw = computed(() => buildingDetail.value?.earthwork)
const roadEw = computed(() => roadDetail.value?.earthwork)
const surfaceCmp = computed(() => roadDetail.value?.surfaceThickness)

/**
 * 按建筑类型取升压站明细。
 *
 * @param {object|null|undefined} comparison - 升压站对比数据
 * @param {number} buildingType - 建筑类型编码
 * @returns {object|null} 对应建筑明细，没有时为 null
 */
function findBuildingDetail(comparison, buildingType) {
  const details = comparison?.buildingDetails
  if (!Array.isArray(details)) return null
  return details.find((item) => item?.buildingType === buildingType) ?? null
}

/**
 * 按小数位格式化数值。
 *
 * @param {number|null|undefined} value - 原始值
 * @param {number} digits - 小数位数
 * @returns {string} 展示文案
 */
function fmt(value, digits = 2) {
  if (value == null) return '-'
  return Number(value).toFixed(digits)
}

/**
 * 格式化百分率。
 *
 * @param {number|null|undefined} value - 百分率
 * @returns {string} 带百分号的文案
 */
function fmtRate(value) {
  if (value == null) return '-'
  return Number(value).toFixed(2) + '%'
}

/**
 * 两个数的绝对差，缺省时返回横线。
 *
 * @param {number|null|undefined} left - 实际值
 * @param {number|null|undefined} right - 设计值
 * @returns {string} 绝对差
 */
function absDev(left, right) {
  if (left == null || right == null) return '-'
  return Math.abs(left - right).toFixed(0)
}

/**
 * 偏差率颜色。绝对值不超过 10 为成功色，否则为失败色。
 *
 * @param {number|null|undefined} value - 偏差率
 * @returns {string} 颜色值
 */
function devColor(value) {
  if (value == null) return '#4A5563'
  return Math.abs(value) <= 10 ? '#16BB87' : '#EB4444'
}

/**
 * 拼接开挖和回填。
 *
 * @param {number|null|undefined} excavation - 开挖量
 * @param {number|null|undefined} fill - 回填量
 * @returns {string} 开挖/回填
 */
function volumePair(excavation, fill) {
  return `${fmt(excavation, 0)}/${fmt(fill, 0)}m³`
}

/**
 * 拼接开挖偏差和回填偏差。
 *
 * @param {object|null|undefined} earthwork - 土石方对比
 * @returns {string} 开挖偏差/回填偏差
 */
function isZeroScanVolume(earthwork) {
  const excavation = earthwork?.actualExcavation
  const fill = earthwork?.actualFill
  return excavation != null && fill != null
    && Number(excavation) === 0
    && Number(fill) === 0
}

function deviationPair(earthwork) {
  if (isZeroScanVolume(earthwork)) return '-'
  const excavation = absDev(earthwork?.actualExcavation, earthwork?.designExcavation)
  const fill = absDev(earthwork?.actualFill, earthwork?.designFill)
  return `${excavation}/${fill}m³`
}

function earthworkDeviationRate(earthwork) {
  if (isZeroScanVolume(earthwork)) return '-'
  return fmtRate(earthwork?.excavationDeviationRate)
}
</script>

<template>
  <AnalysisStatPanel title="升压站对比分析">
    <template v-if="substationComparison">
      <div class="asp-subtitle">包括附属用房、站内道路</div>
      <div class="asp-rows">
        <div class="asp-row">
          <div class="asp-label">附属用房<br>土石方</div>
          <div class="asp-cols">
            <div class="asp-col">
              <div class="asp-val">
                {{ volumePair(buildingEw?.designExcavation, buildingEw?.designFill) }}
              </div>
              <div class="asp-lbl">开挖/回填设计值</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ volumePair(buildingEw?.actualExcavation, buildingEw?.actualFill) }}
              </div>
              <div class="asp-lbl">扫描值</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ deviationPair(buildingEw) }}
              </div>
              <div class="asp-lbl">偏差值</div>
            </div>
            <div class="asp-col">
              <div
                class="asp-val"
                :style="{ color: devColor(buildingEw?.excavationDeviationRate) }"
              >
                {{ earthworkDeviationRate(buildingEw) }}
              </div>
              <div class="asp-lbl">偏差率</div>
            </div>
          </div>
        </div>

        <div class="asp-row">
          <div class="asp-label">站内道路<br>土石方</div>
          <div class="asp-cols">
            <div class="asp-col">
              <div class="asp-val">
                {{ volumePair(roadEw?.designExcavation, roadEw?.designFill) }}
              </div>
              <div class="asp-lbl">开挖/回填设计值</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ volumePair(roadEw?.actualExcavation, roadEw?.actualFill) }}
              </div>
              <div class="asp-lbl">扫描值</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ deviationPair(roadEw) }}
              </div>
              <div class="asp-lbl">偏差值</div>
            </div>
            <div class="asp-col">
              <div class="asp-val" :style="{ color: devColor(roadEw?.excavationDeviationRate) }">
                {{ earthworkDeviationRate(roadEw) }}
              </div>
              <div class="asp-lbl">偏差率</div>
            </div>
          </div>
        </div>

        <div class="asp-row">
          <div class="asp-label">站内道路<br>面层厚度</div>
          <div class="asp-cols">
            <div class="asp-col">
              <div class="asp-val">{{ surfaceCmp?.totalSamples ?? '-' }}</div>
              <div class="asp-lbl">采样数</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">{{ surfaceCmp?.conformedSamples ?? '-' }}</div>
              <div class="asp-lbl">符合数</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">{{ surfaceCmp?.deviationSamples ?? '-' }}</div>
              <div class="asp-lbl">偏差数</div>
            </div>
            <div class="asp-col">
              <div class="asp-val" :style="{ color: devColor(surfaceCmp?.deviationRate) }">
                {{ fmtRate(surfaceCmp?.deviationRate) }}
              </div>
              <div class="asp-lbl">偏差率</div>
            </div>
          </div>
        </div>
      </div>
    </template>
    <div v-else class="asp-empty">暂无数据</div>
  </AnalysisStatPanel>
</template>
