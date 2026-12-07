import assert from 'node:assert/strict'
import test from 'node:test'
import { buildIndicatorOptions } from '../src/pages/potree/processData.js'
import { resolvePlatformAreaComparison } from '../src/utils/platformAreaCard.js'

const sample = {
  designValue: 2336.66,
  deviationValue: -1020.18,
  designArea: null,
  constructionArea: null,
  unit: 'm²',
}

test('sample without measurement leaves scan empty', () => {
  const area = resolvePlatformAreaComparison(sample)
  assert.equal(area.scan, null)
  assert.equal(area.design, 2336.66)
  assert.equal(area.deviation, -1020.18)
  assert.equal(area.unit, 'm²')
})

test('scan area comes from comparisonIndicators.measurement', () => {
  const area = resolvePlatformAreaComparison({
    measurement: 1316.48,
    constructionArea: 100,
    designArea: 120,
    designValue: 999,
    deviationValue: -20,
    unit: '㎡',
  })
  assert.equal(area.scan, 1316.48)
  assert.equal(area.design, 120)
  assert.equal(area.deviation, -20)
  assert.equal(area.unit, '㎡')
})

test('lifting earthwork process lists the area indicator', () => {
  const options = buildIndicatorOptions({
    earthwork_volume: { code: 'earthwork_volume' },
    platform_area: { code: 'platform_area' },
    potree: { code: 'potree' },
  })
  assert.deepEqual(options, [
    { label: '土石方', value: 'earthwork' },
    { label: '面积尺寸', value: 'platform_area' },
  ])
})
