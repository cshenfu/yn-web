/**
 * 工序成果接口适配：解析 callBackDTOList，组图层 GeoJSON 与土石方数据。
 */

/** 点云兜底地址。道路模块不使用。 */
export const FOUNDATION_POINT_CLOUD_URL =
  'https://yn-rustfs.wh-ge.com/yunnan-public/F04011260114/metadata.json'

/** 无点云时的轻提示 */
export const EMPTY_CLOUD_HINT = '当前工序暂无点云'

const GEOM_TYPE_MAP = {
  width: 'LineString',
  thickness: 'Point',
  longitudinal_elevation: 'Point',
  center_offset: 'LineString',
  enclosure_length: 'LineString',
  path_offset: 'Polygon',
  wall_overlay: 'Polygon',
  building_area: 'Polygon',
  oil_pool_volume: 'Polygon',
  platform_area: 'Polygon',
}

const POLYGON_CODES = new Set(['path_offset', 'wall_overlay', 'building_area', 'oil_pool_volume', 'platform_area'])

export const WALL_LAYER_INDICATORS = new Set([
  'wall_length',
  'wall_material_qty',
  'wall_overlay',
])

export const INDICATOR_CODE_TO_OPTION = {
  width: { label: '宽度', value: 'road_width' },
  thickness: { label: '厚度', value: 'road_thickness' },
  longitudinal_elevation: { label: '纵断高程', value: 'longitudinal_elevation' },
  center_offset: { label: '长度', value: 'center_offset' },
  path_offset: { label: '路径偏移', value: 'path_offset' },
  earthwork_volume: { label: '土石方', value: 'earthwork' },
  platform_area: { label: '面积尺寸', value: 'platform_area' },
  struct_dim: { label: '基坑尺寸', value: 'dimension' },
  rebar: { label: '钢筋质量', value: 'rebar' },
  building_area: { label: '建筑面积', value: 'building_area' },
  oil_pool_volume: { label: '事故油池体积', value: 'oil_pool_volume' },
  retaining_wall: { label: '挡墙', value: 'retaining_wall' },
  wall_length: { label: '长度', value: 'wall_length' },
  enclosure_length: { label: '围墙长度', value: 'enclosure_length' },
  wall_material_qty: { label: '材料工程量', value: 'wall_material_qty' },
  wall_overlay: { label: '挡墙叠图', value: 'wall_overlay' },
}

/**
 * 取 processCurrentData 的 callBackDTOList 或旧 fd_param 分组。
 *
 * @param {object|null|undefined} responseData - 接口或 mock 响应
 * @returns {Array} 二维/一维分组
 */
/**
 * 多组成果优先选择 is_show_data / isshowdata 为 2 的数据组。
 * 只有一组时不判断；未找到标记为 2 的组时保留原始数据，兼容旧接口。
 *
 * @param {Array} list - callBackDTOList
 * @returns {Array} 选中的数据组；无匹配时返回原始列表
 */
export function selectDisplayDataGroup(list) {
  if (!Array.isArray(list) || list.length <= 1 || !list.every(Array.isArray)) {
    return list
  }

  const selected = list.find((group) => group.some((item) => {
    const flag = item?.is_show_data ?? item?.isshowdata ?? item?.isShowData
    return Number(flag) === 2
  }))

  return selected ?? list
}

function extractCallbackGroups(responseData) {
  const candidates = [responseData, responseData?.data, responseData?.data?.data]
  for (const source of candidates) {
    const list = source?.data?.processCurrentData?.callBackDTOList
      ?? source?.processCurrentData?.callBackDTOList
    if (Array.isArray(list)) return selectDisplayDataGroup(list)
    const fd = source?.data?.fd_param ?? source?.fd_param
    if (Array.isArray(fd) && fd.length) return [fd]
  }
  return []
}

/**
 * 目录 → metadata.json 地址。
 *
 * @param {string} potreeFile - 原始目录
 * @returns {string} metadata.json 地址
 */
function toMetadataUrl(potreeFile) {
  const base = potreeFile.replace(/\/+$/, '')
  return base.endsWith('/metadata.json') ? base : `${base}/metadata.json`
}

/**
 * 把 output_files 转成可加载的 metadata URL 列表，去掉空项。
 *
 * @param {string[]|undefined|null} files - 原始目录数组
 * @returns {string[]} metadata.json 地址
 */
export function listPotreeMetadataUrls(files) {
  if (!Array.isArray(files)) return []
  return files
    .filter((file) => typeof file === 'string' && file.trim())
    .map(toMetadataUrl)
}

/**
 * 取 potree.output_files 最后一个有效地址，供默认点云渲染。
 *
 * @param {string[]|undefined|null} files - 原始目录数组
 * @returns {string|null} metadata.json 地址
 */
function pickLastPotreeUrl(files) {
  const urls = listPotreeMetadataUrls(files)
  return urls.length ? urls[urls.length - 1] : null
}

/**
 * 当前工序是否具备施工前后分屏条件。
 *
 * @param {string[]|undefined|null} files - potree.output_files
 * @returns {boolean} 有效地址不少于 2 条时为 true
 */
export function canSplitCompare(files) {
  return listPotreeMetadataUrls(files).length >= 2
}

/**
 * 施工前 / 施工后在 output_files 中的下标。施工前 [0]，施工后 [1]。
 *
 * @returns {{before: number, after: number}} 下标
 */
export function cloudSlotIndex() {
  return { before: 0, after: 1 }
}

/**
 * 按勾选取出要加载的 metadata 地址。下标对应原始 output_files。
 *
 * @param {string[]|undefined|null} files - potree.output_files
 * @param {{before?: boolean, after?: boolean}} selection - 勾选
 * @returns {string[]} metadata 地址，缺下标的勾选会被丢掉
 */
export function selectCloudUrls(files, selection) {
  const list = Array.isArray(files) ? files : []
  const slot = cloudSlotIndex()
  const picked = []
  if (selection?.before) picked.push(list[slot.before])
  if (selection?.after) picked.push(list[slot.after])
  return listPotreeMetadataUrls(picked)
}

/**
 * 分屏点云地址。施工前 [0]，施工后 [1]。
 *
 * @param {string[]|undefined|null} files - potree.output_files
 * @returns {{before: string, after: string}|null} 缺任一条时为 null
 */
export function getSplitCompareUrls(files) {
  const list = Array.isArray(files) ? files : []
  const slot = cloudSlotIndex()
  const before = listPotreeMetadataUrls([list[slot.before]])[0]
  const after = listPotreeMetadataUrls([list[slot.after]])[0]
  if (!before || !after) return null
  return { before, after }
}

/**
 * 从 potree 输出地址截取最后一段目录名。
 *
 * @param {string|undefined|null} file - output_files 条目
 * @returns {string} 最后一段；没有时为空串
 */
export function getPotreeFileStem(file) {
  if (typeof file !== 'string' || !file.trim()) return ''
  const path = file.split('?')[0].replace(/\/+$/, '')
  const parts = path.split('/').filter(Boolean)
  if (!parts.length) return ''
  const last = parts[parts.length - 1]
  if (last.toLowerCase() !== 'metadata.json') return last
  return parts.length > 1 ? parts[parts.length - 2] : ''
}

/**
 * 分屏角标用的点云文件名，下标与 getSplitCompareUrls 一致。
 *
 * @param {string[]|undefined|null} files - potree.output_files
 * @returns {{before: string, after: string}} 最后一段目录名
 */
export function getSplitCompareNames(files) {
  const list = Array.isArray(files) ? files : []
  const slot = cloudSlotIndex()
  return {
    before: getPotreeFileStem(list[slot.before]),
    after: getPotreeFileStem(list[slot.after]),
  }
}

/**
 * 把 callBackDTOList 拍平并按 code 聚合。
 *
 * 关键：potree 不再丢弃。
 * grouped.potree.output_files 保留原始目录数组，施工前 / 施工后按索引取。
 *
 * @param {Array} groups - 二维/一维分组
 * @returns {object} 按 code 聚合的指标
 */
function collectGroups(groups) {
  const grouped = {}
  for (const entry of groups.flat(Infinity)) {
    if (!entry?.code) continue

    if (entry.code === 'potree') {
      const files = (entry.output_files ?? []).filter(
        (f) => typeof f === 'string' && f.trim(),
      )
      if (!grouped.potree) {
        grouped.potree = {
          code: 'potree',
          name: entry.name,
          output_files: files.slice(),
          geometry: [],
          comparisonIndicators: null,
        }
      }
      continue
    }

    if (grouped[entry.code]) {
      // 同一指标可能按实体/数据组拆分返回，合并几何，避免基坑尺寸的
      // 圆形轮廓、圆心、半径线和高度线分散在不同条目时被后续条目覆盖丢弃。
      if (['building_area', 'struct_dim', 'earthwork_volume', 'platform_area'].includes(entry.code)) {
        grouped[entry.code].geometry.push(...(entry.geometry ?? []))
        if (!grouped[entry.code].comparisonIndicators) {
          grouped[entry.code].comparisonIndicators =
            entry.comparisonIndicators ?? entry.comparisonIndicator ?? null
        }
        if (!grouped[entry.code].volumeSummary && entry.volumeSummary) {
          grouped[entry.code].volumeSummary = entry.volumeSummary
        }
      }
      continue
    }
    grouped[entry.code] = {
      code: entry.code,
      name: entry.name,
      comparisonIndicators:
        entry.comparisonIndicators ?? entry.comparisonIndicator ?? null,
      volumeSummary: entry.volumeSummary ?? null,
      geometry: entry.geometry ?? [],
      output_files: entry.output_files ?? [],
    }
  }
  return grouped
}

/**
 * 解析工序成果。
 * 默认点云取 potree.output_files 最后一条。
 *
 * @param {object|null|undefined} responseData - 接口或 mock 响应
 * @returns {{grouped: object, potreeUrl: string|null}}
 */
export function parseApiData(responseData) {
  const groups = extractCallbackGroups(responseData)
  const grouped = collectGroups(groups)
  return { grouped, potreeUrl: pickLastPotreeUrl(grouped.potree?.output_files) }
}

/**
 * 面状指标 Polygon / MultiPolygon 判断。
 */
function resolveGeometryType(code, geomType, coordinates) {
  if (!POLYGON_CODES.has(code)) return geomType
  return typeof coordinates?.[0]?.[0]?.[0] === 'number'
    ? 'Polygon'
    : 'MultiPolygon'
}

/**
 * 围墙接口将闭合边界以 Polygon/MultiPolygon ring 形式返回；
 * 转为 LineString 时保留每个坐标维度（包括后端提供的 Z），
 * 并确保末点与首点完全一致。
 *
 * @param {Array} coordinates - Polygon/MultiPolygon 坐标
 * @returns {number[][]} 闭合的三维（或原始维度）坐标
 */
function normalizeEnclosureLineCoordinates(coordinates) {
  let ring = coordinates
  // Polygon: [ring][point][xyz]；MultiPolygon: [polygon][ring][point][xyz]
  // 一直下钻到“点数组”这一层：此时 ring[0] 应为 [x, y, z]，
  // 而不是另一层 ring / polygon。兼容 Polygon 与 MultiPolygon。
  while (
    Array.isArray(ring?.[0]) &&
    !ring[0].every((value) => typeof value === 'number')
  ) {
    ring = ring[0]
  }
  if (!Array.isArray(ring)) return []

  const points = ring
    .filter((point) => Array.isArray(point) && point.length >= 2)
    .map((point) => point.map(Number))
    .filter((point) => point.every(Number.isFinite))

  if (points.length < 2) return []
  const first = points[0]
  const last = points[points.length - 1]
  if (
    first.length !== last.length ||
    first.some((value, index) => value !== last[index])
  ) {
    points.push([...first])
  }
  return points
}

function buildGeoJsonFeature(code, geomType, item) {
  return {
    type: 'Feature',
    geometry: {
      type: resolveGeometryType(code, geomType, item.coordinates),
      coordinates: item.coordinates,
    },
    properties: item.properties ?? {},
  }
}

/**
 * grouped → 按 code 索引的规范化 GeoJSON 数据。
 *
 * @param {object} grouped - 按 code 聚合的指标
 * @returns {object} 图层数据
 */
export function buildRoadData(grouped) {
  const result = {}
  for (const [code, entry] of Object.entries(grouped)) {
    if (code === 'potree') continue
    const geomType = GEOM_TYPE_MAP[code]
    if (!geomType) continue
    result[code] = {
      comparisonIndicators: entry.comparisonIndicators
        ? [entry.comparisonIndicators]
        : [],
      geojson: {
        type: 'FeatureCollection',
        features: (entry.geometry ?? []).map((item) => {
          const feature = code === 'enclosure_length'
            ? {
                type: 'Feature',
                geometry: {
                  type: 'LineString',
                  coordinates: normalizeEnclosureLineCoordinates(item.coordinates),
                },
                properties: item.properties ?? {},
              }
            : buildGeoJsonFeature(code, geomType, item)
          if (code === 'building_area') {
            const measurement = item?.properties?.measurement
            feature.properties = {
              ...feature.properties,
              label: '建筑面积',
              area: measurement,
              color: '#22C55E',
              opacity: 0.3,
            }
          }
          return feature
        }),
      },
    }
  }
  return result
}

/**
 * grouped → 土石方数据。
 *
 * @param {object|null|undefined} grouped - 按 code 聚合的指标
 * @returns {object|null}
 */
export function buildEarthworkData(grouped) {
  const entry = grouped?.earthwork_volume
  if (!entry) return null
  return {
    cutFillZones: (entry.geometry ?? []).map((item) => ({
      ...item.properties,
      geometry: { type: 'Polygon', coordinates: item.coordinates },
    })),
    volumeSummary: entry.volumeSummary,
    comparisonIndicators: entry.comparisonIndicators
      ? [entry.comparisonIndicators]
      : [],
  }
}

/**
 * 对比指标下拉选项。
 *
 * @param {object|null|undefined} grouped
 * @returns {Array<{label: string, value: string}>}
 */
export function buildIndicatorOptions(grouped) {
  if (!grouped) return []
  return Object.keys(grouped)
    .filter((code) => code !== 'potree' && INDICATOR_CODE_TO_OPTION[code])
    .map((code) => INDICATOR_CODE_TO_OPTION[code])
}

/**
 * 风机基础图层数据。
 *
 * 关键：返回 potree，供钢筋按层加载点云。
 *
 * @param {object} grouped
 * @returns {{potree: object|null, earthwork: object|null, dimension: object|null, rebar: object|null}}
 */
export function buildFoundationData(grouped) {
  return {
    potree: grouped?.potree ?? null,
    earthwork: grouped?.earthwork_volume ?? null,
    dimension: grouped?.struct_dim ?? null,
    rebar: grouped?.rebar ?? null,
  }
}

/**
 * 从基坑尺寸 geometry 取出半径、高度对照。
 *
 * @param {object|null|undefined} entry - struct_dim 指标条目
 * @returns {{
 *   radius: object,
 *   height: object,
 *   surveypointStatus: string,
 *   unit: string,
 * }|null} 指标卡数据；条目缺失时为 null
 */
export function buildDimensionCardStats(entry) {
  if (!entry) return null
  const features = {}
  for (const item of entry.geometry ?? []) {
    const type = item?.properties?.featureType
    if (type) features[type] = item.properties
  }
  const overall = entry.comparisonIndicators ?? entry.comparisonIndicator ?? {}
  return {
    radius: features.radiusLine ?? {},
    height: features.heightLine ?? {},
    surveypointStatus: overall.surveypointStatus ?? '',
    unit: overall.unit ?? 'm',
  }
}