/**
 * 图层控制面板数据源：拉取设计数据、施工状态与道路施工中心线，并统一成图层要素模型。
 *
 * 要素模型 LayerItem：
 * {
 *   id, groupKey, name, roadType,
 *   status: 'pending'|'doing'|'done'|null, progress: number|null,
 *   startDate, finishDate,
 *   design: Geometry[], build: Geometry[], buildLoaded: boolean,
 *   metrics: { buildLength?, designLength?, deviation?, qualified? }
 * }
 * Geometry：{ type: 'point'|'polyline'|'polygon', positions: [{lng, lat}] }
 *
 * 施工几何：道路取工序成果中的施工中心线；风机、吊装平台、升压站沿用设计几何。
 */
import * as projectApi from '@/api/modules/project'
import { getConstructionData, getRoadData } from '@/api/modules/pointcloud'
import { getProjectAreaRing } from '@/utils/cesiumProjectAreaUtils'
import { getProjectFanPoints } from '@/utils/cesiumProjectFanUtils'
import {
  extractHoistPlatformFacilities,
  extractSubstationFacilities,
} from '@/utils/cesiumProjectFacilityUtils'
import { extractPolylinesFromRoadDetail } from '@/utils/cesiumRoadCenterLineUtils'
import { projectToLngLat } from '@/utils/coordinateTransform'
import { DATA_TYPE_GROUP } from './layerConfig'

/** 工序成果坐标系：CGCS2000 3 度带（中央经线 102°E） */
const RESULT_EPSG = 4543

/** 会产出 center_offset（施工中心线）的道路工序：土石方、垫层、基层、面层、路缘石 */
const CENTER_LINE_PROCESS_CODES = [1, 2, 3, 5, 6]

const BUILD_CENTER_LINE_LABEL = '施工道路中心线'

const ROAD_REQUEST_CONCURRENCY = 4

const STATUS_BY_CODE = { 0: 'pending', 1: 'doing', 2: 'done' }

/**
 * 请求接口并取 data，失败或非 200 时返回 null。
 *
 * @param {Function} request - API 函数
 * @param {...*} args - API 入参
 * @returns {Promise<*>} 接口 data，失败为 null
 */
async function requestData(request, ...args) {
  try {
    const res = await request(...args)
    if (res?.code !== 200) return null
    return res.data ?? null
  } catch (error) {
    console.warn('[layerData] 接口请求失败：', request?.name, error)
    return null
  }
}

/**
 * 拉取项目的设计数据、施工明细与已有施工任务。
 *
 * @param {string|number} projectId - 项目 ID
 * @returns {Promise<object>} 各接口 data，失败项为 null
 */
async function fetchProjectSources(projectId) {
  const [project, roadDetail, hoistList, substation, construction, existTask] = await Promise.all([
    requestData(projectApi.getProjectDetail, projectId),
    requestData(projectApi.getRoadDetail, projectId),
    requestData(projectApi.getHoistPlatformDetail, projectId),
    requestData(projectApi.getsubstationDetail, projectId),
    requestData(getConstructionData, projectId),
    requestData(projectApi.getExistTaskData, projectId),
  ])
  return { project, roadDetail, hoistList, substation, construction, existTask }
}

/**
 * 创建空要素。
 *
 * @param {string} groupKey - 分组 key
 * @param {string} name - 要素名称
 * @returns {object} LayerItem
 */
function createItem(groupKey, name) {
  return {
    id: `${groupKey}:${name}`,
    groupKey,
    name,
    roadType: null,
    status: groupKey === 'area' ? null : 'pending',
    progress: groupKey === 'area' ? null : 0,
    startDate: '',
    finishDate: '',
    design: [],
    build: [],
    buildLoaded: groupKey !== 'road',
    metrics: {},
  }
}

/**
 * 按名称归并几何，同名多段（如升压站同一建筑多个范围）合为一个要素。
 *
 * @param {string} groupKey - 分组 key
 * @param {Array<{name: string, geometry: object, roadType?: *}>} entries - 名称与几何
 * @returns {Array<object>} LayerItem 列表
 */
function groupGeometriesByName(groupKey, entries) {
  const map = new Map()
  entries.forEach(({ name, geometry, roadType }) => {
    const key = String(name || '').trim() || '未命名'
    if (!map.has(key)) map.set(key, createItem(groupKey, key))
    const item = map.get(key)
    item.design.push(geometry)
    if (roadType != null && item.roadType == null) item.roadType = roadType
  })
  return [...map.values()]
}

/**
 * 场区范围要素。
 *
 * @param {object|null} project - 项目详情
 * @returns {Array<object>} 0 或 1 个 LayerItem
 */
function buildAreaItems(project) {
  const ring = getProjectAreaRing(project)
  if (!ring) return []
  const item = createItem('area', '场区范围')
  item.design.push({ type: 'polygon', positions: ring })
  return [item]
}

/**
 * 风机要素：设计点位来自项目 fjContent。
 *
 * @param {object|null} project - 项目详情
 * @returns {Array<object>} LayerItem 列表
 */
function buildTurbineItems(project) {
  const entries = getProjectFanPoints(project).map((point, index) => ({
    name: point.name || `风机${index + 1}`,
    geometry: { type: 'point', positions: [{ lng: point.lng, lat: point.lat }] },
  }))
  return groupGeometriesByName('turbine', entries)
}

/**
 * 吊装平台 / 升压站要素。
 *
 * @param {'hoist'|'substation'} groupKey - 分组 key
 * @param {Array<{name: string, geometry: string, positions: Array}>} facilities - 设施列表
 * @returns {Array<object>} LayerItem 列表
 */
function buildFacilityItems(groupKey, facilities) {
  const entries = facilities.map((facility) => ({
    name: facility.name,
    geometry: { type: facility.geometry, positions: facility.positions },
  }))
  return groupGeometriesByName(groupKey, entries)
}

/**
 * 道路要素：设计中心线来自 getRoadDetail。
 *
 * @param {object|null} roadDetail - 道路设计数据
 * @returns {Array<object>} LayerItem 列表
 */
function buildRoadItems(roadDetail) {
  const entries = extractPolylinesFromRoadDetail(roadDetail).map((line) => ({
    name: line.name,
    roadType: line.roadType,
    geometry: { type: 'polyline', positions: line.positions },
  }))
  return groupGeometriesByName('road', entries)
}

/**
 * 把后端可能返回的多种时间格式统一成 YYYY-MM-DD。
 *
 * 支持：
 * - 毫秒 / 秒时间戳（number 或纯数字字符串）
 * - YYYY-MM-DD、YYYY/MM/DD，以及带时分秒或时区的日期时间字符串
 * - LocalDateTime 数组：[年, 月, 日, 时, 分, 秒, ...]
 * - LocalDateTime 对象：{ year, month, day } / { year, monthValue, dayOfMonth }
 *
 * @param {*} value - 后端时间字段
 * @returns {string} 日期，无法识别时为空串
 */
function toDateText(value) {
  if (value == null || value === '') return ''

  const formatParts = (year, month, day) => {
    const y = Number(year)
    const m = Number(month)
    const d = Number(day)
    if (!Number.isInteger(y) || y < 1 || !Number.isInteger(m) || m < 1 || m > 12) return ''
    const maxDay = new Date(y, m, 0).getDate()
    if (!Number.isInteger(d) || d < 1 || d > maxDay) return ''
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }

  const formatTimestamp = (timestamp) => {
    if (!Number.isFinite(timestamp)) return ''
    // 10 位左右通常为秒，13 位左右通常为毫秒。
    const milliseconds = Math.abs(timestamp) < 1e11 ? timestamp * 1000 : timestamp
    const date = new Date(milliseconds)
    if (Number.isNaN(date.getTime())) return ''
    return formatParts(date.getFullYear(), date.getMonth() + 1, date.getDate())
  }

  if (typeof value === 'number') return formatTimestamp(value)

  if (Array.isArray(value) && value.length >= 3) {
    return formatParts(value[0], value[1], value[2])
  }

  if (typeof value === 'object') {
    const year = value.year ?? value.yearValue
    const month = value.monthValue ?? value.month ?? value.monthOfYear
    const day = value.dayOfMonth ?? value.day ?? value.dayValue
    if (year != null && month != null && day != null) {
      return formatParts(year, month, day)
    }
    const timestamp = value.epochMilli ?? value.epochMillis ?? value.timestamp ?? value.time
    if (timestamp != null && timestamp !== value) return formatTimestamp(Number(timestamp))
    return ''
  }

  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (!text) return ''

  // 兼容后端将时间戳序列化为字符串的情况。
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return formatTimestamp(Number(text))

  // 优先按日期部分解析，避免 ISO 时区转换导致日期意外偏移。
  const matched = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[T\s])/)
  if (matched) return formatParts(matched[1], matched[2], matched[3])

  // 兼容标准 ISO 日期时间及其他可被 Date 解析的时间字符串。
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return ''
  return formatParts(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

/**
 * 施工中按土石方量估算进度：已完成方量 / 设计方量，限制在 1–99。
 *
 * @param {object} record - 施工明细
 * @returns {number|null} 进度百分比，无设计方量时为 null
 */
function estimateDoingProgress(record) {
  const designTotal = Number(record.designFillVolume || 0)
    + Number(record.designExcavationVolume || 0)
  if (!(designTotal > 0)) return null
  const doneTotal = Number(record.totalFillVolume || 0)
    + Number(record.totalExcavationVolume || 0)
  return Math.min(99, Math.max(1, Math.round((doneTotal / designTotal) * 100)))
}

/**
 * 把一条施工明细写到对应要素上。
 *
 * @param {object} item - LayerItem
 * @param {object} record - construction-data 明细
 * @returns {void}
 */
function applyConstructionRecord(item, record) {
  const status = STATUS_BY_CODE[Number(record.constructionStatus)] || 'pending'
  item.status = status
  item.startDate = toDateText(record.startConstructionTime)
  item.finishDate = toDateText(record.finishConstructionTime)
  if (status === 'done') item.progress = 100
  else if (status === 'pending') item.progress = 0
  else item.progress = estimateDoingProgress(record)
}

/**
 * 按 dataType + 名称把施工明细匹配到要素。
 *
 * @param {Array<object>} items - LayerItem 列表
 * @param {Array<object>|null} records - construction-data 明细
 * @returns {void}
 */
function applyConstructionRecords(items, records) {
  const index = new Map(items.map((item) => [item.id, item]))
  ;(Array.isArray(records) ? records : []).forEach((record) => {
    const groupKey = DATA_TYPE_GROUP[Number(record?.dataType)]
    const name = String(record?.name ?? '').trim()
    const item = groupKey && name ? index.get(`${groupKey}:${name}`) : null
    if (item) applyConstructionRecord(item, record)
  })
}

/**
 * 风机、吊装平台、升压站的施工几何直接沿用设计几何。
 *
 * @param {Array<object>} items - LayerItem 列表
 * @returns {void}
 */
function copyDesignAsBuild(items) {
  items.forEach((item) => {
    if (item.groupKey === 'road' || item.groupKey === 'area') return
    item.build = item.design
  })
}

/**
 * 路段名 → 已有成果的工序 code 列表（getExistTaskData.roadList）。
 *
 * @param {object|null} existTask - getExistTaskData 的 data
 * @returns {Map<string, number[]>} 工序 code，升序
 */
function buildRoadProcessIndex(existTask) {
  const map = new Map()
  ;(existTask?.roadList ?? []).forEach((task) => {
    const name = String(task?.targetName ?? '').trim()
    if (!name) return
    const codes = (task.processList ?? []).map((step) => Number(step?.code))
    map.set(name, codes.filter(Number.isFinite).sort((a, b) => a - b))
  })
  return map
}

/**
 * 字符串里的数字按数值比较，让 X2 排在 X10 前。
 *
 * @param {object} a - LayerItem
 * @param {object} b - LayerItem
 * @returns {number} 排序比较值
 */
function compareItemName(a, b) {
  return a.name.localeCompare(b.name, 'zh-CN', { numeric: true })
}

/**
 * 加载项目的设计要素与施工状态（道路施工中心线另行加载）。
 *
 * @param {string|number} projectId - 项目 ID
 * @returns {Promise<{project: object|null, items: Array<object>, roadProcesses: Map}>}
 *   项目详情、要素列表与道路工序索引
 */
export async function loadLayerModel(projectId) {
  const sources = await fetchProjectSources(projectId)
  const items = [
    ...buildAreaItems(sources.project),
    ...buildTurbineItems(sources.project),
    ...buildFacilityItems('hoist', extractHoistPlatformFacilities(sources.hoistList)),
    ...buildFacilityItems('substation', extractSubstationFacilities(sources.substation)),
    ...buildRoadItems(sources.roadDetail),
  ].sort(compareItemName)
  applyConstructionRecords(items, sources.construction)
  copyDesignAsBuild(items)
  return {
    project: sources.project,
    items,
    roadProcesses: buildRoadProcessIndex(sources.existTask),
  }
}

/**
 * EPSG:4543 平面坐标 [东, 北, 高] 转经纬度。
 *
 * @param {Array<number>} coord - 平面坐标
 * @returns {{lng: number, lat: number}|null} 经纬度，无效时为 null
 */
function projectedToLngLat(coord) {
  const east = Number(coord?.[0])
  const north = Number(coord?.[1])
  if (!Number.isFinite(east) || !Number.isFinite(north)) return null
  const { lng, lat } = projectToLngLat(north, east, { epsg: RESULT_EPSG })
  return Number.isFinite(lng) && Number.isFinite(lat) ? { lng, lat } : null
}

/**
 * 从工序成果中找 center_offset 指标。
 *
 * @param {object|null} data - getRoadShowDataByProjectId 的 data
 * @returns {object|null} 指标条目 { geometry, comparisonIndicators }
 */
function findCenterOffsetEntry(data) {
  const groups = data?.processCurrentData?.callBackDTOList
  if (!Array.isArray(groups)) return null
  for (const group of groups) {
    const entry = (Array.isArray(group) ? group : []).find((e) => e?.code === 'center_offset')
    if (entry) return entry
  }
  return null
}

/**
 * 解析施工中心线与长度指标。
 *
 * @param {object} entry - center_offset 指标条目
 * @returns {{positions: Array, metrics: object}|null} 经纬度折线与长度指标，无效时为 null
 */
function parseBuildCenterLine(entry) {
  const list = Array.isArray(entry?.geometry) ? entry.geometry : []
  const line = list.find((g) => g?.properties?.label === BUILD_CENTER_LINE_LABEL) || list[0]
  const positions = (line?.coordinates ?? []).map(projectedToLngLat).filter(Boolean)
  if (positions.length < 2) return null
  const props = line.properties ?? {}
  return {
    positions,
    metrics: {
      buildLength: Number(props.surveypointLength),
      designLength: Number(props.designValue),
      deviation: Number(props.deviationValue),
      qualified: props.surveypointStatus ? props.surveypointStatus === '合格' : null,
    },
  }
}

/**
 * 按工序从新到旧请求，取第一份有施工中心线的成果。
 *
 * @param {string|number} projectId - 项目 ID
 * @param {object} item - 道路 LayerItem
 * @param {number[]} processCodes - 该路段已有成果的工序 code
 * @returns {Promise<{positions: Array, metrics: object}|null>} 施工中心线，没有时为 null
 */
async function fetchRoadBuildLine(projectId, item, processCodes) {
  const candidates = processCodes.filter((code) => CENTER_LINE_PROCESS_CODES.includes(code))
  for (const processCode of candidates.reverse()) {
    const data = await requestData(getRoadData, {
      projectId,
      roadType: item.roadType,
      roadSectionName: item.name,
      processCode,
      previousProcessFlag: false,
    })
    const line = parseBuildCenterLine(findCenterOffsetEntry(data))
    if (line) return line
  }
  return null
}

/**
 * 分批加载各路段施工中心线，每加载完一条就回调一次，便于地图逐条出现。
 *
 * @param {string|number} projectId - 项目 ID
 * @param {Array<object>} roadItems - 道路 LayerItem
 * @param {Map<string, number[]>} roadProcesses - 路段名 → 工序 code
 * @param {(item: object) => void} onLoaded - 单条路段加载完成回调
 * @param {() => boolean} [isCancelled] - 返回 true 时停止后续请求
 * @returns {Promise<void>}
 */
export async function loadRoadBuildLines(
  projectId,
  roadItems,
  roadProcesses,
  onLoaded,
  isCancelled,
) {
  const queue = [...roadItems]
  const worker = async () => {
    while (queue.length && !isCancelled?.()) {
      const item = queue.shift()
      const line = await fetchRoadBuildLine(projectId, item, roadProcesses.get(item.name) ?? [])
      if (isCancelled?.()) return
      item.build = line ? [{ type: 'polyline', positions: line.positions }] : []
      item.metrics = line ? line.metrics : {}
      item.buildLoaded = true
      onLoaded(item)
    }
  }
  const count = Math.min(ROAD_REQUEST_CONCURRENCY, queue.length)
  await Promise.all(Array.from({ length: count }, worker))
}
