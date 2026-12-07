import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatCoordinateLabel,
  usePotreeMeasure,
} from '../src/pages/potree/usePotreeMeasure.js'

/**
 * 构造支持 capture 与 once 的极简事件目标，便于单测验证 DOM/Measure 交互。
 *
 * @returns {object} 事件目标桩
 */
function createEventTargetStub() {
  const entries = []
  return {
    addEventListener(type, fn, opts = false) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture)
      const once = typeof opts === 'object' && Boolean(opts?.once)
      entries.push({ type, fn, capture, once })
    },
    removeEventListener(type, fn, opts = false) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture)
      const idx = entries.findIndex(
        (e) => e.type === type && e.fn === fn && e.capture === capture,
      )
      if (idx >= 0) entries.splice(idx, 1)
    },
    emit(type, payload = {}) {
      let stopped = false
      const event = {
        ...payload,
        stopImmediatePropagation() {
          stopped = true
        },
      }
      const list = entries
        .filter((e) => e.type === type)
        .sort((a, b) => Number(b.capture) - Number(a.capture))
      for (const item of list) {
        if (stopped) break
        if (item.once) this.removeEventListener(item.type, item.fn, item.capture)
        item.fn(event)
      }
      return { stopped }
    },
  }
}

/**
 * 构造模拟 Potree Measure 实例。
 *
 * @param {object} options - startInsertion 参数
 * @returns {object} Measure 桩对象
 */
function createMeasureStub(options) {
  const bus = createEventTargetStub()
  const label = {
    text: '',
    visible: false,
    fontface: 'Arial',
    setText(text) {
      this.text = text
    },
  }
  const spherePos = {
    x: 0,
    y: 0,
    z: 0,
    copy(p) {
      this.x = p.x
      this.y = p.y
      this.z = p.z
    },
  }
  const measure = {
    ...bus,
    ...options,
    visible: true,
    points: [{ position: { x: 0, y: 0, z: 0 } }],
    spheres: [{ position: spherePos }],
    coordinateLabels: [label],
    setPosition(index, loc) {
      this.points[index] = { position: { ...loc } }
      this.emit('marker_moved', { index, position: loc })
      this.update()
    },
    update() {
      const pos = this.points[0].position
      spherePos.copy(pos)
      label.setText(`${pos.x} / ${pos.y} / ${pos.z}`)
      label.visible = Boolean(this.showCoordinates)
    },
  }
  return measure
}

/**
 * 构造模拟 Potree Viewer 与画布 DOM。
 *
 * @returns {object} Viewer 桩与测试辅助句柄
 */
function createViewerStub() {
  const dom = {
    ...createEventTargetStub(),
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 800, height: 600 }),
  }
  const measurements = []
  const viewerEvents = []
  const viewer = {
    renderer: { domElement: dom },
    inputHandler: { drag: null },
    scene: {
      measurements,
      pointclouds: [{ visible: true }],
      getActiveCamera: () => ({ id: 'cam' }),
      removeMeasurement(target) {
        const idx = measurements.indexOf(target)
        if (idx >= 0) measurements.splice(idx, 1)
      },
      removeAllMeasurements() {
        measurements.length = 0
      },
    },
    measuringTool: {
      lastOptions: null,
      startInsertion(options) {
        this.lastOptions = options
        const m = createMeasureStub(options)
        measurements.push(m)
        viewer.inputHandler.drag = { object: m.spheres[0] }
        return m
      },
    },
    dispatchEvent(event) {
      viewerEvents.push(event)
    },
  }
  return { viewer, dom, measurements, viewerEvents }
}

/**
 * 临时挂载 window 键盘监听桩并在回调结束后还原。
 *
 * @param {(win: object) => void} run - 测试回调
 * @returns {void}
 */
function withWindowStub(run) {
  const prevWindow = globalThis.window
  const prevPotree = globalThis.Potree
  const win = createEventTargetStub()
  globalThis.window = win
  try {
    run(win)
  } finally {
    globalThis.window = prevWindow
    globalThis.Potree = prevPotree
  }
}

test('formatCoordinateLabel renders X, Y and elevation Z with 2 decimals', () => {
  assert.equal(
    formatCoordinateLabel({ x: 452312.456, y: 2789123.6, z: 1842.3 }),
    'X: 452312.46  Y: 2789123.60  海拔(Z): 1842.30 m',
  )
  assert.equal(formatCoordinateLabel(null), '')
  assert.equal(formatCoordinateLabel({ x: 1, y: Number.NaN, z: 3 }), '')
})

test('point mode hides origin preview, formats coordinates, and pins on left click', () => {
  withWindowStub(() => {
    const { viewer, dom, measurements } = createViewerStub()
    let overlayClicked = false
    dom.addEventListener('click', () => {
      overlayClicked = true
    })

    const api = usePotreeMeasure({ getViewer: () => viewer, hasPointCloud: () => true })
    api.toggleMeasure('point')

    assert.equal(api.activeMode.value, 'point')
    assert.equal(viewer.__measuringActive, true)
    assert.equal(dom.style.cursor, 'crosshair')
    assert.equal(viewer.measuringTool.lastOptions.showCoordinates, true)
    assert.equal(viewer.measuringTool.lastOptions.maxMarkers, 1)

    const measure = measurements[0]
    assert.equal(measure.visible, false)

    measure.setPosition(0, { x: 100.12, y: 200.34, z: 1560.78 })
    assert.equal(measure.visible, true)
    assert.equal(
      measure.coordinateLabels[0].text,
      'X: 100.12  Y: 200.34  海拔(Z): 1560.78 m',
    )
    assert.equal(measure.coordinateLabels[0].visible, true)

    dom.emit('mouseup', { button: 0, clientX: 50, clientY: 60 })
    dom.emit('click', { button: 0 })

    assert.equal(api.activeMode.value, '')
    assert.equal(viewer.__measuringActive, false)
    assert.equal(dom.style.cursor, '')
    assert.equal(measurements.length, 1)
    assert.equal(api.measureCount.value, 1)
    assert.equal(overlayClicked, false)
  })
})

test('point mode cancels cleanly on right click, Esc, or clicking empty sky', () => {
  withWindowStub((win) => {
    const { viewer, dom, measurements, viewerEvents } = createViewerStub()
    const api = usePotreeMeasure({ getViewer: () => viewer, hasPointCloud: () => true })

    api.toggleMeasure('point')
    measurements[0].setPosition(0, { x: 1, y: 2, z: 3 })
    dom.emit('mouseup', { button: 2 })
    assert.equal(measurements.length, 0)
    assert.equal(api.activeMode.value, '')

    api.toggleMeasure('point')
    win.emit('keydown', { key: 'Escape' })
    assert.equal(measurements.length, 0)
    assert.equal(viewer.inputHandler.drag, null)
    assert.equal(viewerEvents.some((e) => e.type === 'cancel_insertions'), true)

    api.toggleMeasure('point')
    dom.emit('mouseup', { button: 0, clientX: 100, clientY: 100 })
    assert.equal(measurements.length, 0)
    assert.equal(api.measureCount.value, 0)
  })
})

test('point mode supports direct click pick fallback without prior hover', () => {
  withWindowStub(() => {
    const { viewer, dom, measurements } = createViewerStub()
    globalThis.Potree = {
      Utils: {
        getMousePointCloudIntersection: (mouse) => ({
          location: { x: mouse.x, y: mouse.y, z: 987.65 },
        }),
      },
    }

    const api = usePotreeMeasure({ getViewer: () => viewer, hasPointCloud: () => true })
    api.toggleMeasure('point')
    dom.emit('mouseup', { button: 0, clientX: 110, clientY: 120 })
    dom.emit('click', { button: 0 })

    assert.equal(measurements.length, 1)
    assert.equal(measurements[0].visible, true)
    assert.equal(
      measurements[0].coordinateLabels[0].text,
      'X: 100.00  Y: 100.00  海拔(Z): 987.65 m',
    )
  })
})

test('distance mode preserves multi-point completion and clear removes all', () => {
  withWindowStub(() => {
    const { viewer, dom, measurements } = createViewerStub()
    const api = usePotreeMeasure({ getViewer: () => viewer, hasPointCloud: () => true })

    api.toggleMeasure('distance')
    measurements[0].points.push({ position: { x: 10, y: 0, z: 0 } })
    dom.emit('mouseup', { button: 2 })
    assert.equal(measurements.length, 1)
    assert.equal(api.measureCount.value, 1)

    api.clearMeasurements()
    assert.equal(measurements.length, 0)
    assert.equal(api.measureCount.value, 0)
  })
})
