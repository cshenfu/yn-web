<script setup>
import AnalysisStatPanel from './AnalysisStatPanel.vue'

defineProps({
  roadComparison: { type: Object, default: null },
})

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
 * 格式化长度数值。接口返回值单位为 km，直接展示，不再换算。
 *
 * @param {number|null|undefined} value - 长度，单位 km
 * @param {number} digits - 小数位数
 * @returns {string} 千米数值文案
 */
function fmtKm(value, digits = 2) {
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
 * 挖方偏差绝对值。空值按 0 计。
 *
 * @param {object|null|undefined} earthwork - 土石方对比
 * @returns {string} 偏差绝对值
 */
function excavationGap(earthwork) {
  const actual = earthwork?.actualExcavation ?? 0
  const design = earthwork?.designExcavation ?? 0
  return `${fmt(Math.abs(actual - design), 0)}m³`
}
</script>

<template>
  <AnalysisStatPanel title="道路对比分析">
    <template v-if="roadComparison">
      <div class="asp-subtitle">
        对已完工道路进行统计，总路段数：{{ roadComparison.totalSections ?? '-' }}，
        已完工：{{ roadComparison.completedSections ?? '-' }}
      </div>
      <div class="asp-rows">
        <div class="asp-row">
          <div class="asp-label">土石方</div>
          <div class="asp-cols">
            <div class="asp-col">
              <div class="asp-val">
                {{ volumePair(
                  roadComparison.earthwork?.designExcavation,
                  roadComparison.earthwork?.designFill
                ) }}
              </div>
              <div class="asp-lbl">开挖/回填设计值</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ volumePair(
                  roadComparison.earthwork?.actualExcavation,
                  roadComparison.earthwork?.actualFill
                ) }}
              </div>
              <div class="asp-lbl">扫描值</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ excavationGap(roadComparison.earthwork) }}
              </div>
              <div class="asp-lbl">偏差值</div>
            </div>
            <div class="asp-col">
              <div
                class="asp-val"
                :style="{ color: devColor(roadComparison.earthwork?.excavationDeviationRate) }"
              >
                {{ fmtRate(roadComparison.earthwork?.excavationDeviationRate) }}
              </div>
              <div class="asp-lbl">偏差率</div>
            </div>
          </div>
        </div>

        <div v-if="roadComparison.lengthComparison?.available" class="asp-row">
          <div class="asp-label">长度</div>
          <div class="asp-cols">
            <div class="asp-col">
              <div class="asp-val">
                {{ fmtKm(roadComparison.lengthComparison.designLength, 2) }}km
              </div>
              <div class="asp-lbl">设计值</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ fmtKm(roadComparison.lengthComparison.scanLength, 2) }}km
              </div>
              <div class="asp-lbl">扫描值</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ fmtKm(Math.abs(roadComparison.lengthComparison.deviationValue ?? 0), 2) }}km
              </div>
              <div class="asp-lbl">偏差值</div>
            </div>
            <div class="asp-col">
              <div
                class="asp-val"
                :style="{ color: devColor(roadComparison.lengthComparison.deviationRate) }"
              >
                {{ fmtRate(roadComparison.lengthComparison.deviationRate) }}
              </div>
              <div class="asp-lbl">偏差率</div>
            </div>
          </div>
        </div>

        <div v-if="roadComparison.widthComparison?.available" class="asp-row">
          <div class="asp-label">宽度 <span class="asp-info">ⓘ</span></div>
          <div class="asp-cols">
            <div class="asp-col">
              <div class="asp-val">{{ roadComparison.widthComparison.totalSamples ?? '-' }}</div>
              <div class="asp-lbl">采样数</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ roadComparison.widthComparison.conformedSamples ?? '-' }}
              </div>
              <div class="asp-lbl">符合数</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ roadComparison.widthComparison.deviationSamples ?? '-' }}
              </div>
              <div class="asp-lbl">偏差数</div>
            </div>
            <div class="asp-col">
              <div
                class="asp-val"
                :style="{ color: devColor(roadComparison.widthComparison.deviationRate) }"
              >
                {{ fmtRate(roadComparison.widthComparison.deviationRate) }}
              </div>
              <div class="asp-lbl">偏差率</div>
            </div>
          </div>
        </div>

        <div v-if="roadComparison.elevationComparison?.available" class="asp-row">
          <div class="asp-label">纵断高程 <span class="asp-info">ⓘ</span></div>
          <div class="asp-cols">
            <div class="asp-col">
              <div class="asp-val">
                {{ roadComparison.elevationComparison.totalSamples ?? '-' }}
              </div>
              <div class="asp-lbl">采样数</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ roadComparison.elevationComparison.conformedSamples ?? '-' }}
              </div>
              <div class="asp-lbl">符合数</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ roadComparison.elevationComparison.deviationSamples ?? '-' }}
              </div>
              <div class="asp-lbl">偏差数</div>
            </div>
            <div class="asp-col">
              <div
                class="asp-val"
                :style="{ color: devColor(roadComparison.elevationComparison.deviationRate) }"
              >
                {{ fmtRate(roadComparison.elevationComparison.deviationRate) }}
              </div>
              <div class="asp-lbl">偏差率</div>
            </div>
          </div>
        </div>

        <div v-if="roadComparison.pathOffsetComparison?.available" class="asp-row">
          <div class="asp-label">路径偏移 <span class="asp-info">ⓘ</span></div>
          <div class="asp-cols">
            <div class="asp-col">
              <div class="asp-val">
                {{ roadComparison.pathOffsetComparison.offsetCount ?? '-' }}
              </div>
              <div class="asp-lbl">偏移处</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">-</div>
              <div class="asp-lbl">偏移涉及长度</div>
            </div>
            <div class="asp-col">
              <div class="asp-val">
                {{ fmt(roadComparison.pathOffsetComparison.offsetArea, 2) }}m²
              </div>
              <div class="asp-lbl">偏移涉及面积</div>
            </div>
            <div class="asp-col">
              <div
                class="asp-val"
                :style="{ color: devColor(roadComparison.pathOffsetComparison.deviationRate) }"
              >
                {{ fmtRate(roadComparison.pathOffsetComparison.deviationRate) }}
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
