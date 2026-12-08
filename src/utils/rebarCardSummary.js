/**
 * 钢筋质量白卡行：直径下沉到指标列，扫描 / 设计只放根数。
 */

import { filterQualificationRows } from './potreeIndicatorCardConfig.js'

const PASS_STATUS = new Set(['合格', '通过', '符合'])
const FAIL_STATUS = new Set(['不合格', '不通过', '不符合'])
const UPPER_REBAR_GROUPS = ['rebar.top.radial', 'rebar.top.circular']
const LOWER_REBAR_GROUPS = ['rebar.bottom.radial', 'rebar.bottom.circular']
const REBAR_BAR_TITLE = {
  circular: '环向钢筋',
  radial: '纵向钢筋',
}

/**
 * 钢筋分组键。优先用 indicatorKey，否则用 layer 与 rebarType 拼出来。
 *
 * @param {object|null|undefined} source - subIndicator、scope 或几何 properties
 * @returns {string} 如 rebar.top.radial；无法识别时为空串
 */
export function rebarGroupKey(source) {
  if (typeof source?.indicatorKey === 'string' && source.indicatorKey) {
    return source.indicatorKey
  }
  const layer = source?.scope?.layer ?? source?.layer
  const rebarType = source?.scope?.rebarType ?? source?.rebarType
  if (!layer || !rebarType) return ''
  return `rebar.${layer}.${rebarType}`
}

/**
 * 这根钢筋或这个分组是否应该画出来。没有分组键的线保持显示。
 *
 * @param {object|null|undefined} source - 几何 properties 或 subIndicator
 * @param {Iterable<string>|null|undefined} hiddenKeys - 隐藏的分组键
 * @returns {boolean} 显示时为 true
 */
export function isRebarGroupShown(source, hiddenKeys) {
  const key = rebarGroupKey(source)
  if (!key) return true
  return !new Set(hiddenKeys ?? []).has(key)
}

/**
 * 按点云勾选得到应隐藏的钢筋组。施工前对下层，施工后对上层。
 *
 * @param {{before?: boolean, after?: boolean, split?: boolean}|null|undefined} view
 * 当前点云勾选；分屏时两组都显示
 * @returns {string[]} 要隐藏的分组键
 */
export function defaultHiddenRebarGroups(view) {
  if (view?.split) return []
  const hidden = []
  if (!view?.before) hidden.push(...LOWER_REBAR_GROUPS)
  if (!view?.after) hidden.push(...UPPER_REBAR_GROUPS)
  return hidden
}

/**
 * 施工前或施工后开关后的隐藏分组。只改这一侧，另一侧保持原样。
 *
 * @param {Iterable<string>|null|undefined} hidden - 当前隐藏的分组键
 * @param {'before'|'after'} which - 被切换的点云
 * @param {boolean} active - 切换后是否打开
 * @returns {string[]} 新的隐藏分组键
 */
export function hiddenRebarGroupsAfterCloudToggle(hidden, which, active) {
  const keys = which === 'before' ? LOWER_REBAR_GROUPS : UPPER_REBAR_GROUPS
  const next = [...(hidden ?? [])].filter((key) => !keys.includes(key))
  if (!active) next.push(...keys)
  return next
}

/**
 * 换点云前记下仍应保留的钢筋质量卡。后续清理会先把弹框关掉。
 *
 * @param {object|null|undefined} popup - 当前测量弹框
 * @returns {object|null} 要写回的弹框；不是打开的钢筋质量卡时为 null
 */
export function rebarCardKeptAcrossReload(popup) {
  if (popup?.visible !== true) return null
  if (popup.indicator !== 'rebar' || popup.placement !== 'center') return null
  return {
    visible: true,
    x: popup.x ?? 0,
    y: popup.y ?? 0,
    indicator: 'rebar',
    stats: popup.stats ?? null,
    feature: popup.feature ?? null,
    placement: 'center',
    sampleName: popup.sampleName ?? '',
  }
}

/**
 * 单根钢筋的测量值。空值或非数字为 -，否则最多 3 位小数并带单位。
 *
 * @param {*} value - 直径或长度
 * @param {string} unit - 单位，mm 或 m
 * @returns {string} 展示文本
 */
function formatRebarMeasure(value, unit) {
  if (value == null || value === '') return '-'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '-'
  const text = amount.toFixed(3).replace(/\.?0+$/, '')
  return `${text}${unit}`
}

/**
 * 单根钢筋气泡标题。现场说的纵向筋即 radial。
 *
 * @param {object|null|undefined} properties - geometry.properties
 * @returns {string} 环向钢筋、纵向钢筋，或无法识别时的钢筋
 */
function rebarBarTitle(properties) {
  const typed = REBAR_BAR_TITLE[properties?.rebarType]
  if (typed) return typed
  const name = properties?.indicatorName ?? ''
  if (name.includes('环向')) return REBAR_BAR_TITLE.circular
  if (name.includes('径向') || name.includes('纵向')) return REBAR_BAR_TITLE.radial
  return name || '钢筋'
}

/**
 * 单根钢筋气泡的标题、直径和长度。采样表不在这里填。
 *
 * @param {object|null|undefined} properties - geometry.properties
 * @returns {{title: string, diameterText: string, lengthText: string, traceText: string}} 展示文案
 */
export function rebarBarPopupContent(properties) {
  const traceId = properties?.traceId
  return {
    title: rebarBarTitle(properties),
    diameterText: formatRebarMeasure(properties?.diameterMm, 'mm'),
    lengthText: formatRebarMeasure(properties?.lengthM, 'm'),
    traceText: traceId == null || traceId === '' ? '-' : String(traceId),
  }
}

/**
 * 根数展示，空值显示为 -。
 *
 * @param {*} value - 根数
 * @returns {string} 带「根」的文本，空值为 -
 */
function formatRebarCount(value) {
  if (value == null || value === '') return '-'
  const count = Number(value)
  return Number.isFinite(count) ? `${count}根` : String(value)
}

/**
 * 偏差展示，空值显示为 -。
 *
 * @param {*} value - 偏差数值
 * @param {string} unit - 单位，如 mm、根
 * @returns {string} 带单位文本，空值为 -
 */
function formatRebarDeviation(value, unit) {
  if (value == null || value === '') return '-'
  const amount = Number(value)
  return Number.isFinite(amount) ? `${amount}${unit}` : String(value)
}

/**
 * 非零偏差标红，0 和空值不标。
 *
 * @param {*} value - 偏差数值
 * @returns {'fail'|undefined} 非零为 fail
 */
function rebarDeviationTone(value) {
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount === 0) return undefined
  return 'fail'
}

/**
 * 按直径从大到小对齐扫描与设计规格。
 *
 * @param {Array<{diameterMm: number, count: number}>} [scanSpecs] - 扫描规格
 * @param {Array<{diameterMm: number, count: number}>} [designSpecs] - 设计规格
 * @returns {Array<{diameterMm: number, scan: object|null, design: object|null}>} 对齐后的规格
 */
function alignRebarSpecs(scanSpecs = [], designSpecs = []) {
  const scanByDiameter = new Map(
    scanSpecs.map((item) => [Number(item.diameterMm), item]),
  )
  const designByDiameter = new Map(
    designSpecs.map((item) => [Number(item.diameterMm), item]),
  )
  return [...new Set([...scanByDiameter.keys(), ...designByDiameter.keys()])]
    .filter(Number.isFinite)
    .sort((a, b) => b - a)
    .map((diameterMm) => ({
      diameterMm,
      scan: scanByDiameter.get(diameterMm) ?? null,
      design: designByDiameter.get(diameterMm) ?? null,
    }))
}

/**
 * 规格行标红。直径对不上标指标和扫描；根数不足只标扫描。
 *
 * @param {object|null} scan - 扫描规格
 * @param {object|null} design - 设计规格
 * @returns {{labelTone: 'fail'|undefined, scanTone: 'fail'|undefined, designTone: undefined}} 单元格色调
 */
function rebarSpecTones(scan, design) {
  const scanOnly = !!scan && !design
  const designOnly = !!design && !scan
  const short = !!design && (!scan || Number(scan.count) < Number(design.count))
  const mismatch = scanOnly || designOnly
  return {
    labelTone: mismatch ? 'fail' : undefined,
    scanTone: mismatch || short ? 'fail' : undefined,
    designTone: undefined,
  }
}

/**
 * 一条规格对应的指标行。
 *
 * @param {string} groupKey - 分组键，保证跨组 key 不重复
 * @param {{diameterMm: number, scan: object|null, design: object|null}} item - 对齐后的规格
 * @returns {object} 白卡行
 */
function buildRebarSpecRow(groupKey, item) {
  return {
    key: `${groupKey}-${item.diameterMm}`,
    label: `Φ${item.diameterMm}mm`,
    scan: formatRebarCount(item.scan?.count),
    design: formatRebarCount(item.design?.count),
    rebarSpec: groupKey.startsWith('rebar.') && Number(item.scan?.count) > 0
      ? { groupKey, diameterMm: item.diameterMm }
      : null,
    ...rebarSpecTones(item.scan, item.design),
  }
}

/**
 * 一组钢筋：先分组行，再按直径各一行。没有规格时补一行占位。
 *
 * @param {object} group - subIndicators 的一项
 * @param {number} groupIndex - 分组序号，用于缺省 key
 * @returns {object[]} 分组行加规格行
 */
function buildRebarGroupRows(group, groupIndex) {
  const groupKey = rebarGroupKey(group) || `group-${groupIndex}`
  const aligned = alignRebarSpecs(group?.scanSpecs, group?.designSpecs)
  const specRows = aligned.length
    ? aligned.map((item) => buildRebarSpecRow(groupKey, item))
    : [{
      key: `${groupKey}-empty`,
      label: '-',
      scan: '-',
      design: '-',
    }]
  return [
    { type: 'group', key: groupKey, label: group?.indicatorName ?? '-' },
    ...specRows,
  ]
}

/**
 * 规格行里是否有标红单元格。
 *
 * @param {object[]} rows - 含分组行的规格行
 * @returns {boolean} 有标红时为 true
 */
function specRowsFailed(rows) {
  return rows.some((row) => row.labelTone === 'fail' || row.scanTone === 'fail')
}

/**
 * 钢筋卡是否通过。有明确状态时以状态为准，否则看偏差和规格是否标红。
 *
 * @param {object|null|undefined} stats - 钢筋对比指标
 * @param {object[]} specRows - 规格行
 * @returns {boolean} 通过时为 true
 */
function isRebarPassed(stats, specRows) {
  const status = stats?.surveypointStatus
  if (PASS_STATUS.has(status)) return true
  if (FAIL_STATUS.has(status)) return false
  if (rebarDeviationTone(stats?.diameterDeviationMm) === 'fail') return false
  if (rebarDeviationTone(stats?.countDeviation) === 'fail') return false
  return !specRowsFailed(specRows)
}

/**
 * 根数偏差行，非零标红并合并扫描 / 设计列；直径偏差按要求隐藏。
 *
 * @param {object|null|undefined} stats - 钢筋对比指标
 * @returns {object[]} 偏差行
 */
function buildRebarDeviationRows(stats) {
  return [
    {
      key: 'count-dev',
      label: '根数偏差',
      scan: formatRebarDeviation(stats?.countDeviation, '根'),
      merged: true,
      tone: rebarDeviationTone(stats?.countDeviation),
    },
  ]
}

/**
 * 组装钢筋质量白卡。合格值、校验结果交给统一开关，默认不显示。
 *
 * @param {object|null|undefined} stats - rebar.comparisonIndicators
 * @param {string} sampleName - 机位号
 * @returns {object} 白卡模型，scroll 为 true 时表格内部滚动
 */
export function buildRebarSummary(stats, sampleName) {
  const specRows = (stats?.subIndicators ?? [])
    .flatMap((group, index) => buildRebarGroupRows(group, index))
  const passed = isRebarPassed(stats, specRows)
  return {
    title: '钢筋质量',
    sample: sampleName || '-',
    failed: !passed,
    scroll: true,
    rows: filterQualificationRows([
      ...specRows,
      ...buildRebarDeviationRows(stats),
      {
        key: 'qualify',
        label: '合格值',
        scan: stats?.qualificationBasis || '=设计值',
        merged: true,
      },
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
