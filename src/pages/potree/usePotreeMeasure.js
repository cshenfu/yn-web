/**
 * Potree 原生长度 / 面积 / 坐标测量控制：启动、结束、清除与清理。
 */

import { ref } from 'vue'

const POINT_LABEL_FONT = 'PingFang SC, Microsoft YaHei, Arial, sans-serif'

const MEASURE_PRESETS = {
  distance: {
    minPoints: 2,
    singlePoint: false,
    hint: '左键点击点云选点，右键或 Esc 结束测距',
    options: {
      showDistances: true,
      showArea: false,
      closed: false,
      name: 'Distance',
    },
  },
  area: {
    minPoints: 3,
    singlePoint: false,
    hint: '左键依次选 3 个及以上点，右键或 Esc 闭合测面',
    options: {
      showDistances: true,
      showArea: true,
      closed: true,
      name: 'Area',
    },
  },
  point: {
    minPoints: 1,
    singlePoint: true,
    hint: '移动鼠标预览坐标，左键点击点云选点，右键或 Esc 取消',
    options: {
      showDistances: false,
      showAngles: false,
      showCoordinates: true,
      showArea: false,
      showEdges: false,
      closed: false,
      maxMarkers: 1,
      name: 'Point',
    },
  },
}

/**
 * 读取指定测量模式预设。
 *
 * @param {'distance'|'area'|'point'} mode - 测量模式
 * @returns {object|null} 预设配置，无效模式返回 null
 */
function getMeasurePreset(mode) {
  return MEASURE_PRESETS[mode] ?? null
}

/**
 * 将三维世界坐标格式化为点选坐标标签文案。
 *
 * @param {{x: number, y: number, z: number}|null|undefined} position - 世界坐标
 * @returns {string} X / Y / 海拔(Z) 文案，无效坐标返回空字符串
 */
export function formatCoordinateLabel(position) {
  const x = Number(position?.x)
  const y = Number(position?.y)
  const z = Number(position?.z)
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return ''
  return `X: ${x.toFixed(2)}  Y: ${y.toFixed(2)}  海拔(Z): ${z.toFixed(2)} m`
}

/**
 * 为单点坐标测量挂载 X / Y / 海拔(Z) 标签格式。
 *
 * @param {object|null|undefined} measure - Potree Measure 实例
 * @returns {void}
 */
function applyPointLabelFormatter(measure) {
  if (!measure) return
  const label = measure.coordinateLabels?.[0]
  if (label) label.fontface = POINT_LABEL_FONT
  if (typeof measure.update !== 'function') return

  const originalUpdate = measure.update.bind(measure)
  measure.update = function updatePointCoordinate() {
    if (this.points?.length !== 1) {
      originalUpdate()
      return
    }
    const position = this.points[0]?.position
    const sphere = this.spheres?.[0]
    const coordLabel = this.coordinateLabels?.[0]
    if (position && sphere?.position?.copy) sphere.position.copy(position)
    if (coordLabel) {
      coordLabel.setText(formatCoordinateLabel(position))
      coordLabel.visible = Boolean(this.showCoordinates)
    }
  }
}

/**
 * 同步画布光标与测量激活标记。
 *
 * @param {object|null|undefined} viewer - Potree Viewer
 * @param {boolean} active - 是否处于测量选点状态
 * @returns {void}
 */
function setViewerMeasuringFlag(viewer, active) {
  if (!viewer) return
  viewer.__measuringActive = active
  const dom = viewer.renderer?.domElement
  if (dom) dom.style.cursor = active ? 'crosshair' : ''
}

/**
 * 判断结束测量时是否应从场景移除当前测量实例。
 *
 * @param {object|null} preset - 测量预设配置
 * @param {object|null} measure - Potree Measure 实例
 * @param {boolean} hasPickedPoint - 单点模式是否已吸附到点云
 * @param {boolean} cancelled - 是否为主动取消
 * @returns {boolean} 需要移除时返回 true
 */
function shouldRemoveMeasure(preset, measure, hasPickedPoint, cancelled) {
  if (!preset || !measure) return false
  if (preset.singlePoint) return cancelled || !hasPickedPoint
  const count = measure.points?.length ?? 0
  return count < preset.minPoints
}

/**
 * 吞掉单点左键落点后紧随的 click，避免误触叠加物点击弹窗。
 *
 * @param {HTMLElement|null|undefined} dom - 渲染画布 DOM
 * @returns {void}
 */
function swallowNextCanvasClick(dom) {
  if (!dom?.addEventListener) return
  let timer = null
  const swallow = (event) => {
    event.stopImmediatePropagation?.()
    if (timer !== null) clearTimeout(timer)
  }
  dom.addEventListener('click', swallow, { capture: true, once: true })
  timer = setTimeout(() => {
    dom.removeEventListener?.('click', swallow, true)
  }, 0)
}

/**
 * 在单点模式未经悬停直接点击时，按点击位置兜底拾取一次点云坐标。
 *
 * @param {object|null|undefined} viewer - Potree Viewer
 * @param {object|null|undefined} measure - Potree Measure 实例
 * @param {MouseEvent} event - 鼠标松开事件
 * @returns {boolean} 命中点云并更新坐标时返回 true
 */
function pickSinglePointAtEvent(viewer, measure, event) {
  const dom = viewer?.renderer?.domElement
  const camera = viewer?.scene?.getActiveCamera?.()
  const pickFn = globalThis.Potree?.Utils?.getMousePointCloudIntersection
  const clouds = viewer?.scene?.pointclouds
  if (!dom || !camera || typeof pickFn !== 'function' || !clouds?.length) return false
  const rect = dom.getBoundingClientRect()
  const mouse = { x: event.clientX - rect.left, y: event.clientY - rect.top }
  const hit = pickFn(mouse, camera, viewer, clouds, { pickClipped: true })
  if (!hit?.location || typeof measure?.setPosition !== 'function') return false
  measure.setPosition(0, hit.location)
  return true
}

/**
 * 同步场景中已存在的测量数量到响应式状态。
 *
 * @param {object} ctx - 测量会话上下文
 * @returns {void}
 */
function syncMeasureCount(ctx) {
  const list = ctx.getViewer()?.scene?.measurements
  ctx.measureCount.value = Array.isArray(list) ? list.length : 0
}

/**
 * 解绑当前测量会话挂载的 DOM、键盘与点位监听。
 *
 * @param {object} ctx - 测量会话上下文
 * @returns {void}
 */
function detachMeasureListeners(ctx) {
  ctx.session.cleanupListeners?.()
  ctx.session.cleanupListeners = null
}

/**
 * 结束当前测量会话：解绑监听、清理无效测量并还原状态。
 *
 * @param {object} ctx - 测量会话上下文
 * @param {boolean} forceCancel - 是否主动向 Potree 派发取消事件
 * @param {boolean} [cancelled=forceCancel] - 本次结束是否属于主动取消
 * @returns {void}
 */
function finishMeasureSession(ctx, forceCancel, cancelled = forceCancel) {
  const viewer = ctx.getViewer()
  const { mode, measure, hasPickedPoint } = ctx.session
  detachMeasureListeners(ctx)
  ctx.session.mode = ''
  ctx.session.measure = null
  ctx.session.hasPickedPoint = false
  ctx.activeMode.value = ''

  if (viewer && forceCancel) {
    viewer.dispatchEvent({ type: 'cancel_insertions' })
    if (viewer.inputHandler?.drag) viewer.inputHandler.drag = null
  }

  const preset = getMeasurePreset(mode)
  if (shouldRemoveMeasure(preset, measure, hasPickedPoint, cancelled)) {
    viewer?.scene?.removeMeasurement?.(measure)
  }
  setViewerMeasuringFlag(viewer, false)
  syncMeasureCount(ctx)
}

/**
 * 绑定单次测量会话的鼠标结束、Esc 取消与单点吸附监听。
 *
 * @param {object} ctx - 测量会话上下文
 * @param {object} viewer - Potree Viewer
 * @param {object} preset - 测量预设配置
 * @param {object|null} measure - Potree Measure 实例
 * @returns {() => void} 解绑全部监听的清理函数
 */
function bindMeasureSessionListeners(ctx, viewer, preset, measure) {
  const dom = viewer.renderer?.domElement
  const onMarkerMoved = () => {
    ctx.session.hasPickedPoint = true
    if (measure) measure.visible = true
  }
  const onMouseUp = (event) => {
    if (event.button === 2) {
      finishMeasureSession(ctx, false, preset.singlePoint)
      return
    }
    if (preset.singlePoint && event.button === 0) {
      if (!ctx.session.hasPickedPoint && pickSinglePointAtEvent(viewer, measure, event)) {
        onMarkerMoved()
      }
      swallowNextCanvasClick(dom)
      finishMeasureSession(ctx, false, false)
    }
  }
  const onKeyDown = (event) => {
    if (event.key === 'Escape') finishMeasureSession(ctx, true, true)
  }
  dom?.addEventListener('mouseup', onMouseUp, false)
  globalThis.window?.addEventListener('keydown', onKeyDown)
  if (preset.singlePoint) measure?.addEventListener?.('marker_moved', onMarkerMoved)
  return () => {
    dom?.removeEventListener('mouseup', onMouseUp, false)
    globalThis.window?.removeEventListener('keydown', onKeyDown)
    if (preset.singlePoint) measure?.removeEventListener?.('marker_moved', onMarkerMoved)
  }
}

/**
 * 启动指定模式的测量会话并绑定交互监听。
 *
 * @param {object} ctx - 测量会话上下文
 * @param {'distance'|'area'|'point'} mode - 测量模式
 * @param {object} preset - 测量预设配置
 * @returns {void}
 */
function startMeasureSession(ctx, mode, preset) {
  const viewer = ctx.getViewer()
  if (!viewer?.measuringTool || !ctx.hasPointCloud()) return

  setViewerMeasuringFlag(viewer, true)
  const measure = viewer.measuringTool.startInsertion(preset.options)
  if (preset.singlePoint) {
    applyPointLabelFormatter(measure)
    if (measure) measure.visible = false
  }
  ctx.session.mode = mode
  ctx.session.measure = measure
  ctx.session.hasPickedPoint = false
  ctx.activeMode.value = mode
  ctx.session.cleanupListeners = bindMeasureSessionListeners(ctx, viewer, preset, measure)
  syncMeasureCount(ctx)
}

/**
 * 切换测量模式；重复点击当前模式则取消选点。
 *
 * @param {object} ctx - 测量会话上下文
 * @param {'distance'|'area'|'point'} mode - 目标测量模式
 * @returns {void}
 */
function toggleMeasureMode(ctx, mode) {
  const preset = getMeasurePreset(mode)
  if (!preset) return
  if (ctx.session.mode === mode) {
    finishMeasureSession(ctx, true, true)
    return
  }
  if (ctx.session.mode) finishMeasureSession(ctx, true, true)
  startMeasureSession(ctx, mode, preset)
}

/**
 * 清除全部测量并还原测量状态。
 *
 * @param {object} ctx - 测量会话上下文
 * @returns {void}
 */
function clearAllMeasurements(ctx) {
  if (ctx.session.mode) finishMeasureSession(ctx, true, true)
  const viewer = ctx.getViewer()
  viewer?.scene?.removeAllMeasurements?.()
  setViewerMeasuringFlag(viewer, false)
  syncMeasureCount(ctx)
}

/**
 * 管理 Potree 原生长度、面积与坐标测量工具。
 *
 * @param {object} options - 配置项
 * @param {() => object|null|undefined} options.getViewer - 获取主 Viewer
 * @param {() => boolean} options.hasPointCloud - 当前是否已加载点云
 * @returns {object} 测量响应式状态与操作方法
 */
export function usePotreeMeasure({ getViewer, hasPointCloud }) {
  const activeMode = ref('')
  const measureCount = ref(0)
  const session = { mode: '', measure: null, hasPickedPoint: false, cleanupListeners: null }
  const ctx = { getViewer, hasPointCloud, activeMode, measureCount, session }

  /**
   * 取消进行中的测量选点。
   *
   * @returns {void}
   */
  const cancelActiveMeasure = () => {
    if (session.mode) finishMeasureSession(ctx, true, true)
  }

  /**
   * 切换长度、面积或坐标测量模式。
   *
   * @param {'distance'|'area'|'point'} mode - 目标测量模式
   * @returns {void}
   */
  const toggleMeasure = (mode) => toggleMeasureMode(ctx, mode)

  /**
   * 清空全部测量结果并退出测量模式。
   *
   * @returns {void}
   */
  const clearMeasurements = () => clearAllMeasurements(ctx)

  /**
   * 读取当前测量模式对应的操作提示文案。
   *
   * @returns {string} 操作提示，未激活时为空字符串
   */
  const getActiveHint = () => getMeasurePreset(activeMode.value)?.hint ?? ''

  return {
    activeMode,
    measureCount,
    getActiveHint,
    toggleMeasure,
    cancelActiveMeasure,
    clearMeasurements,
    dispose: clearMeasurements,
  }
}
