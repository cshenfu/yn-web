/** 数据概要进度趋势中四类工程的字段映射。 */
const PROGRESS_DOMAINS = [
  { key: 'road', label: '道路', progressKey: 'roadProgress' },
  { key: 'turbine', label: '风机基础', progressKey: 'turbineProgress' },
  { key: 'hoistPlatform', label: '吊装平台', progressKey: 'hoistProgress' },
  { key: 'substation', label: '升压站', progressKey: 'substationProgress' },
]

/**
 * 从数据概要的月度进度数据生成施工进度汇总行。
 * 开始时间取该类型首次出现有效进度值的月份；完工时间取首次达到 100% 的月份。
 *
 * @param {object|null|undefined} progressTrend - 数据概要 progressTrend
 * @returns {Array<object>} 四类工程的施工进度行
 */
export function buildConstructionProgressRows(progressTrend) {
  const monthlyData = readMonthlyData(progressTrend)
  return PROGRESS_DOMAINS.map((domain) => buildDomainRow(domain, monthlyData))
}

/**
 * 读取并按月份排序进度数据。
 *
 * @param {object|null|undefined} trend - 进度趋势
 * @returns {Array<object>} 月度数据
 */
function readMonthlyData(trend) {
  if (!Array.isArray(trend?.monthlyData)) return []
  return trend.monthlyData
    .filter((item) => item && normalizeMonth(item.yearMonth))
    .slice()
    .sort((a, b) => normalizeMonth(a.yearMonth).localeCompare(normalizeMonth(b.yearMonth)))
}

/**
 * 生成一种工程的进度汇总行。
 *
 * @param {object} domain - 工程字段定义
 * @param {Array<object>} monthlyData - 月度数据
 * @returns {object} 表格行
 */
function buildDomainRow(domain, monthlyData) {
  const records = monthlyData
    .map((item) => ({
      month: normalizeMonth(item.yearMonth),
      progress: toProgressValue(item[domain.progressKey]),
    }))
    .filter((item) => item.month && item.progress !== null)

  const firstRecord = records[0]
  const completedRecord = records.find((item) => item.progress >= 100)

  return {
    key: domain.key,
    label: domain.label,
    startDate: firstRecord?.month || '-',
    endDate: completedRecord?.month || '-',
    progressText: firstRecord || records.length
      ? `${records[records.length - 1].progress}%`
      : '--',
  }
}

/**
 * 规范月份文本为 YYYY-MM。
 *
 * @param {string} value - 接口月份
 * @returns {string} YYYY-MM 或空串
 */
function normalizeMonth(value) {
  if (typeof value !== 'string') return ''
  const matched = value.trim().match(/^(\\d{4})[-/](\\d{1,2})/)
  return matched ? `${matched[1]}-${String(matched[2]).padStart(2, '0')}` : ''
}

/**
 * 解析进度值，缺失值不参与开始时间和完工时间判断。
 *
 * @param {number|string|null|undefined} value - 进度百分比
 * @returns {number|null} 有效进度
 */
function toProgressValue(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(String(value).replace(/%$/, '').trim())
  return Number.isFinite(number) ? number : null
}
