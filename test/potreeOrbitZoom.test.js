import assert from 'node:assert/strict'
import test from 'node:test'
import { applySurfaceAnchoredZoom } from '../src/utils/potreeOrbitMouseUtils.js'

/**
 * 构造模拟 Potree Viewer 与 OrbitControls，行为与 Potree 原生缩放一致。
 *
 * @param {object} [options] - 初始相机与包围盒配置
 * @returns {{viewer: object, controls: object, wheel: Function, stepFrame: Function}}
 */
function createMockOrbitViewer(options = {}) {
  const dir = options.direction ?? { x: 0, y: 0, z: -1 }
  const pos = { ...(options.position ?? { x: 648452, y: 2618511, z: 2605.34 }) }
  const view = {
    position: pos,
    direction: dir,
    radius: options.radius ?? 0.05,
  }
  const listeners = {}
  const controls = {
    radiusDelta: options.radiusDelta ?? 0,
    _listeners: listeners,
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = []
      listeners[type].push(fn)
    },
    removeEventListeners(type) {
      delete listeners[type]
    },
  }
  // 复刻 public/build/potree/potree.js 中 OrbitControls 原生 scroll 逻辑
  controls.addEventListener('mousewheel', (e) => {
    const resolved = view.radius + controls.radiusDelta
    controls.radiusDelta += -e.delta * resolved * 0.1
  })

  const viewer = {
    orbitControls: controls,
    renderer: { domElement: { clientWidth: 1920, clientHeight: 950 } },
    inputHandler: { mouse: options.mouse ?? { x: 960, y: 475 } },
    scene: {
      view,
      getActiveCamera: () => ({}),
      pointclouds: [
        {
          visible: true,
          visibleNodes: options.visibleNodes ?? [{}],
          pcoGeometry: {
            pointAttributes: {
              attributes: [
                {
                  name: 'position',
                  range: [
                    [648438.1, 2618498.25, 2587.38],
                    [648466.12, 2618524.82, 2623.3],
                  ],
                },
              ],
            },
          },
        },
      ],
    },
  }

  /**
   * 模拟一次滚轮派发。
   *
   * @param {number} delta - +1 放大，-1 缩小
   * @param {object|null} [object=null] - 悬停对象
   * @returns {void}
   */
  const wheel = (delta, object = null) => {
    const event = { type: 'mousewheel', delta, object }
    for (const fn of (listeners.mousewheel ?? []).slice()) fn(event)
  }

  /**
   * 模拟 OrbitControls.update 单帧应用缩放并推进相机位置。
   *
   * @param {number} [progression=1] - 插值步进，1 表示瞬间完成惯性
   * @returns {void}
   */
  const stepFrame = (progression = 1) => {
    const pivot = {
      x: view.position.x + view.direction.x * view.radius,
      y: view.position.y + view.direction.y * view.radius,
      z: view.position.z + view.direction.z * view.radius,
    }
    const nextRadius = view.radius + progression * controls.radiusDelta
    view.radius = nextRadius
    view.position.x = pivot.x - view.direction.x * nextRadius
    view.position.y = pivot.y - view.direction.y * nextRadius
    view.position.z = pivot.z - view.direction.z * nextRadius
    controls.radiusDelta -= progression * controls.radiusDelta
  }

  return { viewer, controls, wheel, stepFrame }
}

test('zooming in unsticks a floating pivot above F04 rebar and reaches cm scale', () => {
  const { viewer, wheel, stepFrame } = createMockOrbitViewer({
    position: { x: 648452, y: 2618511, z: 2605.34 },
    direction: { x: 0, y: 0, z: -1 },
    radius: 0.05,
  })
  let now = 1000
  const rebarZ = 2588.0
  applySurfaceAnchoredZoom(viewer, {
    now: () => now,
    pick: () => ({ location: { x: 648452, y: 2618511, z: rebarZ } }),
  })

  for (let i = 0; i < 65; i += 1) {
    now += 150
    wheel(1)
    stepFrame(1)
  }

  const distToRebar = viewer.scene.view.position.z - rebarZ
  assert.ok(distToRebar < 0.05, `expected < 5cm from rebar, got ${distToRebar}m`)
  assert.ok(distToRebar > 0, `camera should not jump behind rebar, got ${distToRebar}m`)
})

test('falls back to mouse or ring probe when screen center hits hollow tower hole', () => {
  const { viewer, wheel, stepFrame } = createMockOrbitViewer({
    position: { x: 648452, y: 2618511, z: 2605.34 },
    direction: { x: 0, y: 0, z: -1 },
    radius: 0.05,
    mouse: { x: 1100, y: 520 },
  })
  const probed = []
  applySurfaceAnchoredZoom(viewer, {
    now: () => 1000,
    pick: (probe) => {
      probed.push(probe)
      if (probe.x === 960 && probe.y === 475) return null
      return { location: { x: 648452, y: 2618511, z: 2588.0 } }
    },
  })

  wheel(1)
  stepFrame(1)

  assert.equal(probed.length, 2)
  assert.ok(viewer.scene.view.position.z < 2604, 'camera should move closer after fallback hit')
})

test('scaling radiusDelta prevents negative radius when surface gets much closer', () => {
  const { viewer, controls, wheel } = createMockOrbitViewer({
    position: { x: 648452, y: 2618511, z: 2600 },
    direction: { x: 0, y: 0, z: -1 },
    radius: 60,
    radiusDelta: -30,
  })
  applySurfaceAnchoredZoom(viewer, {
    now: () => 1000,
    pick: () => ({ location: { x: 648452, y: 2618511, z: 2590 } }),
  })

  wheel(1)

  const resolved = viewer.scene.view.radius + controls.radiusDelta
  assert.ok(resolved > 0, `resolvedRadius must stay positive, got ${resolved}`)
})

test('advances through empty space via pointcloud box when all picks miss', () => {
  const { viewer, wheel, stepFrame } = createMockOrbitViewer({
    position: { x: 648452, y: 2618511, z: 2605.34 },
    direction: { x: 0, y: 0, z: -1 },
    radius: 0.05,
    visibleNodes: [],
  })
  applySurfaceAnchoredZoom(viewer, {
    now: () => 1000,
    pick: () => null,
  })

  wheel(1)
  stepFrame(1)

  assert.ok(viewer.scene.view.position.z < 2605.2, 'camera should advance past floating pivot')
})

test('zooming out extends tiny radius to surface depth without shrinking larger radius', () => {
  const { viewer, wheel } = createMockOrbitViewer({
    position: { x: 648452, y: 2618511, z: 2608 },
    direction: { x: 0, y: 0, z: -1 },
    radius: 0.05,
  })
  let now = 1000
  let surfaceZ = 2588
  applySurfaceAnchoredZoom(viewer, {
    now: () => now,
    pick: () => ({ location: { x: 648452, y: 2618511, z: surfaceZ } }),
  })

  wheel(-1)
  assert.equal(viewer.scene.view.radius, 20)

  now += 200
  surfaceZ = 2603
  wheel(-1)
  assert.equal(viewer.scene.view.radius, 20)
})

test('throttles rapid wheel picks and ignores object-targeted wheel events', () => {
  const { viewer, wheel } = createMockOrbitViewer({
    position: { x: 648452, y: 2618511, z: 2605 },
    direction: { x: 0, y: 0, z: -1 },
    radius: 10,
  })
  let now = 1000
  let picks = 0
  applySurfaceAnchoredZoom(viewer, {
    now: () => now,
    pick: () => {
      picks += 1
      return { location: { x: 648452, y: 2618511, z: 2588 } }
    },
  })

  wheel(1, { name: 'clip-box' })
  assert.equal(picks, 0)

  wheel(1)
  now += 20
  wheel(1)
  now += 20
  wheel(1)
  assert.equal(picks, 1)

  now += 150
  wheel(1)
  assert.equal(picks, 2)
})
