/**
 * 道路工程点云默认视角：朝西、俯视 30°，比整盒取景再拉近一些。
 * Potree 约定 Z 向上、yaw=0 朝向 +Y（正北），yaw=+π/2 朝向 -X（正西）。
 */

const DEFAULT_YAW = (Math.PI / 2)-0.3 //旋转角度
const TILT_30_PITCH = -Math.PI / 6+0.15 //俯视角度
const FIT_PADDING = 1.04
export const ZOOM_IN_SCALE = 0.4 // 道路点云视角拉近比例，风机基础/吊装不使用
const MIN_DISTANCE = 1
const DEFAULT_FOV = 60
const FLY_DURATION_MS = 2000
const FAR_DISTANCE_SCALE = 8
const MIN_FAR_DISTANCE = 400
const FALLBACK_NEAR_DISTANCE = 80

/**
 * 取出 AABB 的 8 个角点。
 *
 * @param {{min: {x:number,y:number,z:number}, max: {x:number,y:number,z:number}}} box
 * @returns {Array<{x:number,y:number,z:number}>} 包围盒八角点
 */
function getBoxCorners(box) {
  const { min, max } = box
  return [
    { x: min.x, y: min.y, z: min.z },
    { x: max.x, y: min.y, z: min.z },
    { x: min.x, y: max.y, z: min.z },
    { x: max.x, y: max.y, z: min.z },
    { x: min.x, y: min.y, z: max.z },
    { x: max.x, y: min.y, z: max.z },
    { x: min.x, y: max.y, z: max.z },
    { x: max.x, y: max.y, z: max.z },
  ]
}

/**
 * 向量点积。
 *
 * @param {{x:number,y:number,z:number}} a - 向量 a
 * @param {{x:number,y:number,z:number}} b - 向量 b
 * @returns {number} a·b
 */
function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

/**
 * 包围盒是否为空或无效。
 *
 * @param {{min?: {x:number,y:number,z:number}, max?: {x:number,y:number,z:number}}|null} box
 * @returns {boolean} 无效时为 true
 */
function isInvalidBox(box) {
  if (!box?.min || !box?.max) return true
  if (box.isEmpty?.()) return true
  return !(Number.isFinite(box.min.x) && Number.isFinite(box.max.x))
}

/**
 * 从 position 属性 range 读取真实点云范围（世界坐标）。
 *
 * @param {object} pointcloud - Potree 点云对象
 * @returns {{min: {x:number,y:number,z:number}, max: {x:number,y:number,z:number}}|null}
 */
function getPositionRangeBox(pointcloud) {
  const attrs = pointcloud?.pcoGeometry?.pointAttributes?.attributes
  const pos = Array.isArray(attrs) ? attrs.find(a => a?.name === 'position') : null
  const min = pos?.range?.[0]
  const max = pos?.range?.[1]
  if (!Array.isArray(min) || !Array.isArray(max) || min.length < 3 || max.length < 3) {
    return null
  }
  if (![min[0], min[1], min[2], max[0], max[1], max[2]].every(Number.isFinite)) {
    return null
  }
  return {
    min: { x: min[0], y: min[1], z: min[2] },
    max: { x: max[0], y: max[1], z: max[2] },
  }
}

/**
 * 合并多个点云的紧包围盒；没有属性范围时回退到八叉树盒。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @returns {{min: {x:number,y:number,z:number}, max: {x:number,y:number,z:number}}|null}
 */
export function getPointCloudWorldBox(viewer) {
  const clouds = viewer?.scene?.pointclouds ?? []
  const visible = clouds.filter((pc) => pc?.visible !== false)
  const target = visible.length ? visible : clouds
  const boxes = target.map(getPositionRangeBox).filter(Boolean)
  if (boxes.length) {
    return {
      min: {
        x: Math.min(...boxes.map(b => b.min.x)),
        y: Math.min(...boxes.map(b => b.min.y)),
        z: Math.min(...boxes.map(b => b.min.z)),
      },
      max: {
        x: Math.max(...boxes.map(b => b.max.x)),
        y: Math.max(...boxes.map(b => b.max.y)),
        z: Math.max(...boxes.map(b => b.max.z)),
      },
    }
  }
  return viewer.getBoundingBox?.(target) ?? null
}

/**
 * 读取画布宽高比。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @returns {number} 宽 / 高
 */
function getCanvasAspect(viewer) {
  const el = viewer?.renderer?.domElement
  const width = el?.clientWidth || 1
  const height = el?.clientHeight || 1
  return width / Math.max(height, 1)
}

/**
 * 按 Potree 约定把透视相机朝向与当前 yaw/pitch 对齐。
 *
 * @param {object} camera - THREE.PerspectiveCamera
 * @param {object} view - Potree View
 * @param {number} fovDeg - 垂直视场角，单位度
 * @param {number} aspect - 画布宽高比
 * @returns {void}
 */
function alignCameraToView(camera, view, fovDeg, aspect) {
  if (!camera) return
  camera.fov = fovDeg
  camera.aspect = aspect
  camera.rotation.order = 'ZXY'
  camera.rotation.x = Math.PI / 2 + view.pitch
  camera.rotation.y = 0
  camera.rotation.z = view.yaw
  camera.updateProjectionMatrix?.()
  camera.updateMatrix?.()
  camera.updateMatrixWorld?.(true)
}

/**
 * 从相机矩阵读取右 / 上 / 前方向。
 *
 * @param {object} camera - THREE.Camera
 * @param {object} view - Potree View，矩阵不可用时回退
 * @returns {{right: object, up: object, forward: object}} 相机基向量
 */
function getCameraBasis(camera, view) {
  const e = camera?.matrixWorld?.elements
  if (e) {
    return {
      right: { x: e[0], y: e[1], z: e[2] },
      up: { x: e[4], y: e[5], z: e[6] },
      forward: { x: -e[8], y: -e[9], z: -e[10] },
    }
  }
  const forward = view.direction.clone().normalize()
  const right = view.getSide().clone().normalize()
  return { forward, right, up: right.clone().cross(forward).normalize() }
}

/**
 * 计算让 AABB 刚好落入透视视锥所需的相机距离。
 *
 * @param {{min: {x:number,y:number,z:number}, max: {x:number,y:number,z:number}}} box
 * @param {{x:number,y:number,z:number}} center - 包围盒中心
 * @param {{x:number,y:number,z:number}} forward - 视线方向
 * @param {{x:number,y:number,z:number}} right - 相机右方向
 * @param {{x:number,y:number,z:number}} up - 相机上方向
 * @param {number} fovDeg - 垂直视场角，单位度
 * @param {number} aspect - 画布宽高比
 * @returns {number} 相机到包围盒中心的距离
 */
function computeFitDistance(box, center, forward, right, up, fovDeg, aspect) {
  const tanY = Math.tan(((fovDeg * Math.PI) / 180) / 2)
  const tanX = Math.max(tanY * Math.max(aspect, 1e-6), 1e-6)
  const safeTanY = Math.max(tanY, 1e-6)
  let distance = MIN_DISTANCE
  for (const p of getBoxCorners(box)) {
    const offset = { x: p.x - center.x, y: p.y - center.y, z: p.z - center.z }
    const x = dot3(offset, right)
    const y = dot3(offset, up)
    const z = dot3(offset, forward)
    distance = Math.max(distance, Math.abs(x) / tanX - z, Math.abs(y) / safeTanY - z)
  }
  return distance * FIT_PADDING
}

/**
 * 停掉轨道惯性，避免随后一帧把刚设好的视角冲掉。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @returns {void}
 */
function stopOrbitInertia(viewer) {
  const controls = viewer?.controls
  if (!controls) return
  controls.stop?.()
  controls.stopTweens?.()
  controls.yawDelta = 0
  controls.pitchDelta = 0
  controls.radiusDelta = 0
  controls.panDelta?.set?.(0, 0)
}

/**
 * 沿视线反方向得到相机位置。
 *
 * @param {{x:number,y:number,z:number}} target - 注视点
 * @param {{x:number,y:number,z:number}} forward - 视线方向
 * @param {number} distance - 相机到注视点的距离，单位米
 * @returns {number[]} [x, y, z]
 */
function cameraPosFromTarget(target, forward, distance) {
  return [
    target.x - forward.x * distance,
    target.y - forward.y * distance,
    target.z - forward.z * distance,
  ]
}

/**
 * 从路由参数读取投影坐标飞入目标。
 *
 * @param {object|null|undefined} query - vue-router query
 * @returns {{x: number, y: number}|null} 平面坐标，没有则 null
 */
export function readProjectedFlyTarget(query) {
  const x = Number(query?.x)
  const y = Number(query?.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

/**
 * 取飞入注视点的高程：优先点云包围盒中心 Z。
 *
 * @param {{min: {z:number}, max: {z:number}}|null} box - 点云包围盒
 * @returns {number} 注视点 Z
 */
function resolveFlyTargetZ(box) {
  if (isInvalidBox(box)) return 0
  return (box.min.z + box.max.z) / 2
}

/**
 * 计算由远及近飞入的远距和近距。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @param {object} view - Potree View
 * @param {{min: object, max: object}|null} box - 点云包围盒
 * @param {{x:number,y:number,z:number}} target - 注视点
 * @param {number} [zoomScale=1] - 近距缩放，小于 1 为拉近
 * @returns {{forward: object, nearDistance: number, farDistance: number}}
 */
function computeFlyDistances(viewer, view, box, target, zoomScale = 1) {
  const fov = viewer.scene.cameraP?.fov || DEFAULT_FOV
  const aspect = getCanvasAspect(viewer)
  alignCameraToView(viewer.scene.cameraP, view, fov, aspect)
  const { forward, right, up } = getCameraBasis(viewer.scene.cameraP, view)
  const fitted = isInvalidBox(box)
    ? FALLBACK_NEAR_DISTANCE
    : computeFitDistance(box, target, forward, right, up, fov, aspect)
  const scale = Number.isFinite(zoomScale) && zoomScale > 0 ? zoomScale : 1
  const nearDistance = fitted * scale
  return {
    forward,
    nearDistance,
    farDistance: Math.max(nearDistance * FAR_DISTANCE_SCALE, MIN_FAR_DISTANCE),
  }
}

/**
 * 朝西俯视 30°，从远处飞到投影坐标对应的基坑中心。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @param {number} x - 东距，单位米
 * @param {number} y - 北距，单位米
 * @param {number} [duration=2000] - 飞行时长，单位毫秒
 * @param {number} [zoomScale=1] - 近距缩放，道路拉近时传 ZOOM_IN_SCALE
 * @returns {boolean} 是否开始飞行
 */
export function flyToProjectedCenter(
  viewer, x, y, duration = FLY_DURATION_MS, zoomScale = 1,
) {
  const view = viewer?.scene?.view
  if (!view || !Number.isFinite(x) || !Number.isFinite(y)) return false

  stopStandardViewFlight(viewer)
  view.yaw = DEFAULT_YAW
  view.pitch = TILT_30_PITCH
  stopOrbitInertia(viewer)

  const box = getPointCloudWorldBox(viewer)
  const target = { x, y, z: resolveFlyTargetZ(box) }
  const { forward, nearDistance, farDistance } = computeFlyDistances(
    viewer, view, box, target, zoomScale,
  )
  const farPos = cameraPosFromTarget(target, forward, farDistance)
  const nearPos = cameraPosFromTarget(target, forward, nearDistance)

  view.radius = farDistance
  view.position.set(farPos[0], farPos[1], farPos[2])
  view.lookAt(target)

  if (duration <= 0 || typeof view.setView !== 'function') {
    view.radius = nearDistance
    view.position.set(nearPos[0], nearPos[1], nearPos[2])
    view.lookAt(target)
    return true
  }

  view.setView(nearPos, [target.x, target.y, target.z], duration, () => {
    view.radius = nearDistance
    viewer.setMoveSpeed?.(nearDistance)
  })
  return true
}

/**
 * 沿当前视线框住真实点云范围，注视点放在该范围中心。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @param {number} zoomScale - 取景距离缩放，1 为刚好框住
 * @returns {void}
 */
function frameTightPointCloud(viewer, zoomScale) {
  const box = getPointCloudWorldBox(viewer)
  if (isInvalidBox(box)) {
    stopStandardViewFlight(viewer)
    stopOrbitInertia(viewer)
    viewer.fitToScreen?.()
    return
  }
  frameWorldBounds(viewer, box, zoomScale)
}

/**
 * 沿当前朝向取景，把给定的世界坐标范围纳入画面。
 *
 * @param {object} viewer - Potree Viewer 实例
 * @param {{min: object, max: object}} box - 世界坐标包围盒
 * @param {number} [zoomScale=1] - 取景距离缩放
 * @returns {void}
 */
export function frameWorldBounds(viewer, box, zoomScale = 1) {
  const view = viewer?.scene?.view
  if (!view || isInvalidBox(box)) return
  stopStandardViewFlight(viewer)
  stopOrbitInertia(viewer)
  const center = boxCenter(box)
  const fov = viewer.scene.cameraP?.fov || DEFAULT_FOV
  const aspect = getCanvasAspect(viewer)
  alignCameraToView(viewer.scene.cameraP, view, fov, aspect)
  const { forward, right, up } = getCameraBasis(viewer.scene.cameraP, view)
  const fitted = computeFitDistance(box, center, forward, right, up, fov, aspect)
  const distance = fitted * zoomScale
  view.radius = distance
  view.position.set(
    center.x - forward.x * distance,
    center.y - forward.y * distance,
    center.z - forward.z * distance,
  )
}

/**
 * 将视角设为朝西、俯视 30°，并把点云真实范围居中后略微拉近。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @returns {void}
 */
export function fitPointCloudNorth45(viewer) {
  const view = viewer?.scene?.view
  if (!view) return

  view.yaw = DEFAULT_YAW
  view.pitch = TILT_30_PITCH
  frameTightPointCloud(viewer, ZOOM_IN_SCALE)
}

/**
 * 把注视点放到点云真实范围中心，并按当前朝向框住该范围。
 * 与道路使用同一套 position 范围，不套用道路的拉近比例。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @returns {void}
 */
export function fitPointCloudTightCenter(viewer) {
  const view = viewer?.scene?.view
  if (!view) return
  frameTightPointCloud(viewer, 1)
}

const STANDARD_VIEW_MS = 700
const STANDARD_VIEWS = {
  F: { yaw: 0, pitch: 0 },
  B: { yaw: Math.PI, pitch: 0 },
  L: { yaw: -Math.PI / 2, pitch: 0 },
  R: { yaw: Math.PI / 2, pitch: 0 },
  U: { yaw: 0, pitch: -Math.PI / 2 },
  D: { yaw: -Math.PI, pitch: Math.PI / 2 },
}

/**
 * 停掉导航立方体触发的标准视角飞行。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @returns {void}
 */
export function stopStandardViewFlight(viewer) {
  const tween = viewer?._standardViewTween
  if (!tween) return
  tween.stop()
  globalThis.TWEEN?.remove(tween)
  viewer._standardViewTween = null
}

/**
 * 按 Potree 的 yaw/pitch 得到视线方向。
 *
 * @param {number} yaw - 绕 Z 轴偏航，弧度
 * @param {number} pitch - 绕 X 轴俯仰，弧度
 * @returns {{x:number,y:number,z:number}} 单位视线方向
 */
function directionFromYawPitch(yaw, pitch) {
  const cosPitch = Math.cos(pitch)
  const sinPitch = Math.sin(pitch)
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  return {
    x: -cosPitch * sinYaw,
    y: cosPitch * cosYaw,
    z: sinPitch,
  }
}

/**
 * 由 yaw/pitch 得到视线、相机右方向和上方向。
 *
 * @param {number} yaw - 绕 Z 轴偏航，弧度
 * @param {number} pitch - 绕 X 轴俯仰，弧度
 * @returns {{forward: object, right: object, up: object}} 相机基向量
 */
function basisFromYawPitch(yaw, pitch) {
  const forward = directionFromYawPitch(yaw, pitch)
  const right = { x: Math.cos(yaw), y: Math.sin(yaw), z: 0 }
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  }
  return { forward, right, up }
}

/**
 * 把角度差收成最短路径，范围 (-π, π]。
 *
 * @param {number} from - 起始角，弧度
 * @param {number} to - 目标角，弧度
 * @returns {number} 最短角差，弧度
 */
function shortestAngleDelta(from, to) {
  const pi2 = Math.PI * 2
  let delta = (to - from) % pi2
  if (delta > Math.PI) delta -= pi2
  if (delta < -Math.PI) delta += pi2
  return delta
}

/**
 * 复制三维点，避免后续改到 Potree 内部向量。
 *
 * @param {{x:number,y:number,z:number}} point - 源点
 * @returns {{x:number,y:number,z:number}} 副本
 */
function copyPoint(point) {
  return { x: point.x, y: point.y, z: point.z }
}

/**
 * 包围盒中心。
 *
 * @param {{min: {x:number,y:number,z:number}, max: {x:number,y:number,z:number}}} box
 * @returns {{x:number,y:number,z:number}} 中心点
 */
function boxCenter(box) {
  return {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    z: (box.min.z + box.max.z) / 2,
  }
}

/**
 * 两点线性插值。
 *
 * @param {{x:number,y:number,z:number}} a - 起点
 * @param {{x:number,y:number,z:number}} b - 终点
 * @param {number} t - 插值系数，0 到 1
 * @returns {{x:number,y:number,z:number}} 插值点
 */
function lerpPoint(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  }
}

/**
 * 计算标准视角下刚好框住点云的相机距离。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @param {object|null} box - 点云包围盒
 * @param {{x:number,y:number,z:number}} target - 注视点
 * @param {number} yaw - 目标偏航，弧度
 * @param {number} pitch - 目标俯仰，弧度
 * @returns {number|null} 距离，包围盒无效时为 null
 */
function measureStandardDistance(viewer, box, target, yaw, pitch) {
  if (isInvalidBox(box)) return null
  const { forward, right, up } = basisFromYawPitch(yaw, pitch)
  const fov = viewer.scene.cameraP?.fov || DEFAULT_FOV
  return computeFitDistance(
    box, target, forward, right, up, fov, getCanvasAspect(viewer),
  )
}

/**
 * 把轨道相机放到指定偏航、俯仰、注视点和距离。
 *
 * @param {object} view - Potree View
 * @param {{yaw:number,pitch:number,radius:number,pivot:{x:number,y:number,z:number}}} pose
 * @returns {void}
 */
function applyStandardPose(view, pose) {
  view.yaw = pose.yaw
  view.pitch = pose.pitch
  view.radius = pose.radius
  const dir = view.direction
  view.position.set(
    pose.pivot.x - dir.x * pose.radius,
    pose.pivot.y - dir.y * pose.radius,
    pose.pivot.z - dir.z * pose.radius,
  )
}

/**
 * 组装一次标准视角飞行的起止姿态。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @param {object} view - Potree View
 * @param {{yaw:number,pitch:number}} pose - 目标偏航和俯仰
 * @returns {object} 起止姿态与角差
 */
function buildStandardMotion(viewer, view, pose) {
  const box = getPointCloudWorldBox(viewer)
  const startPivot = copyPoint(view.getPivot())
  const endPivot = isInvalidBox(box) ? startPivot : boxCenter(box)
  const fitted = measureStandardDistance(viewer, box, endPivot, pose.yaw, pose.pitch)
  return {
    start: {
      yaw: view.yaw,
      pitch: view.pitch,
      radius: view.radius,
      pivot: startPivot,
    },
    end: {
      yaw: pose.yaw,
      pitch: pose.pitch,
      radius: fitted ?? view.radius,
      pivot: endPivot,
    },
    yawDelta: shortestAngleDelta(view.yaw, pose.yaw),
    pitchDelta: pose.pitch - view.pitch,
  }
}

/**
 * 按插值系数取样飞行中的姿态。角差走最短路径。
 *
 * @param {object} motion - buildStandardMotion 的结果
 * @param {number} t - 插值系数，0 到 1
 * @returns {{yaw:number,pitch:number,radius:number,pivot:object}} 中间姿态
 */
function sampleStandardPose(motion, t) {
  return {
    yaw: motion.start.yaw + motion.yawDelta * t,
    pitch: motion.start.pitch + motion.pitchDelta * t,
    radius: motion.start.radius + (motion.end.radius - motion.start.radius) * t,
    pivot: lerpPoint(motion.start.pivot, motion.end.pivot, t),
  }
}

/**
 * 启动标准视角补间，结束时落到规范角度。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @param {object} view - Potree View
 * @param {object} motion - 起止姿态
 * @param {number} duration - 时长，单位毫秒
 * @returns {void}
 */
function startStandardViewTween(viewer, view, motion, duration) {
  const value = { t: 0 }
  const tween = new globalThis.TWEEN.Tween(value).to({ t: 1 }, duration)
  tween.easing(globalThis.TWEEN.Easing.Quartic.Out)
  tween.onUpdate(() => {
    applyStandardPose(view, sampleStandardPose(motion, value.t))
  })
  tween.onComplete(() => {
    applyStandardPose(view, motion.end)
    viewer.setMoveSpeed?.(motion.end.radius)
    if (viewer._standardViewTween === tween) viewer._standardViewTween = null
  })
  tween.start()
  viewer._standardViewTween = tween
}

/**
 * 平滑飞到导航立方体对应的标准视角，并把点云包围盒纳入画面。
 *
 * @param {object} viewer - Potree.Viewer 实例
 * @param {string} face - 立方体面：F 前、B 后、L 左、R 右、U 上、D 下
 * @param {number} [duration=700] - 飞行时长，单位毫秒
 * @returns {boolean} 是否开始飞行
 */
export function flyToStandardView(viewer, face, duration = STANDARD_VIEW_MS) {
  const pose = STANDARD_VIEWS[face]
  const view = viewer?.scene?.view
  if (!pose || !view) return false

  stopStandardViewFlight(viewer)
  stopOrbitInertia(viewer)
  const motion = buildStandardMotion(viewer, view, pose)
  if (!(duration > 0) || !globalThis.TWEEN) {
    applyStandardPose(view, motion.end)
    viewer.setMoveSpeed?.(motion.end.radius)
    return true
  }
  startStandardViewTween(viewer, view, motion, duration)
  return true
}
