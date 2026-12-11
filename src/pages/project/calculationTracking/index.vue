<template>
  <div class="calculation-tracking-page">
    <!-- 计算任务列表 -->
    <div ref="taskSectionRef" class="section-card task-section">
      <div class="section-header">
        <div class="title-wrap">
          <span class="title">计算任务</span>
          <span class="desc">仅对 00:00 开始计算前已修改数据</span>
        </div>
        <div class="recalculate-actions">
          <span v-if="recalculateCheckLoading" class="desc">正在检查四类计算任务...</span>
          <span v-else-if="recalculateCheckFailed" class="desc">任务状态检查失败，请刷新页面后重试</span>
          <span v-else-if="hasRunningTasks" class="desc">存在未完成的计算任务，暂不可重新计算</span>
          <el-button
            type="danger"
            plain
            :disabled="recalculateCheckLoading || recalculateCheckFailed || hasRunningTasks || recalculating"
            :loading="recalculating"
            @click="handleRecalculateAll"
          >
            重新计算当前类型数据
          </el-button>
        </div>
      </div>

      <!-- 标签页 -->
      <el-tabs v-model="activeTab" class="custom-tabs" @tab-change="handleTabChange">
        <el-tab-pane label="道路工程" name="1"></el-tab-pane>
        <el-tab-pane label="风机基础" name="2"></el-tab-pane>
        <el-tab-pane label="吊装平台" name="3"></el-tab-pane>
        <el-tab-pane label="升压站" name="4"></el-tab-pane>
      </el-tabs>

      <!-- 筛选区 -->
      <div class="filter-bar">
        <el-select
          v-model="searchParams.status"
          placeholder="全部状态"
          clearable
          class="filter-item status-select"
        >
          <el-option label="全部状态" value="" />
          <el-option label="待计算" value="PENDING" />
          <el-option label="已分发" value="DISPATCHED" />
          <el-option label="计算中" value="PROCESSING" />
          <el-option label="交换中" value="EXCHANGE" />
          <el-option label="已完成" value="COMPLETED" />
          <el-option label="计算失败" value="FAILED" />
          <el-option label="已取消" value="CANCELLED" />
        </el-select>

        <el-input
          v-model="searchParams.keyword"
          placeholder="搜索当前页"
          clearable
          class="filter-item keyword-input"
          :suffix-icon="Search"
        />

        <el-date-picker
          v-model="searchParams.createTimeRange"
          type="daterange"
          range-separator="-"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
          value-format="YYYY-MM-DD"
          class="filter-item date-picker"
        />

        <el-button type="primary" class="search-btn" @click="handleSearch">搜索</el-button>
        <el-button link type="primary" class="reset-btn" @click="handleReset">重置</el-button>
      </div>

      <div class="table-wrap">
      <el-table
        v-loading="loading"
        :data="tableData"
        class="custom-table"
        row-key="id"
        :max-height="tableMaxHeight"
      >
        <el-table-column prop="id" label="计算ID" min-width="140" show-overflow-tooltip />
        
        <!-- 参与计算数据：数组转字符串 -->
        <el-table-column label="参与计算数据" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">
            {{ formatParticipatingFiles(row) }}
          </template>
        </el-table-column>

        <el-table-column prop="status" label="状态" width="120">
          <template #default="{ row }">
            <span :class="getStatusClass(row.status)">
              {{ row.statusDesc || getStatusText(row.status) }}
            </span>
          </template>
        </el-table-column>

        <el-table-column prop="failReason" label="原因" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.status === 'FAILED' && row.failReason" class="error-text">
              {{ row.failReason }}
            </span>
            <span v-else>-</span>
          </template>
        </el-table-column>

        <el-table-column prop="calculateStartTime" label="计算开始时间" min-width="160">
          <template #default="{ row }">{{ row.calculateStartTime || '-' }}</template>
        </el-table-column>
        <el-table-column prop="calculateFinishTime" label="计算完成时间" min-width="160">
          <template #default="{ row }">{{ row.status === 'COMPLETED' ? (row.calculateFinishTime || '-') : '-' }}</template>
        </el-table-column>

        <el-table-column prop="costHours" label="耗时(h)" width="100">
          <template #default="{ row }">
            {{ row.costHours != null ? Number(row.costHours).toFixed(1) : '-' }}
          </template>
        </el-table-column>

        <el-table-column label="操作" width="140" fixed="right">
          <template #default="{ row }">
            <!-- 进行中的任务可以取消 -->
            <el-button
              v-if="['PENDING', 'DISPATCHED', 'PROCESSING', 'EXCHANGE'].includes(row.status)"
              link
              class="action-btn warning-btn"
              :loading="cancellingTaskIds.includes(String(row.id))"
              :disabled="cancellingTaskIds.includes(String(row.id))"
              @click="handleCancel(row)"
            >
              取消计算
            </el-button>
            <!-- 失败或取消的任务可以重新计算 -->
            <el-button
              v-if="['FAILED', 'CANCELLED'].includes(row.status)"
              link
              class="action-btn warning-btn"
              :loading="restartingTaskIds.includes(String(row.id))"
              :disabled="restartingTaskIds.includes(String(row.id))"
              @click="handleRetry(row)"
            >
              重新计算
            </el-button>
            <!-- 已完成的任务可以重新计算 -->
            <el-button
              v-if="row.status === 'COMPLETED'"
              link
              class="action-btn warning-btn"
              :loading="restartingTaskIds.includes(String(row.id))"
              :disabled="restartingTaskIds.includes(String(row.id))"
              @click="handleRetry(row)"
            >
              重新计算
            </el-button>
          </template>
        </el-table-column>

        <template #empty>
          <div class="table-empty">{{ tableEmptyText }}</div>
        </template>
      </el-table>
      </div>

      <!-- 分页 -->
      <div class="pagination-wrapper">
        <el-pagination
          v-model:current-page="pageInfo.pageNo"
          v-model:page-size="pageInfo.pageSize"
          :page-sizes="[10, 20, 50, 100]"
          :total="pageInfo.total"
          layout="total, sizes, prev, pager, next, jumper"
          @size-change="handleSizeChange"
          @current-change="handleCurrentChange"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import * as api from '@/api/modules/project'
import { filterCurrentPage } from './pageKeyword.js'

defineOptions({ name: 'calculationTracking' })

const route = useRoute()
// 从路由 query 中获取 projectId
const projectId = route.query.projectId 

const loading = ref(false)
const activeTab = ref('1')
const pageRows = ref([])
const tableData = ref([])
const taskSectionRef = ref(null)
const tableMaxHeight = ref(2000)
let tableResizeObserver

// 当前任务类型重新计算前的任务状态检查
const RUNNING_STATUSES = ['PENDING', 'DISPATCHED', 'PROCESSING', 'EXCHANGE']
const recalculateCheckLoading = ref(true)
const recalculateCheckFailed = ref(false)
const hasRunningTasks = ref(false)
const recalculating = ref(false)
const cancellingTaskIds = ref([])
const restartingTaskIds = ref([])

// 单任务重新计算接口使用的任务类型标识
const RESTART_TASK_TYPES = {
  '1': 'road',
  '2': 'windTurbine',
  '3': 'platform',
  '4': 'substation',
}

const searchParams = reactive({
  status: '',
  keyword: '',
  createTimeRange: [],
})

const pageInfo = reactive({
  pageNo: 1,
  pageSize: 10,
  total: 0,
})

// 状态映射（当后端没有返回 statusDesc 时兜底）
const statusMap = {
  PENDING: { text: '待计算', class: 'status-pending' },
  DISPATCHED: { text: '已分发', class: 'status-pending' },
  PROCESSING: { text: '计算中', class: 'status-calculating' },
  EXCHANGE: { text: '交换中', class: 'status-calculating' },
  COMPLETED: { text: '已完成', class: 'status-completed' },
  FAILED: { text: '计算失败', class: 'status-failed' },
  CANCELLED: { text: '已取消', class: 'status-cancelled' },
}

const getStatusText = (status) => statusMap[status]?.text || status || '-'
const getStatusClass = (status) => statusMap[status]?.class || ''

/**
 * 表格空状态文案。当前页有数据但关键字未命中时提示无匹配。
 *
 * @returns {string} 空状态文案
 */
const tableEmptyText = computed(() => {
  if (searchParams.keyword.trim() && pageRows.value.length > 0) return '当前页无匹配结果'
  return '暂无计算任务'
})

// 优先使用 fileNames；没有有效文件名时，再从 fileList[].fileName 兜底
const formatParticipatingFiles = (row) => {
  const fileNames = row?.fileNames
  const names = Array.isArray(fileNames)
    ? fileNames.filter((name) => name != null && String(name).trim() !== '')
    : fileNames != null && String(fileNames).trim() !== ''
      ? [String(fileNames).trim()]
      : []

  if (names.length) return names.join(', ')

  const fileList = Array.isArray(row?.fileList) ? row.fileList : []
  const fallbackNames = fileList
    .map((file) => file?.fileName)
    .filter((name) => name != null && String(name).trim() !== '')

  return fallbackNames.length ? fallbackNames.join(', ') : '-'
}

/**
 * 收集当前行在表格中的展示文本。
 *
 * @param {object} row - 任务行
 * @returns {Array<string | number>} 各列展示文本
 */
const getRowSearchTexts = (row) => {
  const reason = row.status === 'FAILED' && row.failReason ? row.failReason : '-'
  const cost = row.costHours != null ? Number(row.costHours).toFixed(1) : '-'
  return [
    row.id,
    formatParticipatingFiles(row),
    row.statusDesc || getStatusText(row.status),
    reason,
    row.calculateStartTime || '-',
    row.status === 'COMPLETED' ? (row.calculateFinishTime || '-') : '-',
    cost,
  ]
}

/**
 * 按搜索框过滤当前页。关键字为空白时展示整页。
 *
 * @returns {void}
 */
const applyPageKeywordFilter = () => {
  tableData.value = filterCurrentPage(pageRows.value, searchParams.keyword, getRowSearchTexts)
}

watch(() => searchParams.keyword, applyPageKeywordFilter)

// 获取列表数据
const getList = async () => {
  if (!projectId) {
    ElMessage.warning('缺少项目ID，无法查询数据')
    return
  }

  loading.value = true
  try {
    const [startDay, endDay] = searchParams.createTimeRange || []
    const reqData = {
        pageNo: pageInfo.pageNo,
        pageSize: pageInfo.pageSize,
        projectId: Number(projectId),
        taskType: Number(activeTab.value),
        status: searchParams.status || undefined, // 空值不传
        createTimeStart: startDay ? `${startDay} 00:00:00` : undefined,
        createTimeEnd: endDay ? `${endDay} 23:59:59` : undefined,
    }

    const res = await api.getTaskData(reqData)
    
    if (res.code === 200) {
      pageRows.value = res.data?.list || []
      pageInfo.total = res.data?.total || 0
      applyPageKeywordFilter()
    } else {
      ElMessage.error(res.msg || '获取任务列表失败')
    }
  } catch (error) {
    console.error('获取计算任务失败:', error)
    ElMessage.error('网络请求失败')
  } finally {
    loading.value = false
  }
}

const handleSearch = () => {
  pageInfo.pageNo = 1
  getList()
}

const handleReset = () => {
  searchParams.status = ''
  searchParams.keyword = ''
  searchParams.createTimeRange = []
  handleSearch()
}

const handleTabChange = () => {
  handleSearch()
  checkRecalculateAvailability()
}

const handleSizeChange = (size) => {
  pageInfo.pageSize = size
  pageInfo.pageNo = 1
  getList()
}

const handleCurrentChange = (page) => {
  pageInfo.pageNo = page
  getList()
}

// 仅检查当前 Tab 对应类型的所有进行中状态，避免分页导致遗漏
const checkRecalculateAvailability = async () => {
  if (!projectId) {
    recalculateCheckFailed.value = true
    recalculateCheckLoading.value = false
    return false
  }

  recalculateCheckLoading.value = true
  recalculateCheckFailed.value = false
  try {
    const taskType = Number(activeTab.value)
    const requests = RUNNING_STATUSES.map((status) => api.getTaskData({
      pageNo: 1,
      pageSize: 1,
      projectId: Number(projectId),
      taskType,
      status,
    }))

    const results = await Promise.all(requests)
    results.forEach((res) => {
      if (res?.code !== 200) {
        throw new Error(res?.msg || '查询计算任务状态失败')
      }
    })

    hasRunningTasks.value = results.some((res) => {
      const data = res?.data || {}
      return (Array.isArray(data.list) && data.list.length > 0) || Number(data.total || 0) > 0
    })
    return !hasRunningTasks.value
  } catch (error) {
    console.error('检查当前类型重新计算条件失败:', error)
    recalculateCheckFailed.value = true
    ElMessage.error(error?.message || '检查计算任务状态失败，请刷新页面重试')
    return false
  } finally {
    recalculateCheckLoading.value = false
  }
}

const handleRecalculateAll = async () => {
  if (recalculating.value) return
  // 从检查到接口返回期间锁定按钮，避免重复弹窗或重复提交
  recalculating.value = true

  try {
    // 点击时再次实时检查，避免页面停留期间任务状态发生变化
    const canRecalculate = await checkRecalculateAvailability()
    if (!canRecalculate) {
      if (hasRunningTasks.value) {
        ElMessage.warning('当前类型存在未完成的计算任务，请等待任务结束后再重新计算')
      }
      return
    }

    await ElMessageBox.confirm(
      '点击重新计算后会清除当前类型的数据并重新计算，是否继续？',
      '提示',
      {
        type: 'warning',
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        distinguishCancelAndClose: true,
      },
    )

    const res = await api.recalculateProject({ projectId: Number(projectId), type: Number(activeTab.value) })
    if (res?.code !== 200) {
      throw new Error(res?.msg || '发起重新计算失败')
    }

    ElMessage.success(res?.msg || '已成功发起重新计算')
    await Promise.all([getList(), checkRecalculateAvailability()])
  } catch (error) {
    if (error === 'cancel' || error === 'close') return
    console.error('发起当前类型重新计算失败:', error)
    ElMessage.error(error?.message || '发起重新计算失败')
  } finally {
    recalculating.value = false
  }
}

const handleCancel = async (row) => {
  const taskId = String(row?.id ?? '')
  if (!taskId || cancellingTaskIds.value.includes(taskId)) return

  cancellingTaskIds.value.push(taskId)
  try {
    await ElMessageBox.confirm('确定要取消该计算任务吗？', '提示', {
      type: 'warning',
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      distinguishCancelAndClose: true,
    })

    const res = await api.cancelTask({
      projectId: Number(projectId),
      taskId: Number(row.id),
      taskType: Number(activeTab.value),
    })

    if (res?.code !== 200) {
      throw new Error(res?.msg || '取消计算失败')
    }

    ElMessage.success(res?.msg || '已成功取消计算')
    await Promise.all([getList(), checkRecalculateAvailability()])
  } catch (error) {
    if (error === 'cancel' || error === 'close') return
    console.error('取消计算任务失败:', error)
    ElMessage.error(error?.message || '取消计算失败')
  } finally {
    cancellingTaskIds.value = cancellingTaskIds.value.filter((id) => id !== taskId)
  }
}

const handleRetry = async (row) => {
  const taskId = String(row?.id ?? '')
  if (!taskId || restartingTaskIds.value.includes(taskId)) return

  restartingTaskIds.value.push(taskId)
  try {
    await ElMessageBox.confirm('确定要重新计算该任务吗？', '提示', {
      type: 'warning',
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      distinguishCancelAndClose: true,
    })

    const taskType = RESTART_TASK_TYPES[activeTab.value]
    if (!taskType) {
      throw new Error('无法识别当前任务类型')
    }

    const res = await api.restartTask({
      id: Number(row.id),
      type: taskType,
    })

    if (res?.code !== 200) {
      throw new Error(res?.msg || '重新计算失败')
    }

    ElMessage.success(res?.msg || '已成功发起重新计算')
    await Promise.all([getList(), checkRecalculateAvailability()])
  } catch (error) {
    if (error === 'cancel' || error === 'close') return
    console.error('重新计算任务失败:', error)
    ElMessage.error(error?.message || '重新计算失败')
  } finally {
    restartingTaskIds.value = restartingTaskIds.value.filter((id) => id !== taskId)
  }
}

/**
 * 按分页以上的剩余高度限制表格，避免把空白撑成一行。
 *
 * @returns {void}
 */
const updateTableMaxHeight = () => {
  const section = taskSectionRef.value
  const wrap = section?.querySelector('.table-wrap')
  const pager = section?.querySelector('.pagination-wrapper')
  if (!section || !wrap || !pager) return
  const padBottom = parseFloat(getComputedStyle(section).paddingBottom) || 0
  const pagerGap = 8
  const available = section.clientHeight - wrap.offsetTop - pager.offsetHeight - pagerGap - padBottom
  tableMaxHeight.value = Math.max(Math.floor(available), 160)
}

onMounted(() => {
  getList()
  checkRecalculateAvailability()
  updateTableMaxHeight()
  if (typeof ResizeObserver !== 'undefined' && taskSectionRef.value) {
    tableResizeObserver = new ResizeObserver(() => updateTableMaxHeight())
    tableResizeObserver.observe(taskSectionRef.value)
  }
})

onBeforeUnmount(() => {
  tableResizeObserver?.disconnect()
})
</script>

<style scoped>
/* 保持原有样式，增加已取消的颜色 */
.calculation-tracking-page {
  box-sizing: border-box;
  height: calc(100vh - var(--app-header-height, 72px));
  padding: 12px 20px;
  background: #f6f6f6;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.section-card {
  background: #ffffff;
  border-radius: 4px;
  padding: 12px 20px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}

.task-section {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.section-header {
  display: flex;
  flex-shrink: 0;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.title-wrap {
  display: flex;
  align-items: center;
  gap: 12px;
}

.title {
  font-size: 16px;
  font-weight: 600;
  color: #081422;
  position: relative;
  padding-left: 10px;
}

.title::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 16px;
  background: #0052d9;
  border-radius: 2px;
}

.desc {
  font-size: 12px;
  color: #9ca1a7;
}

.recalculate-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.custom-tabs {
  flex-shrink: 0;
}

.custom-tabs :deep(.el-tabs__header) {
  margin-bottom: 8px;
}

.custom-tabs :deep(.el-tabs__nav-wrap::after) {
  height: 1px;
  background-color: #f2f3f4;
}

.custom-tabs :deep(.el-tabs__item) {
  font-size: 14px;
  color: #081422;
  padding: 0 20px;
}

.custom-tabs :deep(.el-tabs__item.is-active) {
  color: #0052d9;
  font-weight: 600;
}

.custom-tabs :deep(.el-tabs__active-bar) {
  background-color: #0052d9;
  height: 3px;
  border-radius: 2px;
}

.filter-bar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.table-wrap {
  flex: 0 1 auto;
  min-height: 0;
  overflow: hidden;
}

.status-select {
  width: 120px;
}

.keyword-input {
  width: 200px;
}

/* 646px 是日期范围弹窗宽度；border-box 把左右 10px 内边距算进去，外沿才能对齐 */
.filter-bar :deep(.date-picker.el-date-editor) {
  box-sizing: border-box;
  flex: none;
  width: 646px;
}

.search-btn {
  background: #0052d9;
  border-color: #0052d9;
}

.reset-btn {
  color: #0052d9;
}

.custom-table {
  --el-table-border-color: #f2f3f4;
  --el-table-header-text-color: #081422;
  --el-table-text-color: #081422;
}

.custom-table :deep(th.el-table__cell) {
  font-weight: 500;
  background: #f9f9f9;
  height: 48px;
}

.custom-table :deep(td.el-table__cell) {
  height: 56px;
}

/* 状态颜色 */
.status-pending {
  color: #9ca1a7;
}

.status-calculating {
  color: #0052d9;
}

.status-completed {
  color: #16bb87;
}

.status-failed {
  color: #eb4444;
}

.status-cancelled {
  color: #9ca1a7;
}

.error-text {
  color: #eb4444;
}

.action-btn {
  font-size: 14px;
}

.warning-btn {
  color: #e37318;
}

.warning-btn:hover {
  color: #f59a4a;
}

.table-empty {
  padding: 40px 0;
  color: #9ca1a7;
}

.pagination-wrapper {
  display: flex;
  flex-shrink: 0;
  justify-content: flex-end;
  margin-top: 8px;
}
</style>