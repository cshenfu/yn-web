/**
 * 按关键字过滤当前页。关键字去掉首尾空白后为空时返回原列表。
 *
 * @param {object[]} rows - 当前页原始行
 * @param {string} keyword - 搜索框内容
 * @param {(row: object) => Array<string | number | null | undefined>} toTexts - 行的展示文本
 * @returns {object[]} 命中的行；未筛选时返回原数组
 */
export function filterCurrentPage(rows, keyword, toTexts) {
  const normalized = String(keyword ?? '').trim().toLowerCase()
  if (!normalized) return rows
  return rows.filter((row) =>
    toTexts(row).some((text) => String(text ?? '').toLowerCase().includes(normalized)),
  )
}
