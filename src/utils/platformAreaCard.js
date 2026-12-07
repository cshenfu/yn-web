/**
 * 面积尺寸指标卡：从对比指标取出扫描面积、设计面积和偏差。
 */

/**
 * 把空值和非法值收成 null。0 视为有效面积。
 *
 * @param {*} val - 原始值
 * @returns {number|null} 有限数字，否则 null
 */
function finiteOrNull(val) {
  if (val == null || val === '') return null
  const n = Number(val)
  return Number.isFinite(n) ? n : null
}

/**
 * 按顺序取第一个有限数字。
 *
 * @param {...*} vals - 候选值
 * @returns {number|null} 第一个有限数字，都没有时为 null
 */
function firstFinite(...vals) {
  for (const val of vals) {
    const n = finiteOrNull(val)
    if (n != null) return n
  }
  return null
}

/**
 * 取面积尺寸的扫描面积、设计面积和偏差。
 * 扫描面积取 measurement，接口尚未返回时为 null。
 * 设计面积优先 designArea，样例里该字段为空，回退 designValue。
 *
 * @param {object|null|undefined} stats - comparisonIndicators
 * @returns {{
 *   scan: number|null,
 *   design: number|null,
 *   deviation: number|null,
 *   unit: string,
 * }} 面积对照；缺字段时对应项为 null
 */
export function resolvePlatformAreaComparison(stats) {
  return {
    scan: finiteOrNull(stats?.measurement),
    design: firstFinite(stats?.designArea, stats?.designValue),
    deviation: finiteOrNull(stats?.deviationValue),
    unit: stats?.unit || 'm²',
  }
}
