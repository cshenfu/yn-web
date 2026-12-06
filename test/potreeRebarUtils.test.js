import assert from 'node:assert/strict'
import test from 'node:test'
import { OrthographicCamera, Scene } from 'three'
import {
  anchorPolyline,
  buildRebarLines,
  computeRebarBounds,
  disposeRebarLines,
  highlightRebarSpec,
  hitTestRebarLines,
} from '../src/utils/potreeRebarUtils.js'

test('ring vertices stay meter-scale after leaving EPSG:4543 origin', () => {
  const points = []
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2
    points.push({
      x: 658000 + 12 * Math.cos(angle),
      y: 2611000 + 12 * Math.sin(angle),
      z: 1850 + 0.02 * i,
    })
  }
  const { origin, local } = anchorPolyline(points)
  assert.equal(origin, points[0])
  assert.equal(local[0].x, 0)
  assert.equal(local[0].y, 0)
  assert.equal(local[0].z, 0)
  const span = Math.max(...local.flatMap((point) => [
    Math.abs(point.x),
    Math.abs(point.y),
    Math.abs(point.z),
  ]))
  assert.ok(span < 25)
  assert.ok(Math.abs(local[4].x - (points[4].x - points[0].x)) < 1e-9)
})

test('diameter highlight includes confirmed segments in the selected group and resets on change', () => {
  const viewer = { scene: { scene: new Scene() } }
  const ring = { layer: 'bottom', rebarType: 'circular', diameterBinMm: 36, rebarId: 'ring:1' }
  const geometry = [
    ring,
    ring,
    { ...ring, identityConfirmed: false },
    { ...ring, layer: 'top' },
    { ...ring, rebarType: 'radial' },
    { ...ring, diameterBinMm: 32 },
    { ...ring, diameterBinMm: null, diameterMm: 36 },
  ].map((properties, index) => ({
    properties,
    coordinates: [[658000 + index, 2611000, 1850], [658001 + index, 2611000, 1850]],
  }))
  const handles = buildRebarLines(geometry, viewer)
  const [handle] = handles
  const spec = { groupKey: 'rebar.bottom.circular', diameterMm: 36 }
  const bounds = highlightRebarSpec(handles, spec)
  const highlighted = () => handle.records.map(({ line }) => line.material !== handle.material)
  assert.deepEqual(highlighted(), [true, true, false, false, false, false, false])
  assert.equal(handle.records[0].line.material.color.getHex(), 0xff00ff)
  assert.equal(bounds.min.x, 658000 - 0.026)
  assert.equal(bounds.max.x, 658002 + 0.026)

  highlightRebarSpec(handles, { ...spec, diameterMm: 32 })
  assert.deepEqual(highlighted(), [false, false, false, false, false, true, false])
  assert.ok(highlightRebarSpec(handles, null).isEmpty())
  assert.ok(highlighted().every((active) => !active))

  let disposed = false
  handle.highlightMaterial.addEventListener('dispose', () => { disposed = true })
  disposeRebarLines(handles, viewer)
  assert.ok(disposed)
  assert.equal(viewer.scene.scene.children.length, 0)
})

test('clicked rebar turns magenta and does not enlarge the spec bounds', () => {
  const viewer = { scene: { scene: new Scene() } }
  const geometry = [32, 36].map((diameterBinMm, index) => ({
    properties: {
      layer: 'bottom',
      rebarType: 'radial',
      diameterBinMm,
    },
    coordinates: [[index, 0, 0], [index, 1, 0]],
  }))
  const handles = buildRebarLines(geometry, viewer)
  const [handle] = handles
  const picked = handle.records[1].line
  const bounds = highlightRebarSpec(handles, null, picked)
  assert.equal(handle.records[0].line.material, handle.material)
  assert.equal(picked.material.color.getHex(), 0xff00ff)
  assert.ok(bounds.isEmpty())

  const spec = { groupKey: 'rebar.bottom.radial', diameterMm: 32 }
  const specBounds = highlightRebarSpec(handles, spec, picked)
  assert.equal(handle.records[0].line.material.color.getHex(), 0xff00ff)
  assert.equal(picked.material.color.getHex(), 0xff00ff)
  assert.equal(specBounds.min.x, 0 - 0.026)
  assert.equal(specBounds.max.x, 0 + 0.026)

  highlightRebarSpec(handles, spec, null)
  assert.equal(picked.material, handle.material)
  assert.equal(handle.records[0].line.material.color.getHex(), 0xff00ff)
  disposeRebarLines(handles, viewer)
})

test('click anchor stays on the nearest point of the hit rebar', () => {
  const camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100)
  camera.position.set(0, 0, 20)
  camera.lookAt(0, 0, 0)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld(true)
  const viewer = {
    scene: { scene: new Scene(), getActiveCamera: () => camera },
  }
  const geometry = [
    {
      properties: { rebarId: 'near', layer: 'bottom', rebarType: 'radial' },
      coordinates: [[-8, 0, 0], [8, 0, 0]],
    },
    {
      properties: { rebarId: 'far', layer: 'top', rebarType: 'circular' },
      coordinates: [[-8, 6, 0], [8, 6, 0]],
    },
  ]
  const handles = buildRebarLines(geometry, viewer)
  const rect = { left: 0, top: 0, width: 200, height: 200 }
  const hit = hitTestRebarLines(handles, viewer, 170, 100, rect)
  assert.equal(hit.record.properties.rebarId, 'near')
  assert.ok(Math.abs(hit.anchor.x - 7) < 0.25)
  assert.ok(Math.abs(hit.anchor.y) < 0.25)
  disposeRebarLines(handles, viewer)
})

test('computeRebarBounds spans all rebar polylines and ignores empty input', () => {
  assert.equal(computeRebarBounds([]), null)
  const bounds = computeRebarBounds([
    { coordinates: [[648440, 2618500, 2587.8], [648464, 2618523, 2588.2]] },
    { coordinates: [[[648445, 2618505, 2590.5], [648455, 2618515, 2590.9]]] },
  ])
  assert.ok(bounds)
  assert.ok(Math.abs(bounds.min.x - (648440 - 0.026)) < 1e-6)
  assert.ok(Math.abs(bounds.max.z - (2590.9 + 0.026)) < 1e-6)
})
