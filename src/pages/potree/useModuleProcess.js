/**
 * 点云页模块编排：名称 / 工序拉取、默认选中、工序成果加载。
 */

import { computed, nextTick, ref } from 'vue'
import { ElMessage } from 'element-plus'
import * as api from '@/api/modules/pointcloud'
import * as projectApi from '@/api/modules/project'
import * as XLSX from 'xlsx'
import {
  applyDefaultPathProcess,
  applyDefaultProcessOnPathChange,
  applyDefaultIndicator,
  buildTaskEntityOptions,
  buildTaskProcessOptions,
  getSelectOptionLabel,
  hasSelectValue,
} from '@/utils/potreeDefaultSelection.js'
import {
  EMPTY_CLOUD_HINT,
  FOUNDATION_POINT_CLOUD_URL,
  buildFoundationData,
  buildIndicatorOptions,
  buildRoadData,
  canSplitCompare,
  getSplitCompareNames,
  getSplitCompareUrls,
  listPotreeMetadataUrls,
  parseApiData,
  selectCloudUrls,
  selectDisplayDataGroup,
} from './processData.js'
import {
  computeFeatureCenter,
  getActiveCamera,
  project,
} from './overlayInteraction.js'

const SURVEY_PANEL_INDICATORS = new Set([
  'road_width',
  'road_thickness',
  'longitudinal_elevation',
  'enclosure_length',
])
/**
 * 需要在下拉框中隐藏的实体名称配置。
 * 后续需要隐藏其他模块的数据，直接往对应数组里加字符串即可。
 */
const HIDDEN_ENTITY_CONFIG = {
  road: ['X19'],         // 道路：隐藏 X19
  foundation: [],        // 风机基础：暂无隐藏
  lifting: [],           // 吊装平台：暂无隐藏
  booster: [],           // 升压站：暂无隐藏
}

// 风机基础土石方接口的点云、土石方和基坑尺寸统一取当前展示数据组。
const EARTHWORK_GROUP_INDEX = 0
const EARTHWORK_POINT_CLOUD_CODES = new Set(['potree'])
const EARTHWORK_RENDER_CODES = new Set(['earthwork_volume', 'struct_dim'])

/**
 * 升压站建筑物名称 → 后端 buildCode。
 * 编码格式为大写 S + 两位数字，例如危废间对应 S05。
 */
const SUBSTATION_BUILD_CODE_MAP = {
  '整站场地平整': 'S01',
  '综合楼': 'S02',
  '生产楼': 'S03',
  '附属用房': 'S04',
  '附属用房（水泵房）': 'S04',
  '危废间': 'S05',
  '事故油池': 'S06',
  '站内道路': 'S07',
  '主变及构架': 'S08',
  'SVG': 'S09',
  '站用变': 'S10',
  '出线构架': 'S11',
  '避雷针': 'S12',
  '围墙': 'S13',
  '绿化': 'S14',
}

/**
 * 将道路设计接口中以 JSON 字符串返回的字段解析为对象 / 数组。
 *
 * @param {object} response - getRoadDesignData 接口响应
 * @returns {object} 解析后的响应副本
 */
const parseRoadDesignJson = (value, fieldName) => {
  if (value && typeof value === 'object') return value
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    return JSON.parse(value)
  } catch (error) {
    console.warn(`[getRoadDesignData] ${fieldName} JSON 解析失败`, error)
    return null
  }
}

/**
 * 将道路设计接口中以 JSON 字符串返回的字段解析为对象 / 数组。
 *
 * @param {object} response - getRoadDesignData 接口响应
 * @returns {object} 解析后的响应副本
 */
const normalizeRoadTypeResponse = (response) => {
  if (!response || typeof response !== 'object' || Array.isArray(response)) return null

  // 接口可能直接返回道路设计对象，也可能由统一响应层包装为 { code, data }。
  const hasBusinessCode = Object.prototype.hasOwnProperty.call(response, 'code')
  if (hasBusinessCode && ![200, 1, 0].includes(Number(response.code))) {
    console.warn('[getRoadDesignData] 接口业务状态异常', {
      code: response.code,
      message: response.message ?? response.msg,
      response,
    })
    return null
  }

  const source = response.data && typeof response.data === 'object'
    ? response.data
    : (!hasBusinessCode ? response : null)
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null

  const normalizedData = { ...source }
  ;['constructionSequence', 'ditchDesign', 'culvertDesign'].forEach((field) => {
    if (typeof normalizedData[field] === 'string') {
      normalizedData[field] = parseRoadDesignJson(normalizedData[field], field)
    }
  })

  // 统一输出为 { data: 道路设计对象 }，兼容直接返回和包装返回两种接口形态。
  return { ...response, data: normalizedData }
}

const ROAD_DESIGN_PROCESS_CONFIG = [
  { name: '挡墙', key: 'retainingWall' },
  { name: '边沟', key: 'ditch' },
  { name: '涵洞', key: 'culvert' },
]

const EMPTY_ROAD_DESIGN_TOTAL = () => ({
  count: 0,
  length: 0,
  height: 0,
  engineeringQuantity: 0,
})

const normalizeRoadNo = (value) => String(value ?? '').trim().toUpperCase()

/** 空值按 0 计算，兼容数字字符串。 */
const roadDesignNumber = (value) => {
  if (value == null || value === '') return 0
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

/**
 * 对当前道路匹配到的设计记录求长度、高度、工程量合计。
 *
 * @param {Array<object>} rows - 当前道路记录
 * @param {(row: object) => *} getHeight - 高度字段读取器
 * @param {(row: object) => *} getQuantity - 工程量字段读取器
 * @returns {object} 统计结果
 */
const sumRoadDesignRows = (rows, getHeight, getQuantity) => ({
  count: rows.length,
  length: rows.reduce((total, row) => total + roadDesignNumber(row?.length), 0),
  height: rows.reduce((total, row) => total + roadDesignNumber(getHeight(row)), 0),
  engineeringQuantity: rows.reduce(
    (total, row) => total + roadDesignNumber(getQuantity(row)),
    0,
  ),
})

/**
 * 解析挡墙 Excel 第二个工作表，并按道路编号汇总。
 * 列顺序依据《挡墙设计数据录入模板.xlsx》道路挡墙工程量工作表：
 * A 道路编号、E 长度、F（离地）防护高度、G 材料工程量。
 *
 * @param {string} filePath - retaining_wall_file_path
 * @param {string} roadName - 当前道路编号
 * @returns {Promise<object>} 当前道路挡墙统计
 */
const fetchRetainingWallSummary = async (filePath, roadName) => {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { ...EMPTY_ROAD_DESIGN_TOTAL(), available: false }
  }

  const response = await fetch(filePath)
  if (!response.ok) throw new Error(`挡墙文件下载失败：HTTP ${response.status}`)

  const workbook = XLSX.read(await response.arrayBuffer(), { type: 'array' })
  const sheetName = workbook.SheetNames.find((name) => name === '道路挡墙工程量')
    || workbook.SheetNames[1]
  const worksheet = sheetName ? workbook.Sheets[sheetName] : null
  if (!worksheet) return { ...EMPTY_ROAD_DESIGN_TOTAL(), available: false }

  const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' })
  const targetRoadNo = normalizeRoadNo(roadName)
  const matchedRows = rows.slice(1).filter((row) =>
    normalizeRoadNo(row?.[0]) === targetRoadNo,
  )

  return {
    available: true,
    count: matchedRows.length,
    length: matchedRows.reduce((total, row) => total + roadDesignNumber(row?.[4]), 0),
    height: matchedRows.reduce((total, row) => total + roadDesignNumber(row?.[5]), 0),
    engineeringQuantity: matchedRows.reduce(
      (total, row) => total + roadDesignNumber(row?.[6]),
      0,
    ),
  }
}

/**
 * 汇总边沟、涵洞 JSON 数据和挡墙 Excel 数据，只保留当前道路的记录。
 *
 * @param {object} designData - getRoadDesignData.data
 * @param {string} roadName - 当前道路编号
 * @returns {Promise<object>} 三类工序的设计统计
 */
const buildRoadDesignSummary = async (designData, roadName) => {
  const targetRoadNo = normalizeRoadNo(roadName)
  const ditchTypes = designData?.ditchDesign?.ditchTypeList
  const ditchRows = (Array.isArray(ditchTypes) ? ditchTypes : []).flatMap((type) =>
    (Array.isArray(type?.ditchList) ? type.ditchList : [])
      .filter((item) => normalizeRoadNo(item?.roadNo) === targetRoadNo)
      .map((item) => ({
        ...item,
        _designHeight: item?.height ?? item?.designHeight ?? type?.designHeight,
        _designQuantity: item?.materialQuantity
          ?? item?.engineeringQuantity
          ?? item?.volume
          ?? item?.quantity
          ?? item?.totalVolume,
      })),
  )

  const culvertList = designData?.culvertDesign?.culvertList
  const culvertRows = (Array.isArray(culvertList) ? culvertList : [])
    .filter((item) => normalizeRoadNo(item?.roadNo) === targetRoadNo)

  let retainingWall = EMPTY_ROAD_DESIGN_TOTAL()
  try {
    retainingWall = await fetchRetainingWallSummary(
      designData?.retaining_wall_file_path,
      roadName,
    )
  } catch (error) {
    // 挡墙文件无法访问或解析失败时明确标记不可用，不插入挡墙工序；不影响边沟、涵洞。
    retainingWall = { ...EMPTY_ROAD_DESIGN_TOTAL(), available: false }
    console.warn('[getRoadDesignData] 挡墙文件解析失败：', roadName, error)
  }

  return {
    retainingWall,
    ditch: sumRoadDesignRows(
      ditchRows,
      (row) => row?._designHeight,
      (row) => row?._designQuantity,
    ),
    culvert: sumRoadDesignRows(
      culvertRows,
      (row) => row?.height ?? row?.designHeight ?? row?.diameter,
      (row) => row?.materialQuantity
        ?? row?.engineeringQuantity
        ?? row?.volume
        ?? row?.quantity
        ?? row?.totalVolume,
    ),
  }
}

/**
 * 判断 callBackDTOList 是否为"多组"结构（风机基础土石方工序）。
 *
 * @param {*} list - callBackDTOList
 * @returns {boolean} 二维数组且至少有一组含 earthwork_volume
 */
const isEarthworkMultiGroup = (list) =>
  Array.isArray(list)
  && list.length > 0
  && list.every((group) => Array.isArray(group))
  && list.some((group) => group.some((item) => item?.code === 'earthwork_volume'))

/**
 * 从多组数据中取指定下标的一组。
 *
 * @param {Array<Array>} groups - callBackDTOList
 * @param {number} index - 目标组下标
 * @returns {Array} 指定数据组，不存在时返回空数组
 */
const pickGroup = (groups, index) =>
  Array.isArray(groups) && Array.isArray(groups[index]) ? groups[index] : []

/**
 * 按 code 过滤指定数据组。
 *
 * @param {Array} items - 指定数据组
 * @param {Set<string>} codes - 允许的 code
 * @returns {Array} 过滤结果
 */
const pickItemsByCode = (items, codes) =>
  Array.isArray(items) ? items.filter((item) => codes.has(item?.code)) : []

/**
 * 风机基础土石方工序数据归一化：
 *   - 点云 (potree) 和渲染数据 (earthwork_volume / struct_dim) 均只取第 0 组
 *   - 归一化后 callBackDTOList 为扁平数组，与普通工序结构一致
 *
 * 非土石方结构（扁平数组 / 空 / null）原样返回，不影响其他工序。
 *
 * @param {object} res - getDeviceData 响应
 * @returns {object} 归一化后的响应
 */
const normalizeEarthworkResponse = (res) => {
  const rawList = res?.data?.processCurrentData?.callBackDTOList
  if (!isEarthworkMultiGroup(rawList)) return res

  // 多组时优先取 is_show_data=2 的整组；只有一组或没有标记时沿用原有兜底规则。
  const selected = selectDisplayDataGroup(rawList)
  const targetGroup = selected.length && selected.every((item) => !Array.isArray(item))
    ? selected
    : pickGroup(rawList, EARTHWORK_GROUP_INDEX)
  const merged = [
    ...pickItemsByCode(targetGroup, EARTHWORK_POINT_CLOUD_CODES),
    ...pickItemsByCode(targetGroup, EARTHWORK_RENDER_CODES),
  ]

  return {
    ...res,
    data: {
      ...res.data,
      processCurrentData: {
        ...res.data.processCurrentData,
        callBackDTOList: merged,
      },
    },
  }
}

export function useModuleProcess(options) {
  const { currentPageType, route, viewerApi, layersApi, popupApi } = options

  const selectedEntity = ref(null)
  const selectedProcess = ref(null)
  const selectedIndicator = ref(null)
  const beforeCloudActive = ref(false)
  const afterCloudActive = ref(false)
  const existTaskData = ref(null)
  const substationRoadTaskData = ref(null)
  const filterBarHold = ref(null)
  const foundationData = ref(null)
  const currentGroupedData = ref(null)
  const splitCompareActive = ref(false)

  let roadData = {}
  // 当前道路设计数据缓存及对应统计；工序是否补充由当前道路的实际设计记录决定。
  const roadTypeResponseCache = new Map()
  const roadTypeRequestCache = new Map()
  const roadDesignSummary = ref(null)
  let moduleEnterSeq = 0
  let processLoadSeq = 0

  const getRoadData = () => roadData
  const getEntityDisplayName = () =>
    getSelectOptionLabel(entityOptions, selectedEntity.value)

  const getCurrentEntityKey = () => {
    if (!selectedEntity.value) return null
    return `${currentPageType.value}::${selectedEntity.value}`
  }

  const getFallbackPotreeUrl = () => {
    if (currentPageType.value === 'road') return null
    return FOUNDATION_POINT_CLOUD_URL
  }

  /**
   * 组装道路工序成果请求参数。
   * 调度数据按项目 + 路段名 + 工序查询，roadType 仅在图层跳转带入时透传。
   *
   * @returns {{roadType: *|null, roadSectionName: string|null}} 请求参数
   */
  const getRoadRequestParams = () => {
    const roadName = selectedEntity.value ?? null
    const queryRoadType = route.query.roadName === roadName
      ? route.query.roadType
      : null
    return {
      roadType: queryRoadType ?? null,
      roadSectionName: roadName,
    }
  }

  /**
   * 当前模块的实体下拉选项（已根据配置隐藏指定项）。
   *
   * @returns {Array<{label: string, value: *}>} 实体选项
   */
  const entityOptions = computed(() => {
    // 1. 获取原始选项
    const options = buildTaskEntityOptions(existTaskData.value, currentPageType.value)

    // 2. 获取当前模块需要隐藏的名单
    const hiddenList = HIDDEN_ENTITY_CONFIG[currentPageType.value] ?? []

    // 3. 如果隐藏名单为空，直接返回全部
    if (!hiddenList.length) return options

    // 4. 过滤掉被隐藏的项（以 option.value 匹配，通常 targetName 就是 value）
    return options.filter((item) => !hiddenList.includes(item.value))
  })

  // 道路工序编码枚举；挡墙 / 边沟 / 涵洞仅在当前道路存在对应设计数据时显示。
  const roadProcessCodeMap = ref({})

  const findRoadProcessCode = (processName) => {
    // 优先使用设计工序枚举接口提供的权威编码。
    const enumCode = roadProcessCodeMap.value[processName]
    if (enumCode != null && enumCode !== '') return enumCode

    // 兼容施工任务列表中其他道路已经返回该工序的情况。
    const roadList = Array.isArray(existTaskData.value?.roadList)
      ? existTaskData.value.roadList
      : []
    for (const road of roadList) {
      const step = (road?.processList ?? []).find((item) =>
        String(item?.name ?? '').trim() === processName
        && item?.code != null
        && item.code !== '',
      )
      if (step) return step.code
    }

    // 最后尝试使用当前道路设计接口已返回的 constructionSequence。
    const sequence = roadTypeResponseCache.get(String(selectedEntity.value ?? '').trim())
      ?.data?.constructionSequence
    const matched = Array.isArray(sequence)
      ? sequence.find((item) => String(item?.step ?? '').trim() === processName)
      : null
    return matched?.roadProcessCode ?? null
  }

  const isBoosterStationRoad = computed(() =>
    currentPageType.value === 'booster' && selectedEntity.value === '站内道路',
  )

  const processOptions = computed(() => {
    if (!selectedEntity.value) return []

    // 升压站站内道路工序以专用接口返回的 substationList 为准。
    if (isBoosterStationRoad.value) {
      const list = Array.isArray(substationRoadTaskData.value?.substationList)
        ? substationRoadTaskData.value.substationList
        : []
      const roadTask = list.find((item) =>
        String(item?.targetName ?? '').trim() === '站内道路',
      )
      return (Array.isArray(roadTask?.processList) ? roadTask.processList : [])
        .filter((item) => item?.code != null && item?.name)
        .map((item) => ({ label: item.name, value: item.code }))
    }

    const options = buildTaskProcessOptions(
      existTaskData.value,
      currentPageType.value,
      selectedEntity.value,
    )
    if (currentPageType.value !== 'road') return options

    const summary = roadDesignSummary.value
    // null 表示尚未请求成功或请求失败，不能当作“当前道路没有设计数据”过滤工序。
    if (summary == null) return options

    const hasRoadDesignData = (name) => {
      const config = ROAD_DESIGN_PROCESS_CONFIG.find((item) => item.name === name)
      if (!config) return false
      const designSummary = summary?.[config.key]
      if (name === '挡墙' && designSummary?.available !== true) return false
      return Number(designSummary?.count) > 0
    }

    // 原施工任务工序始终完整保留，不因当前道路是否存在设计数据而过滤或替换。
    // 设计数据只负责补充原列表中缺失的挡墙 / 边沟 / 涵洞，且按名称去重。
    const labels = new Set(options.map((item) => String(item?.label ?? '').trim()))
    const additions = []

    ROAD_DESIGN_PROCESS_CONFIG.forEach(({ name }) => {
      if (!hasRoadDesignData(name) || labels.has(name)) return

      const code = findRoadProcessCode(name)
      if (code == null || code === '') {
        console.warn(`[道路工序补充] 当前道路存在“${name}”设计数据，但未能获取工序编码`, {
          roadName: selectedEntity.value,
          roadProcessCodeMap: roadProcessCodeMap.value,
        })
        return
      }

      // 仅当原施工任务列表没有该工序时，才追加设计数据工序。
      additions.push({ label: name, value: code, isDesignOnly: true })
      labels.add(name)
    })

    return [...options, ...additions]
  })

  /**
   * 道路基层 / 面层不进行土石方对比。
   * 工序名称来自施工任务列表，按名称判断，避免依赖后端工序编码。
   */
  const isRoadSurfaceProcess = computed(() => {
    if (currentPageType.value !== 'road') return false
    const processLabel = getSelectOptionLabel(processOptions, selectedProcess.value)
    return processLabel.includes('基层') || processLabel.includes('面层')
  })

  const indicatorOptions = computed(() => {
    let options = buildIndicatorOptions(currentGroupedData.value)

    // 道路挡墙工序（processCode=7）已经包含挡墙成果；
    // 后端可能只返回 wall_overlay，不一定返回 retaining_wall，
    // 因此按当前工序编码/名称判断，存在 wall_overlay 就隐藏重复选项。
    const isRoadRetainingWallProcess =
      currentPageType.value === 'road'
      && (
        String(selectedProcess.value) === '7'
        || getSelectOptionLabel(processOptions, selectedProcess.value).includes('挡墙')
      )
    if (isRoadRetainingWallProcess && currentGroupedData.value?.wall_overlay) {
      options = options.filter((option) => option.value !== 'wall_overlay')
    }

    return isRoadSurfaceProcess.value
      ? options.filter((option) => option.value !== 'earthwork')
      : options
  })

  const surveyPanelVisible = computed(() =>
    !!selectedIndicator.value
    && SURVEY_PANEL_INDICATORS.has(selectedIndicator.value),
  )

  const surveyPanelIndicator = computed(() => selectedIndicator.value ?? '')

  const surveyDataMap = {
    road_width: () => roadData.width,
    road_thickness: () => roadData.thickness,
    longitudinal_elevation: () => roadData.longitudinal_elevation,
    enclosure_length: () => roadData.enclosure_length,
  }

  const surveyPanelComparisonIndicator = computed(() => {
    const getter = surveyDataMap[selectedIndicator.value]
    return getter?.()?.comparisonIndicators?.[0] ?? null
  })

  const surveyPanelFeatures = computed(() => {
    const getter = surveyDataMap[selectedIndicator.value]
    return getter?.()?.geojson?.features ?? []
  })

  /**
   * 当前工序有效点云条数。
   *
   * @returns {number} metadata 地址数量
   */
  const potreeUrlCount = computed(() =>
    listPotreeMetadataUrls(currentGroupedData.value?.potree?.output_files)
      .length,
  )

  const beforeCloudDisabled = computed(() => potreeUrlCount.value < 1)
  const afterCloudDisabled = computed(() => potreeUrlCount.value < 2)

  /**
   * 按 output_files 条数套用施工前 / 施工后勾选。
   * 1 条勾选施工前；不少于 2 条勾选施工后；preferBefore 时勾选施工前。
   *
   * @param {string[]|undefined|null} files - potree.output_files
   * @param {boolean} [preferBefore=false] - 为 true 时优先勾选施工前
   * @returns {void}
   */
  const syncCloudOverlaySelection = (files, preferBefore = false) => {
    const count = listPotreeMetadataUrls(files).length
    if (preferBefore && count >= 1) {
      beforeCloudActive.value = true
      afterCloudActive.value = false
      return
    }
    beforeCloudActive.value = count === 1
    afterCloudActive.value = count >= 2
  }

  /**
   * 清空施工前 / 施工后勾选。
   *
   * @returns {void}
   */
  const clearCloudOverlaySelection = () => {
    beforeCloudActive.value = false
    afterCloudActive.value = false
  }

  /**
   * 按施工前 / 施工后勾选同步点云显隐，可叠加；仅切 visible 与按需懒加载，不销毁点云也不动矢量层。
   *
   * @returns {void}
   */
  const applyCloudOverlay = () => {
    const files = currentGroupedData.value?.potree?.output_files
    const allUrls = listPotreeMetadataUrls(files)
    if (!allUrls.length) {
      viewerApi.unloadPointCloud()
      viewerApi.cloudEmptyHint.value = EMPTY_CLOUD_HINT
      return
    }
    const selected = selectCloudUrls(files, {
      before: beforeCloudActive.value,
      after: afterCloudActive.value,
    })
    viewerApi.cloudEmptyHint.value = ''
    viewerApi.loadPointCloudGroup(
      selected,
      () => {
        viewerApi.setLastCloudRoadKey(getCurrentEntityKey())
      },
      { groupUrls: allUrls },
    )
  }

  /**
   * 切换施工前或施工后点云显隐；分屏开启时先退出，不联动矢量钢筋显隐。
   *
   * @param {'before'|'after'} which - 目标勾选
   * @returns {void}
   */
  const toggleCloudOverlay = (which) => {
    if (which === 'before') {
      if (beforeCloudDisabled.value) return
      beforeCloudActive.value = !beforeCloudActive.value
    } else {
      if (afterCloudDisabled.value) return
      afterCloudActive.value = !afterCloudActive.value
    }
    if (splitCompareActive.value) forceExitSplitCompare()
    applyCloudOverlay()
  }

  /**
   * 根据当前道路编号请求新道路设计接口，解析三类附加工序的设计数据。
   *
   * @returns {Promise<object|null>} 解析后的道路设计数据
   */
  const loadRoadDesignData = async () => {
    const roadName = String(selectedEntity.value ?? '').trim()
    if (currentPageType.value !== 'road' || !roadName) {
      roadDesignSummary.value = null
      return null
    }

    const cached = roadTypeResponseCache.get(roadName)
    if (cached) {
      roadDesignSummary.value = cached.roadDesignSummary
      return cached
    }

    const pending = roadTypeRequestCache.get(roadName)
    if (pending) return pending

    const request = (async () => {
      try {
        const response = await api.getRoadDesignData({
          projectId: route.query.projectId,
          roadSection: roadName,
        }, { __silentBusinessError: true })
        const normalized = normalizeRoadTypeResponse(response)
        if (!normalized?.data) {
          console.warn('[getRoadDesignData] 响应结构无效，保留原始道路工序选项', {
            projectId: route.query.projectId,
            roadSection: roadName,
            response,
          })
          return null
        }

        const summary = await buildRoadDesignSummary(normalized.data, roadName)
        const result = {
          ...normalized,
          roadDesignSummary: summary,
        }
        roadTypeResponseCache.set(roadName, result)
        if (String(selectedEntity.value ?? '').trim() === roadName) {
          roadDesignSummary.value = summary
        }
        console.groupCollapsed('[getRoadDesignData] 当前道路设计数据统计')
        console.log('道路编号：', roadName)
        console.log('挡墙：', summary.retainingWall)
        console.log('边沟：', summary.ditch)
        console.log('涵洞：', summary.culvert)
        console.groupEnd()
        return result
      } catch (error) {
        console.error('[getRoadDesignData] 请求道路设计数据失败：', {
          projectId: route.query.projectId,
          roadSection: roadName,
          error,
        })
        if (String(selectedEntity.value ?? '').trim() === roadName) {
          roadDesignSummary.value = null
        }
        return null
      } finally {
        roadTypeRequestCache.delete(roadName)
      }
    })()

    roadTypeRequestCache.set(roadName, request)
    return request
  }

  const fetchRoadProcessData = (processCode, overrides = {}) => {
    const { roadType, roadSectionName } = getRoadRequestParams()
    return api.getRoadData({
      projectId: route.query.projectId,
      roadType,
      roadSectionName,
      processCode,
      previousProcessFlag: true,
      ...overrides,
    }, { __silentBusinessError: true })
  }

  /**
   * 请求风机基础工序成果。
   * 现在原接口已经返回了完整的 subIndicators，无需额外拼装。
   *
   * ★ 土石方工序：接口返回的 callBackDTOList 是多组二维数组，
   *   点云(potree) 与渲染数据(earthwork_volume / struct_dim) 分属不同组，
   *   这里统一归一化后再交给下游 parseApiData，其余工序原样返回。
   *
   * @param {number|string} processCode - 工序编码
   * @param {string|null} [deviceName] - 风机编号，默认当前选中实体
   * @returns {Promise<object>} 接口响应（土石方已归一化）
   */
  const fetchFoundationProcessData = async (processCode, deviceName = selectedEntity.value) => {
    const rawProjectId = route.query.projectId
    const projectId = Number(rawProjectId)
    const rawCode = Number(processCode)
    const res = await api.getDeviceData({
      projectId: Number.isFinite(projectId) ? projectId : rawProjectId,
      deviceName: deviceName,
      processCode: Number.isFinite(rawCode) ? rawCode : processCode,
      previousProcessFlag: true,
    })
    return normalizeEarthworkResponse(res)
  }

  /**
   * 请求吊装平台工序成果。点云与土石方均来自该接口的 callBackDTOList。
   *
   * @param {number|string} processCode - 工序编码
   * @returns {Promise<object>} 接口响应
   */
  const fetchHoistProcessData = (processCode) => {
    const rawProjectId = route.query.projectId
    const projectId = Number(rawProjectId)
    const rawCode = Number(processCode)
    return api.getHoistData({
      projectId: Number.isFinite(projectId) ? projectId : rawProjectId,
      platformName: selectedEntity.value,
      processCode: Number.isFinite(rawCode) ? rawCode : processCode,
      previousProcessFlag: true,
    })
  }

  /**
   * 请求升压站建筑物工序成果。
   * buildCode 按建筑物名称映射为 S01、S02 ... 格式的字符串编码。
   *
   * @param {number|string} processCode - 工序编码
   * @returns {Promise<object>} 接口响应
   */
  const fetchBoosterProcessData = (processCode) => {
    // 升压站内所有建筑物（包括站内道路 S07）统一走升压站成果接口；
    // 站内道路暂不请求上一工序数据，previousProcessFlag 传 false。
    const rawProjectId = route.query.projectId
    const projectId = Number(rawProjectId)
    const rawCode = Number(processCode)
    return api.getSubstationData({
      projectId: Number.isFinite(projectId) ? projectId : rawProjectId,
      buildCode: SUBSTATION_BUILD_CODE_MAP[selectedEntity.value],
      processCode: Number.isFinite(rawCode) ? rawCode : processCode,
      previousProcessFlag: isBoosterStationRoad.value ? false : true,
    })
  }

  /**
   * 按当前模块请求工序成果。
   *
   * @param {number|string} processCode - 工序编码
   * @returns {Promise<object|null>} 对应模块接口响应
   */
  const fetchModuleProcessData = async (processCode) => {
    const page = currentPageType.value
    if (page === 'road') return fetchRoadProcessData(processCode)
    if (page === 'foundation') return fetchFoundationProcessData(processCode)
    if (page === 'lifting') return fetchHoistProcessData(processCode)
    if (page === 'booster') return fetchBoosterProcessData(processCode)
    return null
  }

  /**
   * 将当前道路对应附加工序的设计长度写入长度类指标，供白色指标面板展示。
   * 其余高度、工程量统计仍完整保留在 roadData.designSummary 中。
   *
   * @param {object} grouped - 当前工序成果分组
   * @returns {void}
   */
  const applyRoadDesignLengthToGrouped = (grouped) => {
    if (currentPageType.value !== 'road') return

    const processName = getSelectOptionLabel(processOptions, selectedProcess.value)
    const config = ROAD_DESIGN_PROCESS_CONFIG.find((item) => item.name === processName)
    const summary = config ? roadDesignSummary.value?.[config.key] : null
    if (!summary || Number(summary.count) <= 0) return

    const targetCode = processName === '挡墙' && grouped?.retaining_wall
      ? 'retaining_wall'
      : grouped?.wall_length
        ? 'wall_length'
        : grouped?.center_offset
          ? 'center_offset'
          : 'wall_length'
    if (!grouped[targetCode]) {
      grouped[targetCode] = {
        code: targetCode,
        name: '长度',
        comparisonIndicators: {},
        geometry: [],
        output_files: [],
      }
    }

    const entry = grouped[targetCode]
    const stats = entry.comparisonIndicators ?? entry.comparisonIndicator
    if (Array.isArray(stats)) {
      entry.comparisonIndicators = stats.map((item) => ({
        ...item,
        designValue: summary.length,
        lengthUnit: item?.lengthUnit ?? item?.unit ?? 'm',
      }))
    } else {
      entry.comparisonIndicators = {
        ...(stats && typeof stats === 'object' ? stats : {}),
        designValue: summary.length,
        lengthUnit: stats?.lengthUnit ?? stats?.unit ?? 'm',
      }
    }
  }

  /**
   * 仅由道路设计数据补充的工序没有独立施工成果：
   * 保留当前道路已经加载的点云，只替换指标数据为设计长度。
   *
   * @returns {void}
   */
  const applyDesignOnlyRoadProcess = () => {
    const processName = getSelectOptionLabel(processOptions, selectedProcess.value)
    const config = ROAD_DESIGN_PROCESS_CONFIG.find((item) => item.name === processName)
    const summary = config ? roadDesignSummary.value?.[config.key] : null
    if (!summary || Number(summary.count) <= 0) return

    // 仅当当前点云确实属于当前道路时才复用，避免切换道路后误用上一条道路的点云。
    const keepCurrentCloud = viewerApi.getLastCloudRoadKey?.() === getCurrentEntityKey()
    const previousPotree = keepCurrentCloud
      ? currentGroupedData.value?.potree ?? null
      : null
    const grouped = {
      ...(previousPotree ? { potree: previousPotree } : {}),
      wall_length: {
        code: 'wall_length',
        name: '长度',
        comparisonIndicators: {
          designValue: summary.length,
          lengthUnit: 'm',
        },
        geometry: [],
        output_files: [],
      },
    }

    currentGroupedData.value = grouped
    roadData = buildRoadData(grouped)
    roadData.designSummary = roadDesignSummary.value
    foundationData.value = buildFoundationData(grouped)
    if (!previousPotree) clearCloudOverlaySelection()
    // 不调用 applyParsedProcessData，避免重新加载 / 清空当前点云。
    applyDefaultIndicator(moduleSelection.value)
    if (!previousPotree && !viewerApi.hasPointCloud()) {
      viewerApi.cloudEmptyHint.value = EMPTY_CLOUD_HINT
    } else {
      viewerApi.cloudEmptyHint.value = ''
    }
  }

  const applyParsedProcessData = (grouped, potreeUrl) => {
    applyRoadDesignLengthToGrouped(grouped)
    currentGroupedData.value = grouped
    roadData = buildRoadData(grouped)
    // 将当前道路三类附加工序的完整设计统计挂在道路数据上，长度 / 高度 / 工程量均保留。
    roadData.designSummary = roadDesignSummary.value
    foundationData.value = buildFoundationData(grouped)

    const files = grouped?.potree?.output_files
    const preferBefore = currentPageType.value === 'foundation'
      && !!foundationData.value?.rebar
      && !!foundationData.value?.potree
    syncCloudOverlaySelection(files, preferBefore)
    if (listPotreeMetadataUrls(files).length) {
      applyCloudOverlay()
      return
    }

    clearCloudOverlaySelection()
    const url = potreeUrl || getFallbackPotreeUrl()
    if (url) {
      viewerApi.cloudEmptyHint.value = ''
      viewerApi.loadPointCloud(url, () => {
        viewerApi.setLastCloudRoadKey(getCurrentEntityKey())
      })
      return
    }
    viewerApi.unloadPointCloud()
    viewerApi.cloudEmptyHint.value = EMPTY_CLOUD_HINT
  }

  const loadProcessData = async (seq, processCode) => {
    const res = await fetchModuleProcessData(processCode)
    if (seq !== processLoadSeq) return
    const { grouped, potreeUrl } = parseApiData(res)
    applyParsedProcessData(grouped, potreeUrl)
    applyDefaultIndicator(moduleSelection.value)
  }

  const handleProcessLoadError = (seq, entityKey, err) => {
    if (seq !== processLoadSeq) return
    ElMessage.error('获取工序数据失败')
    console.error('[applyModuleProcess]', err)
    selectedIndicator.value = null
    roadData = {}
    currentGroupedData.value = null
    clearCloudOverlaySelection()
    const fallback = getFallbackPotreeUrl()
    if (fallback) {
      viewerApi.loadPointCloud(fallback, () => {
        viewerApi.setLastCloudRoadKey(entityKey)
      })
      return
    }
    viewerApi.cloudEmptyHint.value = EMPTY_CLOUD_HINT
  }

  const resetCloudIfEntityChanged = (entityKey) => {
    if (entityKey && entityKey === viewerApi.getLastCloudRoadKey()) return
    viewerApi.clearSavedCamera()
    if (viewerApi.hasPointCloud()) viewerApi.unloadPointCloud()
  }

  /**
   * 按当前工序 output_files 判断能否分屏。
   *
   * @returns {boolean} 有效点云不少于 2 条时为 true
   */
  const splitCompareEnabled = computed(() =>
    canSplitCompare(currentGroupedData.value?.potree?.output_files),
  )

  /**
   * 分屏角标：施工前 / 施工后对应的点云目录名。
   *
   * @returns {{before: string, after: string}} 从 output_files 截取的最后一段
   */
  const splitCompareNames = computed(() =>
    getSplitCompareNames(currentGroupedData.value?.potree?.output_files),
  )

  /**
   * 关掉分屏。清理施工前副屏钢筋线并销毁副屏，不重建主屏矢量层。
   *
   * @returns {void}
   */
  const forceExitSplitCompare = () => {
    if (!splitCompareActive.value && !viewerApi.isSplitCompareActive?.()) return
    splitCompareActive.value = false
    layersApi.clearBeforeRebarLines?.()
    viewerApi.exitSplitCompare()
  }

  /**
   * 退出分屏，并按施工前 / 施工后勾选恢复点云。
   *
   * @returns {Promise<void>}
   */
  const exitSplitCompareAndRestore = async () => {
    forceExitSplitCompare()
    applyCloudOverlay()
  }

  /**
   * 打开或关闭施工前后分屏。
   *
   * @returns {Promise<void>}
   */
  const onSplitCompareToggle = async () => {
    if (splitCompareActive.value) {
      await exitSplitCompareAndRestore()
      return
    }
    const urls = getSplitCompareUrls(
      currentGroupedData.value?.potree?.output_files,
    )
    if (!urls) return
    splitCompareActive.value = true
    await nextTick()
    const ok = await viewerApi.enterSplitCompare(urls)
    if (ok) {
      layersApi.syncRebarLines?.()
      return
    }
    viewerApi.exitSplitCompare()
    splitCompareActive.value = false
    ElMessage.warning('施工前点云无法加载，无法分屏')
  }

  const applyModuleProcess = async (processCode) => {
    forceExitSplitCompare()
    const seq = ++processLoadSeq
    layersApi.clearAllLayers()
    popupApi.close()
    viewerApi.cloudEmptyHint.value = ''
    if (!hasSelectValue(processCode) || !selectedEntity.value) {
      selectedIndicator.value = null
      clearCloudOverlaySelection()
      viewerApi.unloadPointCloud()
      roadData = {}
      currentGroupedData.value = null
      return
    }
    const entityKey = getCurrentEntityKey()
    resetCloudIfEntityChanged(entityKey)
    try {
      if (currentPageType.value === 'road') {
        const selectedOption = processOptions.value.find(
          (item) => String(item.value) === String(processCode),
        )
        if (selectedOption?.isDesignOnly) {
          if (!roadDesignSummary.value) await loadRoadDesignData()
          if (seq !== processLoadSeq) return
          applyDesignOnlyRoadProcess()
          return
        }

        await loadRoadDesignData()
        if (seq !== processLoadSeq) return
      }
      await loadProcessData(seq, processCode)
    } catch (err) {
      handleProcessLoadError(seq, entityKey, err)
    }
  }

  const findQueryEntityOption = (options) => {
    const { roadName, targetName } = route.query
    const name = currentPageType.value === 'road' ? roadName : targetName
    if (!name) return null
    return options.find((item) => item.value === name) ?? null
  }

  const resetCamera = () => viewerApi.clearSavedCamera()

  const onClearPath = () => {
    forceExitSplitCompare()
    clearCloudOverlaySelection()
    viewerApi.unloadPointCloud()
    currentGroupedData.value = null
    roadData = {}
    viewerApi.cloudEmptyHint.value = ''
  }

  const moduleSelection = computed(() => ({
    pathRef: selectedEntity,
    findPreferredPath: findQueryEntityOption,
    processRef: selectedProcess,
    indicatorRef: selectedIndicator,
    pathOptions: entityOptions,
    processOptions,
    indicatorOptions,
    applyProcess: applyModuleProcess,
    preload: async () => {
      if (currentPageType.value === 'road') await loadRoadDesignData()
    },
    applyIndicator: layersApi.applyIndicatorLayers,
    resetCamera,
    onClearPath,
  }))

  const onEntityChange = async (val) => {
    selectedEntity.value = val
    // applyDefaultProcessOnPathChange 会先执行 moduleSelection.preload，
    // 在那里统一请求当前道路设计数据，避免切换道路时重复发起同一请求。
    roadDesignSummary.value = null
    await applyDefaultProcessOnPathChange(moduleSelection.value, val)
  }

  const onProcessChange = async (val) => {
    selectedProcess.value = val
    await applyModuleProcess(val)
  }

  const onIndicatorChange = (val) => {
    selectedIndicator.value = val
    layersApi.applyIndicatorLayers(val)
  }

  const onProcessViewTabChange = async (mode) => {
    if (mode === 'split') {
      await onSplitCompareToggle()
      return
    }
    if (mode === 'before' || mode === 'after') toggleCloudOverlay(mode)
  }

  const loadExistTaskData = async () => {
    try {
      const res = await projectApi.getExistTaskData(route.query.projectId)
      if (res?.code !== 200) throw new Error(res?.msg || '获取施工任务失败')
      existTaskData.value = res.data ?? null
    } catch (err) {
      console.error('[loadExistTaskData]', err)
      existTaskData.value = null
      ElMessage.error('获取名称与工序失败')
    }
  }

  /**
   * 站内道路工序单独从升压站专用接口获取，不再使用固定工序枚举。
   *
   * @returns {Promise<void>}
   */
  const loadSubstationRoadTaskData = async () => {
    try {
      const projectId = route.query.projectId
      if (!projectId) throw new Error('缺少 projectId')
      const res = await api.getExistSubstationRoadTaskData(projectId)
      if (res?.code !== 200) {
        throw new Error(res?.msg || '获取站内道路施工任务失败')
      }
      substationRoadTaskData.value = res.data ?? null
    } catch (err) {
      console.error('[loadSubstationRoadTaskData]', err)
      substationRoadTaskData.value = null
      ElMessage.error('获取站内道路工序失败')
    }
  }

  /**
   * 进入模块时拉取名称 / 工序列表。
   *
   * @returns {Promise<void>}
   */
  const loadModuleMeta = async () => {
    await loadExistTaskData()
    if (currentPageType.value === 'booster') {
      await loadSubstationRoadTaskData()
    } else {
      substationRoadTaskData.value = null
    }
    if (currentPageType.value === 'road') {
      // 读取道路工序枚举，作为存在对应设计数据时补充工序的编码来源。
      try {
        const enumResponse = await projectApi.queryProcessCodeByDesignType(1)
        const raw = typeof enumResponse?.data === 'string'
          ? JSON.parse(enumResponse.data)
          : enumResponse?.data
        const codeMap = {}
        Object.entries(raw ?? {}).forEach(([code, name]) => {
          const numericCode = Number(code)
          if (name && Number.isFinite(numericCode)) codeMap[String(name).trim()] = numericCode
        })
        roadProcessCodeMap.value = codeMap
        console.log('[道路工序补充] 道路工序编码映射：', codeMap)
      } catch (error) {
        roadProcessCodeMap.value = {}
        console.warn('[道路工序补充] 获取道路工序编码失败，将尝试从现有道路任务中匹配', error)
      }
      roadTypeResponseCache.clear()
      roadTypeRequestCache.clear()
      roadDesignSummary.value = null
    } else {
      roadTypeResponseCache.clear()
      roadTypeRequestCache.clear()
      roadDesignSummary.value = null
      roadProcessCodeMap.value = {}
    }
  }

  /**
   * 筛选条当前展示快照。切模块时先冻住旧快照，避免先空再填。
   *
   * @returns {object} 传给 ModuleFilterBar 的值
   */
  const snapshotFilterBar = () => ({
    entityValue: selectedEntity.value,
    entityOptions: entityOptions.value.slice(),
    processValue: selectedProcess.value,
    processOptions: processOptions.value.slice(),
    processDisabled: !selectedEntity.value,
    indicatorValue: selectedIndicator.value,
    indicatorOptions: indicatorOptions.value.slice(),
    indicatorDisabled: !hasSelectValue(selectedProcess.value)
      || !indicatorOptions.value.length,
    beforeCloudActive: beforeCloudActive.value,
    afterCloudActive: afterCloudActive.value,
    beforeCloudDisabled: beforeCloudDisabled.value,
    afterCloudDisabled: afterCloudDisabled.value,
    splitCompareActive: splitCompareActive.value,
    splitCompareDisabled: !splitCompareEnabled.value,
  })

  /**
   * 冻住筛选条。已冻结时不覆盖，避免连点切模块时拍到空状态。
   *
   * @returns {void}
   */
  const freezeFilterBar = () => {
    if (filterBarHold.value) return
    const snap = snapshotFilterBar()
    if (!hasSelectValue(snap.entityValue) && !snap.entityOptions.length) return
    filterBarHold.value = snap
  }

  /**
   * 解除筛选条冻结，显示最新的实体 / 工序 / 指标。
   *
   * @returns {void}
   */
  const releaseFilterBar = () => {
    filterBarHold.value = null
  }

  /**
   * 筛选条展示数据：切模块加载期间用冻结快照，就绪后跟实时值。
   *
   * @returns {object} 传给 ModuleFilterBar 的当前展示值
   */
  const filterBar = computed(() => filterBarHold.value ?? snapshotFilterBar())

  const resetSceneForNavigation = () => {
    forceExitSplitCompare()
    processLoadSeq += 1
    layersApi.clearAllLayers()
    popupApi.close()
    selectedEntity.value = null
    selectedProcess.value = null
    selectedIndicator.value = null
    foundationData.value = null
    currentGroupedData.value = null
    roadDesignSummary.value = null
    roadData = {}
    clearCloudOverlaySelection()
    viewerApi.cloudLoading.value = false
    viewerApi.cloudEmptyHint.value = ''
    viewerApi.clearLastCloudRoadKey()
    viewerApi.clearSavedCamera()
    if (viewerApi.hasPointCloud()) viewerApi.unloadPointCloud()
  }

  const enterCurrentModule = async () => {
    const seq = ++moduleEnterSeq
    freezeFilterBar()
    resetSceneForNavigation()
    try {
      await loadModuleMeta()
      if (seq !== moduleEnterSeq) return
      await applyDefaultPathProcess(moduleSelection.value)
      if (seq !== moduleEnterSeq) return
      if (!entityOptions.value.length) {
        viewerApi.cloudEmptyHint.value = '暂无施工数据'
      }
    } finally {
      if (seq === moduleEnterSeq) releaseFilterBar()
    }
  }

  const onSurveyRowClick = (feature) => {
    if (!feature) {
      popupApi.close()
      return
    }
    const viewer = viewerApi.getViewer()
    const geom = feature.geometry
    if (!viewer || (geom?.type !== 'Point' && geom?.type !== 'LineString')) {
      return
    }
    const v3 = computeFeatureCenter(feature)
    if (!v3) return
    const cam = getActiveCamera(viewer)
    if (!cam) return
    const rect = viewer.renderer.domElement.getBoundingClientRect()
    const proj = project(v3, cam, rect.width, rect.height)
    if (proj.behind) return
    const ind = selectedIndicator.value
    popupApi.measurePopup.value = {
      visible: true,
      x: rect.left + proj.x,
      y: rect.top + proj.y,
      indicator: ind,
      stats: surveyDataMap[ind]?.()?.comparisonIndicators?.[0] ?? null,
      feature,
    }
    popupApi.startTracking(v3)
  }

  return {
    filterBar,
    selectedEntity,
    selectedProcess,
    selectedIndicator,
    beforeCloudActive,
    afterCloudActive,
    beforeCloudDisabled,
    afterCloudDisabled,
    entityOptions,
    processOptions,
    indicatorOptions,
    surveyPanelVisible,
    surveyPanelIndicator,
    surveyPanelComparisonIndicator,
    surveyPanelFeatures,
    currentGroupedData,
    foundationData,
    getRoadData,
    getEntityDisplayName,
    onSurveyRowClick,
    onEntityChange,
    onProcessChange,
    onIndicatorChange,
    onProcessViewTabChange,
    enterCurrentModule,
    splitCompareActive,
    splitCompareEnabled,
    splitCompareNames,
    onSplitCompareToggle,
  }
}