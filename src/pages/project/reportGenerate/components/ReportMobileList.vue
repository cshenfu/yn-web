<template>
  <div class="report-mobile-list">
    <div v-loading="loading" class="card-list">
      <article v-for="row in dataList" :key="row.projectId" class="report-card">
        <div class="name">{{ row.projectName || '-' }}</div>
        <p class="meta">{{ formatReportLocation(row) }}</p>
        <p class="meta">{{ row.managerName || '-' }} · 完工 {{ formatFinishDate(row.endDate) }}</p>
        <div v-for="report in REPORT_COLUMNS" :key="report.type" class="report-line">
          <span>{{ report.label }}</span>
          <span v-if="isGenerating(row)" class="status-warning">生成中</span>
          <button v-else-if="row[report.pathKey]" type="button" class="link download-link" @click="emit('download', { type: report.type, row })">
            <el-icon class="download-icon"><CircleCheckFilled /></el-icon>下载报告
          </button>
          <span v-else class="status-warning">未生成</span>
        </div>
        <div class="price-status">
          <span>价格</span><span :class="isPriceSet(row) ? 'status-success' : 'status-warning'">{{ isPriceSet(row) ? '已设置' : '未设置' }}</span>
        </div>
        <div class="actions">
          <button type="button" @click="emit('price-setting', row)">价格设置</button>
          <button type="button" class="generate" :disabled="isGenerating(row)" @click="emit('generate', row)">
            {{ isGenerating(row) ? '生成中' : (hasGeneratedReport(row) ? '重新生成' : '一键生成') }}
          </button>
        </div>
      </article>
      <div v-if="!loading && !dataList.length" class="empty">暂无数据</div>
    </div>

    <div class="pager">
      <el-pagination
        :current-page="pageInfo.pageNum"
        :page-size="pageInfo.pageSize"
        :total="pageInfo.total"
        layout="prev, pager, next"
        @current-change="handleCurrentChange"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { CircleCheckFilled } from '@element-plus/icons-vue'
import {
  buildRegionNameMap,
  formatProjectLocation,
} from '../../projectManage/projectFormat'

const REPORT_COLUMNS = [
  { type: 'settlement', label: '工程结算报告', pathKey: 'projectBudgetReportPath' },
  { type: 'acceptance', label: '工程验收报告', pathKey: 'projectCheckReportPath' },
]

const props = defineProps({
  dataList: { type: Array, default: () => [] },
  areaCodeOptions: { type: Array, default: () => [] },
  pageInfo: {
    type: Object,
    default: () => ({ pageNum: 1, pageSize: 10, total: 0 }),
  },
  loading: { type: Boolean, default: false },
  generatingProjectIds: { type: Array, default: () => [] },
})

const emit = defineEmits(['page-change', 'price-setting', 'download', 'generate'])
const regionNameMap = computed(() => buildRegionNameMap(props.areaCodeOptions))
const isPriceSet = (row) => [true, 1, '1', 'true', '已设置'].includes(row.priceSetFlag)
const isGenerating = (row) => props.generatingProjectIds.includes(String(row.projectId ?? row.id))

/**
 * 生成位置文案，区域字典缺失时回退到接口 location / address。
 *
 * @param {object} row - 报告行数据
 * @returns {string} 位置文案
 */
function formatReportLocation(row) {
  const address = row.location || row.address
  return formatProjectLocation({ ...row, address }, regionNameMap.value)
}

/**
 * 将完工日期格式化为 YYYY/MM/DD。
 *
 * @param {Array<number>|string|null|undefined} value - 日期值
 * @returns {string} 格式化后的日期，无效时返回 '-'
 */
function formatFinishDate(value) {
  if (Array.isArray(value) && value.length >= 3) {
    const [year, month, day] = value
    const monthText = String(month).padStart(2, '0')
    const dayText = String(day).padStart(2, '0')
    return `${year}/${monthText}/${dayText}`
  }
  if (typeof value === 'string' && value) return value.replaceAll('-', '/')
  return '-'
}

/**
 * 判断是否已生成过任一报告。
 *
 * @param {object} row - 报告行数据
 * @returns {boolean} 已生成结算或验收报告时为 true
 */
function hasGeneratedReport(row) {
  return Boolean(row.projectBudgetReportPath || row.projectCheckReportPath)
}

/**
 * 切换页码，每页条数保持不变。
 *
 * @param {number} page - 目标页码
 * @returns {void}
 */
function handleCurrentChange(page) {
  emit('page-change', { pageNum: page, pageSize: props.pageInfo.pageSize })
}
</script>

<style scoped>
.report-mobile-list {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.card-list {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.report-card {
  padding: 14px;
  border: 1px solid #e6eaf0;
  border-radius: 8px;
}

.name {
  color: #020817;
  font-size: 16px;
  font-weight: 600;
}

.meta {
  margin: 6px 0 0;
  color: #6b727a;
  font-size: 13px;
  line-height: 20px;
}

.report-line,
.actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
  font-size: 14px;
}

.actions { margin-top: 12px; }
.actions button:disabled { opacity: 0.55; cursor: not-allowed; }

.link,
.actions button {
  padding: 0;
  border: 0;
  background: none;
  color: #0052d9;
  font-size: 14px;
}

.status-warning { color: #e99a25; }
.status-success { color: #16a34a; }
.price-status { display: flex; justify-content: space-between; margin-top: 10px; font-size: 14px; }
.download-link { display: inline-flex; align-items: center; gap: 4px; color: #4b5563; }
.download-icon { color: #16a34a; }

.empty {
  padding: 32px 0;
  color: #9ca1a7;
  text-align: center;
}

.pager {
  display: flex;
  justify-content: center;
  margin-top: 12px;
}
</style>
