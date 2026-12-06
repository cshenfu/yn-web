/**
 * Potree OrbitControls 交互增强：
 * 1. 左键平移、右键旋转（Potree 位掩码：左键 0b0001，右键 0b0010）；
 * 2. 滚轮缩放时动态把轨道注视深度重锚到点云表面，避免浮空 pivot 顶死放大。
 */

import { getPointCloudWorldBox } from './potreeViewFitUtils.js'

const MOUSE_LEFT = 0b0001
const MOUSE_RIGHT = 0b0010
const PICK_HALF_WINDOW_PX = 33
const PICK_THROTTLE_MS = 120
const MIN_ANCHOR_RADIUS = 0.02
const MIN_RESOLVED_RADIUS = 0.01
const FALLBACK_STUCK_RADIUS = 0.5
const FALLBACK_PUSH_RADIUS = 2.0
const MAX_INWARD_DELTA_RATIO = 0.8
const RING_OFFSET_RATIO = 0.12
const MOUSE_CENTER_DUP_PX = 10

/**
 * 交换左键与右键的位掩码；其它按键组合保持不变。
 *
 * @param {number} mouse - 当前拖动使用的鼠标按键位掩码
 * @returns {number} 交换后的按键位掩码
 */
function swapLeftRightMouse(mouse) {
  if (mouse === MOUSE_LEFT) return MOUSE_RIGHT
  if (mouse === MOUSE_RIGHT) return MOUSE_LEFT
  return mouse
}

/**
 * 转发 drag 事件，并把空白处拖动的左/右键语义对调。
 *
 * @param {object} event - OrbitControls 收到的 drag 事件
 * @param {Array<Function>} originals - 原始 drag 监听函数
 * @returns {void}
 */
function dispatchSwappedOrbitDrag(event, originals) {
  const drag = event.drag
  if (!drag || drag.object != null) {
    originals.forEach((fn) => fn(event))
    return
  }

  const previousMouse = drag.mouse
  drag.mouse = swapLeftRightMouse(previousMouse)
  originals.forEach((fn) => fn(event))
  drag.mouse = previousMouse
}

/**
 * 将 viewer 默认轨道操控改为左键平移、右键旋转。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @returns {void}
 */
export function applyLeftPanRightRotate(viewer) {
  const controls = viewer?.orbitControls
  const dragListeners = controls?._listeners?.drag
  if (!dragListeners?.length) return

  const originals = dragListeners.slice()
  controls.removeEventListeners('drag')
  controls.addEventListener('drag', (event) => {
    dispatchSwappedOrbitDrag(event, originals)
  })
}

/**
 * 判断像素点是否在 Potree 65x65 拾取窗口的安全边距内。
 *
 * @param {number} x - 画布内 x 像素
 * @param {number} y - 画布内 y 像素
 * @param {number} width - 画布宽
 * @param {number} height - 画布高
 * @returns {boolean} 落在安全区域内时为 true
 */
function isSafePickPoint(x, y, width, height) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false
  return x >= PICK_HALF_WINDOW_PX
    && x <= width - PICK_HALF_WINDOW_PX
    && y >= PICK_HALF_WINDOW_PX
    && y <= height - PICK_HALF_WINDOW_PX
}

/**
 * 组装表面拾取探测点：优先屏幕中心，其次鼠标位置，再试中心四周偏移点。
 *
 * @param {number} width - 画布宽
 * @param {number} height - 画布高
 * @param {{x: number, y: number}|null|undefined} mouse - 当前鼠标画布坐标
 * @returns {Array<{x: number, y: number}>} 探测点列表
 */
function buildSurfaceProbes(width, height, mouse) {
  if (width < PICK_HALF_WINDOW_PX * 2 || height < PICK_HALF_WINDOW_PX * 2) {
    return []
  }
  const cx = width * 0.5
  const cy = height * 0.5
  const probes = [{ x: cx, y: cy }]
  if (
    mouse
    && isSafePickPoint(mouse.x, mouse.y, width, height)
    && Math.hypot(mouse.x - cx, mouse.y - cy) > MOUSE_CENTER_DUP_PX
  ) {
    probes.push({ x: mouse.x, y: mouse.y })
  }
  const dx = width * RING_OFFSET_RATIO
  const dy = height * RING_OFFSET_RATIO
  const ring = [
    { x: cx - dx, y: cy },
    { x: cx + dx, y: cy },
    { x: cx, y: cy - dy },
    { x: cx, y: cy + dy },
  ]
  for (const pt of ring) {
    if (isSafePickPoint(pt.x, pt.y, width, height)) probes.push(pt)
  }
  return probes
}

/**
 * 计算目标点沿相机视线方向的正向深度。
 *
 * @param {{x: number, y: number, z: number}} origin - 相机位置
 * @param {{x: number, y: number, z: number}} dir - 单位视线方向
 * @param {{x: number, y: number, z: number}} target - 目标世界坐标
 * @returns {number} 沿视线方向的投影深度，单位米
 */
function forwardDepth(origin, dir, target) {
  return (target.x - origin.x) * dir.x
    + (target.y - origin.y) * dir.y
    + (target.z - origin.z) * dir.z
}

/**
 * 默认调用 Potree 原生点云拾取。
 *
 * @param {{x: number, y: number}} probe - 画布像素坐标
 * @param {object} camera - 当前活动相机
 * @param {object} viewer - Potree Viewer
 * @param {Array<object>} clouds - 可见点云列表
 * @returns {{location?: {x: number, y: number, z: number}}|null} 命中结果
 */
function defaultPickPointCloud(probe, camera, viewer, clouds) {
  const fn = globalThis.Potree?.Utils?.getMousePointCloudIntersection
  if (typeof fn !== 'function') return null
  return fn(probe, camera, viewer, clouds, { pickClipped: true })
}

/**
 * 安全执行单次点云拾取，异常时返回 null。
 *
 * @param {{x: number, y: number}} probe - 探测像素
 * @param {object} camera - 当前活动相机
 * @param {object} viewer - Potree Viewer
 * @param {Array<object>} clouds - 可见点云列表
 * @param {Function} pickFn - 拾取函数
 * @returns {{location?: {x: number, y: number, z: number}}|null} 命中结果
 */
function safePickSurface(probe, camera, viewer, clouds, pickFn) {
  try {
    return pickFn(probe, camera, viewer, clouds) ?? null
  } catch {
    return null
  }
}

/**
 * 探测当前视角正前方点云表面的正向深度。
 *
 * @param {object} viewer - Potree Viewer
 * @param {object} view - Potree View
 * @param {Function} pickFn - 拾取函数
 * @returns {{depth: number|null, picked: boolean}} 深度与是否实际执行过拾取
 */
function sampleSurfaceDepth(viewer, view, pickFn) {
  const clouds = (viewer?.scene?.pointclouds ?? []).filter((pc) => pc?.visible !== false)
  if (!clouds.some((pc) => (pc.visibleNodes?.length ?? 0) > 0)) {
    return { depth: null, picked: false }
  }
  const camera = viewer.scene.getActiveCamera?.()
  const dom = viewer.renderer?.domElement
  const probes = buildSurfaceProbes(
    dom?.clientWidth ?? 0,
    dom?.clientHeight ?? 0,
    viewer.inputHandler?.mouse,
  )
  if (!camera || !probes.length) return { depth: null, picked: false }

  const origin = view.position
  const dir = view.direction
  for (const probe of probes) {
    const hit = safePickSurface(probe, camera, viewer, clouds, pickFn)
    if (!hit?.location) continue
    const depth = forwardDepth(origin, dir, hit.location)
    if (Number.isFinite(depth) && depth > 0) return { depth, picked: true }
  }
  return { depth: null, picked: true }
}

/**
 * 计算点云包围盒位于相机前方的最远投影深度，供拾取落空时兜底推进。
 *
 * @param {object} viewer - Potree Viewer
 * @param {object} view - Potree View
 * @returns {number|null} 前方最远深度，不在前方时为 null
 */
function computeAheadPointCloudDepth(viewer, view) {
  const box = getPointCloudWorldBox(viewer)
  if (!box?.min || !box?.max) return null
  const { min, max } = box
  const origin = view.position
  const dir = view.direction
  const xs = [min.x, max.x]
  const ys = [min.y, max.y]
  const zs = [min.z, max.z]
  let farthest = 0
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        const d = forwardDepth(origin, dir, { x, y, z })
        if (Number.isFinite(d) && d > farthest) farthest = d
      }
    }
  }
  return farthest > 0 ? farthest : null
}

/**
 * 保持相机位置与朝向不变，仅把轨道半径重锚到目标深度，并防止惯性过冲为负。
 *
 * @param {object} view - Potree View
 * @param {object} controls - Potree OrbitControls
 * @param {number} targetRadius - 目标注视深度，单位米
 * @returns {void}
 */
function reanchorViewRadius(view, controls, targetRadius) {
  const prevRadius = view.radius
  const prevDelta = controls.radiusDelta ?? 0
  view.radius = targetRadius
  if (!(prevRadius > 0) || !Number.isFinite(prevDelta)) {
    controls.radiusDelta = 0
    return
  }
  const adjusted = targetRadius < prevRadius
    ? (prevDelta / prevRadius) * targetRadius
    : prevDelta
  controls.radiusDelta = Math.max(adjusted, -targetRadius * MAX_INWARD_DELTA_RATIO)
}

/**
 * 拾取未命中且半径逼近下限时，按包围盒前方剩余深度推进轨道中心。
 *
 * @param {object} viewer - Potree Viewer
 * @param {object} view - Potree View
 * @param {object} controls - Potree OrbitControls
 * @returns {void}
 */
function pushRadiusThroughEmptySpace(viewer, view, controls) {
  const ahead = computeAheadPointCloudDepth(viewer, view)
  if (ahead == null || ahead <= view.radius) return
  const pushed = Math.min(ahead, Math.max(view.radius * 2, FALLBACK_PUSH_RADIUS))
  reanchorViewRadius(view, controls, pushed)
}

/**
 * 滚轮缩放前按点云表面深度同步轨道注视点，消除浮空 pivot 造成的放大上限。
 *
 * @param {object} viewer - Potree Viewer
 * @param {object} controls - Potree OrbitControls
 * @param {object} event - OrbitControls mousewheel 事件
 * @param {{lastPickTime: number, lastPickHit: boolean}} state - 节流状态
 * @param {{pick: Function, now: () => number}} deps - 依赖注入
 * @returns {void}
 */
function syncZoomAnchor(viewer, controls, event, state, deps) {
  if (event?.object != null || !event?.delta) return
  const view = viewer?.scene?.view
  if (!view) return

  const zoomingIn = event.delta > 0
  const now = deps.now()
  if (now - state.lastPickTime >= PICK_THROTTLE_MS) {
    const { depth, picked } = sampleSurfaceDepth(viewer, view, deps.pick)
    if (picked) {
      state.lastPickTime = now
      state.lastPickHit = depth != null
    }
    if (depth != null) {
      const targetRadius = Math.max(depth, MIN_ANCHOR_RADIUS)
      if (zoomingIn || targetRadius > view.radius) {
        reanchorViewRadius(view, controls, targetRadius)
      }
      return
    }
  }

  const resolved = view.radius + (controls.radiusDelta ?? 0)
  if (zoomingIn && resolved < FALLBACK_STUCK_RADIUS && !state.lastPickHit) {
    pushRadiusThroughEmptySpace(viewer, view, controls)
  }
}

/**
 * 防止连续放大把轨道半径压到近零导致回退缩小时迟钝。
 *
 * @param {object} view - Potree View
 * @param {object} controls - Potree OrbitControls
 * @returns {void}
 */
function clampMinZoomRadius(view, controls) {
  const minDelta = MIN_RESOLVED_RADIUS - view.radius
  if ((controls.radiusDelta ?? 0) < minDelta) controls.radiusDelta = minDelta
}

/**
 * 为 viewer 的 OrbitControls 启用表面重锚缩放，避免点云高差/噪点导致放大受阻。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @param {{pick?: Function, now?: () => number}} [deps] - 测试可注入拾取与时钟
 * @returns {void}
 */
export function applySurfaceAnchoredZoom(viewer, deps = {}) {
  const controls = viewer?.orbitControls
  const wheelListeners = controls?._listeners?.mousewheel
  if (!wheelListeners?.length) return

  const originals = wheelListeners.slice()
  const state = { lastPickTime: -Infinity, lastPickHit: false }
  const runtime = {
    pick: deps.pick ?? defaultPickPointCloud,
    now: deps.now ?? (() => performance.now()),
  }

  controls.removeEventListeners('mousewheel')
  controls.addEventListener('mousewheel', (event) => {
    syncZoomAnchor(viewer, controls, event, state, runtime)
    originals.forEach((fn) => fn(event))
    if (event?.object == null && event?.delta > 0 && viewer?.scene?.view) {
      clampMinZoomRadius(viewer.scene.view, controls)
    }
  })
}
