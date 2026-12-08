<template>
  <div class="report-generate-page">
    <div class="report-card">
      <ReportFilterBar
        :search-params="searchParams"
        :manager-options="managerOptions"
        :area-code-options="areaCodeOptions"
        @search="handleSearch"
      />

      <ReportTable
        v-if="!isMobile"
        :data-list="reportList"
        :area-code-options="areaCodeOptions"
        :page-info="pageInfo"
        :loading="loading"
        :generating-project-ids="generatingProjectIds"
        @page-change="handlePageChange"
        @price-setting="handlePriceLibrary"
        @download="handleDownload"
        @generate="handleGenerateReport"
      />
      <ReportMobileList
        v-else
        :data-list="reportList"
        :area-code-options="areaCodeOptions"
        :page-info="pageInfo"
        :loading="loading"
        :generating-project-ids="generatingProjectIds"
        @page-change="handlePageChange"
        @price-setting="handlePriceLibrary"
        @download="handleDownload"
        @generate="handleGenerateReport"
      />
    </div>

    <PriceLibraryDialog
      v-model="priceDialogVisible"
      :row="currentPriceRow"
      :project-id="currentPriceRow?.projectId || currentPriceRow?.id"
      :user-name="userName"
      @confirm="handlePriceConfirm"
    />
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import PriceLibraryDialog from '@/components/report/PriceLibraryDialog.vue'
import ReportFilterBar from './components/ReportFilterBar.vue'
import ReportTable from './components/ReportTable.vue'
import ReportMobileList from './components/ReportMobileList.vue'
import { subList } from '@/assets/js/ynArea'

import { getProjectQueryOptions } from '@/api/modules/project'
import * as api from '@/api/modules/report'
import { getTempUrl } from '@/api/modules/upload'
import { useMobileViewport } from '@/composables/useMobileViewport'

defineOptions({ name: 'reportGenerate' })

const { isMobile } = useMobileViewport()

const REPORT_LABEL_MAP = {
  settlement: '工程结算报告',
  acceptance: '工程验收报告',
}

const REPORT_PATH_KEY_MAP = {
  settlement: 'projectBudgetReportPath',
  acceptance: 'projectCheckReportPath',
}

const userName = sessionStorage.getItem('userName') || ''
const loading = ref(false)
const reportList = ref([])
const managerOptions = ref([])
const areaCodeOptions = ref([])
const priceDialogVisible = ref(false)
const currentPriceRow = ref(null)

// 当前正在下载的文件 key，防止重复点击
const downloadingKey = ref('')
const generatingProjectIds = ref([])

const searchParams = ref({
  managerId: '',
  areaCode: [],
  projectName: '',
})

const pageInfo = ref({
  pageNum: 1,
  pageSize: 10,
  total: 0,
})

/**
 * 组装报告分页查询参数，空值不传。
 *
 * @returns {object} 请求参数
 */
const buildReportQuery = () => {
  const params = searchParams.value
  const [province, city, district] = params.areaCode || []
  const query = {
    pageNo: pageInfo.value.pageNum,
    pageSize: pageInfo.value.pageSize,
    projectName: params.projectName?.trim(),
    managerId: params.managerId,
    province,
    city,
    district,
  }
  return Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== undefined && value !== '')
  )
}

/**
 * 拉取负责人下拉选项。
 *
 * @returns {Promise<void>}
 */
const getManagerOptions = async () => {
  try {
    const res = await getProjectQueryOptions({ needManagerList: true })
    if (res.code === 200) managerOptions.value = res.data?.managerList || []
  } catch (err) {
    console.error('获取负责人选项失败:', err)
  }
}

/**
 * 拉取省市区级联数据，同时用于位置列的名称翻译。
 *
 * @returns {Promise<void>}
 */
const getAreaData = async () => {
  areaCodeOptions.value = subList
}

/**
 * 按当前筛选和分页拉取报告列表。
 *
 * @returns {Promise<void>}
 */
const getReportList = async () => {
  loading.value = true
  try {
    const res = await api.getReportList(buildReportQuery())
    if (res.code === 200) {
      reportList.value = res.data?.list || []
      pageInfo.value.total = Number(res.data?.total || 0)
    } else {
      reportList.value = []
      pageInfo.value.total = 0
      ElMessage.error(res.msg || '获取报告列表失败')
    }
  } catch (err) {
    reportList.value = []
    pageInfo.value.total = 0
    console.error('获取报告列表失败:', err)
    ElMessage.error(err?.message || '获取报告列表失败')
  } finally {
    loading.value = false
  }
}

/**
 * 按当前条件查询第一页。
 *
 * @returns {void}
 */
const handleSearch = () => {
  pageInfo.value.pageNum = 1
  getReportList()
}

/**
 * 处理分页或每页条数变化。
 *
 * @param {{pageNum: number, pageSize: number}} payload - 分页参数
 * @returns {void}
 */
const handlePageChange = ({ pageNum, pageSize }) => {
  pageInfo.value.pageNum = pageNum
  pageInfo.value.pageSize = pageSize
  getReportList()
}

/**
 * 打开单价库设置弹窗。
 *
 * @param {object} row - 报告行数据
 * @returns {void}
 */
const handlePriceLibrary = (row) => {
  currentPriceRow.value = row
  priceDialogVisible.value = true
}

/**
 * 单价库设置完成后刷新列表。
 *
 * @param {{row: object}} payload - 弹窗回传的行数据
 * @returns {Promise<void>}
 */
const handlePriceConfirm = async ({ row }) => {
  row.priceSetFlag = true
  await getReportList()
}

/**
 * 下载结算或验收报告：用文件 path（即 objectKey）换取临时下载地址。
 *
 * @param {{type: string, row: object}} payload - 报告类型与行数据
 * @returns {Promise<void>}
 */
const handleDownload = async ({ type, row }) => {
  const pathKey = REPORT_PATH_KEY_MAP[type]
  const key = pathKey ? row?.[pathKey] : ''
  const label = REPORT_LABEL_MAP[type] || '报告'

  if (!key) {
    ElMessage.warning('报告文件不存在')
    return
  }

  if (downloadingKey.value) return
  downloadingKey.value = key

  try {
    const res = await getTempUrl(key)
    // 兼容 res.data / res.url / 直接返回字符串
    const url = res?.data || res?.url || res

    if (!url || typeof url !== 'string') {
      ElMessage.error('获取下载链接失败')
      return
    }

    const ext = key.split('.').pop() || 'docx'
    const fileName = `${row.projectName || row.projectCode || 'report'}_${label}.${ext}`

    // 异步回调里 window.open 容易被浏览器拦截，用 a 标签
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.target = '_blank'
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    ElMessage.success(`开始下载${label}`)
  } catch (err) {
    console.error('下载报告失败:', err)
    ElMessage.error('下载报告失败，请重试')
  } finally {
    downloadingKey.value = ''
  }
}

/**
 * 一键生成或重新生成报告。
 *
 * @param {object} row - 报告行数据
 * @returns {void}
 */
const handleGenerateReport = async (row) => {
  const projectId = row?.projectId ?? row?.id
  if (projectId === undefined || projectId === null || projectId === '') {
    ElMessage.warning('未获取到项目ID，无法生成报告')
    return
  }
  const projectKey = String(projectId)
  if (generatingProjectIds.value.includes(projectKey)) return
  const hasGenerated = Boolean(row.projectBudgetReportPath || row.projectCheckReportPath)
  generatingProjectIds.value = [...generatingProjectIds.value, projectKey]
  try {
    const response = hasGenerated
      ? await api.regenerateReportByProjectId({ projectId: Number(projectId) })
      : await api.createReport({ projectId: Number(projectId) })
    const payload = response?.data && typeof response.data === 'object' ? response.data : response
    const successfulCode = payload?.code === undefined || Number(payload.code) === 0 || Number(payload.code) === 200
    const successfulData = payload?.data === undefined || payload?.data === true || payload?.success === true
    if (!successfulCode || !successfulData) throw new Error(payload?.msg || payload?.message || '报告生成请求失败')
    ElMessage.success(hasGenerated ? '已提交报告重新生成任务' : '已提交报告生成任务')
    await getReportList()
  } catch (error) {
    console.error('生成报告失败:', error)
    ElMessage.error(error?.response?.data?.msg || error?.message || '报告生成失败，请重试')
  } finally {
    generatingProjectIds.value = generatingProjectIds.value.filter(id => id !== projectKey)
  }
}

onMounted(() => {
  getManagerOptions()
  getAreaData()
  getReportList()
})
</script>

<style scoped>
.report-generate-page {
  --el-color-primary: #0052d9;
  --el-color-primary-light-3: #4d86e4;
  --el-color-primary-dark-2: #0042ae;
  --el-border-color: #dadcde;
  --el-border-radius-base: 4px;
  --el-text-color-placeholder: #9ca1a7;
  box-sizing: border-box;
  height: calc(100vh - var(--app-header-height, 72px));
  padding: 20px;
  background: #f6f6f6;
}

.report-card {
  box-sizing: border-box;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px;
  background: #ffffff;
  border: 1px solid #dadcde;
  border-radius: 4px;
}

@media (max-width: 768px) {
  .report-generate-page,
  .report-card {
    padding: 12px;
  }
}
</style>