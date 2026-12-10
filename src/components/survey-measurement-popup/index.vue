<template>
  <div
    v-if="visible"
    class="smp"
    :class="{ 'smp--center': placement === 'center' }"
    :style="anchorStyle"
  >
    <IndicatorCardHeader :title="cardTitle" @close="$emit('close')" />

    <div v-if="isRebarBar" class="smp__stats smp__stats--pair">
      <div class="smp__stat">
        <span class="smp__stat-label">钢筋直径：</span>
        <span class="smp__stat-num">{{ rebarBar.diameterText }}</span>
      </div>
      <div class="smp__stat">
        <span class="smp__stat-label">长度：</span>
        <span class="smp__stat-num">{{ rebarBar.lengthText }}</span>
      </div>
      <div class="smp__stat smp__stat--trace">
        <span class="smp__stat-label">编号：</span>
        <span class="smp__stat-num smp__trace-value">{{ rebarBar.traceText }}</span>
      </div>
    </div>

    <div v-if="isRebarBar" class="smp__table-wrap">
      <table class="smp__table">
        <thead>
          <tr>
            <th class="smp__th">采样</th>
            <th class="smp__th">指标</th>
            <th class="smp__th">扫描</th>
            <th class="smp__th">设计</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="smp__td">&nbsp;</td>
            <td class="smp__td">&nbsp;</td>
            <td class="smp__td">&nbsp;</td>
            <td class="smp__td">&nbsp;</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else-if="isSurveyPoint && stats" class="smp__stats">
      <div class="smp__stat">
        <span class="smp__stat-label">总采样数：</span>
        <span class="smp__stat-num">{{ stats.totalSamples }}</span>
      </div>
      <div class="smp__stat">
        <span class="smp__stat-label">符合数：</span>
        <span class="smp__stat-num">{{ stats.qualifiedSamples }}</span>
      </div>
      <div class="smp__stat">
        <span class="smp__stat-label">偏差数：</span>
        <span class="smp__stat-num">{{ stats.unqualifiedSamples }}</span>
      </div>
      <div class="smp__stat">
        <span class="smp__stat-label">偏差率：</span>
        <span class="smp__stat-num">{{ stats.qualificationRate }}%</span>
      </div>
      <div class="smp__stat">
        <span class="smp__stat-label">最小值：</span>
        <span class="smp__stat-num">{{ stats.minValue }}{{ meta.summaryUnit }}</span>
      </div>
      <div class="smp__stat">
        <span class="smp__stat-label">最大值：</span>
        <span class="smp__stat-num">{{ stats.maxValue }}{{ meta.summaryUnit }}</span>
      </div>
      <div class="smp__stat">
        <span class="smp__stat-label">均值：</span>
        <span class="smp__stat-num">{{ stats.meanValue }}{{ meta.summaryUnit }}</span>
      </div>
    </div>

    <div v-if="isSurveyPoint && p" class="smp__table-wrap">
      <table class="smp__table">
        <thead>
          <tr>
            <th class="smp__th">采样</th>
            <th class="smp__th">指标</th>
            <th class="smp__th">扫描</th>
            <th class="smp__th">设计</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td
              class="smp__td smp__td--point"
              :class="cardFailed ? 'smp__td--alert' : 'smp__td--ok'"
              :rowspan="surveyPointRowSpan"
            >#{{ p.surveypointName }}</td>
            <td class="smp__td smp__td--label">{{ meta.scanLabel }}</td>
            <td
              class="smp__td smp__td--scan"
              :class="{ 'smp__td--alert': cardFailed }"
            >{{ scanValue }}{{ meta.pointUnit }}</td>
            <td class="smp__td">{{ p.designValue }}{{ meta.pointUnit }}</td>
          </tr>
          <tr>
            <td class="smp__td smp__td--label">偏差</td>
            <td
              class="smp__td"
              colspan="2"
              :class="{ 'smp__td--alert': cardFailed }"
            >{{ p.deviationValue }}{{ meta.deviationUnit }}</td>
          </tr>
          <tr v-if="SHOW_QUALIFICATION_FIELDS">
            <td class="smp__td smp__td--label">合格值</td>
            <td class="smp__td smp__td--qualify" colspan="2">{{ qualifiedRange }}</td>
          </tr>
          <tr v-if="SHOW_QUALIFICATION_FIELDS">
            <td class="smp__td smp__td--label">校验结果</td>
            <td
              class="smp__td smp__td--result"
              colspan="2"
              :class="cardFailed ? 'smp--fail' : 'smp--pass'"
            >
              <span class="smp__result">
                <span class="smp__result-icon" aria-hidden="true">
                  <svg v-if="cardFailed" viewBox="0 0 14 14" width="14" height="14">
                    <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" stroke-width="1.2" />
                    <path
                      d="M4.6 4.6l4.8 4.8M9.4 4.6l-4.8 4.8"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </svg>
                  <svg v-else viewBox="0 0 14 14" width="14" height="14">
                    <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" stroke-width="1.2" />
                    <path
                      d="M4.2 7.1l1.9 1.9 3.7-3.8"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </span>
                <span>{{ p.surveypointStatus }}</span>
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-else-if="summaryModel"
      class="smp__table-wrap"
      :class="{ 'smp__table-wrap--scroll': summaryModel.scroll }"
    >
      <table class="smp__table" :class="{ 'smp__table--platform-area': indicator === 'platform_area' }">
        <thead>
          <tr>
            <th class="smp__th">采样</th>
            <th class="smp__th">指标</th>
            <th class="smp__th">扫描</th>
            <th class="smp__th">设计</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, idx) in summaryModel.rows" :key="row.key ?? `${row.label}-${idx}`">
            <td
              v-if="idx === 0"
              class="smp__td smp__td--point"
              :class="cardFailed ? 'smp__td--alert' : 'smp__td--ok'"
              :rowspan="summaryModel.rows.length"
            >{{ summaryModel.sample }}</td>
            <td
              v-if="row.type === 'group'"
              class="smp__td smp__td--group"
              colspan="3"
            >
              <span>{{ row.label }}</span>
              <button
                v-if="isRebarGroupRow(row)"
                type="button"
                class="smp__group-eye"
                :aria-pressed="isGroupEyeOn(row.key)"
                :aria-label="rebarEyeLabel(row)"
                @click.stop="$emit('toggle-rebar-group', row.key)"
              >
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                  <path
                    d="M1.2 8s2.2-3.4 6.8-3.4S14.8 8 14.8 8s-2.2 3.4-6.8 3.4S1.2 8 1.2 8z"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.2"
                  />
                  <circle
                    cx="8"
                    cy="8"
                    r="1.6"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.2"
                  />
                  <path
                    v-if="!isGroupEyeOn(row.key)"
                    d="M3 3.2L13 12.8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </td>
            <td
              v-if="row.type !== 'group'"
              class="smp__td smp__td--label"
              :class="summaryLabelClass(row)"
            >
              <button
                v-if="row.rebarSpec"
                type="button"
                class="smp__rebar-spec"
                :aria-pressed="selectedRebarSpec?.groupKey === row.rebarSpec.groupKey
                  && selectedRebarSpec?.diameterMm === row.rebarSpec.diameterMm"
                @click.stop="$emit('locate-rebar-spec', row.rebarSpec)"
              >{{ row.label }}</button>
              <template v-else>{{ row.label }}</template>
            </td>
            <td
              v-if="row.type !== 'group'"
              class="smp__td"
              :class="summaryCellClass(row)"
              :colspan="row.merged ? 2 : 1"
            >
              <span v-if="row.label === '校验结果'" class="smp__result">
                <span class="smp__result-icon" aria-hidden="true">
                  <svg v-if="cardFailed" viewBox="0 0 14 14" width="14" height="14">
                    <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" stroke-width="1.2" />
                    <path
                      d="M4.6 4.6l4.8 4.8M9.4 4.6l-4.8 4.8"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </svg>
                  <svg v-else viewBox="0 0 14 14" width="14" height="14">
                    <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" stroke-width="1.2" />
                    <path
                      d="M4.2 7.1l1.9 1.9 3.7-3.8"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </span>
                <span>{{ row.scan }}</span>
              </span>
              <template v-else>{{ row.scan }}</template>
            </td>
            <td
              v-if="row.type !== 'group' && !row.merged"
              class="smp__td"
              :class="summaryDesignClass(row)"
            >{{ row.design }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import IndicatorCardHeader from '@/components/indicator-card-header/index.vue'
import {
  SHOW_QUALIFICATION_FIELDS,
  filterQualificationRows,
} from '@/utils/potreeIndicatorCardConfig.js'
import { buildRebarSummary, rebarBarPopupContent } from '@/utils/rebarCardSummary.js'
import { resolvePlatformAreaComparison } from '@/utils/platformAreaCard.js'

const SURVEY_INDICATORS = new Set([
  'road_width',
  'road_thickness',
  'longitudinal_elevation',
])

/**
 * 道路及升压站道路中基层 / 面层工序不展示土石方设计值。
 * 风机基础的基础回填土石方工序不展示设计值。
 */
const HIDE_ROAD_EARTHWORK_DESIGN_PROCESS_CODES = new Set([5, 6])

const props = defineProps({
  visible: { type: Boolean, default: false },
  x: { type: Number, default: 0 },
  y: { type: Number, default: 0 },
  indicator: { type: String, default: '' },
  stats: { type: Object, default: null },
  feature: { type: Object, default: null },
  placement: { type: String, default: 'anchor' },
  sampleName: { type: String, default: '' },
  processCode: { type: [Number, String], default: null },
  processName: { type: String, default: '' },
  pageType: { type: String, default: '' },
  hiddenRebarGroups: { type: Array, default: () => [] },
  selectedRebarSpec: { type: Object, default: null },
})

defineEmits(['close', 'toggle-rebar-group', 'locate-rebar-spec'])

/**
 * 钢筋质量卡里可以开关的分组行。
 *
 * @param {{type?: string, key?: string}} row - 白卡行
 * @returns {boolean} 键为 rebar.* 时为 true
 */
function isRebarGroupRow(row) {
  return props.indicator === 'rebar'
    && row?.type === 'group'
    && String(row.key ?? '').startsWith('rebar.')
}

/**
 * 分组眼睛是否为显示状态。
 *
 * @param {string} key - 分组键
 * @returns {boolean} 不在隐藏列表中时为 true
 */
function isGroupEyeOn(key) {
  return !props.hiddenRebarGroups.includes(key)
}

/**
 * 分组眼睛的无障碍名称。
 *
 * @param {{label?: string, key?: string}} row - 分组行
 * @returns {string} 显示或隐藏加分组名
 */
function rebarEyeLabel(row) {
  const verb = isGroupEyeOn(row.key) ? '隐藏' : '显示'
  return `${verb}${row.label || '钢筋'}`
}

/**
 * 采样点类指标的单位兜底。
 * - summaryUnit：顶部 最小值/最大值/均值（汇总级，stats.unit 优先）
 * - pointUnit：表格 扫描 / 设计（采样点级，META_MAP 优先）
 * - deviationUnit：表格 偏差（properties.deviationValueUnit 优先）
 *
 * 纵断高程：汇总 m，采样点 mm（接口 properties 未给高程单位，按约定写死 mm）。
 */
const META_MAP = {
  road_width: {
    title: '宽度',
    scanLabel: '宽度',
    scanField: 'surveypointWidth',
    summaryUnit: 'm',
    pointUnit: 'm',
    deviationUnit: 'm',
  },
  road_thickness: {
    title: '厚度',
    scanLabel: '厚度',
    scanField: 'surveypointThickness',
    summaryUnit: 'mm',
    pointUnit: 'mm',
    deviationUnit: 'mm',
  },
  longitudinal_elevation: {
    title: '纵断高程',
    scanLabel: '高程',
    scanField: 'surveypointElevation',
    summaryUnit: 'm',
    pointUnit: 'mm',
    deviationUnit: 'mm',
  },
  enclosure_length: {
    title: '围墙长度',
    scanLabel: '长度',
    scanField: 'surveypointLength',
    summaryUnit: 'm',
    pointUnit: 'm',
    deviationUnit: 'm',
  },
}

const isSurveyPoint = computed(() => SURVEY_INDICATORS.has(props.indicator))
const isRebarBar = computed(() => props.indicator === 'rebar_bar')

/**
 * 当前采样点 feature.properties（兼容直接传 feature 对象）。
 * 必须定义在 meta 之前，meta 要读它来取偏差 / 合格值单位。
 */
const p = computed(() => props.feature?.properties ?? props.feature ?? null)

const rebarBar = computed(() => (
  isRebarBar.value ? rebarBarPopupContent(p.value) : null
))

/**
 * 采样点卡片元数据。
 * 单位优先级：
 *   - summaryUnit：stats.unit → META_MAP.summaryUnit
 *   - pointUnit：META_MAP.pointUnit → stats.unit
 *   - deviationUnit：properties.deviationValueUnit → stats.deviationUnit → META_MAP.deviationUnit
 */
const meta = computed(() => {
  const base = META_MAP[props.indicator] ?? {
    title: props.indicator,
    scanLabel: '扫描值',
    scanField: '',
    summaryUnit: '',
    pointUnit: '',
    deviationUnit: '',
  }
  const pointDevUnit =
    p.value?.deviationValueUnit ?? p.value?.deviationUnit
  return {
    ...base,
    summaryUnit: props.stats?.unit || base.summaryUnit,
    pointUnit: base.pointUnit || props.stats?.unit,
    deviationUnit:
      pointDevUnit
      || props.stats?.deviationUnit
      || base.deviationUnit,
  }
})

const scanValue = computed(() => {
  if (!p.value || !meta.value.scanField) return '-'
  return p.value[meta.value.scanField] ?? '-'
})

const isPass = computed(() => {
  const status = p.value?.surveypointStatus
  return status === '合格' || status === '通过'
})

/**
 * 合格值展示。
 * 容差单位优先取 feature.properties.ToleranceValueUnit，
 * 无则退回 meta.deviationUnit（容差和偏差同单位）。
 */
const qualifiedRange = computed(() => {
  if (!p.value) return '-'
  const lo = p.value.lowerToleranceValue
  const hi = p.value.upperToleranceValue
  if (lo == null || hi == null) return '大于等于设计值'
  const toleranceUnit =
    p.value.ToleranceValueUnit
    ?? p.value.toleranceValueUnit
    ?? meta.value.deviationUnit
  return `${lo} ~ ${hi}${toleranceUnit}`
})

const summaryModel = computed(() => {
  if (isSurveyPoint.value) return null
  if (props.indicator === 'earthwork') {
    return buildEarthworkSummary(props.stats, props.sampleName, props.processCode)
  }
  if (props.indicator === 'enclosure_length') {
    return buildLengthSummary(
      props.stats,
      '',
      `${props.sampleName || ''}围墙长度`,
    )
  }
  if (props.indicator === 'platform_area') {
    return buildPlatformAreaSummary(props.stats, props.sampleName, props.pageType)
  }
  if (props.indicator === 'dimension' || props.indicator === 'foundation_dimension') {
    return buildDimensionSummary(props.stats, props.sampleName)
  }
  if (props.indicator === 'rebar') {
    return buildRebarSummary(props.stats, props.sampleName)
  }
  if (props.indicator === 'center_offset' || props.indicator === 'retaining_wall'
      || props.indicator === 'wall_length') {
    const title = props.indicator === 'retaining_wall' ? '挡墙' : '长度'
    return buildLengthSummary(props.stats, props.sampleName, title)
  }
  if (props.indicator === 'wall_material_qty') {
    return buildLengthSummary(props.stats, props.sampleName, '材料工程量', '工程量')
  }
  if (props.indicator === 'path_offset') {
    return buildPathOffsetSummary(props.stats, props.sampleName)
  }
  if (props.indicator === 'building_area') {
    return buildAreaSummary(props.stats, props.sampleName)
  }
  if (props.indicator === 'oil_pool_volume') {
    return buildOilPoolVolumeSummary(props.stats, props.sampleName)
  }
  return null
})

const cardTitle = computed(() => {
  if (rebarBar.value) return rebarBar.value.title
  if (isSurveyPoint.value) return meta.value.title
  return summaryModel.value?.title || props.indicator
})

const surveyPointRowSpan = SHOW_QUALIFICATION_FIELDS ? 4 : 2

const cardFailed = computed(() => {
  if (isSurveyPoint.value) return !isPass.value
  return !!summaryModel.value?.failed
})

const anchorStyle = computed(() => {
  if (props.placement === 'center') return {}
  return { left: `${props.x}px`, top: `${props.y}px` }
})

/**
 * 把数值格式化成定点小数，非法值显示为 -。
 *
 * @param {*} val - 原始值
 * @param {number} digits - 小数位
 * @returns {string} 展示文本
 */
function formatNumber(val, digits = 2) {
  if (val == null || val === '') return '-'
  const n = Number(val)
  return Number.isFinite(n) ? n.toFixed(digits) : String(val)
}

/**
 * 数值格式化后拼接单位；空值 / '-' 不拼。
 *
 * @param {*} val - 原始值
 * @param {string} [unit] - 单位
 * @param {number} [digits=2] - 小数位
 * @returns {string} 带单位文本
 */
function formatWithUnit(val, unit, digits = 2) {
  if (val == null || val === '') return '-'
  const text = formatNumber(val, digits)
  if (text === '-' || !unit) return text
  return `${text}${unit}`
}

/**
 * 转成数字，非法时按 0。
 *
 * @param {*} val - 原始值
 * @returns {number} 数字
 */
function toNumber(val) {
  const n = Number(val)
  return Number.isFinite(n) ? n : 0
}

/**
 * 校验结果是否通过。
 *
 * @param {object|null} stats - 对比指标
 * @returns {boolean} 通过时为 true
 */
function isStatusPass(stats) {
  const status = stats?.surveypointStatus
  return status === '合格' || status === '通过'
}

/**
 * 基坑尺寸单项是否合格：优先测点状态，否则偏差 ≥ 0。
 *
 * @param {object|null|undefined} item - 半径或高度对照
 * @returns {boolean} 合格时为 true
 */
function isDimensionItemPass(item) {
  const status = item?.surveypointStatus
  if (status === '合格' || status === '通过') return true
  if (status === '不合格' || status === '不通过') return false
  const n = Number(item?.deviationValue)
  return Number.isFinite(n) ? n >= 0 : true
}

/**
 * 把基坑尺寸偏差格式化为毫米整数，如 160mm / -100mm。
 *
 * @param {*} value - 偏差，单位与 unit 一致
 * @param {string} [unit='m'] - 数值单位
 * @returns {string} 带 mm 的展示文本
 */
function formatDeviationMm(value, unit = 'm') {
  if (value == null || value === '') return '-'
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value)
  const mm = unit === 'mm' ? n : n * 1000
  return `${Math.round(mm)}mm`
}

/**
 * 组装基坑尺寸扫描 / 设计行。
 *
 * @param {string} key - 行键
 * @param {string} label - 指标名
 * @param {object} item - 半径或高度对照
 * @returns {object} 行模型
 */
function buildDimensionMeasureRow(key, label, item) {
  return {
    key,
    label,
    scan: formatWithUnit(item?.measurement, 'm'),
    design: formatWithUnit(item?.designValue, 'm'),
  }
}

/**
 * 组装基坑尺寸偏差行。
 *
 * @param {string} key - 行键
 * @param {object} item - 半径或高度对照
 * @returns {object} 行模型
 */
function buildDimensionDeviationRow(key, item) {
  const passed = isDimensionItemPass(item)
  return {
    key,
    label: '偏差',
    scan: formatDeviationMm(item?.deviationValue, item?.unit),
    merged: true,
    tone: passed ? 'neutral' : 'fail',
  }
}

/**
 * 组装基坑尺寸白卡行：R半径、偏差、H高度、偏差。
 *
 * @param {object|null} stats - 半径 / 高度对照
 * @param {string} sampleName - 采样列文案
 * @returns {object} 白卡模型
 */
function buildDimensionSummary(stats, sampleName) {
  const radius = stats?.radius ?? {}
  const height = stats?.height ?? {}
  const overall = stats?.surveypointStatus
  const passed = overall
    ? isStatusPass(stats)
    : isDimensionItemPass(radius) && isDimensionItemPass(height)
  return {
    title: '基坑尺寸',
    sample: sampleName || '-',
    failed: !passed,
    rows: filterQualificationRows([
      buildDimensionMeasureRow('radius', 'R半径', radius),
      buildDimensionDeviationRow('radius-dev', radius),
      buildDimensionMeasureRow('height', 'H高度', height),
      buildDimensionDeviationRow('height-dev', height),
      { key: 'qualify', label: '合格值', scan: '≥设计值', merged: true },
      {
        key: 'result',
        label: '校验结果',
        scan: passed ? '通过' : '不通过',
        merged: true,
        tone: passed ? 'pass' : 'fail',
      },
    ]),
  }
}

/**
 * 组装土石方白卡行。
 *
 * @param {object|null} stats - 对比指标
 * @param {string} sampleName - 采样列文案
 * @param {number|string|null} [processCode] - 当前工序 code
 * @returns {object} 白卡模型
 */
function buildEarthworkSummary(stats, sampleName, processCode) {
  const scanCut = toNumber(stats?.excavationScanValue)
  const designCut = toNumber(stats?.excavationDesignValue)
  const scanFill = toNumber(stats?.backfillScanValue)
  const designFill = toNumber(stats?.backfillDesignValue)
  const deviation = (scanCut + scanFill) - (designCut + designFill)
  const designTotal = designCut + designFill
  const rate = designTotal === 0 ? 0 : deviation / designTotal
  const passed = Math.abs(rate) <= 0.02
  const sign = deviation >= 0 ? '+' : ''
  const volUnit = stats?.volumeUnit ?? stats?.unit ?? 'm³'

  // 道路及升压站道路的基层 / 面层隐藏设计值。
  // 风机基础仅“基础回填”工序隐藏土方开挖、土方回填两项设计值。
  const hideDesign = (
    ['road', 'booster'].includes(props.pageType)
      && HIDE_ROAD_EARTHWORK_DESIGN_PROCESS_CODES.has(Number(processCode))
  ) || (
    props.pageType === 'foundation'
      && String(props.processName || '').includes('基础回填')
  )
  const designCutText = hideDesign ? '-' : formatWithUnit(designCut, volUnit)
  const designFillText = hideDesign ? '-' : formatWithUnit(designFill, volUnit)

  return {
    title: '土石方',
    sample: sampleName || '-',
    failed: !passed,
    rows: filterQualificationRows([
      {
        label: '土方开挖',
        scan: formatWithUnit(scanCut, volUnit),
        design: designCutText,
      },
      {
        label: '土方回填',
        scan: formatWithUnit(scanFill, volUnit),
        design: designFillText,
      },
      {
        label: '偏差',
        scan: `${sign}${formatWithUnit(deviation, volUnit)}`,
        merged: true,
        tone: passed ? undefined : 'fail',
      },
      { label: '合格值', scan: '±2%', merged: true },
      {
        label: '校验结果',
        scan: passed ? '通过' : '不通过',
        merged: true,
        tone: passed ? 'pass' : 'fail',
      },
    ]),
  }
}

/**
 * 组装面积尺寸白卡：扫描面积、设计面积和偏差。
 *
 * @param {object|null} stats - 对比指标
 * @param {string} sampleName - 采样列文案
 * @returns {object} 白卡模型
 */
function buildPlatformAreaSummary(stats, sampleName, pageType) {
  const area = resolvePlatformAreaComparison(stats)
  const failed = stats?.surveypointStatus === '不合格'
    || stats?.surveypointStatus === '不通过'
  const positive = area.deviation != null && area.deviation >= 0
  const deviationText = area.deviation == null
    ? '-'
    : `${positive ? '+' : ''}${formatWithUnit(area.deviation, area.unit)}`
  const rows = [
    {
      label: '面积',
      scan: formatWithUnit(area.scan, area.unit),
      design: formatWithUnit(area.design, area.unit),
    },
    {
      label: '偏差',
      scan: deviationText,
      merged: true,
      tone: failed ? 'fail' : undefined,
    },
  ]

  // 吊装平台面积尺寸额外展示接口返回的偏移统计，不在前端计算。
  if (pageType === 'lifting') {
    rows.push(
      {
        label: '偏移处',
        scan: stats?.offsetCount ?? '-',
        merged: true,
      },
      {
        label: '偏移总面积',
        scan: formatWithUnit(stats?.offsetArea, stats?.areaUnit ?? area.unit),
        merged: true,
      },
    )
  }

  return {
    title: '面积尺寸',
    sample: sampleName || '-',
    failed,
    rows,
  }
}

/**
 * 组装长度 / 挡墙 / 材料工程量白卡行。
 *
 * @param {object|null} stats - 对比指标或要素属性
 * @param {string} sampleName - 采样列文案
 * @param {string} title - 卡片标题
 * @param {string} [scanLabel='长度'] - 扫描行标签
 * @returns {object} 白卡模型
 */
function buildLengthSummary(stats, sampleName, title, scanLabel = '长度') {
  const scanLength = stats?.surveypointLength ?? stats?.measurement
  const hasConstructionValue = scanLength != null && scanLength !== ''
  const passed = isStatusPass(stats)
  const lenUnit = stats?.lengthUnit ?? stats?.unit ?? 'm'
  const devUnit = stats?.deviationUnit ?? stats?.unit ?? 'm'

  // 没有施工 / 扫描长度时，施工列仍保留并显示“-”，设计长度正常展示。
  if (!hasConstructionValue) {
    return {
      title,
      sample: sampleName || '-',
      failed: false,
      rows: [{
        label: scanLabel,
        scan: '-',
        design: formatWithUnit(stats?.designValue, lenUnit),
      }],
    }
  }

  return {
    title,
    sample: sampleName || '-',
    failed: !passed,
    rows: filterQualificationRows([
      {
        label: scanLabel,
        scan: formatWithUnit(scanLength, lenUnit),
        design: formatWithUnit(stats?.designValue, lenUnit),
      },
      {
        label: '偏差',
        scan: formatWithUnit(stats?.deviationValue, devUnit),
        merged: true,
        tone: passed ? undefined : 'fail',
      },
      {
        label: '校验结果',
        scan: stats?.surveypointStatus ?? '-',
        merged: true,
        tone: passed ? 'pass' : 'fail',
      },
    ]),
  }
}

/**
 * 组装路径偏移白卡行。
 *
 * @param {object|null} stats - 对比指标
 * @param {string} sampleName - 采样列文案
 * @returns {object} 白卡模型
 */
function buildPathOffsetSummary(stats, sampleName) {
  const passed = isStatusPass(stats)
  const offsetCount = stats?.offsetCount ?? stats?.offsetNumber ?? stats?.offsetNum
  const areaUnit = stats?.areaUnit ?? stats?.unit ?? '㎡'
  const devUnit = stats?.deviationUnit ?? stats?.unit ?? '㎡'
  return {
    title: '路径偏移',
    sample: sampleName || '-',
    failed: !passed,
    rows: filterQualificationRows([
      {
        label: '面积',
        scan: formatWithUnit(
          stats?.constructionArea ?? stats?.surveypointArea,
          areaUnit,
        ),
        design: formatWithUnit(
          stats?.designArea ?? stats?.designValue,
          areaUnit,
        ),
      },
      {
        label: '偏差',
        scan: formatWithUnit(stats?.deviationValue, devUnit),
        merged: true,
        tone: passed ? undefined : 'fail',
      },
      { label: '偏移处数', scan: offsetCount ?? '-', merged: true },
      {
        label: '偏移面积',
        scan: formatWithUnit(stats?.offsetArea, areaUnit),
        merged: true,
      },
      {
        label: '校验结果',
        scan: stats?.surveypointStatus ?? '-',
        merged: true,
        tone: passed ? 'pass' : 'fail',
      },
    ]),
  }
}

/**
 * 组装建筑面积白卡行。
 *
 * @param {object|null} stats - 对比指标
 * @param {string} sampleName - 采样列文案
 * @returns {object} 白卡模型
 */
function buildAreaSummary(stats, sampleName) {
  const passed = isStatusPass(stats)
  const areaUnit = stats?.areaUnit ?? stats?.unit ?? '㎡'
  const devUnit = stats?.deviationUnit ?? stats?.unit ?? '㎡'
  return {
    title: '建筑面积',
    sample: sampleName || '-',
    failed: !passed,
    rows: filterQualificationRows([
      {
        label: '建筑面积',
        scan: formatWithUnit(
          stats?.measurement ?? stats?.surveypointArea,
          areaUnit,
        ),
        design: formatWithUnit(stats?.designValue, areaUnit),
      },
      {
        label: '偏差',
        scan: formatWithUnit(stats?.deviationValue, devUnit),
        merged: true,
        tone: passed ? undefined : 'fail',
      },
      {
        label: '校验结果',
        scan: stats?.surveypointStatus ?? '-',
        merged: true,
        tone: passed ? 'pass' : 'fail',
      },
    ]),
  }
}

/**
 * 组装事故油池体积固定指标卡。
 *
 * @param {object|null} stats - 体积对比指标
 * @param {string} sampleName - 当前实体名称
 * @returns {object} 指标卡模型
 */
function buildOilPoolVolumeSummary(stats, sampleName) {
  const unit = stats?.unit ?? 'm³'
  const passed = isStatusPass(stats)
  return {
    title: '事故油池体积',
    sample: sampleName || '事故油池',
    failed: !passed,
    rows: filterQualificationRows([
      {
        label: '实测体积',
        scan: formatWithUnit(stats?.measurement, unit),
        design: formatWithUnit(stats?.designValue, unit),
      },
      {
        label: '面积',
        scan: formatWithUnit(stats?.area, stats?.areaUnit ?? 'm²'),
        merged: true,
      },
      {
        label: '高度',
        scan: formatWithUnit(stats?.height, 'm'),
        merged: true,
      },
      {
        label: '偏差',
        scan: formatWithUnit(stats?.deviationValue, unit),
        merged: true,
        tone: passed ? undefined : 'fail',
      },
      {
        label: '校验结果',
        scan: stats?.surveypointStatus ?? '-',
        merged: true,
        tone: passed ? 'pass' : 'fail',
      },
    ]),
  }
}

/**
 * 通过 / 不通过 / 偏差单元格 class。
 *
 * @param {{ tone?: string, label?: string }} row - 行模型
 * @returns {string} class 名
 */
function summaryCellClass(row) {
  if (row.scanTone === 'fail' || row.tone === 'fail') return 'smp--fail'
  if (row.tone === 'pass') return 'smp--pass'
  if (row.tone === 'neutral') return ''
  if (row.label === '偏差' && cardFailed.value) return 'smp__td--alert'
  return row.merged ? '' : 'smp__td--scan'
}

/**
 * 指标列 class。直径对不上时标红。
 *
 * @param {{ labelTone?: string }} row - 行模型
 * @returns {string} class 名
 */
function summaryLabelClass(row) {
  return row.labelTone === 'fail' ? 'smp--fail' : ''
}

/**
 * 设计列 class。
 *
 * @param {{ designTone?: string }} row - 行模型
 * @returns {string} class 名
 */
function summaryDesignClass(row) {
  return row.designTone === 'fail' ? 'smp--fail' : ''
}
</script>

<style scoped>
.smp {
  --smp-title: #26292E;
  --smp-text: #081422;
  --smp-muted: #80868D;
  --smp-fail: #EB4444;
  --smp-pass: #16BB87;
  --smp-brand: #1677FF;
  --smp-line: rgba(8, 20, 34, 0.04);
  position: fixed;
  box-sizing: border-box;
  width: 394px;
  background: linear-gradient(
    165.87deg,
    rgba(242, 249, 255, 0.9) 6.82%,
    rgba(242, 249, 255, 0.72) 93.59%
  );
  border-radius: 6px;
  color: var(--smp-text);
  font-family: 'PingFang SC', 'PingFangSC', 'Microsoft YaHei', sans-serif;
  font-size: 12px;
  z-index: 2000;
  backdrop-filter: blur(2px);
  overflow: hidden;
  pointer-events: auto;
  transform: translate(-50%, calc(-100% - 10px));
}
.smp--center {
  left: 12px;
  top: calc(var(--vis-header-height, 56px) + var(--vis-toolbar-offset, 12px) + 40px + 23px);
  transform: none;
}
.smp__stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px 8px;
  padding: 16px 16px 0;
  box-sizing: border-box;
}
.smp__stats--pair {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.smp__stat--trace {
  grid-column: 1 / -1;
  user-select: text;
}
.smp__trace-value {
  word-break: break-all;
  white-space: normal;
}
.smp__stat {
  display: flex;
  align-items: baseline;
  min-width: 0;
  font-size: 12px;
  line-height: 20px;
  white-space: nowrap;
}
.smp__stat-label { color: var(--smp-muted); }
.smp__stat-num { color: var(--smp-text); }
.smp--pass { color: var(--smp-pass) !important; }
.smp--fail { color: var(--smp-fail) !important; }
.smp__table-wrap {
  box-sizing: border-box;
  margin: 16px;
  border-radius: 4px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.9);
}
.smp__table-wrap--scroll {
  max-height: 520px;
  overflow-y: auto;
}
.smp__td--group {
  position: relative;
  padding-right: 32px;
  background: rgba(9, 86, 248, 0.04);
  color: var(--smp-title);
  font-weight: 500;
}
.smp__group-eye {
  position: absolute;
  top: 50%;
  right: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--smp-muted);
  transform: translateY(-50%);
  cursor: pointer;
}
.smp__group-eye[aria-pressed='true'] { color: var(--smp-brand); }
.smp__group-eye:hover { color: var(--smp-text); }
.smp__group-eye svg { display: block; }
.smp__rebar-spec {
  padding: 0;
  border: 0;
  border-radius: 2px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.smp__rebar-spec[aria-pressed='true'] {
  background: #ffe6ff;
  font-weight: 600;
}
.smp__table {
  width: 100%;
  border-collapse: collapse;
  border-style: hidden;
  table-layout: fixed;
}
.smp__table--platform-area .smp__th:nth-child(1) { width: 22%; }
.smp__table--platform-area .smp__th:nth-child(2) { width: 30%; }
.smp__table--platform-area .smp__th:nth-child(3),
.smp__table--platform-area .smp__th:nth-child(4) { width: 24%; }
.smp__table--platform-area .smp__td--label {
  white-space: normal;
  word-break: break-all;
}
.smp__th {
  width: 25%;
  height: 30px;
  background: #F5F7FA;
  color: var(--smp-title);
  font-size: 12px;
  font-weight: 400;
  text-align: left;
  padding: 4px 16px;
  border: 1px solid var(--smp-line);
}
.smp__td {
  text-align: left;
  padding: 4px 16px;
  border: 1px solid var(--smp-line);
  color: var(--smp-text);
  font-size: 12px;
  line-height: 20px;
  vertical-align: middle;
}
.smp__td--point {
  text-align: center;
  font-weight: 600;
  color: var(--smp-text);
  background: transparent;
}
.smp__td--scan { color: var(--smp-brand); }
.smp__td--ok { color: var(--smp-pass); }
.smp__td--result { font-weight: 600; }
.smp__td--alert { color: var(--smp-fail); }
.smp__result {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.smp__result-icon {
  display: flex;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}
.smp__result-icon svg { display: block; }
</style>
