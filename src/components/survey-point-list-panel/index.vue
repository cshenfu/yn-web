<template>
  <div v-if="visible" class="sp-panel">
    <!-- 标题栏：对比指标 + 合格/不合格统计 -->
    <div class="sp-panel__header">
      <svg class="sp-panel__icon" viewBox="0 0 20 22" fill="none" aria-hidden="true">
        <defs>
          <linearGradient
            :id="iconGradientId"
            x1="19.4118"
            y1="10.7976"
            x2="0"
            y2="10.7976"
            gradientUnits="userSpaceOnUse"
          >
            <stop stop-color="#FFFFFF" />
            <stop offset="0.254331" stop-color="#CDE4FF" />
            <stop offset="1" stop-color="#0075FF" />
          </linearGradient>
        </defs>
        <path
          d="M8.43251 0L20 10.9425L8.47129 22H3.35343L12.1197 10.9425L3.41471 0H8.43251Z"
          :fill="`url(#${iconGradientId})`"
        />
        <path
          d="M6.60509 11.0484L3.30254 7.9371L0 11.0484L3.30254 14.1596L6.60509 11.0484Z"
          :fill="`url(#${iconGradientId})`"
        />
      </svg>
      <span class="sp-panel__title" :title="panelTitle">{{ panelTitle }}</span>
      <div class="sp-panel__stats">
        <button
          v-for="stat in statItems"
          :key="stat.key"
          type="button"
          class="sp-stat"
          :class="{ 'sp-stat--active': statusFilter === stat.key }"
          :title="`${stat.label} ${stat.count} 个，点击筛选`"
          @click="toggleStatusFilter(stat.key)"
        >
          <svg class="sp-status" :class="`sp-status--${stat.key}`" viewBox="0 0 12 12">
            <path :d="STATUS_ICON_PATH" fill="currentColor" fill-rule="evenodd" />
          </svg>
          <span class="sp-stat__count">{{ stat.count }}</span>
        </button>
      </div>
    </div>

    <!-- 表头 -->
    <div class="sp-panel__thead">
      <span>采样点</span>
      <span>状态</span>
    </div>

    <!-- 列表：高度随内容自适应，超出面板最大高度时在此区域内滚动 -->
    <div v-if="visibleRows.length" class="sp-panel__body">
      <div
        v-for="row in visibleRows"
        :key="row.idx"
        class="sp-row"
        :class="{ 'sp-row--active': activeIdx === row.idx }"
        @click="handleRowClick(row)"
      >
        <span class="sp-row__name">#{{ row.name }}</span>
        <svg class="sp-status" :class="`sp-status--${row.statusKey}`" viewBox="0 0 12 12">
          <title>{{ row.status }}</title>
          <path :d="STATUS_ICON_PATH" fill="currentColor" fill-rule="evenodd" />
        </svg>
      </div>
    </div>
    <div v-else class="sp-panel__empty">{{ emptyText }}</div>
  </div>
</template>

<script setup>
import { ref, computed, watch, useId } from 'vue'

const props = defineProps({
  visible:             { type: Boolean, default: false },
  indicator:           { type: String,  default: '' },
  /** 自定义标题，不传时按 indicator 生成“对比指标-xxx” */
  title:               { type: String,  default: '' },
  comparisonIndicator: { type: Object,  default: null },
  features:            { type: Array,   default: () => [] },
  emptyText:           { type: String,  default: '暂无采样数据' },
})

const emit = defineEmits(['row-click'])

const META = {
  road_width:             { name: '宽度' },
  road_thickness:         { name: '厚度' },
  longitudinal_elevation: { name: '纵断高程' },
  enclosure_length: { name: '围墙长度' },
}

const PASS_STATUSES = ['合格', '通过']

const STATUS_ICON_PATH = [
  'M6.0355 0C9.25474 0 11.8783 2.55039 11.9959 5.74089L12 6.0355',
  'C12 9.25474 9.44961 11.8783 6.25911 11.9959L5.9645 12',
  'C2.74526 12 0.121704 9.44961 0.00411398 6.25911L0 5.9645',
  'C0 2.74526 2.55039 0.121704 5.74089 0.00411398L6.0355 0Z',
  'M6.0355 1H5.9645C3.29483 1 1.11734 3.10724 1.00459 5.74915L1 6.0355',
  'C1 8.70517 3.10724 10.8827 5.74915 10.9954L6.0355 11',
  'C8.70517 11 10.8827 8.89276 10.9954 6.25085L11 5.9645',
  'C11 3.22268 8.77732 1 6.0355 1Z',
  'M6 8.5C7.38071 8.5 8.5 7.38071 8.5 6C8.5 4.61929 7.38071 3.5 6 3.5',
  'C4.61929 3.5 3.5 4.61929 3.5 6C3.5 7.38071 4.61929 8.5 6 8.5Z',
].join('')

const iconGradientId = `sp-icon-gradient-${useId()}`

const activeIdx = ref(null)
const statusFilter = ref(null)

const panelTitle = computed(() => {
  if (props.title) return props.title
  const name = META[props.indicator]?.name ?? props.indicator
  return name ? `对比指标-${name}` : '对比指标'
})

const rows = computed(() => props.features.map(toRow))

const statItems = computed(() => {
  const passCount = rows.value.filter((row) => row.statusKey === 'pass').length
  return [
    { key: 'pass', label: '合格', count: passCount },
    { key: 'fail', label: '不合格', count: rows.value.length - passCount },
  ]
})

const visibleRows = computed(() => {
  if (!statusFilter.value) return rows.value
  return rows.value.filter((row) => row.statusKey === statusFilter.value)
})

/**
 * 读取采样点字段，兼容 GeoJSON Feature（properties 内）与扁平对象两种结构。
 *
 * @param {Object} feature - 采样点数据
 * @param {string} field - 字段名
 * @returns {*} 字段值，不存在时为 undefined
 */
function readField(feature, field) {
  return feature?.properties?.[field] ?? feature?.[field]
}

/**
 * 将采样点数据转换为列表行模型。
 *
 * @param {Object} feature - 采样点数据
 * @param {number} idx - 在 features 中的原始下标
 * @returns {{idx: number, feature: Object, name: string, status: string, statusKey: string}}
 *   列表行模型，statusKey 为 'pass' 或 'fail'
 */
function toRow(feature, idx) {
  const status = readField(feature, 'surveypointStatus') ?? ''
  return {
    idx,
    feature,
    name: readField(feature, 'surveypointName') ?? '',
    status,
    statusKey: PASS_STATUSES.includes(status) ? 'pass' : 'fail',
  }
}

/**
 * 切换状态筛选，再次点击同一状态时取消筛选。
 *
 * @param {string} key - 状态标识，'pass' 或 'fail'
 * @returns {void}
 */
function toggleStatusFilter(key) {
  statusFilter.value = statusFilter.value === key ? null : key
}

/**
 * 处理行点击：选中该采样点，再次点击已选中行则取消选中。
 *
 * @param {{idx: number, feature: Object}} row - 被点击的列表行
 * @returns {void}
 */
function handleRowClick(row) {
  if (activeIdx.value === row.idx) {
    activeIdx.value = null
    emit('row-click', null)
    return
  }
  activeIdx.value = row.idx
  emit('row-click', row.feature)
}

/**
 * 重置选中行与状态筛选。
 *
 * @returns {void}
 */
function resetSelection() {
  activeIdx.value = null
  statusFilter.value = null
}

watch(() => props.indicator, resetSelection)
watch(() => props.visible, (v) => { if (!v) resetSelection() })
</script>

<style scoped>
.sp-panel {
  --sp-top: calc(
    var(--vis-header-height, 56px) + var(--vis-toolbar-offset, 12px) + 40px + 23px
  );
  position: absolute;
  top: var(--sp-top);
  left: 12px;
  z-index: 100;
  display: flex;
  flex-direction: column;
  width: 270px;
  max-height: calc(100vh - var(--sp-top) - 16px);
  padding-bottom: 8px;
  box-sizing: border-box;
  overflow: hidden;
  background: linear-gradient(
    174.54deg,
    rgba(204, 224, 248, 0.9) 0.23%,
    rgba(242, 249, 255, 0.9) 120.71%
  );
  border-radius: 6px;
  backdrop-filter: blur(2px);
  font-family: 'PingFang SC', 'PingFangSC', 'Microsoft YaHei', sans-serif;
}

/* ---------- 标题栏 ---------- */
.sp-panel__header {
  position: relative;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 9px;
  height: 50px;
  padding: 0 10px 0 14px;
  box-sizing: border-box;
  background: linear-gradient(
    180deg,
    rgba(65, 135, 227, 0.18) 0%,
    rgba(62, 137, 227, 0.15) 38.93%,
    rgba(62, 137, 227, 0) 83.59%
  );
}
.sp-panel__header::before {
  content: '';
  position: absolute;
  top: 17px;
  left: 9px;
  width: 94px;
  height: 14px;
  background: linear-gradient(
    90deg,
    rgba(67, 152, 255, 0.22) 0%,
    rgba(63, 148, 255, 0.09) 100%
  );
  pointer-events: none;
}
.sp-panel__header::after {
  content: '';
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 1px;
  background:
    radial-gradient(
      11.02% 2249.98% at 3.06% 100%,
      rgba(234, 225, 193, 0.33) 0%,
      rgba(251, 251, 255, 0) 100%
    ),
    rgba(95, 151, 219, 0.25);
}
.sp-panel__icon {
  position: relative;
  display: block;
  flex-shrink: 0;
  width: 20px;
  height: 22px;
}
.sp-panel__title {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-family: 'YouSheBiaoTiHei', 'Alimama', sans-serif;
  font-size: 18px;
  line-height: 21px;
  color: #094B88;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* ---------- 标题栏统计 ---------- */
.sp-panel__stats {
  position: relative;
  display: flex;
  flex-shrink: 0;
  gap: 4px;
}
.sp-stat {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 20px;
  padding: 0 5px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.45);
  font-size: 12px;
  line-height: 1;
  color: #415B73;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.sp-stat:hover { background: rgba(255, 255, 255, 0.75); }
.sp-stat--active {
  border-color: #5680FF;
  background: rgba(255, 255, 255, 0.9);
}
.sp-stat .sp-status {
  width: 10px;
  height: 10px;
}
.sp-stat__count { font-variant-numeric: tabular-nums; }

/* ---------- 表头 ---------- */
.sp-panel__thead {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  height: 30px;
  padding: 4px 16px;
  box-sizing: border-box;
  font-size: 12px;
  line-height: 22px;
  color: #644173;
}

/* ---------- 列表 ---------- */
.sp-panel__body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 1px;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.sp-panel__body::-webkit-scrollbar { width: 4px; }
.sp-panel__body::-webkit-scrollbar-track { background: transparent; }
.sp-panel__body::-webkit-scrollbar-thumb {
  background: rgba(86, 128, 255, 0.3);
  border-radius: 2px;
}
.sp-panel__body::-webkit-scrollbar-thumb:hover { background: rgba(86, 128, 255, 0.5); }

.sp-row {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  height: 38px;
  padding: 8px 16px;
  box-sizing: border-box;
  border-left: 3px solid transparent;
  background: rgba(255, 255, 255, 0.2);
  cursor: pointer;
  transition: background 0.15s;
}
.sp-row:hover { background: rgba(255, 255, 255, 0.4); }
.sp-row--active,
.sp-row--active:hover {
  border-left-color: #5680FF;
  background: rgba(255, 255, 255, 0.6);
}
.sp-row__name {
  font-size: 14px;
  line-height: 22px;
  color: #415B73;
}

.sp-panel__empty {
  padding: 32px 16px;
  font-size: 13px;
  text-align: center;
  color: #8A9BAD;
}

/* ---------- 状态图标 ---------- */
.sp-status {
  display: block;
  flex-shrink: 0;
  width: 12px;
  height: 12px;
}
.sp-status--pass { color: #00D91F; }
.sp-status--fail { color: #FF331B; }

@media (max-width: 768px), (max-height: 500px) {
  .sp-panel {
    top: auto;
    right: 0;
    bottom: 0;
    left: 0;
    width: 100%;
    max-height: 46vh;
    border-radius: 16px 16px 0 0;
  }
}
</style>
