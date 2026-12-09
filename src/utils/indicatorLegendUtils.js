/**
 * indicatorLegendUtils.js
 * 对比指标图例配置：按三维图层实际使用的颜色生成 IndicatorLegend 的 items。
 */

import { COMPARE_COLORS } from './potreeCenterLineUtils.js'
import { FEATURE_STYLE } from './potreePathOffsetUtils.js'
import { ZONE_STYLE } from './potreeHighlight.js'
import {
  ACTUAL_LINE_COLOR,
  DESIGN_COLOR,
  COLOR_QUALIFIED,
  COLOR_UNQUALIFIED,
} from './potreeLongitudinglElevationUtils.js'

const LEGEND_TITLES = {
  longitudinal_elevation: '纵断高程图例',
  center_offset:          '长度图例',
  path_offset:            '路径偏移图例',
  earthwork:              '土石方图例',
  platform_area:          '面积尺寸图例',
  wall_overlay:           '挡墙叠图图例',
  wall_length:            '挡墙叠图图例',
  wall_material_qty:      '挡墙叠图图例',
}

const PATH_OFFSET_LABELS = ['施工道路', '设计道路', '重叠道路面']

const EARTHWORK_LABELS = { cut: '挖方区域', fill: '填方区域' }

/**
 * 数值色（0xRRGGBB）转 CSS 十六进制色。
 *
 * @param {number} value - 数值颜色
 * @returns {string} 形如 #1F6BFF 的颜色
 */
function numberToHex(value) {
  return `#${value.toString(16).padStart(6, '0').toUpperCase()}`
}

/**
 * RGB 对象转 CSS rgb 色。
 *
 * @param {{r: number, g: number, b: number}} rgb - RGB 分量
 * @returns {string} 形如 rgb(0, 220, 80) 的颜色
 */
function rgbToCss({ r, g, b }) {
  return `rgb(${r}, ${g}, ${b})`
}

/**
 * 纵断高程图例项：实测线、设计线及合格 / 不合格测点。
 *
 * @param {object|null} geojson - 纵断高程 GeoJSON
 * @returns {Array<{label: string, color: string, type: string}>} 图例项
 */
function buildLongitudinalItems(geojson) {
  if (!geojson?.features?.length) return []
  return [
    { label: '实测高程线', color: numberToHex(ACTUAL_LINE_COLOR), type: 'line' },
    { label: '设计高程线', color: numberToHex(DESIGN_COLOR), type: 'line' },
    { label: '合格测点', color: rgbToCss(COLOR_QUALIFIED), type: 'point' },
    { label: '不合格测点', color: rgbToCss(COLOR_UNQUALIFIED), type: 'point' },
  ]
}

/**
 * 长度（中心线）图例项。
 *
 * @param {object|null} geojson - 中心线 GeoJSON
 * @returns {Array<{label: string, color: string, type: string}>} 图例项
 */
function buildCenterLineItems(geojson) {
  if (!geojson?.features?.length) return []
  return [
    { label: '施工道路中心线', color: COMPARE_COLORS[0], type: 'line' },
    { label: '设计道路中心线', color: COMPARE_COLORS[1], type: 'line' },
  ]
}

/**
 * 路径偏移图例项：只列出数据中实际存在的面，颜色优先取 properties.color。
 *
 * @param {object|null} geojson - 路径偏移 GeoJSON
 * @returns {Array<{label: string, color: string, type: string}>} 图例项
 */
function buildPathOffsetItems(geojson) {
  const features = geojson?.features ?? []
  return PATH_OFFSET_LABELS.flatMap((label) => {
    const feature = features.find((f) => f.properties?.label === label)
    if (!feature) return []
    const color = feature.properties.color ?? FEATURE_STYLE[label].color
    return [{ label, color, type: 'area' }]
  })
}

/**
 * 挡墙叠图图例项：按 label 去重，颜色优先取 properties.color。
 *
 * @param {object|null} geojson - 挡墙叠图 GeoJSON
 * @returns {Array<{label: string, color: string, type: string}>} 图例项
 */
function buildWallOverlayItems(geojson) {
  const items = []
  const seen = new Set()
  for (const feature of geojson?.features ?? []) {
    const label = feature.properties?.label
    if (!label || seen.has(label)) continue
    seen.add(label)
    const color = feature.properties?.color ?? FEATURE_STYLE[label]?.color ?? '#FF8800'
    items.push({ label, color, type: 'area' })
  }
  return items
}

/**
 * 土石方图例项：只列出数据中实际存在的挖方 / 填方，颜色优先取 zone.color。
 *
 * @param {Array|null} zones - cutFillZones 数组
 * @returns {Array<{label: string, color: string, type: string}>} 图例项
 */
function buildEarthworkItems(zones) {
  const list = zones ?? []
  const items = []
  const seen = new Set()
  for (const zone of list) {
    const rawType = String(zone?.type ?? '').trim()
    const normalizedType = rawType.toLowerCase()
    const label = /^(cut|excavation)$/.test(normalizedType) || rawType.includes('挖')
      ? '挖方区域'
      : /^(fill|backfill)$/.test(normalizedType) || rawType.includes('填')
        ? '填方区域'
        : (zone?.label ?? zone?.name ?? rawType)
    if (!label) continue
    const color = zone?.color ?? ZONE_STYLE[rawType]?.color ?? '#FF8800'
    const key = `${label}::${color}`
    if (seen.has(key)) continue
    seen.add(key)
    items.push({ label, color, type: 'area' })
  }
  return items
}

/**
 * 吊装平台面积尺寸图例：按接口 feature 的业务名称和实际绘制颜色生成。
 *
 * @param {object|null} geojson - 面积尺寸 GeoJSON
 * @returns {Array<{label: string, color: string, type: string}>} 图例项
 */
function buildPlatformAreaItems(geojson) {
  const items = []
  const seen = new Set()
  for (const [index, feature] of (geojson?.features ?? []).entries()) {
    const properties = feature?.properties ?? {}
    const label = properties.label
      ?? properties.name
      ?? properties.featureType
      ?? properties.type
      ?? `区域${index + 1}`
    const color = properties.color ?? '#FF8800'
    const key = `${label}::${color}`
    if (seen.has(key)) continue
    seen.add(key)
    items.push({ label, color, type: 'area' })
  }
  return items
}

const ITEM_BUILDERS = {
  longitudinal_elevation: buildLongitudinalItems,
  center_offset:          buildCenterLineItems,
  path_offset:            buildPathOffsetItems,
  earthwork:              buildEarthworkItems,
  platform_area:          buildPlatformAreaItems,
  wall_overlay:           buildWallOverlayItems,
  wall_length:            buildWallOverlayItems,
  wall_material_qty:      buildWallOverlayItems,
}

/**
 * 生成指标图例配置。
 *
 * @param {string} indicator - 对比指标值，如 'path_offset'
 * @param {object|Array|null} data - 图层数据：土石方为 cutFillZones，其余为 GeoJSON
 * @returns {{title: string, items: Array}|null} 图例配置，指标无图例或无数据时为 null
 */
export function buildIndicatorLegend(indicator, data) {
  const builder = ITEM_BUILDERS[indicator]
  if (!builder) return null
  const items = builder(data)
  return items.length ? { title: LEGEND_TITLES[indicator], items } : null
}
