<template>
  <div class="report-table">
    <el-table
      v-loading="loading"
      class="report-table-main"
      :data="dataList"
      row-key="projectId"
      height="100%"
    >
      <el-table-column label="项目名称" min-width="200" show-overflow-tooltip>
        <template #default="{ row }">{{ row.projectName || '-' }}</template>
      </el-table-column>

      <el-table-column label="位置" min-width="260" show-overflow-tooltip>
        <template #default="{ row }">{{ formatReportLocation(row) }}</template>
      </el-table-column>

      <el-table-column label="负责人" min-width="120" show-overflow-tooltip>
        <template #default="{ row }">{{ row.managerName || '-' }}</template>
      </el-table-column>

      <el-table-column label="完工日期" min-width="180">
        <template #default="{ row }">{{ formatFinishDate(row.endDate) }}</template>
      </el-table-column>

      <el-table-column label="价格" width="100">
        <template #default="{ row }">
          <span :class="['status-text', isPriceSet(row) ? 'status-success' : 'status-warning']">{{ isPriceSet(row) ? '已设置' : '未设置' }}</span>
        </template>
      </el-table-column>

      <el-table-column
        v-for="report in REPORT_COLUMNS"
        :key="report.type"
        :label="report.label"
        width="140"
      >
        <template #default="{ row }">
          <span v-if="isGenerating(row)" class="status-text status-warning">生成中</span>
          <span v-else-if="row[report.pathKey]" class="download-link" @click="handleDownload(report.type, row)">
            <el-icon class="download-icon"><CircleCheckFilled /></el-icon>
            下载报告
          </span>
          <span v-else class="status-text status-warning">未生成</span>
        </template>
      </el-table-column>

      <el-table-column label="操作" width="190" fixed="right">
        <template #default="{ row }">
          <div class="operation-actions">
            <el-button link type="primary" @click="emit('price-setting', row)">价格设置</el-button>
            <el-button link type="primary" :disabled="isGenerating(row)" @click="emit('generate', row)">
              {{ isGenerating(row) ? '生成中' : (hasGeneratedReport(row) ? '重新生成' : '一键生成') }}
            </el-button>
          </div>
        </template>
      </el-table-column>

      <template #empty>
        <div class="table-empty">暂无数据</div>
      </template>
    </el-table>

    <div class="pagination-wrapper">
      <el-pagination
        :current-page="pageInfo.pageNum"
        :page-size="pageInfo.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        :total="pageInfo.total"
        layout="prev, pager, next, sizes"
        @size-change="handleSizeChange"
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
 * 生成位置文案，区域字典缺失时依次回退到接口 location / address。
 *
 * @param {object} row - 报告行数据
 * @returns {string} 位置文案
 */
const formatReportLocation = (row) =>
  formatProjectLocation({ ...row, address: row.location || row.address }, regionNameMap.value)

/**
 * 将完工日期（[年, 月, 日] 数组或字符串）格式化为 YYYY/MM/DD。
 *
 * @param {Array<number>|string|null|undefined} value - 日期值
 * @returns {string} 格式化后的日期，无效时返回 '-'
 */
const formatFinishDate = (value) => {
  if (Array.isArray(value) && value.length >= 3) {
    const [y, m, d] = value
    return `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`
  }
  return typeof value === 'string' && value ? value.replaceAll('-', '/') : '-'
}

/**
 * 判断是否已生成过任一报告。
 *
 * @param {object} row - 报告行数据
 * @returns {boolean} 已生成结算或验收报告时为 true
 */
const hasGeneratedReport = (row) =>
  Boolean(row.projectBudgetReportPath || row.projectCheckReportPath)

/**
 * 点击下载报告。
 *
 * @param {string} type - 报告类型：settlement 结算 / acceptance 验收
 * @param {object} row - 报告行数据
 * @returns {void}
 */
const handleDownload = (type, row) => {
  emit('download', { type, row })
}

/**
 * 切换每页条数后回到第一页。
 *
 * @param {number} size - 每页条数
 * @returns {void}
 */
const handleSizeChange = (size) => {
  emit('page-change', { pageNum: 1, pageSize: size })
}

/**
 * 切换页码。
 *
 * @param {number} page - 目标页码
 * @returns {void}
 */
const handleCurrentChange = (page) => {
  emit('page-change', { pageNum: page, pageSize: props.pageInfo.pageSize })
}
</script>

<style scoped>
.report-table {
  flex: 1;
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
}

.report-table-main {
  flex: 1;
  min-height: 0;
  --el-table-border-color: #f2f3f4;
  --el-table-text-color: #081422;
  --el-table-header-text-color: #081422;
  --el-table-header-bg-color: #f2f3f4;
  --el-table-row-hover-bg-color: #f7f9fc;
  font-size: 14px;
}

.report-table-main :deep(.el-table__inner-wrapper::before) {
  display: none;
}

.report-table-main :deep(.el-table__header-wrapper) {
  border-radius: 4px 4px 0 0;
}

.report-table-main :deep(th.el-table__cell) {
  height: 50px;
  font-weight: 400;
}

.report-table-main :deep(td.el-table__cell) {
  height: 50px;
  padding: 0;
}

.report-table-main :deep(.el-table__cell:first-child .cell) {
  padding-left: 24px;
}

.status-text { font-size: 14px; }
.status-success { color: #16a34a; }
.status-warning, .pending-text { color: #e99a25; }

.download-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #4b5563;
  cursor: pointer;
}

.download-link:hover { color: #374151; }

.download-icon { font-size: 16px; color: #16a34a; }

.pending-text {
  color: #9ca1a7;
}

.operation-actions { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; }
.operation-actions :deep(.el-button) { margin-left: 0; font-size: 13px; }

.table-empty {
  padding: 40px 0;
  color: #9ca1a7;
  font-size: 14px;
}

.pagination-wrapper {
  display: flex;
  justify-content: flex-end;
  padding-top: 16px;
  flex-shrink: 0;
}

.pagination-wrapper :deep(.el-pager li) {
  min-width: 32px;
  height: 32px;
  border-radius: 6px;
  color: rgba(0, 0, 0, 0.88);
  font-weight: 400;
}

.pagination-wrapper :deep(.el-pager li.is-active) {
  border: 1px solid #1677ff;
  color: #1677ff;
  font-weight: 600;
}

.pagination-wrapper :deep(.el-pagination__sizes) {
  margin-left: 16px;
}
</style>
