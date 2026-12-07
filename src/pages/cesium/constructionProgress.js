/** 施工明细 dataType：1 道路、2 风机基础、3 吊装平台、4 升压站建筑物。 */
const PROGRESS_DOMAINS = [
  { key: 'road', label: '道路', dataType: 1, defaultUnit: 'km', prefixUnit: false },
  { key: 'turbine', label: '风机基础', dataType: 2, defaultUnit: '基', prefixUnit: true },
  { key: 'hoistPlatform', label: '吊装平台', dataType: 3, defaultUnit: '套', prefixUnit: true },
  { key: 'substation', label: '升压站', dataType: 4, defaultUnit: '个', prefixUnit: true },
]

const STATUS_PENDING = 0
const STATUS_DONE = 2

/**
 * 以数据概要的项目施工情况作为统计数据源，施工明细仅补充开工/完工时间。
 *
 * @param {Array<object>|object|null|undefined} data - 施工明细接口数据
 * @param {object|null|undefined} constructionOverview - summary 接口 constructionOverview
 * @returns {Array<object>} 四类工程的完整施工情况
 */
export function buildConstructionProgressRows(data, constructionOverview) {
  const items = readConstructionItems(data)
  return PROGRESS_DOMAINS.map((domain) =>
    buildDomainRow(domain, items, constructionOverview?.[domain.key]),
  )
}

/**
 * 取出施工明细数组。
 *
 * @param {Array<object>|object|null|undefined} data - 接口 data
 * @returns {Array<object>} 明细列表，无法识别时为空数组
 */
function readConstructionItems(data) {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.list)) return data.list
  if (Array.isArray(data?.records)) return data.records
  return []
}

/**
 * 汇总一种工程的时间，并原样复用项目施工情况中的统计指标。
 *
 * @param {object} domain - 工程定义
 * @param {Array<object>} items - 全部施工明细
 * @param {object|null|undefined} overview - summary 中该工程的统计数据
 * @returns {object} 表格行
 */
function buildDomainRow(domain, items, overview) {
  const group = items.filter((item) => Number(item?.dataType) === domain.dataType)
  const progress = overview?.progressPercent
  const total = formatMetric(overview?.totalValue, domain, overview?.unitDesc)
  const completed = formatMetric(overview?.completedValue, domain, overview?.unitDesc)
  const doing = formatMetric(overview?.inProgressCount, domain, overview?.unitDesc)
  const progressValue = progress == null || progress === '' ? '--' : `${progress}%`

  return {
    key: domain.key,
    label: domain.label,
    startDate: earliestStart(group) || '--',
    endDate: categoryFinish(group) || '--',
    progressText: `总量 ${total}  已完工 ${completed}  施工中 ${doing}  进度 ${progressValue}`,
    tone: resolveProgressTone(group, progress),
  }
}

/**
 * 按概要卡片的单位规则格式化指标。
 *
 * @param {number|string|null|undefined} value - 指标值
 * @param {object} domain - 工程定义
 * @param {string|null|undefined} unitDesc - 接口返回单位
 * @returns {string} 数值和单位
 */
function formatMetric(value, domain, unitDesc) {
  if (value == null || value === '') return '--'
  const unit = unitDesc || domain.defaultUnit
  return `${value}${domain.prefixUnit ? `/${unit}` : unit}`
}

/**
 * 读取完工状态。
 *
 * @param {object} item - 施工明细
 * @returns {number} 0 待启动，1 施工中，2 完工
 */
function readStatus(item) {
  const status = Number(item?.constructionStatus)
  return Number.isInteger(status) ? status : STATUS_PENDING
}

/**
 * 取一类工程最早的开始施工时间。
 *
 * @param {Array<object>} group - 同一数据类型的明细
 * @returns {string} YYYY-MM-DD，没有开工时间时为空串
 */
function earliestStart(group) {
  const dates = group.map((item) => toDateKey(item?.startConstructionTime)).filter(Boolean).sort()
  return dates[0] || ''
}

/**
 * 全部完工时取最晚的施工完成时间。
 *
 * @param {Array<object>} group - 同一数据类型的明细
 * @returns {string} YYYY-MM-DD，未全部完工或没有完成时间时为空串
 */
function categoryFinish(group) {
  if (!group.length || !group.every((item) => readStatus(item) === STATUS_DONE)) return ''
  const dates = group.map((item) => toDateKey(item?.finishConstructionTime)).filter(Boolean).sort()
  return dates[dates.length - 1] || ''
}

/**
 * 根据概要卡片的整体进度确定状态色，缺少概要进度时回退到施工明细状态。
 *
 * @param {Array<object>} group - 同一数据类型的明细
 * @param {number|string|null|undefined} progress - 概要进度
 * @returns {'pending'|'doing'|'done'} 进度颜色
 */
function resolveProgressTone(group, progress) {
  if (progress != null && progress !== '' && Number.isFinite(Number(progress))) {
    const value = Number(progress)
    if (value >= 100) return 'done'
    if (value > 0) return 'doing'
    return 'pending'
  }
  if (!group.length) return 'pending'
  const statuses = group.map(readStatus)
  if (statuses.every((status) => status === STATUS_DONE)) return 'done'
  if (statuses.every((status) => status === STATUS_PENDING)) return 'pending'
  return 'doing'
}

/**
 * 把接口时间归一成 YYYY-MM-DD。
 *
 * @param {Array<number>|string|null|undefined} value - 日期时间
 * @returns {string} 日期，无法识别时为空串
 */
function toDateKey(value) {
  if (Array.isArray(value) && value.length >= 3) return formatDateParts(value)
  if (typeof value !== 'string') return ''
  const matched = value.trim().match(/^(\d{4})[-/](\d{2})[-/](\d{2})/)
  return matched ? `${matched[1]}-${matched[2]}-${matched[3]}` : ''
}

/**
 * 把年月日数组格式化为 YYYY-MM-DD。
 *
 * @param {Array<number>} value - [年, 月, 日]
 * @returns {string} 日期，年份无效时为空串
 */
function formatDateParts(value) {
  const [year, month, day] = value
  if (!Number.isFinite(Number(year))) return ''
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
