/**
 * potreePathOffsetUtils.js
 * 路径偏移指标可视化工具
 *
 * ── 渲染策略（独立 Overlay Canvas）──────────────────────────
 * Potree 的 EDL 合成器在 Three.js scene 渲染完成后把点云像素覆盖在上面，
 * 因此直接加到 viewer.scene.scene 的面片无法突破点云遮挡。
 *
 * 解决方案：
 *   1. 新建一个 transparent canvas，用 CSS absolute 叠在 Potree canvas 上方
 *   2. 用独立的 THREE.WebGLRenderer 渲染面片到这个 canvas
 *   3. 与 Potree 的 WebGL context 完全隔离，不受其渲染管线影响
 *   4. pointer-events: none，不影响 Potree 的鼠标交互
 *
 * ── 大坐标精度 ────────────────────────────────────────────────
 * mesh.position = ring[0]（大坐标），顶点为相对偏移（小坐标）
 * frustumCulled = false 防止 EPSG:4543 大坐标触发视锥剔除误判
 *
 * ── 三角剖分 ──────────────────────────────────────────────────
 * 内联 Earcut (mapbox/earcut 2.2.2, MIT)
 */

 import * as THREE from 'three'

 const Z_OFFSET = 0.3
 
 const ALLOWED_LABELS = new Set(['施工道路', '设计道路', '重叠道路面'])
 
 // ── 模块级 Overlay 状态 ────────────────────────────────────────
 let _overlayRenderer = null
 let _overlayCanvas   = null
 let _overlayScene    = null
 let _rafId           = null
 let _resizeObserver  = null
 
 // ─────────────────────────────────────────────────────────────
 // Earcut (mapbox/earcut 2.2.2, MIT License) — 直接内联
 // ─────────────────────────────────────────────────────────────
 
 function earcut(data, holeIndices, dim) {
   dim = dim || 2
   const hasHoles = holeIndices && holeIndices.length
   const outerLen = hasHoles ? holeIndices[0] * dim : data.length
   let outerNode = _linkedList(data, 0, outerLen, dim, true)
   const triangles = []
   if (!outerNode || outerNode.next === outerNode.prev) return triangles
   let minX, minY, maxX, maxY, x, y, invSize
   if (hasHoles) outerNode = _eliminateHoles(data, holeIndices, outerNode, dim)
   if (data.length > 80 * dim) {
     minX = maxX = data[0]; minY = maxY = data[1]
     for (let i = dim; i < outerLen; i += dim) {
       x = data[i]; y = data[i + 1]
       if (x < minX) minX = x; if (y < minY) minY = y
       if (x > maxX) maxX = x; if (y > maxY) maxY = y
     }
     invSize = Math.max(maxX - minX, maxY - minY)
     invSize = invSize !== 0 ? 1 / invSize : 0
   }
   _earcutLinked(outerNode, triangles, dim, minX, minY, invSize)
   return triangles
 }
 function _linkedList(data, start, end, dim, clockwise) {
   let i, last
   if (clockwise === (_earcutSignedArea(data, start, end, dim) > 0)) {
     for (i = start; i < end; i += dim) last = _insertNode(i, data[i], data[i + 1], last)
   } else {
     for (i = end - dim; i >= start; i -= dim) last = _insertNode(i, data[i], data[i + 1], last)
   }
   if (last && _eqNode(last, last.next)) { _removeNode(last); last = last.next }
   return last
 }
 function _filterPoints(start, end) {
   if (!start) return start
   if (!end) end = start
   let p = start, again
   do {
     again = false
     if (!p.steiner && (_eqNode(p, p.next) || _area(p.prev, p, p.next) === 0)) {
       _removeNode(p); p = end = p.prev
       if (p === p.next) break
       again = true
     } else { p = p.next }
   } while (again || p !== end)
   return end
 }
 function _earcutLinked(ear, triangles, dim, minX, minY, invSize, pass) {
   if (!ear) return
   if (!pass && invSize) _indexCurve(ear, minX, minY, invSize)
   let stop = ear, prev, next
   while (ear.prev !== ear.next) {
     prev = ear.prev; next = ear.next
     if (invSize ? _isEarHashed(ear, minX, minY, invSize) : _isEar(ear)) {
       triangles.push(prev.i / dim); triangles.push(ear.i / dim); triangles.push(next.i / dim)
       _removeNode(ear); ear = next.next; stop = next.next; continue
     }
     ear = next
     if (ear === stop) {
       if (!pass) { _earcutLinked(_filterPoints(ear), triangles, dim, minX, minY, invSize, 1) }
       else if (pass === 1) {
         ear = _cureLocalIntersections(_filterPoints(ear), triangles, dim)
         _earcutLinked(ear, triangles, dim, minX, minY, invSize, 2)
       } else if (pass === 2) { _splitEarcut(ear, triangles, dim, minX, minY, invSize) }
       break
     }
   }
 }
 function _isEar(ear) {
   const a = ear.prev, b = ear, c = ear.next
   if (_area(a, b, c) >= 0) return false
   let p = ear.next.next
   while (p !== ear.prev) {
     if (_pointInTriangle(a.x, a.y, b.x, b.y, c.x, c.y, p.x, p.y) && _area(p.prev, p, p.next) >= 0) return false
     p = p.next
   }
   return true
 }
 function _isEarHashed(ear, minX, minY, invSize) {
   const a = ear.prev, b = ear, c = ear.next
   if (_area(a, b, c) >= 0) return false
   const minTX = a.x < b.x ? (a.x < c.x ? a.x : c.x) : (b.x < c.x ? b.x : c.x)
   const minTY = a.y < b.y ? (a.y < c.y ? a.y : c.y) : (b.y < c.y ? b.y : c.y)
   const maxTX = a.x > b.x ? (a.x > c.x ? a.x : c.x) : (b.x > c.x ? b.x : c.x)
   const maxTY = a.y > b.y ? (a.y > c.y ? a.y : c.y) : (b.y > c.y ? b.y : c.y)
   const minZ = _zOrder(minTX, minTY, minX, minY, invSize)
   const maxZ = _zOrder(maxTX, maxTY, minX, minY, invSize)
   let p = ear.prevZ, n = ear.nextZ
   while (p && p.z >= minZ && n && n.z <= maxZ) {
     if (p !== ear.prev && p !== ear.next && _pointInTriangle(a.x, a.y, b.x, b.y, c.x, c.y, p.x, p.y) && _area(p.prev, p, p.next) >= 0) return false
     p = p.prevZ
     if (n !== ear.prev && n !== ear.next && _pointInTriangle(a.x, a.y, b.x, b.y, c.x, c.y, n.x, n.y) && _area(n.prev, n, n.next) >= 0) return false
     n = n.nextZ
   }
   while (p && p.z >= minZ) {
     if (p !== ear.prev && p !== ear.next && _pointInTriangle(a.x, a.y, b.x, b.y, c.x, c.y, p.x, p.y) && _area(p.prev, p, p.next) >= 0) return false
     p = p.prevZ
   }
   while (n && n.z <= maxZ) {
     if (n !== ear.prev && n !== ear.next && _pointInTriangle(a.x, a.y, b.x, b.y, c.x, c.y, n.x, n.y) && _area(n.prev, n, n.next) >= 0) return false
     n = n.nextZ
   }
   return true
 }
 function _cureLocalIntersections(start, triangles, dim) {
   let p = start
   do {
     const a = p.prev, b = p.next.next
     if (!_eqNode(a, b) && _intersects(a, p, p.next, b) && _locallyInside(a, b) && _locallyInside(b, a)) {
       triangles.push(a.i / dim); triangles.push(p.i / dim); triangles.push(b.i / dim)
       _removeNode(p); _removeNode(p.next); p = start = b
     }
     p = p.next
   } while (p !== start)
   return _filterPoints(p)
 }
 function _splitEarcut(start, triangles, dim, minX, minY, invSize) {
   let a = start
   do {
     let b = a.next.next
     while (b !== a.prev) {
       if (a.i !== b.i && _isValidDiagonal(a, b)) {
         let c = _splitPolygon(a, b)
         a = _filterPoints(a, a.next); c = _filterPoints(c, c.next)
         _earcutLinked(a, triangles, dim, minX, minY, invSize)
         _earcutLinked(c, triangles, dim, minX, minY, invSize)
         return
       }
       b = b.next
     }
     a = a.next
   } while (a !== start)
 }
 function _eliminateHoles(data, holeIndices, outerNode, dim) {
   const queue = []
   for (let i = 0, len = holeIndices.length; i < len; i++) {
     const start = holeIndices[i] * dim
     const end = i < len - 1 ? holeIndices[i + 1] * dim : data.length
     const list = _linkedList(data, start, end, dim, false)
     if (list === list.next) list.steiner = true
     queue.push(_getLeftmost(list))
   }
   queue.sort((a, b) => a.x - b.x)
   for (let i = 0; i < queue.length; i++) {
     _eliminateHole(queue[i], outerNode)
     outerNode = _filterPoints(outerNode, outerNode.next)
   }
   return outerNode
 }
 function _eliminateHole(hole, outerNode) {
   outerNode = _findHoleBridge(hole, outerNode)
   if (outerNode) {
     const b = _splitPolygon(outerNode, hole)
     _filterPoints(outerNode, outerNode.next)
     _filterPoints(b, b.next)
   }
 }
 function _findHoleBridge(hole, outerNode) {
   let p = outerNode
   const hx = hole.x, hy = hole.y
   let qx = -Infinity, m
   do {
     if (hy <= p.y && hy >= p.next.y && p.next.y !== p.y) {
       const x = p.x + (hy - p.y) * (p.next.x - p.x) / (p.next.y - p.y)
       if (x <= hx && x > qx) {
         qx = x
         if (x === hx) { if (hy === p.y) return p; if (hy === p.next.y) return p.next }
         m = p.x < p.next.x ? p : p.next
       }
     }
     p = p.next
   } while (p !== outerNode)
   if (!m) return null
   if (hx === qx) return m
   const stop = m, mx = m.x, my = m.y
   let tanMin = Infinity, tan
   p = m
   do {
     if (hx >= p.x && p.x >= mx && hx !== p.x &&
       _pointInTriangle(hy < my ? hx : qx, hy, mx, my, hy < my ? qx : hx, hy, p.x, p.y)) {
       tan = Math.abs(hy - p.y) / (hx - p.x)
       if (_locallyInside(p, hole) && (tan < tanMin || (tan === tanMin && (p.x > m.x || (p.x === m.x && _sectorContainsSector(m, p)))))) {
         m = p; tanMin = tan
       }
     }
     p = p.next
   } while (p !== stop)
   return m
 }
 function _sectorContainsSector(m, p) { return _area(m.prev, m, p.prev) < 0 && _area(p.next, m, m.next) < 0 }
 function _indexCurve(start, minX, minY, invSize) {
   let p = start
   do {
     if (p.z === null) p.z = _zOrder(p.x, p.y, minX, minY, invSize)
     p.prevZ = p.prev; p.nextZ = p.next; p = p.next
   } while (p !== start)
   p.prevZ.nextZ = null; p.prevZ = null
   _sortLinked(p)
 }
 function _sortLinked(list) {
   let i, p, q, e, tail, numMerges, pSize, qSize, inSize = 1
   do {
     p = list; list = null; tail = null; numMerges = 0
     while (p) {
       numMerges++; q = p; pSize = 0
       for (i = 0; i < inSize; i++) { pSize++; q = q.nextZ; if (!q) break }
       qSize = inSize
       while (pSize > 0 || (qSize > 0 && q)) {
         if (pSize !== 0 && (qSize === 0 || !q || p.z <= q.z)) { e = p; p = p.nextZ; pSize-- }
         else { e = q; q = q.nextZ; qSize-- }
         if (tail) tail.nextZ = e; else list = e
         e.prevZ = tail; tail = e
       }
       p = q
     }
     tail.nextZ = null; inSize *= 2
   } while (numMerges > 1)
   return list
 }
 function _zOrder(x, y, minX, minY, invSize) {
   x = 32767 * (x - minX) * invSize; y = 32767 * (y - minY) * invSize
   x = (x | (x << 8)) & 0x00FF00FF; x = (x | (x << 4)) & 0x0F0F0F0F
   x = (x | (x << 2)) & 0x33333333; x = (x | (x << 1)) & 0x55555555
   y = (y | (y << 8)) & 0x00FF00FF; y = (y | (y << 4)) & 0x0F0F0F0F
   y = (y | (y << 2)) & 0x33333333; y = (y | (y << 1)) & 0x55555555
   return x | (y << 1)
 }
 function _getLeftmost(start) {
   let p = start, leftmost = start
   do { if (p.x < leftmost.x || (p.x === leftmost.x && p.y < leftmost.y)) leftmost = p; p = p.next } while (p !== start)
   return leftmost
 }
 function _pointInTriangle(ax, ay, bx, by, cx, cy, px, py) {
   return (cx - px) * (ay - py) - (ax - px) * (cy - py) >= 0 &&
     (ax - px) * (by - py) - (bx - px) * (ay - py) >= 0 &&
     (bx - px) * (cy - py) - (cx - px) * (by - py) >= 0
 }
 function _isValidDiagonal(a, b) {
   return a.next.i !== b.i && a.prev.i !== b.i && !_intersectsPolygon(a, b) &&
     (_locallyInside(a, b) && _locallyInside(b, a) && _middleInside(a, b) &&
     (_area(a.prev, a, b.prev) || _area(a, b.prev, b)) ||
     _eqNode(a, b) && _area(a.prev, a, a.next) > 0 && _area(b.prev, b, b.next) > 0)
 }
 function _area(p, q, r) { return (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y) }
 function _eqNode(p1, p2) { return p1.x === p2.x && p1.y === p2.y }
 function _intersects(p1, q1, p2, q2) {
   const o1 = _sign(_area(p1, q1, p2)), o2 = _sign(_area(p1, q1, q2))
   const o3 = _sign(_area(p2, q2, p1)), o4 = _sign(_area(p2, q2, q1))
   if (o1 !== o2 && o3 !== o4) return true
   if (o1 === 0 && _onSegment(p1, p2, q1)) return true
   if (o2 === 0 && _onSegment(p1, q2, q1)) return true
   if (o3 === 0 && _onSegment(p2, p1, q2)) return true
   if (o4 === 0 && _onSegment(p2, q1, q2)) return true
   return false
 }
 function _onSegment(p, q, r) {
   return q.x <= Math.max(p.x, r.x) && q.x >= Math.min(p.x, r.x) &&
     q.y <= Math.max(p.y, r.y) && q.y >= Math.min(p.y, r.y)
 }
 function _sign(num) { return num > 0 ? 1 : num < 0 ? -1 : 0 }
 function _intersectsPolygon(a, b) {
   let p = a
   do {
     if (p.i !== a.i && p.next.i !== a.i && p.i !== b.i && p.next.i !== b.i && _intersects(p, p.next, a, b)) return true
     p = p.next
   } while (p !== a)
   return false
 }
 function _locallyInside(a, b) {
   return _area(a.prev, a, a.next) < 0
     ? _area(a, b, a.next) >= 0 && _area(a, a.prev, b) >= 0
     : _area(a, b, a.prev) < 0 || _area(a, a.next, b) < 0
 }
 function _middleInside(a, b) {
   let p = a, inside = false
   const px = (a.x + b.x) / 2, py = (a.y + b.y) / 2
   do {
     if ((p.y > py) !== (p.next.y > py) && p.next.y !== p.y &&
       (px < (p.next.x - p.x) * (py - p.y) / (p.next.y - p.y) + p.x))
       inside = !inside
     p = p.next
   } while (p !== a)
   return inside
 }
 function _splitPolygon(a, b) {
   const a2 = new _Node(a.i, a.x, a.y), b2 = new _Node(b.i, b.x, b.y)
   const an = a.next, bp = b.prev
   a.next = b; b.prev = a; a2.next = an; an.prev = a2
   b2.next = a2; a2.prev = b2; bp.next = b2; b2.prev = bp
   return b2
 }
 function _insertNode(i, x, y, last) {
   const p = new _Node(i, x, y)
   if (!last) { p.prev = p; p.next = p }
   else { p.next = last.next; p.prev = last; last.next.prev = p; last.next = p }
   return p
 }
 function _removeNode(p) {
   p.next.prev = p.prev; p.prev.next = p.next
   if (p.prevZ) p.prevZ.nextZ = p.nextZ
   if (p.nextZ) p.nextZ.prevZ = p.prevZ
 }
 function _Node(i, x, y) {
   this.i = i; this.x = x; this.y = y
   this.prev = null; this.next = null
   this.z = null; this.prevZ = null; this.nextZ = null
   this.steiner = false
 }
 function _earcutSignedArea(data, start, end, dim) {
   let sum = 0
   for (let i = start, j = end - dim; i < end; i += dim) {
     sum += (data[j] - data[i]) * (data[i + 1] + data[j + 1])
     j = i
   }
   return sum
 }
 
 // ─────────────────────────────────────────────────────────────
 // Overlay Canvas 管理
 // ─────────────────────────────────────────────────────────────
 
 function _initOverlay(viewer) {
   if (_overlayRenderer) return
 
   const potreeCanvas = viewer.renderer.domElement
   const container    = potreeCanvas.parentElement
   if (!container) return
 
   _overlayCanvas = document.createElement('canvas')
   Object.assign(_overlayCanvas.style, {
     position:      'absolute',
     top:           '0',
     left:          '0',
     width:         '100%',
     height:        '100%',
     pointerEvents: 'none',
     zIndex:        '5',
   })
   container.appendChild(_overlayCanvas)
 
   _overlayRenderer = new THREE.WebGLRenderer({
     canvas:    _overlayCanvas,
     alpha:     true,
     antialias: true,
   })
   _overlayRenderer.setPixelRatio(window.devicePixelRatio)
   _overlayRenderer.setClearColor(0x000000, 0)
 
   _overlayScene = new THREE.Scene()
 
   const syncSize = () => {
     if (!_overlayRenderer) return
     const w = potreeCanvas.clientWidth
     const h = potreeCanvas.clientHeight
     _overlayRenderer.setSize(w, h, false)
   }
   syncSize()
   _resizeObserver = new ResizeObserver(syncSize)
   _resizeObserver.observe(potreeCanvas)
 }
 
 function _startRenderLoop(viewer) {
   if (_rafId != null) return
 
   const tick = () => {
     _rafId = requestAnimationFrame(tick)
     if (!_overlayRenderer || !_overlayScene || !viewer?.scene) return
 
     const cam = viewer.scene.getActiveCamera?.() ?? viewer.scene.camera
     if (!cam) return
 
     cam.updateMatrixWorld(true)
     _overlayRenderer.render(_overlayScene, cam)
   }
 
   _rafId = requestAnimationFrame(tick)
 }
 
 function _destroyOverlay() {
   if (_rafId != null) { cancelAnimationFrame(_rafId); _rafId = null }
   _resizeObserver?.disconnect(); _resizeObserver = null
   if (_overlayRenderer) { _overlayRenderer.dispose(); _overlayRenderer = null }
   if (_overlayCanvas)   { _overlayCanvas.parentElement?.removeChild(_overlayCanvas); _overlayCanvas = null }
   _overlayScene = null
 }
 
 // ─────────────────────────────────────────────────────────────
 // 几何体构建
 // ─────────────────────────────────────────────────────────────
 
 
function createPointCloudSampler(viewer, bounds) {
  const cells = new Map(), seen = new Set(), size = 1
  let count = 0, maxZ = -Infinity, visitedNodeCount = 0, loadedNodeCount = 0
  let positionGeometryCount = 0, totalPointCount = 0
  let worldMinX = Infinity, worldMaxX = -Infinity
  let worldMinY = Infinity, worldMaxY = -Infinity
  let nearPointCount = 0
  const clouds = viewer?.scene?.pointclouds ?? []

  // 与 potreeWidthUtils.sampleAllZ 保持一致：
  // 从 root 遍历已加载节点，使用 matrixWorld.elements 手动转换世界坐标。
  for (const cloud of clouds) {
    cloud.updateMatrixWorld?.(true)
    const e = cloud.matrixWorld?.elements
    if (!e) continue
    const stack = cloud.root ? [cloud.root] : []

    while (stack.length) {
      const node = stack.pop()
      if (!node) continue
      visitedNodeCount++

      const children = node.children
      if (children) {
        if (Array.isArray(children)) {
          for (const child of children) if (child) stack.push(child)
        } else {
          for (const key of Object.keys(children)) if (children[key]) stack.push(children[key])
        }
      }

      if (!node.loaded) continue
      loadedNodeCount++
      const geometry = node.geometryNode?.geometry ?? node.geometry
      if (!geometry || seen.has(geometry)) continue
      const posArr = geometry.attributes?.position?.array
      if (!posArr?.length) continue
      positionGeometryCount++
      seen.add(geometry)

      for (let i = 0; i < posArr.length; i += 3) {
        const lx = posArr[i]
        const ly = posArr[i + 1]
        const lz = posArr[i + 2]
        const wx = e[0] * lx + e[4] * ly + e[8] * lz + e[12]
        const wy = e[1] * lx + e[5] * ly + e[9] * lz + e[13]
        const wz = e[2] * lx + e[6] * ly + e[10] * lz + e[14]
        if (!Number.isFinite(wx + wy + wz)) continue

        totalPointCount++
        worldMinX = Math.min(worldMinX, wx)
        worldMaxX = Math.max(worldMaxX, wx)
        worldMinY = Math.min(worldMinY, wy)
        worldMaxY = Math.max(worldMaxY, wy)

        // 建筑面片坐标与点云坐标存在少量偏差时，先保留 50 米范围内的点，
        // 并打印实际坐标范围以判断 CRS / 矩阵是否一致。
        if (wx < bounds.minX - 50 || wx > bounds.maxX + 50
          || wy < bounds.minY - 50 || wy > bounds.maxY + 50) continue

        nearPointCount++
        const key = Math.floor(wx / size) + ':' + Math.floor(wy / size)
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key).push({ x: wx, y: wy, z: wz })
        maxZ = Math.max(maxZ, wz)
        count++
      }
    }
  }

  console.warn('[BuildingArea][点云采样统计]', {
    pointCloudCount: clouds.length, visitedNodeCount, loadedNodeCount,
    positionGeometryCount, totalPointCount, nearPointCount,
    sampledPointCount: count,
    pointCloudWorldBounds: totalPointCount ? {
      minX: worldMinX, maxX: worldMaxX, minY: worldMinY, maxY: worldMaxY,
    } : null,
    buildingAreaBounds: bounds,
    maxZ: Number.isFinite(maxZ) ? maxZ : null,
  })
  if (!count) return null

  const sampleZ = (x, y) => {
    const ix = Math.floor(x / size), iy = Math.floor(y / size), near = []
    for (let dx = -50; dx <= 50; dx++) for (let dy = -50; dy <= 50; dy++) {
      for (const point of cells.get((ix + dx) + ':' + (iy + dy)) ?? []) {
        const d2 = (point.x - x) ** 2 + (point.y - y) ** 2
        if (d2 <= 2500) near.push({ z: point.z, d2 })
      }
    }
    if (!near.length) return null
    near.sort((a, b) => a.d2 - b.d2)
    let sum = 0, weight = 0
    for (const point of near.slice(0, 7)) {
      const w = 1 / Math.max(point.d2, 0.0025)
      sum += point.z * w
      weight += w
    }
    return weight ? sum / weight : null
  }
  // 整个建筑面积附近已加载点云的最高 Z，作为统一水平面高度。
  sampleZ.maxZ = maxZ
  return sampleZ
}
function ringHasZ(ring) {
  const open = ring?.length > 1 && ring[0][0] === ring[ring.length - 1][0]
    && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring
  return open.length >= 3 && open.every((pt) => pt?.[2] != null && Number.isFinite(Number(pt[2])))
}

function buildFlatPolygonGeometry(ring, origin, planeZ) {
  const ox = origin[0], oy = origin[1], oz = origin[2] ?? 0
  const first = ring[0], last = ring[ring.length - 1]
  const open = last[0] === first[0] && last[1] === first[1] ? ring.slice(0, -1) : ring
  if (open.length < 3) return null
  const indices = earcut(open.flatMap((p) => [p[0] - ox, p[1] - oy]), null, 2)
  if (!indices.length) return null
  const positions = new Float32Array(indices.length * 3)
  for (let i = 0; i < indices.length; i++) {
    const point = open[indices[i]]
    positions[i * 3] = point[0] - ox
    positions[i * 3 + 1] = point[1] - oy
    // 所有顶点使用同一个 Z，保证面片是严格水平的平面。
    positions[i * 3 + 2] = planeZ - oz + Z_OFFSET
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  return geometry
}

/**
 * 将事故油池等体积类 Polygon 按 properties.height 向下拉伸为实体。
 * 顶面沿用接口 XYZ，底面按高度向下偏移，侧面连接上下轮廓。
 */
function buildExtrudedPolygonGeometry(ring, origin, depth) {
  const ox = origin[0], oy = origin[1], oz = origin[2] ?? 0
  const first = ring[0], last = ring[ring.length - 1]
  const openRing = last[0] === first[0] && last[1] === first[1]
    ? ring.slice(0, -1)
    : ring
  if (openRing.length < 3 || !Number.isFinite(depth) || depth <= 0) return null

  const indices = earcut(openRing.flatMap((point) => [point[0] - ox, point[1] - oy]), null, 2)
  if (!indices.length) return null
  const positions = []
  const pushPoint = (point, zOffset = 0) => {
    positions.push(point[0] - ox, point[1] - oy, (point[2] ?? 0) - oz + zOffset + Z_OFFSET)
  }

  // 顶面
  for (let i = 0; i < indices.length; i += 3) {
    pushPoint(openRing[indices[i]])
    pushPoint(openRing[indices[i + 1]])
    pushPoint(openRing[indices[i + 2]])
  }
  // 底面，反转三角形方向
  for (let i = 0; i < indices.length; i += 3) {
    pushPoint(openRing[indices[i + 2]], -depth)
    pushPoint(openRing[indices[i + 1]], -depth)
    pushPoint(openRing[indices[i]], -depth)
  }
  // 侧壁
  for (let i = 0; i < openRing.length; i++) {
    const a = openRing[i]
    const b = openRing[(i + 1) % openRing.length]
    pushPoint(a)
    pushPoint(b)
    pushPoint(b, -depth)
    pushPoint(a)
    pushPoint(b, -depth)
    pushPoint(a, -depth)
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  const topVertexCount = indices.length * 2
  const sideVertexCount = openRing.length * 6
  // 顶面、底面、侧壁分配独立材质组，确保侧壁颜色与顶面区分。
  geometry.addGroup(0, indices.length, 0)
  geometry.addGroup(indices.length, indices.length, 1)
  geometry.addGroup(indices.length * 2, sideVertexCount, 2)
  geometry.computeVertexNormals()
  return geometry
}

function buildPolygonGeometry(ring, origin) {
   const ox = origin[0]
   const oy = origin[1]
   const oz = origin[2] ?? 0
 
   const first    = ring[0]
   const last     = ring[ring.length - 1]
   const isClosed = last[0] === first[0] && last[1] === first[1]
   const openRing = isClosed ? ring.slice(0, -1) : ring
 
   if (openRing.length < 3) return null
 
   const coords2D = []
   for (const pt of openRing) {
     coords2D.push(pt[0] - ox, pt[1] - oy)
   }
 
   const indices = earcut(coords2D, null, 2)
   console.log('[PathOffset] earcut indices:', indices.length, '| ring points:', openRing.length)
   if (!indices.length) return null
 
   const triCount  = indices.length / 3
   const positions = new Float32Array(triCount * 9)
 
   for (let t = 0; t < triCount; t++) {
     for (let v = 0; v < 3; v++) {
       const vi   = indices[t * 3 + v]
       const base = t * 9 + v * 3
       positions[base]     = openRing[vi][0] - ox
       positions[base + 1] = openRing[vi][1] - oy
       positions[base + 2] = (openRing[vi][2] ?? 0) - oz + Z_OFFSET
     }
   }
 
   const geometry = new THREE.BufferGeometry()
   geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
   return geometry
 }
 
 // ─────────────────────────────────────────────────────────────
 // 面积标注工具函数
 // ─────────────────────────────────────────────────────────────
 
 /** 鞋带公式计算多边形面积（m²），后备用，优先用 feature.properties.area */
 function computePolygonArea(ring) {
   let area = 0
   const n = ring.length
   for (let i = 0, j = n - 1; i < n; j = i++) {
     area += ring[j][0] * ring[i][1]
     area -= ring[i][0] * ring[j][1]
   }
   return Math.abs(area / 2)
 }
 
 /** 算术平均重心 */
 function computePolygonCentroid(ring) {
   let cx = 0, cy = 0, cz = 0
   for (const pt of ring) {
     cx += pt[0]
     cy += pt[1]
     cz += (pt[2] ?? 0)
   }
   const n = ring.length
   return { x: cx / n, y: cy / n, z: cz / n }
 }
 
 /**
  * 生成面积标注平面（文字平铺贴合地面，不朝向镜头）
  *
  * 原理：THREE.PlaneGeometry 默认朝向 +Z（朝上），坐标系 Z=高程，
  * 因此平面自然平躺在水平路面上，文字随视角旋转，不是广告牌。
  *
  * @param {string} label   面的类型名称，显示在第一行
  * @param {number} areaM2  面积（m²），显示在第二行
  */
 function makeAreaLabel(label, areaM2, precision = 1, scale = 1, height = null, volume = null) {
    // 同时标注面积、体积和高度时增加画布高度，避免文字重叠。
    const hasHeight = height != null && Number.isFinite(Number(height))
    const hasVolume = volume != null && Number.isFinite(Number(volume))
    const hasExtraLine = hasHeight || hasVolume
    const W = 512
    const H = hasHeight && hasVolume ? 220 : hasExtraLine ? 176 : 128
   const canvas = document.createElement('canvas')
   canvas.width  = W
   canvas.height = H
   const ctx = canvas.getContext('2d')
 
   ctx.clearRect(0, 0, W, H)
 
   // 绘制带黑色描边的亮蓝文字（在浅色/深色点云背景均清晰）
   const drawText = (text, x, y, fontSize) => {
     ctx.font         = `bold ${fontSize}px sans-serif`
     ctx.textAlign    = 'center'
     ctx.textBaseline = 'middle'
     ctx.fillStyle    = 'rgba(0,0,0,0.9)'
     for (const [dx, dy] of [[-2,0],[2,0],[0,-2],[0,2],[-1,-1],[1,1],[-1,1],[1,-1]]) {
       ctx.fillText(text, x + dx, y + dy)
     }
     ctx.fillStyle = '#5BC8F5'
     ctx.fillText(text, x, y)
   }
 
   drawText(label, W / 2, hasExtraLine ? 26 : 36, 27)
    drawText(`${Number(areaM2).toFixed(precision)} m²`, W / 2, hasExtraLine ? 72 : 90, 30)
    if (hasVolume) {
      drawText(`体积 ${Number(volume).toFixed(2)} m³`, W / 2, hasHeight ? 124 : 136, 28)
    }
    if (hasHeight) {
      drawText(`高度 ${Number(height).toFixed(2)} m`, W / 2, hasVolume ? 178 : 136, 28)
    }
 
   const texture  = new THREE.CanvasTexture(canvas)
   const material = new THREE.MeshBasicMaterial({
     map:         texture,
     transparent: true,
     depthWrite:  false,
     depthTest:   false,
     side:        THREE.DoubleSide,
   })
 
   // 世界单位（米）。宽:高 = 4:1，与 Canvas 比例一致
   // 根据你的场景尺度调整，当前适合 50~200m 俯视距离
   const planeW = 30 * scale
    const planeH = (hasHeight && hasVolume ? 13.5 : hasExtraLine ? 10.5 : 7.5) * scale
   const geometry = new THREE.PlaneGeometry(planeW, planeH)
   const mesh     = new THREE.Mesh(geometry, material)
   mesh.frustumCulled = false
 
   return { labelMesh: mesh, labelGeo: geometry, labelMat: material, labelTex: texture }
 }
 
 // ─────────────────────────────────────────────────────────────
 // 公开 API
 // ─────────────────────────────────────────────────────────────
 
 export const FEATURE_STYLE = {
   '设计道路': { color: '#3A7BD5', opacity: 0.55 },
   '施工道路': { color: '#E74C3C', opacity: 0.55 },
   '重叠道路面':    { color: '#27AE60', opacity: 0.55 },
   '设计挡墙': { color: '#EAB308', opacity: 0.55 },
   '施工挡墙': { color: '#1F6BFF', opacity: 0.55 },
 }
 
 /**
  * 解析面片绘制选项。
  *
  * @param {object} [options] - 可选配置
  * @param {Set<string>|null} [options.allowedLabels] - 允许的 label；null 表示不过滤
  * @param {boolean} [options.showAreaLabel] - 是否绘制面积文字，默认 true
  * @returns {{labelFilter: Set<string>|null, showAreaLabel: boolean}} 解析结果
  */
 function resolveOverlayOptions(options) {
   const labelFilter = options?.allowedLabels === undefined
     ? ALLOWED_LABELS
     : options.allowedLabels
   return {
     labelFilter,
     showAreaLabel: options?.showAreaLabel !== false,
   }
 }

 /**
  * 为单个 Polygon 创建 overlay 面片，可选面积标注。
  *
  * @param {Array} ring - 外环坐标
  * @param {object} feature - GeoJSON feature
  * @param {string} colorHex - 填充色
  * @param {number} opacity - 透明度
  * @param {boolean} showAreaLabel - 是否绘制面积文字
  * @returns {object|null} 可 dispose 的对象
  */
 function addOverlayPolygon(ring, feature, colorHex, opacity, showAreaLabel, areaPrecision = 1, geometryOptions = {}) {
   if (!ring?.length) return null
   const origin = ring[0]
   const hasZ = ringHasZ(ring)
   const extrusionDepth = Number(geometryOptions.extrusionDepth)
   const geometry = Number.isFinite(extrusionDepth) && extrusionDepth > 0
     ? buildExtrudedPolygonGeometry(ring, origin, extrusionDepth)
     : geometryOptions.flatZ != null && !hasZ
       ? buildFlatPolygonGeometry(ring, origin, geometryOptions.flatZ)
       : buildPolygonGeometry(ring, origin)
   if (!geometry) return null
   const baseMaterialOptions = {
     side: THREE.DoubleSide,
     transparent: true,
     opacity,
     depthWrite: false,
     depthTest: false,
   }
   const material = Number.isFinite(Number(geometryOptions.extrusionDepth))
     && Number(geometryOptions.extrusionDepth) > 0
     ? [
       new THREE.MeshBasicMaterial({
         ...baseMaterialOptions,
         color: new THREE.Color(colorHex),
       }),
       new THREE.MeshBasicMaterial({
         ...baseMaterialOptions,
         color: new THREE.Color(colorHex).multiplyScalar(0.48),
       }),
       new THREE.MeshBasicMaterial({
         ...baseMaterialOptions,
         color: new THREE.Color(colorHex).multiplyScalar(0.22),
       }),
     ]
     : new THREE.MeshBasicMaterial({
       ...baseMaterialOptions,
       color: new THREE.Color(colorHex),
     })
   const mesh = new THREE.Mesh(geometry, material)
   mesh.position.set(origin[0], origin[1], origin[2] ?? 0)
   mesh.frustumCulled = false
   _overlayScene.add(mesh)
   const obj = {
     mesh, geometry, material,
     labelMesh: null, labelGeo: null, labelMat: null, labelTex: null,
   }
   if (showAreaLabel) attachAreaLabel(
     obj, feature, ring, areaPrecision, geometryOptions.flatZ,
     geometryOptions.labelScale ?? 1,
      geometryOptions.showHeightLabel,
      geometryOptions.showVolumeLabel,
    )
   return obj
 }

 /**
  * 给面片附加面积文字，失败不影响面片。
  *
  * @param {object} obj - 面片对象
  * @param {object} feature - GeoJSON feature
  * @param {Array} ring - 外环坐标
  * @returns {void}
  */
 function attachAreaLabel(
    obj, feature, ring, areaPrecision = 1, flatZ = null,
    labelScale = 1, showHeightLabel = false, showVolumeLabel = false,
  ) {
   try {
     const areaM2 = feature.properties?.area != null
       ? feature.properties.area
       : computePolygonArea(ring)
     const centroid = computePolygonCentroid(ring)
    if (!ringHasZ(ring) && Number.isFinite(flatZ)) centroid.z = flatZ
     const properties = feature.properties ?? {}
     const volumeValue = properties.measurement ?? properties.volume ?? properties.volumeValue
     const { labelMesh, labelGeo, labelMat, labelTex } = makeAreaLabel(
       properties.label ?? '事故油池',
       areaM2,
       areaPrecision,
       labelScale,
       showHeightLabel ? properties.height : null,
       showVolumeLabel ? volumeValue : null,
     )
     labelMesh.position.set(centroid.x, centroid.y, centroid.z + Z_OFFSET + 0.2)
     _overlayScene.add(labelMesh)
     obj.labelMesh = labelMesh
     obj.labelGeo = labelGeo
     obj.labelMat = labelMat
     obj.labelTex = labelTex
   } catch (e) {
     console.warn('[PathOffset] 面积标注创建失败（面片正常显示）:', e)
   }
 }

 /**
  * 构建路径偏移 / 挡墙叠图面网格，渲染到独立 overlay canvas。
  *
  * @param {object} geojson - 含 Polygon/MultiPolygon 特征的 GeoJSON
  * @param {object} viewer - Potree Viewer 实例
  * @param {object} [options] - 可选配置
  * @param {Set<string>|null} [options.allowedLabels] - 允许的 label；null 表示不过滤
  * @param {boolean} [options.showAreaLabel] - 是否绘制面积文字，默认 true
  * @returns {Array} objects - 用于后续 dispose 的对象数组
  */
 export function buildPathOffsetMeshes(geojson, viewer, options = {}) {
   console.warn('[BuildingArea][面片构建入口]', {
     hasViewer: !!viewer, featureCount: geojson?.features?.length ?? 0,
     options, firstGeometryType: geojson?.features?.[0]?.geometry?.type,
     firstRingPoint: geojson?.features?.[0]?.geometry?.coordinates?.[0]?.[0],
   })
   if (!viewer || !geojson?.features?.length) {
     console.warn('[BuildingArea][面片构建终止] viewer 或 GeoJSON features 为空')
     return []
   }
   _initOverlay(viewer)
   if (!_overlayScene) return []
   const { labelFilter, showAreaLabel } = resolveOverlayOptions(options)
   const areaPrecision = Number.isInteger(options?.areaPrecision) ? options.areaPrecision : 1
   let sampleZ = null
   if (options?.drapeToPointCloud) {
     const xy = geojson.features.flatMap((feature) => {
       const type = feature.geometry?.type
       const polys = type === 'Polygon' ? [feature.geometry.coordinates]
         : type === 'MultiPolygon' ? feature.geometry.coordinates : []
       return polys.flatMap((rings) => rings[0] ?? [])
     }).filter((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]))
     if (xy.length) sampleZ = createPointCloudSampler(viewer, {
       minX: Math.min(...xy.map((p) => p[0])), maxX: Math.max(...xy.map((p) => p[0])),
       minY: Math.min(...xy.map((p) => p[1])), maxY: Math.max(...xy.map((p) => p[1])),
     })
     console.warn('[BuildingArea][采样结果]', {
       samplerCreated: !!sampleZ, maxZ: Number.isFinite(sampleZ?.maxZ) ? sampleZ.maxZ : null,
       firstRingHasZ: ringHasZ(xy.length ? [xy[0], ...(geojson.features[0]?.geometry?.coordinates?.[0] ?? []).slice(1)] : []),
       firstRingPoint: geojson.features?.[0]?.geometry?.coordinates?.[0]?.[0],
     })
     if (!sampleZ) console.warn('[BuildingArea] 未找到可采样的点云节点，保留原始高度')
   }
   const objects = []
   for (const feature of geojson.features) {
     const label = feature.properties?.label
     if (labelFilter && !labelFilter.has(label)) continue
     const geoType = feature.geometry?.type
     if (geoType !== 'Polygon' && geoType !== 'MultiPolygon') continue
     const polygons = geoType === 'Polygon'
       ? [feature.geometry.coordinates]
       : feature.geometry.coordinates
     const style = FEATURE_STYLE[label] ?? { color: '#FF8800', opacity: 0.55 }
     const colorHex = feature.properties?.color ?? style.color
     const opacity = feature.properties?.opacity ?? style.opacity
     for (const polyRings of polygons) {
       const propertyDepth = options?.extrudeByProperty
         ? Number(feature.properties?.[options.extrudeDepthProperty ?? 'height'])
         : Number.NaN
       const obj = addOverlayPolygon(
         polyRings[0], feature, colorHex, opacity, showAreaLabel, areaPrecision, {
         // 点云只用于确定统一水平面高度，不再逐顶点采样形成起伏。
         flatZ: sampleZ?.maxZ,
         labelScale: options?.labelScale ?? 1,
          showHeightLabel: options?.showHeightLabel === true,
          showVolumeLabel: options?.showVolumeLabel === true,
          extrusionDepth: propertyDepth,
       },
       )
       if (obj) {
         obj.feature = feature
         obj.mesh.userData.overlayFeature = feature
         objects.push(obj)
       }
     }
   }

   // 仅在调用方提供点击回调时绑定拾取，避免影响其他面片图层。
   if (typeof options?.onFeatureClick === 'function'
     || typeof options?.onFeatureMiss === 'function') {
     const canvas = viewer.renderer?.domElement
     if (canvas) {
       const raycaster = new THREE.Raycaster()
       const pointer = new THREE.Vector2()
       const onClick = (event) => {
         const rect = canvas.getBoundingClientRect()
         if (!rect.width || !rect.height) return
         pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
         pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
         const camera = viewer.scene?.getActiveCamera?.() ?? viewer.scene?.camera
         if (!camera) return
         camera.updateMatrixWorld?.(true)
         raycaster.setFromCamera(pointer, camera)
         const targets = objects.map((item) => item.mesh).filter(Boolean)
         const hit = raycaster.intersectObjects(targets, false)[0]
         const feature = hit?.object?.userData?.overlayFeature
         if (feature) options.onFeatureClick?.(feature, event.clientX, event.clientY)
         else options.onFeatureMiss?.(event)
       }
       canvas.addEventListener('click', onClick)
       objects.clickBinding = {
         unbind() { canvas.removeEventListener('click', onClick) },
       }
     }
   }

   _startRenderLoop(viewer)
   return objects
 }
 
 /**
  * 销毁所有路径偏移面网格及面积标注，释放 GPU 资源
  * @param {Array}  objects - buildPathOffsetMeshes 返回的数组
  * @param {object} _viewer - 保留参数，兼容调用方
  */
 export function disposePathOffsetMeshes(objects, _viewer) {
   if (!Array.isArray(objects)) return
   objects.clickBinding?.unbind?.()
   objects.clickBinding = null
   for (const { mesh, geometry, material, labelMesh, labelGeo, labelMat, labelTex } of objects) {
     _overlayScene?.remove(mesh)
     geometry?.dispose()
     if (Array.isArray(material)) material.forEach((item) => item?.dispose())
     else material?.dispose()
 
     if (labelMesh) {
       _overlayScene?.remove(labelMesh)
       labelGeo?.dispose()
       labelMat?.dispose()
       labelTex?.dispose()
     }
   }
   if (!_overlayScene || _overlayScene.children.length === 0) {
     _destroyOverlay()
   }
 }
 