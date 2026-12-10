/**
 * 点云叠加层：按对比指标铺设 / 清理宽度、厚度、纵断、挡墙等图层。
 */

import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { buildIndicatorLegend } from '@/utils/indicatorLegendUtils.js'
import {
  waitForPointCloudReady,
  buildWidthMeasures,
  disposeWidthMeasures,
  hitTestWidthMeasures,
} from '@/utils/potreeWidthUtils.js'
import {
  buildThicknessSpheres,
  disposeThicknessSpheres,
  hitTestThicknessSpheres,
} from '@/utils/potreeThicknessUtils.js'
import {
  buildPathOffsetMeshes,
  disposePathOffsetMeshes,
} from '@/utils/potreePathOffsetUtils.js'
import {
  buildEarthworkMeshes,
  disposeEarthworkMeshes,
} from '@/utils/potreeHighlight.js'
import {
  buildFoundationDimensionMeshes,
  disposeFoundationDimensionMeshes,
} from '@/utils/potreeFoundationDimensionUtils.js'
import {
  buildCenterLines,
  disposeCenterLines,
  COMPARE_COLORS as CENTER_LINE_COLORS,
} from '@/utils/potreeCenterLineUtils.js'
import {
  buildLongitudinalElevationLines,
  disposeLongitudinalElevationLines,
  hitTestLongitudinalElevationPoints,
} from '@/utils/potreeLongitudinglElevationUtils.js'
import {
  buildRebarLines,
  disposeRebarLines,
  highlightRebarSpec,
  hitTestRebarLines,
} from '@/utils/potreeRebarUtils.js'
import {
  defaultHiddenRebarGroups,
  isRebarGroupShown,
  rebarCardKeptAcrossReload,
} from '@/utils/rebarCardSummary.js'
import {
  WALL_LAYER_INDICATORS,
  buildEarthworkData,
  buildDimensionCardStats,
} from './processData.js'
import {
  bindOverlayClick,
  computeFeatureCenter,
  createMeasurePopupTracker,
  findNearestCenter,
  getActiveCamera,
  project,
} from './overlayInteraction.js'

const SUMMARY_CODE_MAP = {
  earthwork: 'earthwork_volume',
  platform_area: 'platform_area',
  building_area: 'building_area',
  oil_pool_volume: 'oil_pool_volume',
  retaining_wall: 'retaining_wall',
  wall_length: 'wall_length',
  enclosure_length: 'enclosure_length',
  wall_material_qty: 'wall_material_qty',
}

/**
 * 施工挡墙铺在下层、设计挡墙铺在上层，避免大面挡住条带。
 *
 * @param {Array} features - 挡墙 GeoJSON features
 * @returns {Array} 排序后的 features
 */
function sortWallOverlayFeatures(features) {
  const order = { constructionWall: 0, designWall: 1 }
  return [...features].sort((a, b) => {
    const oa = order[a.properties?.featureType] ?? 0
    const ob = order[b.properties?.featureType] ?? 0
    return oa - ob
  })
}

/**
 * 管理 9 类指标图层的加载、点击与清理。
 *
 * @param {object} options - 依赖
 * @param {() => object|null} options.getViewer - 取 Potree Viewer
 * @param {() => number} options.getSceneGroundZ - 点云地面 Z
 * @param {object} options.popupApi - 测量弹框 API
 * @param {() => object} options.getRoadData - 规范化图层数据
 * @param {() => object|null} options.getGroupedData - 聚合接口数据
 * @param {() => object|null} options.getFoundationData - 风机基础条目
 * @param {() => string} options.getEntityDisplayName - 当前实体展示名
 * @param {() => string|null} [options.getSelectedIndicator] - 当前指标
 * @param {() => object} [options.getCloudView] - {before, after, split} 点云勾选
 * @param {() => object|null} [options.getBeforeViewer] - 分屏施工前 Viewer
 * @param {() => void} [options.driveMainCamera] - 将分屏相机联动交给主屏
 * @returns {object} 图层 API
 */
export function useIndicatorLayers(options) {
  const {
    getViewer,
    getSceneGroundZ,
    popupApi,
    getRoadData,
    getGroupedData,
    getFoundationData,
    getEntityDisplayName,
    getSelectedIndicator,
    getCloudView,
    getBeforeViewer,
    driveMainCamera,
  } = options

  const indicatorLegend = ref(null)
  const hiddenRebarGroups = ref([])
  const selectedRebarSpec = ref(null)

  let widthMeasures = []
  let widthClickBinding = null
  let widthRebuildTimer = null
  let widthFeatureCenters = []

  let thicknessSpheres = []
  let thicknessClickBinding = null
  let thicknessFeatureCenters = []

  let pathOffsetMeshes = []
  let earthworkMeshObjects = []
  let earthBgClickBinding = null
  let centerLineObjects = []

  let longitudinalHandle = null
  let longitudinalClickBinding = null
  let longitudinalFeatureCenters = []

  let foundationDimensionObjects = []
  let foundationRebarObjects = []
  let beforeRebarObjects = []
  let rebarClickBindings = []
  let rebarPopupViewer = null
  let pickedRebarLine = null
  const rebarBarPopupApi = createMeasurePopupTracker(
    () => rebarPopupViewer ?? getViewer(),
  )

  // ── 土石方填挖方气泡窗 ────────────────────────────────────
  /**
   * 气泡窗状态：visible / 屏幕坐标 / 类型 / 标签 / 预格式化数值文本。
   * valueText 由 openEarthworkZone 拼好，模板直接渲染即可。
   */
  const earthworkZone = ref({
    visible: false,
    x: 0,
    y: 0,
    type: '',
    label: '',
    valueText: '-',
  })
  let zoneTagCenter = null
  let zoneTagAnimId = null

  /**
   * 停止土石方气泡的 rAF 跟随。
   *
   * @returns {void}
   */
  const stopZoneTagTracking = () => {
    if (zoneTagAnimId == null) return
    cancelAnimationFrame(zoneTagAnimId)
    zoneTagAnimId = null
  }

  /**
   * 让土石方气泡跟随一个世界坐标点移动（复用 index2.vue 的 tick 逻辑）。
   *
   * @param {import('three').Vector3} worldPos - 填挖方区域质心
   * @returns {void}
   */
  const startZoneTagTracking = (worldPos) => {
    zoneTagCenter = worldPos
    stopZoneTagTracking()
    /**
     * 每帧把质心投影到屏幕，刷新气泡位置。
     *
     * @returns {void}
     */
    const tick = () => {
      const viewer = getViewer()
      if (!viewer || !earthworkZone.value.visible || !zoneTagCenter) return
      const cam = getActiveCamera(viewer)
      if (!cam) return
      const gl = viewer.renderer.domElement
      const r = gl.getBoundingClientRect()
      const p = project(zoneTagCenter, cam, r.width, r.height)
      if (!p.behind) {
        earthworkZone.value.x = r.left + p.x
        earthworkZone.value.y = r.top + p.y - 90
      }
      zoneTagAnimId = requestAnimationFrame(tick)
    }
    zoneTagAnimId = requestAnimationFrame(tick)
  }

  /**
   * 关闭土石方气泡并停止跟随。
   *
   * @returns {void}
   */
  const closeEarthworkZone = () => {
    stopZoneTagTracking()
    zoneTagCenter = null
    earthworkZone.value.visible = false
  }

  /**
   * 打开土石方气泡：优先体积（m³），兜底面积（m²）。
   *
   * @param {object} zone - 命中区域（{ ...properties, geometry }）
   * @param {number} [screenX] - 点击屏幕 X
   * @param {number} [screenY] - 点击屏幕 Y
   * @returns {void}
   */
  const openEarthworkZone = (zone, screenX, screenY) => {
    const type = zone?.type ?? zone?.featureType ?? zone?.zoneType ?? ''
    const isCut = type === 'cut' || type === 'excavation' || type === '挖方'
    const label = zone?.label ?? (isCut ? '挖方' : '填方')

    let value = null
    let unit = ''
    if (zone?.volume != null) {
      value = zone.volume
      unit = zone.volumeUnit ?? zone.unit ?? 'm³'
    } else if (zone?.volumeValue != null) {
      value = zone.volumeValue
      unit = zone.volumeUnit ?? zone.unit ?? 'm³'
    } else if (zone?.value != null) {
      value = zone.value
      unit = zone.unit ?? 'm³'
    } else if (zone?.area != null) {
      value = zone.area
      unit = zone.areaUnit ?? zone.unit ?? 'm²'
    }

    let valueText = '-'
    if (value != null && value !== '') {
      const n = Number(value)
      const text = Number.isFinite(n) ? n.toFixed(2) : String(value)
      valueText = unit ? `${text} ${unit}` : text
    }

    earthworkZone.value = {
      visible: true,
      x: screenX ?? 0,
      y: (screenY ?? 0) - 90,
      type: isCut ? 'cut' : 'fill',
      label,
      valueText,
    }

    const center = computeFeatureCenter({ geometry: zone?.geometry })
    if (center) startZoneTagTracking(center)
  }

  /**
   * 绑定 canvas「按下 → 单击」空白关闭气泡；拖动超过 5px 不关闭。
   *
   * @param {HTMLCanvasElement} gl - 渲染画布
   * @returns {void}
   */
  const bindEarthworkBgClick = (gl) => {
    if (earthBgClickBinding) earthBgClickBinding.unbind()
    let downX = 0
    let downY = 0
    const onDown = (e) => {
      downX = e.clientX
      downY = e.clientY
    }
    const onClick = (e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return
      closeEarthworkZone()
    }
    gl.addEventListener('mousedown', onDown)
    gl.addEventListener('click', onClick)
    earthBgClickBinding = {
      unbind() {
        gl.removeEventListener('mousedown', onDown)
        gl.removeEventListener('click', onClick)
      },
    }
  }

  /**
   * 打开采样点锚点弹框，并跟踪最近 feature 中心。
   *
   * @param {object} params - 弹框参数
   * @param {MouseEvent} params.event - 点击事件
   * @param {object} params.cam - 相机
   * @param {DOMRect} params.rect - 画布矩形
   * @param {string} params.indicator - 指标值
   * @param {object|null} params.stats - 对比指标
   * @param {object} params.props - feature properties
   * @param {Array} params.centers - 候选锚点
   * @returns {void}
   */
  const openSurveyHitPopup = (params) => {
    const { event, cam, rect, indicator, stats, props, centers } = params
    popupApi.measurePopup.value = {
      visible: true,
      x: event.clientX,
      y: event.clientY,
      indicator,
      stats,
      feature: { properties: props },
    }
    const nearest = findNearestCenter(
      centers,
      event.clientX,
      event.clientY,
      cam,
      rect,
    )
    if (nearest) popupApi.startTracking(nearest)
  }

  /**
   * 绑定宽度 / 厚度这类「命中 properties + 最近中心」的点击。
   *
   * @param {object} spec - 命中配置
   * @param {function} spec.hitTest - overlay hitTest
   * @param {string} spec.indicator - 指标值
   * @param {() => object|null} spec.getStats - 对比数据
   * @param {() => Array} spec.getCenters - 锚点列表
   * @returns {{unbind: function}|null} 解绑句柄
   */
  const bindSurveyLayerClick = (spec) => {
    const viewer = getViewer()
    const gl = viewer?.renderer?.domElement
    if (!gl) return null
    return bindOverlayClick(gl, {
      getViewer,
      requireCamera: true,
      hitTest: spec.hitTest,
      onHit: (props, event, ctx) => openSurveyHitPopup({
        event,
        cam: ctx.cam,
        rect: ctx.rect,
        indicator: spec.indicator,
        stats: spec.getStats(),
        props,
        centers: spec.getCenters(),
      }),
      onMiss: () => popupApi.close(),
    })
  }

  /**
   * 取指标图例所需的图层数据。
   *
   * @param {string} indicator - 对比指标值
   * @returns {object|Array|null} 土石方为 cutFillZones，其余为 GeoJSON
   */
  const resolveLegendData = (indicator) => {
    if (indicator === 'earthwork') {
      return buildEarthworkData(getGroupedData())?.cutFillZones ?? null
    }
    if (WALL_LAYER_INDICATORS.has(indicator)) {
      return getRoadData().wall_overlay?.geojson ?? null
    }
    return getRoadData()[indicator]?.geojson ?? null
  }

  /**
   * 汇总类指标的对比数据。
   *
   * @param {string} indicator - 指标值
   * @returns {object|null} 对比指标
   */
  const getSummaryStats = (indicator) => {
    const road = getRoadData()
    if (indicator === 'center_offset') {
      const props = road.center_offset?.geojson?.features?.[0]?.properties
      if (props) {
        return {
          ...props,
          unit: props.unit
            ?? road.center_offset?.comparisonIndicators?.[0]?.unit
            ?? null,
        }
      }
      return road.center_offset?.comparisonIndicators?.[0] ?? null
    }
    if (indicator === 'path_offset') {
      return road.path_offset?.comparisonIndicators?.[0] ?? null
    }
    if (indicator === 'dimension') {
      return buildDimensionCardStats(getFoundationData()?.dimension)
    }
    if (indicator === 'rebar') {
      const entry = getFoundationData()?.rebar
      if (!entry) return null
      return entry.comparisonIndicators ?? {}
    }
    const code = SUMMARY_CODE_MAP[indicator]
    if (!code) return null
    return getGroupedData()?.[code]?.comparisonIndicators ?? null
  }

  /**
   * 打开画布中部白色结果卡。
   *
   * @param {string} indicator - 指标值
   * @returns {void}
   */
  const showSummaryCard = (indicator) => {
    let stats = getSummaryStats(indicator)
    if (!stats) return
    if (indicator === 'oil_pool_volume') {
      const featureProperties = getRoadData()?.oil_pool_volume?.geojson?.features?.[0]?.properties ?? {}
      stats = {
        ...stats,
        area: featureProperties.area,
        areaUnit: featureProperties.areaUnit ?? 'm²',
        height: featureProperties.height,
      }
    }
    popupApi.measurePopup.value = {
      visible: true,
      x: 0,
      y: 0,
      indicator,
      stats,
      feature: null,
      placement: 'center',
      sampleName: getEntityDisplayName(),
    }
  }

  /**
   * 延迟重建宽度线，等点云节点补齐后再贴地。
   *
   * @param {object} geojson - 宽度 GeoJSON
   * @returns {void}
   */
  const scheduleWidthRebuild = (geojson) => {
    widthRebuildTimer = setTimeout(async () => {
      widthRebuildTimer = null
      if (!getViewer() || !geojson?.features?.length) return
      await waitForPointCloudReady(3000)
      const viewer = getViewer()
      if (!viewer) return
      disposeWidthMeasures(widthMeasures, viewer)
      widthMeasures = buildWidthMeasures(
        geojson,
        viewer,
        getSceneGroundZ(),
        3,
        0.5,
      )
    }, 3000)
  }

  /**
   * 铺设道路宽度线段并绑定点选。
   *
   * @param {object} geojson - 宽度 GeoJSON
   * @returns {Promise<void>}
   */
  const loadWidthLines = async (geojson) => {
    if (!getViewer() || !geojson?.features?.length) return
    await waitForPointCloudReady(5000)
    const viewer = getViewer()
    if (!viewer) return
    widthMeasures = buildWidthMeasures(
      geojson,
      viewer,
      getSceneGroundZ(),
      3,
      0.5,
    )
    widthFeatureCenters = geojson.features.map((f) => computeFeatureCenter(f))
    widthClickBinding = bindSurveyLayerClick({
      indicator: 'road_width',
      getStats: () => getRoadData().width?.comparisonIndicators?.[0] ?? null,
      getCenters: () => widthFeatureCenters,
      hitTest: (event, { cam, rect }) => hitTestWidthMeasures(
        widthMeasures,
        event.clientX - rect.left,
        event.clientY - rect.top,
        cam,
        rect,
      ),
    })
    scheduleWidthRebuild(geojson)
  }

  /**
   * 清理宽度线段与点击。
   *
   * @returns {void}
   */
  const clearWidthLines = () => {
    if (widthRebuildTimer !== null) {
      clearTimeout(widthRebuildTimer)
      widthRebuildTimer = null
    }
    widthClickBinding?.unbind()
    widthClickBinding = null
    widthFeatureCenters = []
    disposeWidthMeasures(widthMeasures, getViewer())
    widthMeasures = []
    popupApi.close()
  }

  /**
   * 铺设厚度球体并绑定点选。
   *
   * @param {object} geojson - 厚度 GeoJSON
   * @returns {void}
   */
  const loadThicknessSpheres = (geojson) => {
    const viewer = getViewer()
    if (!viewer || !geojson?.features?.length) return
    thicknessSpheres = buildThicknessSpheres(geojson, viewer)
    thicknessFeatureCenters = geojson.features.map((f) =>
      computeFeatureCenter(f),
    )
    thicknessClickBinding = bindSurveyLayerClick({
      indicator: 'road_thickness',
      getStats: () => getRoadData().thickness?.comparisonIndicators?.[0]
        ?? null,
      getCenters: () => thicknessFeatureCenters,
      hitTest: (event, { cam, rect }) => hitTestThicknessSpheres(
        thicknessSpheres,
        event.clientX - rect.left,
        event.clientY - rect.top,
        cam,
        rect,
      ),
    })
  }

  /**
   * 清理厚度球体与点击。
   *
   * @returns {void}
   */
  const clearThicknessSpheres = () => {
    thicknessClickBinding?.unbind()
    thicknessClickBinding = null
    thicknessFeatureCenters = []
    disposeThicknessSpheres(thicknessSpheres, getViewer())
    thicknessSpheres = []
    popupApi.close()
  }

  /**
   * 铺设路径偏移面。
   *
   * @param {object} geojson - 路径偏移 GeoJSON
   * @returns {void}
   */
  const loadPathOffsetMeshes = (geojson) => {
    const viewer = getViewer()
    if (!viewer || !geojson?.features?.length) return
    pathOffsetMeshes = buildPathOffsetMeshes(geojson, viewer, {
      onFeatureClick: (feature, screenX, screenY) => {
        popupApi.measurePopup.value = {
          visible: true,
          x: screenX,
          y: screenY,
          indicator: 'path_offset',
          stats: getRoadData().path_offset?.comparisonIndicators?.[0] ?? null,
          feature,
        }
      },
    })
  }

  /**
   * 绘制吊装平台面积尺寸中的全部面。
   * 每个 Feature 独立绘制，颜色直接取 properties.color；
   * 不进行点云贴地或高度采样，保留接口坐标中的 XYZ。
   *
   * @returns {void}
   */
  const loadPlatformAreaMeshes = () => {
    const viewer = getViewer()
    const geojson = getRoadData().platform_area?.geojson
    if (!viewer || !geojson?.features?.length) return
    pathOffsetMeshes = buildPathOffsetMeshes(geojson, viewer, {
      allowedLabels: null,
      showAreaLabel: false,
      onFeatureClick: (feature, screenX, screenY) => {
        const properties = feature?.properties ?? {}
        earthworkZone.value = {
          visible: true,
          x: screenX,
          y: screenY - 90,
          type: 'platform',
          color: properties.color ?? '#FF8800',
          label: properties.label ?? properties.name ?? '未命名范围',
          valueText: '',
        }
        // 与土石方填挖方气泡使用同一世界坐标锚点跟踪逻辑，
        // 相机旋转、缩放或拖动点云时，弹窗始终跟随当前区域质心。
        const center = computeFeatureCenter(feature)
        if (center) startZoneTagTracking(center)
        else {
          stopZoneTagTracking()
          zoneTagCenter = null
        }
      },
      onFeatureMiss: () => closeEarthworkZone(),
    })
  }

  /**
   * 绘制建筑面积轮廓：半透明绿色填充，中心显示接口 measurement 面积值。
   *
   * @returns {void}
   */
  const loadBuildingAreaMeshes = async () => {
    const viewerBeforeWait = getViewer()
    const geojson = getRoadData().building_area?.geojson
    console.warn('[BuildingArea][加载函数触发]', {
      hasViewer: !!viewerBeforeWait,
      featureCount: geojson?.features?.length ?? 0,
      pointCloudCount: viewerBeforeWait?.scene?.pointclouds?.length ?? 0,
      firstGeometryType: geojson?.features?.[0]?.geometry?.type,
      firstRingPoint: geojson?.features?.[0]?.geometry?.coordinates?.[0]?.[0],
    })
    if (!viewerBeforeWait || !geojson?.features?.length) {
      console.warn('[BuildingArea][加载终止] viewer 不存在或建筑面积 GeoJSON 为空')
      return
    }
    // 等点云节点完成首轮加载，再从可见节点采样建筑轮廓范围内的 XYZ。
    await waitForPointCloudReady(5000)
    const viewer = getViewer()
    console.warn('[BuildingArea][等待点云结束]', {
      hasViewer: !!viewer,
      pointCloudCount: viewer?.scene?.pointclouds?.length ?? 0,
      visibleNodeCounts: (viewer?.scene?.pointclouds ?? []).map((cloud) =>
        (cloud.visibleNodes ?? cloud.visibleGeometry ?? []).length,
      ),
    })
    if (!viewer) return
    pathOffsetMeshes = buildPathOffsetMeshes(geojson, viewer, {
      allowedLabels: null,
      showAreaLabel: true,
      areaPrecision: 2,
      drapeToPointCloud: true,
      labelScale: 0.25,
    })
    console.warn('[BuildingArea][面片构建完成]', { meshCount: pathOffsetMeshes.length })
  }

  /**
   * 把挡墙叠图面片铺到 Potree overlay canvas。
   *
   * @returns {void}
   */
  const loadWallOverlayMeshes = () => {
    const geojson = getRoadData().wall_overlay?.geojson
    const viewer = getViewer()
    if (!viewer || !geojson?.features?.length) return
    pathOffsetMeshes = buildPathOffsetMeshes(
      { ...geojson, features: sortWallOverlayFeatures(geojson.features) },
      viewer,
      { allowedLabels: null, showAreaLabel: false },
    )
  }

  /**
   * 清理路径偏移 / 挡墙面片。
   *
   * @returns {void}
   */
  const clearPathOffsetMeshes = () => {
    disposePathOffsetMeshes(pathOffsetMeshes, getViewer())
    pathOffsetMeshes = []
    popupApi.close()
  }

  /**
   * 铺设土石方面，等待点云就绪后再绘制；点击填挖方区域弹气泡窗。
   *
   * @param {Array} cutFillZones - 填挖方面
   * @returns {Promise<void>}
   */
  const loadEarthworkMeshes = async (cutFillZones) => {
    const viewer = getViewer()
    if (!viewer || !cutFillZones?.length) return

    // 等点云加载完成，保证贴地高度与 sceneGroundZ 就绪
    await waitForPointCloudReady(3000)
    const v = getViewer()
    if (!v) return

    // 画布空白点击关闭气泡（拖动不关闭）
    bindEarthworkBgClick(v.renderer.domElement)

    earthworkMeshObjects = buildEarthworkMeshes(cutFillZones, v, {
      onZoneClick: (zone, screenX, screenY) => {
        openEarthworkZone(zone, screenX, screenY)
      },
    })
  }

  /**
   * 清理土石方面、背景点击与气泡窗。
   *
   * @returns {void}
   */
  const clearEarthworkMeshes = () => {
    earthBgClickBinding?.unbind()
    earthBgClickBinding = null
    disposeEarthworkMeshes(earthworkMeshObjects, getViewer())
    earthworkMeshObjects = []
    closeEarthworkZone()
  }

  /**
   * 铺设道路中心线。
   *
   * @param {object} geojson - 中心线 GeoJSON
   * @returns {void}
   */
  const loadCenterLines = (geojson) => {
    const viewer = getViewer()
    if (!viewer || !geojson?.features?.length) return
    centerLineObjects = buildCenterLines(geojson, viewer, CENTER_LINE_COLORS)
  }

  /**
   * 清理道路中心线。
   *
   * @returns {void}
   */
  const clearCenterLines = () => {
    disposeCenterLines(centerLineObjects, getViewer())
    centerLineObjects = []
  }

  /**
   * 铺设纵断高程点线并绑定点选。
   *
   * @param {object} geojson - 纵断高程 GeoJSON
   * @returns {void}
   */
  const loadLongitudinalElevation = (geojson) => {
    const viewer = getViewer()
    if (!viewer || !geojson?.features?.length) return
    longitudinalHandle = buildLongitudinalElevationLines(
      viewer,
      geojson.features,
    )
    longitudinalFeatureCenters = geojson.features.map((f) =>
      computeFeatureCenter(f),
    )
    longitudinalClickBinding = bindSurveyLayerClick({
      indicator: 'longitudinal_elevation',
      getStats: () =>
        getRoadData().longitudinal_elevation?.comparisonIndicators?.[0]
        ?? null,
      getCenters: () => longitudinalFeatureCenters,
      hitTest: (event, { viewer: v, downX, downY }) =>
        hitTestLongitudinalElevationPoints(
          v,
          longitudinalHandle,
          event,
          downX,
          downY,
        ),
    })
  }

  /**
   * 清理纵断高程与点击。
   *
   * @returns {void}
   */
  const clearLongitudinalElevation = () => {
    longitudinalClickBinding?.unbind()
    longitudinalClickBinding = null
    longitudinalFeatureCenters = []
    disposeLongitudinalElevationLines(getViewer(), longitudinalHandle)
    longitudinalHandle = null
    popupApi.close()
  }

  /**
   * 风机基坑尺寸线。
   *
   * @returns {void}
   */
  const loadDimensionLayer = () => {
    const entry = getFoundationData()?.dimension
    const viewer = getViewer()
    if (!entry || !viewer) return
    foundationDimensionObjects = buildFoundationDimensionMeshes(
      entry.geometry,
      viewer,
    )
  }

  /**
   * 清理基坑尺寸线。
   *
   * @returns {void}
   */
  const clearFoundationDimensionMeshes = () => {
    disposeFoundationDimensionMeshes(foundationDimensionObjects, getViewer())
    foundationDimensionObjects = []
    popupApi.close()
  }

  /**
   * 在指定 Viewer 上画一组钢筋线。
   *
   * @param {object|null|undefined} viewer - Potree Viewer
   * @param {Array} geometry - 已按 layer 过滤的 geometry
   * @returns {Array} buildRebarLines 的句柄
   */
  const drawRebarLines = (viewer, geometry) => {
    if (!viewer || !geometry.length) return []
    return buildRebarLines(geometry, viewer, {
      color: '#20E06A',
      opacity: 1,
    })
  }

  /**
   * 卸掉钢筋点选。不关钢筋质量卡。
   *
   * @returns {void}
   */
  const unbindRebarClicks = () => {
    for (const binding of rebarClickBindings) binding.unbind()
    rebarClickBindings = []
  }

  /**
   * 按当前规格和点选重绘品红。规格包围盒不含单独点选的筋。
   *
   * @returns {object} 主屏规格命中范围
   */
  const applyRebarHighlight = () => {
    const spec = selectedRebarSpec.value
    const main = highlightRebarSpec(
      foundationRebarObjects,
      spec,
      pickedRebarLine,
    )
    highlightRebarSpec(beforeRebarObjects, spec, pickedRebarLine)
    return main
  }

  /**
   * 关掉单根气泡，并去掉这根筋的点选高亮。规格高亮保留。
   *
   * @returns {void}
   */
  const closeClickedRebar = () => {
    pickedRebarLine = null
    rebarBarPopupApi.close()
    applyRebarHighlight()
  }

  /**
   * 打开单根气泡，锚在点击处离这根筋最近的点，并把该筋标成品红。
   *
   * @param {{record?: object, anchor?: object}|null} hit - 点选结果
   * @param {MouseEvent} event - 点击事件
   * @param {object} viewer - 被点中的 Viewer
   * @returns {void}
   */
  const openRebarBarPopup = (hit, event, viewer) => {
    const record = hit?.record
    rebarPopupViewer = viewer
    rebarBarPopupApi.measurePopup.value = {
      visible: true,
      x: event.clientX,
      y: event.clientY,
      indicator: 'rebar_bar',
      stats: null,
      feature: { properties: record?.properties ?? {} },
      placement: 'anchor',
      sampleName: '',
    }
    pickedRebarLine = record?.line ?? null
    applyRebarHighlight()
    if (hit?.anchor) rebarBarPopupApi.startTracking(hit.anchor)
  }

  /**
   * 给一块点云画布绑定钢筋点选。该屏没有钢筋线时不绑。
   *
   * @param {object|null|undefined} viewer - Potree Viewer
   * @param {Array} handles - 该屏上的钢筋线句柄
   * @returns {{unbind: function}|null} 解绑句柄
   */
  const bindRebarCanvas = (viewer, handles) => {
    const gl = viewer?.renderer?.domElement
    if (!gl || !handles?.length) return null
    return bindOverlayClick(gl, {
      getViewer: () => viewer,
      requireCamera: true,
      hitTest: (event, { rect }) => hitTestRebarLines(
        handles,
        viewer,
        event.clientX,
        event.clientY,
        rect,
      ),
      onHit: (hit, event) => openRebarBarPopup(hit, event, viewer),
      onMiss: () => closeClickedRebar(),
    })
  }

  /**
   * 主屏和分屏施工前都绑定钢筋点选。
   *
   * @returns {void}
   */
  const bindRebarClicks = () => {
    unbindRebarClicks()
    const bindings = [
      bindRebarCanvas(getViewer(), foundationRebarObjects),
      bindRebarCanvas(getBeforeViewer?.(), beforeRebarObjects),
    ]
    rebarClickBindings = bindings.filter(Boolean)
  }

  /**
   * 气泡对应的筋已被隐藏时关掉气泡。
   *
   * @returns {void}
   */
  const closeRebarBarIfHidden = () => {
    const popup = rebarBarPopupApi.measurePopup.value
    if (!popup?.visible) return
    const shown = isRebarGroupShown(
      popup.feature?.properties,
      hiddenRebarGroups.value,
    )
    if (!shown) closeClickedRebar()
  }

  /**
   * 清理主屏钢筋线。不关指标卡。
   *
   * @returns {void}
   */
  const clearFoundationRebarLines = () => {
    pickedRebarLine = null
    rebarBarPopupApi.close()
    disposeRebarLines(foundationRebarObjects, getViewer())
    foundationRebarObjects = []
    selectedRebarSpec.value = null
    unbindRebarClicks()
  }

  /**
   * 清理分屏施工前副屏上的钢筋线；若单根气泡锚在副屏也一并关闭。
   *
   * @returns {void}
   */
  const clearBeforeRebarLines = () => {
    const beforeViewer = getBeforeViewer?.()
    if (beforeViewer && rebarPopupViewer === beforeViewer) closeClickedRebar()
    disposeRebarLines(beforeRebarObjects, beforeViewer)
    beforeRebarObjects = []
  }

  const clearRebarSelection = () => {
    if (!selectedRebarSpec.value) return
    selectedRebarSpec.value = null
    applyRebarHighlight()
  }

  /**
   * 按隐藏分组设置已画钢筋线的 visible。
   *
   * @returns {void}
   */
  const applyRebarGroupVisibility = () => {
    const hidden = hiddenRebarGroups.value
    if (hidden.includes(selectedRebarSpec.value?.groupKey)) clearRebarSelection()
    const handles = [...foundationRebarObjects, ...beforeRebarObjects]
    for (const handle of handles) {
      for (const record of handle?.records ?? []) {
        if (!record?.line) continue
        record.line.visible = isRebarGroupShown(record.properties, hidden)
      }
    }
    closeRebarBarIfHidden()
  }

  /**
   * 切换钢筋规格高亮；若所属分组隐藏则先展开，不调整相机视角。
   *
   * @param {{groupKey: string, diameterMm: number}} spec - 目标规格
   * @returns {void}
   */
  const locateRebarSpec = (spec) => {
    const selected = selectedRebarSpec.value
    if (selected?.groupKey === spec.groupKey && selected.diameterMm === spec.diameterMm) {
      clearRebarSelection()
      return
    }
    const bounds = highlightRebarSpec(
      foundationRebarObjects,
      spec,
      pickedRebarLine,
    )
    if (bounds.isEmpty()) {
      clearRebarSelection()
      applyRebarHighlight()
      ElMessage.info('当前成果无可定位的钢筋')
      return
    }
    highlightRebarSpec(beforeRebarObjects, spec, pickedRebarLine)
    selectedRebarSpec.value = spec
    if (hiddenRebarGroups.value.includes(spec.groupKey)) toggleRebarGroup(spec.groupKey)
  }

  /**
   * 清掉场景里的指标线。钢筋质量卡先记下，清理函数关弹框后再写回。
   *
   * @returns {void}
   */
  const clearOverlaysForCloudReload = () => {
    const kept = rebarCardKeptAcrossReload(popupApi.measurePopup?.value)
    clearWidthLines()
    clearCenterLines()
    clearThicknessSpheres()
    clearPathOffsetMeshes()
    clearEarthworkMeshes()
    clearLongitudinalElevation()
    clearFoundationDimensionMeshes()
    clearFoundationRebarLines()
    clearBeforeRebarLines()
    if (kept) popupApi.measurePopup.value = kept
    closeEarthworkZone()
    indicatorLegend.value = null
  }

  /**
   * 切换一组钢筋线的显隐。不改质量卡上的根数和偏差。
   *
   * @param {string} key - 分组键，如 rebar.top.radial
   * @returns {void}
   */
  const toggleRebarGroup = (key) => {
    if (!key) return
    const current = hiddenRebarGroups.value
    hiddenRebarGroups.value = current.includes(key)
      ? current.filter((item) => item !== key)
      : [...current, key]
    applyRebarGroupVisibility()
  }

  /**
   * 按当前显隐重画钢筋线。施工前 / 施工后只换点云，不按 layer 拆线。
   *
   * @returns {void}
   */
  const syncRebarLines = () => {
    clearFoundationRebarLines()
    clearBeforeRebarLines()
    if (getSelectedIndicator?.() && getSelectedIndicator() !== 'rebar') return
    const geometry = getFoundationData()?.rebar?.geometry
    if (!geometry?.length) return
    foundationRebarObjects = drawRebarLines(getViewer(), geometry)
    beforeRebarObjects = drawRebarLines(getBeforeViewer?.(), geometry)
    applyRebarGroupVisibility()
    bindRebarClicks()
  }

  /**
   * 清理所有叠加层（含土石方气泡窗）。
   *
   * @returns {void}
   */
  const clearAllLayers = () => {
    clearWidthLines()
    clearCenterLines()
    clearThicknessSpheres()
    clearPathOffsetMeshes()
    clearEarthworkMeshes()
    clearLongitudinalElevation()
    clearFoundationDimensionMeshes()
    clearFoundationRebarLines()
    clearBeforeRebarLines()
    hiddenRebarGroups.value = []
    popupApi.close()
    closeEarthworkZone()
    indicatorLegend.value = null
  }

  /**
   * 按指标铺对应图层；手选指标只换图层，不卸点云。
   *
   * @param {string|null} val - 指标值
   * @returns {void}
   */
  const applyIndicatorLayers = (val) => {
    clearAllLayers()
    popupApi.close()
    if (!val) return
    const road = getRoadData()
    indicatorLegend.value = buildIndicatorLegend(val, resolveLegendData(val))
    if (val === 'enclosure_length') {
      loadCenterLines(road.enclosure_length?.geojson)
      showSummaryCard('enclosure_length')
    }
    else if (val === 'road_width') loadWidthLines(road.width?.geojson)
    else if (val === 'road_thickness' || val === 'thickness') {
      loadThicknessSpheres(road.thickness?.geojson)
    } else if (val === 'longitudinal_elevation') {
      if (road.longitudinal_elevation?.geojson) {
        loadLongitudinalElevation(road.longitudinal_elevation.geojson)
      }
    } else if (val === 'center_offset') {
      if (road.center_offset?.geojson) loadCenterLines(road.center_offset.geojson)
      showSummaryCard('center_offset')
    } else if (val === 'path_offset') {
      if (road.path_offset?.geojson) loadPathOffsetMeshes(road.path_offset.geojson)
      showSummaryCard('path_offset')
    } else if (val === 'earthwork') {
      const earthData = buildEarthworkData(getGroupedData())
      if (earthData?.cutFillZones?.length) loadEarthworkMeshes(earthData.cutFillZones)
      showSummaryCard('earthwork')
    } else if (val === 'platform_area') {
      loadPlatformAreaMeshes()
      showSummaryCard('platform_area')
    } else if (val === 'dimension') {
      loadDimensionLayer()
      showSummaryCard('dimension')
    }
    else if (val === 'rebar') {
      hiddenRebarGroups.value = defaultHiddenRebarGroups(getCloudView?.() ?? {})
      syncRebarLines()
      showSummaryCard('rebar')
    }
    else if (val === 'building_area') {
      loadBuildingAreaMeshes()
      showSummaryCard(val)
    } else if (val === 'oil_pool_volume') {
      const geojson = road.oil_pool_volume?.geojson
      const viewer = getViewer()
      if (viewer && geojson?.features?.length) {
        pathOffsetMeshes = buildPathOffsetMeshes(geojson, viewer, {
          allowedLabels: null,
          showAreaLabel: false,
          showHeightLabel: false,
          showVolumeLabel: false,
          labelScale: 0.65,
          extrudeByProperty: true,
          extrudeDepthProperty: 'height',
        })
      }
      // 事故油池只展示固定指标卡，不绑定实体点击弹框。
      showSummaryCard(val)
    }
    else if (val === 'retaining_wall') showSummaryCard(val)
    else if (WALL_LAYER_INDICATORS.has(val)) {
      loadWallOverlayMeshes()
      if (val !== 'wall_overlay') showSummaryCard(val)
    }
  }

  return {
    indicatorLegend,
    // ── 土石方填挖方气泡窗 ──
    earthworkZone,
    closeEarthworkZone,
    clearAllLayers,
    applyIndicatorLayers,
    syncRebarLines,
    hiddenRebarGroups,
    toggleRebarGroup,
    selectedRebarSpec,
    locateRebarSpec,
    rebarBarPopup: rebarBarPopupApi.measurePopup,
    closeRebarBarPopup: closeClickedRebar,
    clearRebarSelection,
    clearBeforeRebarLines,
    clearOverlaysForCloudReload,
  }
}
