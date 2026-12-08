/**
 * 点云页模块编排：名称 / 工序拉取、默认选中、工序成果加载。
 */

import { computed, nextTick, ref } from 'vue'
import { ElMessage } from 'element-plus'
import * as api from '@/api/modules/pointcloud'
import * as projectApi from '@/api/modules/project'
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

// ★ 土石方：风机基础土石方工序返回的 callBackDTOList 是多组二维数组。
// 点云(potree) 与渲染数据(earthwork_volume / struct_dim) 可能分属不同组，
// 下面两个常量控制各自取哪一组；组数不够时自动回退到最后一组。
const EARTHWORK_POINT_CLOUD_GROUP_INDEX = 0   // 点云(potree) 取第几组
const EARTHWORK_RENDER_GROUP_INDEX = 1        // 渲染数据(earthwork_volume / struct_dim) 取第几组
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
 * 判断 callBackDTOList 是否为"多组"结构（风机基础土石方工序）。
 *
 * @param {*} list - callBackDTOList
 * @returns {boolean} 二维数组且至少有一组含 earthwork_volume
 */
/**
 * 将道路设计接口中以 JSON 字符串返回的字段解析为真正的数组 / 对象。
 * 解析失败时保留原值，便于在控制台查看后端原始数据。
 *
 * @param {object} response - getByRoadTypeId 接口响应
 * @returns {object} JSON 字段已解析的响应副本
 */
const normalizeRoadTypeResponse = (response) => {
  if (!response || typeof response !== 'object') return response

  const source = response.data
  if (!source || typeof source !== 'object') return response

  const jsonFields = [
    'verticalElevationByName',
    'constructionSequence',
    'earthworkVolumeByName',
  ]
  const normalizedData = { ...source }

  jsonFields.forEach((field) => {
    const value = normalizedData[field]
    if (typeof value !== 'string') return
    try {
      normalizedData[field] = JSON.parse(value)
    } catch (error) {
      console.warn(`[getByRoadTypeId] ${field} 不是有效 JSON 字符串，保留原始值`, error)
    }
  })

  const normalized = {
    ...response,
    data: normalizedData,
  }

  // 分字段打印解析结果，避免只看到折叠的整个响应对象时不容易确认解析是否生效。
  console.groupCollapsed('[getByRoadTypeId] 道路设计字段解析结果')
  console.log('verticalElevationByName：', normalizedData.verticalElevationByName)
  console.log('constructionSequence：', normalizedData.constructionSequence)
  console.log('earthworkVolumeByName：', normalizedData.earthworkVolumeByName)
  console.log('完整解析结果：', normalized)
  console.groupEnd()

  return normalized
}

const isEarthworkMultiGroup = (list) =>
  Array.isArray(list)
  && list.length > 0
  && list.every((group) => Array.isArray(group))
  && list.some((group) => group.some((item) => item?.code === 'earthwork_volume'))

/**
 * 取指定索引的数据组，越界时回退到最后一组。
 *
 * @param {Array<Array>} groups - callBackDTOList
 * @param {number} index - 目标索引
 * @returns {Array} 数据组
 */
const pickGroup = (groups, index) => {
  if (!groups.length) return []
  return groups[index] ?? groups[groups.length - 1] ?? []
}

/**
 * 按 code 过滤数据项。
 *
 * @param {Array} items - 数据组
 * @param {Set<string>} codes - 允许的 code
 * @returns {Array} 过滤结果
 */
const pickItemsByCode = (items, codes) =>
  Array.isArray(items) ? items.filter((item) => codes.has(item?.code)) : []

/**
 * 风机基础土石方工序数据归一化：
 *   - 点云 (potree) 取 EARTHWORK_POINT_CLOUD_GROUP_INDEX 组
 *   - 渲染数据 (earthwork_volume / struct_dim) 取 EARTHWORK_RENDER_GROUP_INDEX 组
 *   - 归一化后 callBackDTOList 为扁平数组，与普通工序结构一致
 *
 * 非土石方结构（扁平数组 / 空 / null）原样返回，不影响其他工序。
 *
 * @param {object} res - getDeviceData 响应
 * @returns {object} 归一化后的响应
 */
const normalizeEarthworkResponse = (res) => {
  const list = res?.data?.processCurrentData?.callBackDTOList
  if (!isEarthworkMultiGroup(list)) return res

  const pointCloudGroup = pickGroup(list, EARTHWORK_POINT_CLOUD_GROUP_INDEX)
  const renderGroup = pickGroup(list, EARTHWORK_RENDER_GROUP_INDEX)

  const merged = [
    ...pickItemsByCode(pointCloudGroup, EARTHWORK_POINT_CLOUD_CODES),
    ...pickItemsByCode(renderGroup, EARTHWORK_RENDER_CODES),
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
  const filterBarHold = ref(null)
  const foundationData = ref(null)
  const currentGroupedData = ref(null)
  const splitCompareActive = ref(false)

  let roadData = {}
  // 道路设计详情及新接口响应缓存：仅用于本阶段查看接口数据，不参与工序选项改动。
  let roadDesignDetail = null
  const roadTypeResponseCache = new Map()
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

  // 道路工程需要始终提供的三类附加工序。已有项保留原值，缺失项再补充。
  const REQUIRED_ROAD_PROCESSES = ['挡墙', '边沟', '涵洞']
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

  const processOptions = computed(() => {
    if (!selectedEntity.value) return []

    const options = buildTaskProcessOptions(
      existTaskData.value,
      currentPageType.value,
      selectedEntity.value,
    )
    if (currentPageType.value !== 'road') return options

    const labels = new Set(options.map((item) => String(item.label ?? '').trim()))
    const additions = []

    REQUIRED_ROAD_PROCESSES.forEach((name) => {
      if (labels.has(name)) return

      const code = findRoadProcessCode(name)
      if (code == null || code === '') {
        console.warn(`[道路工序补充] 未能获取“${name}”的工序编码，暂不添加`, {
          roadName: selectedEntity.value,
          roadProcessCodeMap: roadProcessCodeMap.value,
        })
        return
      }

      additions.push({ label: name, value: code })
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
    const options = buildIndicatorOptions(currentGroupedData.value)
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
   * 根据当前道路名称，从项目道路类型数据中找到对应 ID，并请求新接口。
   * 本阶段只将字符串 JSON 字段解析后输出到控制台，不改变现有工序下拉框和点云数据流程。
   *
   * @returns {Promise<object|null>} 解析后的道路设计数据
   */
  const loadRoadTypeDebugData = async () => {
    const roadName = String(selectedEntity.value ?? '').trim()
    if (currentPageType.value !== 'road' || !roadName) return null

    const cached = roadTypeResponseCache.get(roadName)
    if (cached) {
      console.log('[getByRoadTypeId] 命中缓存，已解析的道路设计数据：', cached)
      return cached
    }

    const roadTypes = Array.isArray(roadDesignDetail?.roadTypes)
      ? roadDesignDetail.roadTypes
      : []
    if (!roadTypes.length) {
      console.warn('[getByRoadTypeId] 项目道路类型数据为空，无法确定 roadTypeId', {
        roadName,
        roadDesignDetail,
      })
      return null
    }

    const isReconstructionRoad = roadName.toUpperCase().startsWith('G')
    const expectedDesc = isReconstructionRoad ? '改扩建道路' : '新建场内道路'
    const matchedRoadType = roadTypes.find((item) =>
      String(item?.roadTypeDesc ?? '').includes(expectedDesc),
    ) || roadTypes.find((item) =>
      Number(item?.roadType) === (isReconstructionRoad ? 3 : 1),
    )

    if (matchedRoadType?.id == null) {
      console.warn('[getByRoadTypeId] 未找到当前道路对应的 roadTypeId', {
        roadName,
        expectedDesc,
        roadTypes,
      })
      return null
    }

    try {
      const response = await api.getRoadTypeData({
        roadName,
        roadTypeId: matchedRoadType.id,
      })
      const normalized = normalizeRoadTypeResponse(response)
      roadTypeResponseCache.set(roadName, normalized)
      console.log('[getByRoadTypeId] JSON 化后的道路设计数据：', normalized)
      return normalized
    } catch (error) {
      // 新接口当前仅用于数据结构检查，失败时不能阻断原有道路工序数据加载。
      console.error('[getByRoadTypeId] 请求道路设计数据失败：', {
        roadName,
        roadTypeId: matchedRoadType.id,
        error,
      })
      return null
    }
  }

  const fetchRoadProcessData = (processCode) => {
    const { roadType, roadSectionName } = getRoadRequestParams()
    return api.getRoadData({
      projectId: route.query.projectId,
      roadType,
      roadSectionName,
      processCode,
      previousProcessFlag: true,
    })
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
    const rawProjectId = route.query.projectId
    const projectId = Number(rawProjectId)
    const rawCode = Number(processCode)
    return api.getSubstationData({
      projectId: Number.isFinite(projectId) ? projectId : rawProjectId,
      buildCode: SUBSTATION_BUILD_CODE_MAP[selectedEntity.value],
      processCode: Number.isFinite(rawCode) ? rawCode : processCode,
      previousProcessFlag: true,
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

  const applyParsedProcessData = (grouped, potreeUrl) => {
    currentGroupedData.value = grouped
    roadData = buildRoadData(grouped)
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
        await loadRoadTypeDebugData()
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
    applyIndicator: layersApi.applyIndicatorLayers,
    resetCamera,
    onClearPath,
  }))

  const onEntityChange = async (val) => {
    selectedEntity.value = val
    // 实体切换时立即请求并打印解析后的道路设计字段，不再依赖用户是否切换工序。
    if (currentPageType.value === 'road' && val) {
      await loadRoadTypeDebugData()
    }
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
   * 进入模块时拉取名称 / 工序列表。
   *
   * @returns {Promise<void>}
   */
  const loadModuleMeta = async () => {
    await loadExistTaskData()
    if (currentPageType.value === 'road') {
      // 读取道路工序枚举，确保挡墙 / 边沟 / 涵洞即使不在当前道路任务列表中，
      // 也能取得合法的 process code 并补充到工序下拉框。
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

      try {
        const response = await projectApi.getRoadDetail(route.query.projectId)
        roadDesignDetail = response?.data ?? null
        roadTypeResponseCache.clear()
      } catch (error) {
        roadDesignDetail = null
        console.warn('[getByRoadTypeId] 获取项目道路类型数据失败', error)
      }
    } else {
      roadDesignDetail = null
      roadTypeResponseCache.clear()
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