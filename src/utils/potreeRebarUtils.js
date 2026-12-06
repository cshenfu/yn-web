import * as THREE from 'three'
import { rebarGroupKey } from './rebarCardSummary.js'

const REBAR_GREEN = 0x20e06a
const REBAR_HIGHLIGHT_COLOR = 0xff00ff
const HIT_THRESHOLD_PX = 10
// 接近实测钢筋半径。再粗会把相邻筋之间的空隙填死。
const REBAR_TUBE_RADIUS = 0.026
const REBAR_TUBE_SIDES = 4

const toVector3 = (coords) => {
  if (!Array.isArray(coords) || coords.length < 3) return null
  const values = coords.slice(0, 3).map(Number)
  if (!values.every(Number.isFinite)) return null
  return new THREE.Vector3(values[0], values[1], values[2])
}

const getWorldPoints = (geometryItem) => {
  const coordinates = geometryItem?.coordinates
  if (!Array.isArray(coordinates)) return []

  // rebar.geometry.coordinates is normally [[x, y, z], ...].
  // Accept one extra nesting level so the helper is safe for GeoJSON-like data.
  const points = Array.isArray(coordinates[0]?.[0])
    ? coordinates[0]
    : coordinates

  return points.map(toVector3).filter(Boolean)
}

/**
 * 以首点为局部原点。EPSG:4543 绝对值进 Float32 后，环向折线会抖成折线并随视角漂移。
 *
 * @param {Array<{x: number, y: number, z: number}>} points - 世界坐标，至少 1 个点
 * @returns {{origin: object, local: Array<{x: number, y: number, z: number}>}}
 * 局部坐标；origin 留给 mesh.position
 */
export function anchorPolyline(points) {
  const origin = points[0]
  return {
    origin,
    local: points.map((point) => ({
      x: point.x - origin.x,
      y: point.y - origin.y,
      z: point.z - origin.z,
    })),
  }
}

/**
 * 折线质心，不改入参点。
 *
 * @param {THREE.Vector3[]} points - 世界坐标
 * @returns {THREE.Vector3} 质心
 */
function polylineCenter(points) {
  const center = new THREE.Vector3()
  for (const point of points) center.add(point)
  return center.multiplyScalar(1 / points.length)
}

/**
 * 去掉重合顶点，避免零长度段把圆管拆坏。
 *
 * @param {Array<{x: number, y: number, z: number}>} local - 局部坐标
 * @returns {Array<{x: number, y: number, z: number}>} 相邻点相距超过 1 厘米的点
 */
function distinctLocalPoints(local) {
  const kept = [local[0]]
  for (let i = 1; i < local.length; i += 1) {
    const prev = kept[kept.length - 1]
    const dx = local[i].x - prev.x
    const dy = local[i].y - prev.y
    const dz = local[i].z - prev.z
    if (dx * dx + dy * dy + dz * dz > 1e-4) kept.push(local[i])
  }
  return kept
}

/**
 * 折线按段直线连接，不在转角外鼓。
 *
 * @param {THREE.Vector3[]} points - 局部坐标，至少 2 个点
 * @param {number} t - 曲线参数，0 到 1
 * @param {THREE.Vector3} target - 写入结果
 * @returns {THREE.Vector3} 折线上的点
 */
function pointOnPolyline(points, t, target) {
  const last = points.length - 1
  const x = Math.min(Math.max(t, 0) * last, last - 1e-6)
  const index = Math.floor(x)
  return target.lerpVectors(points[index], points[index + 1], x - index)
}

/**
 * 沿原始折线做细圆管。管心在检测中心线上，半径接近钢筋本身。
 *
 * @param {THREE.Vector3[]} points - 世界坐标
 * @param {THREE.Material} material - 共用材质
 * @returns {THREE.Mesh|null} 不足两个有效点时为 null
 */
function createAnchoredLine(points, material) {
  const { origin, local } = anchorPolyline(points)
  const pathPoints = distinctLocalPoints(local)
  if (pathPoints.length < 2) return null
  const vectors = pathPoints.map((point) => new THREE.Vector3(point.x, point.y, point.z))
  const curve = new THREE.Curve()
  curve.getPoint = (t, target = new THREE.Vector3()) => pointOnPolyline(vectors, t, target)
  const geometry = new THREE.TubeGeometry(
    curve,
    Math.max(vectors.length - 1, 1),
    REBAR_TUBE_RADIUS,
    REBAR_TUBE_SIDES,
    false,
  )
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(origin.x, origin.y, origin.z)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  return mesh
}

/**
 * 每条钢筋折线一根绿色圆管。records.points 仍是世界坐标，供点选投影。
 *
 * @param {Array<{coordinates: Array, properties?: object}>} geometry - rebar.geometry
 * @param {object} viewer - Potree Viewer
 * @param {{color?: number, opacity?: number}} [options] - 颜色与透明度
 * @returns {Array<object>} 含 group、records、material 的句柄
 */
export const buildRebarLines = (geometry = [], viewer, options = {}) => {
  if (!viewer?.scene?.scene || !Array.isArray(geometry)) return []

  const group = new THREE.Group()
  group.name = 'foundation-rebar-lines'
  group.frustumCulled = false
  const records = []
  const opacity = options.opacity ?? 1
  const material = new THREE.MeshBasicMaterial({
    color: options.color ?? REBAR_GREEN,
    transparent: opacity < 1,
    opacity,
    depthTest: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })

  for (const item of geometry) {
    const points = getWorldPoints(item)
    if (points.length < 2) continue
    const line = createAnchoredLine(points, material)
    if (!line) continue
    group.add(line)
    records.push({
      line,
      points,
      center: polylineCenter(points),
      properties: item.properties ?? {},
    })
  }

  if (!records.length) {
    material.dispose()
    return []
  }

  viewer.scene.scene.add(group)
  return [{ group, records, material }]
}

/**
 * 规格命中，或这根圆管就是当前点选。
 *
 * @param {object} properties - 钢筋 properties
 * @param {THREE.Object3D} line - 钢筋圆管
 * @param {{groupKey: string, diameterMm: number}|null} spec - 扫描规格
 * @param {THREE.Object3D|null} pickedLine - 点选的圆管
 * @returns {{spec: boolean, picked: boolean}} 是否规格命中、是否点选
 */
function rebarHighlightMatch(properties, line, spec, pickedLine) {
  const specMatch = !!spec
    && properties.diameterBinMm === spec.diameterMm
    && rebarGroupKey(properties) === spec.groupKey
    && properties.identityConfirmed !== false
  return { spec: specMatch, picked: !!pickedLine && line === pickedLine }
}

/**
 * 设置规格或点选高亮。点选与规格都用品红。包围盒只包规格命中。
 *
 * @param {Array<object>} handles - buildRebarLines 的句柄
 * @param {{groupKey: string, diameterMm: number}|null} spec - 扫描规格
 * @param {THREE.Object3D|null} [pickedLine=null] - 点选的那根圆管
 * @returns {THREE.Box3} 规格命中范围，未命中时为空
 */
export function highlightRebarSpec(handles, spec, pickedLine = null) {
  const bounds = new THREE.Box3()
  for (const handle of handles) {
    for (const { line, points, properties } of handle.records) {
      const match = rebarHighlightMatch(properties, line, spec, pickedLine)
      if (match.spec || match.picked) {
        if (!handle.highlightMaterial) {
          handle.highlightMaterial = handle.material.clone()
          handle.highlightMaterial.color.setHex(REBAR_HIGHLIGHT_COLOR)
        }
        line.material = handle.highlightMaterial
        if (match.spec) {
          for (const point of points) bounds.expandByPoint(point)
        }
      } else {
        line.material = handle.material
      }
    }
  }
  if (!bounds.isEmpty()) bounds.expandByScalar(REBAR_TUBE_RADIUS)
  return bounds
}

/**
 * 计算全部钢筋折线的世界坐标包围盒，供默认取景聚焦。
 *
 * @param {Array<{coordinates: Array}>} [geometry=[]] - rebar.geometry
 * @returns {THREE.Box3|null} 有效包围盒，无坐标时为 null
 */
export function computeRebarBounds(geometry = []) {
  if (!Array.isArray(geometry) || !geometry.length) return null
  const bounds = new THREE.Box3()
  for (const item of geometry) {
    for (const point of getWorldPoints(item)) {
      bounds.expandByPoint(point)
    }
  }
  if (bounds.isEmpty()) return null
  bounds.expandByScalar(REBAR_TUBE_RADIUS)
  return bounds
}

export const disposeRebarLines = (handles = [], viewer) => {
  for (const handle of handles) {
    if (handle?.group && viewer?.scene?.scene) {
      viewer.scene.scene.remove(handle.group)
    }
    for (const record of handle?.records ?? []) {
      record.line?.geometry?.dispose?.()
    }
    handle?.material?.dispose?.()
    handle?.highlightMaterial?.dispose?.()
  }
}

/**
 * 点到线段的屏幕距离，以及最近点在线段上的比例。
 *
 * @param {number} px - 点 x
 * @param {number} py - 点 y
 * @param {number} ax - 线段起点 x
 * @param {number} ay - 线段起点 y
 * @param {number} bx - 线段终点 x
 * @param {number} by - 线段终点 y
 * @returns {{distance: number, t: number}} 距离与 0 到 1 的比例
 */
function distanceToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax
  const aby = by - ay
  const lengthSquared = abx * abx + aby * aby
  if (!lengthSquared) {
    return { distance: Math.hypot(px - ax, py - ay), t: 0 }
  }
  const raw = ((px - ax) * abx + (py - ay) * aby) / lengthSquared
  const t = Math.max(0, Math.min(1, raw))
  const qx = ax + t * abx
  const qy = ay + t * aby
  return { distance: Math.hypot(px - qx, py - qy), t }
}

/**
 * 把世界点投到画布像素。
 *
 * @param {THREE.Vector3} point - 世界坐标
 * @param {object} camera - Three 相机
 * @param {{width: number, height: number}} rect - 画布矩形
 * @param {THREE.Vector3} target - 复用的投影向量
 * @returns {{x: number, y: number, behind: boolean}} 像素坐标
 */
function projectToScreen(point, camera, rect, target) {
  target.copy(point).project(camera)
  return {
    x: (target.x + 1) * 0.5 * rect.width,
    y: (1 - target.y) * 0.5 * rect.height,
    behind: target.z < -1 || target.z > 1,
  }
}

/**
 * 这根钢筋折线上离屏幕点最近的世界坐标。
 *
 * @param {object} record - 钢筋记录，含 points
 * @param {object} camera - Three 相机
 * @param {{width: number, height: number}} rect - 画布矩形
 * @param {number} targetX - 画布内 x
 * @param {number} targetY - 画布内 y
 * @param {THREE.Vector3} projected - 复用的投影向量
 * @returns {{distance: number, anchor: THREE.Vector3}|null} 无有效段时为 null
 */
function closestPointOnRebar(record, camera, rect, targetX, targetY, projected) {
  let best = null
  for (let i = 1; i < record.points.length; i += 1) {
    const start = projectToScreen(record.points[i - 1], camera, rect, projected)
    const end = projectToScreen(record.points[i], camera, rect, projected)
    if (start.behind && end.behind) continue
    const hit = distanceToSegment(targetX, targetY, start.x, start.y, end.x, end.y)
    if (best && hit.distance >= best.distance) continue
    best = {
      distance: hit.distance,
      anchor: new THREE.Vector3().lerpVectors(
        record.points[i - 1],
        record.points[i],
        hit.t,
      ),
    }
  }
  return best
}

/**
 * 找离屏幕点击最近的钢筋，锚点是该筋上离点击最近的位置。
 *
 * @param {Array<object>} handles - buildRebarLines 的句柄
 * @param {object} viewer - Potree Viewer
 * @param {number} clientX - 点击 clientX
 * @param {number} clientY - 点击 clientY
 * @param {{left: number, top: number, width: number, height: number}} rect - 画布矩形
 * @param {number} [threshold=10] - 命中像素阈值
 * @returns {{record: object, anchor: THREE.Vector3}|null} 未命中时为 null
 */
export const hitTestRebarLines = (
  handles,
  viewer,
  clientX,
  clientY,
  rect,
  threshold = HIT_THRESHOLD_PX,
) => {
  const camera = viewer?.scene?.getActiveCamera?.() ?? viewer?.scene?.camera
  if (!camera || !rect) return null

  camera.updateMatrixWorld(true)
  const targetX = clientX - rect.left
  const targetY = clientY - rect.top
  const projected = new THREE.Vector3()
  let closest = null
  let closestDistance = threshold

  for (const handle of handles ?? []) {
    for (const record of handle.records ?? []) {
      if (record.line?.visible === false) continue
      const hit = closestPointOnRebar(
        record,
        camera,
        rect,
        targetX,
        targetY,
        projected,
      )
      if (!hit || hit.distance >= closestDistance) continue
      closestDistance = hit.distance
      closest = { record, anchor: hit.anchor }
    }
  }

  return closest
}
