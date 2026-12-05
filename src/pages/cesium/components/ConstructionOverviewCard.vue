<script setup>
import AnalysisStatPanel from './AnalysisStatPanel.vue'
import roadIcon from './icons/overview-road.svg'
import turbineIcon from './icons/overview-turbine.svg'
import hoistIcon from './icons/overview-hoist.svg'
import substationIcon from './icons/overview-substation.svg'

defineProps({
  constructionOverview: { type: Object, default: null },
})

const DOMAINS = [
  {
    key: 'road',
    name: '道路',
    icon: roadIcon,
    totalLabel: '总规划长度',
    unitFn: (item) => item?.unitDesc ?? 'km',
  },
  {
    key: 'turbine',
    name: '风机基础',
    icon: turbineIcon,
    totalLabel: '总数量',
    unitFn: (item) => '/' + (item?.unitDesc ?? '基'),
  },
  {
    key: 'hoistPlatform',
    name: '吊装平台',
    icon: hoistIcon,
    totalLabel: '总数量',
    unitFn: (item) => '/' + (item?.unitDesc ?? '套'),
  },
  {
    key: 'substation',
    name: '升压站',
    icon: substationIcon,
    totalLabel: '建筑/其他',
    unitFn: (item) => '/' + (item?.unitDesc ?? '个'),
  },
]

/**
 * 按小数位格式化数值。
 *
 * @param {number|null|undefined} value - 原始值
 * @param {number} digits - 小数位数
 * @returns {string} 展示文案
 */
function formatDecimal(value, digits = 2) {
  if (value == null) return '-'
  return Number(value).toFixed(digits)
}

/**
 * 格式化工程指标，直接按接口原始数值展示，不再对道路长度除以 1000。
 *
 * @param {{key: string}} domain - 工程定义
 * @param {number|null|undefined} value - 原始值
 * @returns {string} 展示文案
 */
function formatMetricValue(domain, value) {
  return formatDecimal(value)
}
</script>

<template>
  <AnalysisStatPanel title="项目施工情况">
    <div v-if="constructionOverview" class="domain-list">
      <div v-for="domain in DOMAINS" :key="domain.key" class="domain-row">
        <div class="domain-side">
          <img class="domain-icon" :src="domain.icon" alt="" />
          <div class="domain-name">{{ domain.name }}</div>
        </div>
        <div class="domain-metrics">
          <div class="stat-col">
            <div class="stat-val">
              {{ formatMetricValue(domain, constructionOverview[domain.key]?.totalValue) }}<span
                class="stat-unit"
              >{{ domain.unitFn(constructionOverview[domain.key]) }}</span>
            </div>
            <div class="stat-lbl">{{ domain.totalLabel }}</div>
          </div>
          <div class="stat-col stat-col--done">
            <div class="stat-val">
              {{ formatMetricValue(domain, constructionOverview[domain.key]?.completedValue) }}<span
                class="stat-unit"
              >{{ domain.unitFn(constructionOverview[domain.key]) }}</span>
            </div>
            <div class="stat-lbl">已完工</div>
          </div>
          <div class="stat-col stat-col--doing">
            <div class="stat-val">
              {{ constructionOverview[domain.key]?.inProgressCount ?? '-' }}<span
                class="stat-unit"
              >{{ domain.unitFn(constructionOverview[domain.key]) }}</span>
            </div>
            <div class="stat-lbl">施工中</div>
          </div>
          <div class="stat-col stat-col--progress">
            <div class="stat-val">
              {{ constructionOverview[domain.key]?.progressPercent ?? '-' }}<span
                class="stat-unit"
              >%</span>
            </div>
            <div class="stat-lbl">整体进度</div>
          </div>
        </div>
      </div>
    </div>
    <div v-else class="empty">暂无数据</div>
  </AnalysisStatPanel>
</template>

<style scoped>
.domain-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  min-height: 0;
}

.domain-row {
  display: flex;
  align-items: stretch;
  flex: 1;
  min-height: 0;
}

.domain-side {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  width: 98px;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.28);
  border-radius: 6px 0 0 6px;
}

.domain-icon {
  width: 28px;
  height: 28px;
  display: block;
  flex-shrink: 0;
}

.domain-name {
  color: #2E3844;
  font-size: 12px;
  font-weight: 400;
  line-height: 14px;
  text-align: center;
  white-space: nowrap;
}

.domain-metrics {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--asp-head-divider, rgba(0, 82, 217, 0.16));
  border-left: none;
  border-radius: 0 6px 6px 0;
}

.stat-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.stat-val {
  color: #081422;
  font-size: 14px;
  font-weight: 400;
  line-height: 16px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.stat-unit {
  font-size: 12px;
  font-weight: 400;
}

.stat-lbl {
  color: #3A4553;
  font-size: 12px;
  font-weight: 400;
  line-height: 14px;
  white-space: nowrap;
}

.stat-col--done .stat-val { color: #16BB87; }
.stat-col--doing .stat-val { color: #1A56C4; }
.stat-col--progress .stat-val { color: #FA9F07; }

.empty {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  color: #4A5563;
  font-size: 12px;
  line-height: 14px;
}
</style>
