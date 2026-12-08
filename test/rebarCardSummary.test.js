import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildRebarSummary,
  defaultHiddenRebarGroups,
  hiddenRebarGroupsAfterCloudToggle,
  isRebarGroupShown,
  rebarBarPopupContent,
  rebarCardKeptAcrossReload,
  rebarGroupKey,
} from '../src/utils/rebarCardSummary.js'

const matchedStats = {
  surveypointStatus: '合格',
  diameterDeviationMm: 0,
  countDeviation: 0,
  qualificationBasis: '=设计值',
  subIndicators: [
    {
      indicatorName: '下层径向筋',
      scanSpecs: [{ diameterMm: 32, count: 96 }, { diameterMm: 36, count: 192 }],
      designSpecs: [{ diameterMm: 36, count: 192 }, { diameterMm: 32, count: 96 }],
    },
    {
      indicatorName: '下层环向筋',
      scanSpecs: [{ diameterMm: 28, count: 62 }],
      designSpecs: [{ diameterMm: 28, count: 62 }],
    },
  ],
}

test('matched rebar card keeps diameter on the label and counts in scan/design', () => {
  const card = buildRebarSummary(matchedStats, 'F04')
  assert.equal(card.title, '钢筋质量')
  assert.equal(card.sample, 'F04')
  assert.equal(card.failed, false)
  assert.equal(card.scroll, true)
  assert.deepEqual(card.rows.map((row) => row.label), [
    '下层径向筋',
    'Φ36mm',
    'Φ32mm',
    '下层环向筋',
    'Φ28mm',
    '根数偏差',
  ])
  assert.equal(card.rows[0].type, 'group')
  assert.equal(card.rows[1].scan, '192根')
  assert.equal(card.rows[1].design, '192根')
  assert.equal(card.rows[1].scanTone, undefined)
  assert.equal(card.rows[5].scan, '0根')
  assert.equal(card.rows[5].tone, undefined)
  assert.equal(card.rows[5].merged, true)
  assert.equal(card.rows.some((row) => row.label === '直径偏差'), false)
  assert.equal(card.rows.some((row) => row.label === '合格值'), false)
})

test('mismatch and short count follow the design-draft highlight', () => {
  const card = buildRebarSummary({
    surveypointStatus: '不合格',
    diameterDeviationMm: -3,
    countDeviation: -3,
    subIndicators: [
      {
        indicatorName: '下层环向筋',
        scanSpecs: [{ diameterMm: 25, count: 62 }],
        designSpecs: [{ diameterMm: 28, count: 62 }],
      },
      {
        indicatorName: '上层环向筋',
        scanSpecs: [{ diameterMm: 28, count: 50 }],
        designSpecs: [{ diameterMm: 28, count: 53 }],
      },
    ],
  }, 'F04')
  const scanOnly = card.rows.find((row) => row.label === 'Φ25mm')
  const designOnly = card.rows.find((row) => row.label === 'Φ28mm' && row.scan === '-')
  const short = card.rows.find((row) => row.scan === '50根')
  assert.equal(card.failed, true)
  assert.equal(scanOnly.labelTone, 'fail')
  assert.equal(scanOnly.scanTone, 'fail')
  assert.equal(scanOnly.design, '-')
  assert.equal(scanOnly.designTone, undefined)
  assert.equal(designOnly.labelTone, 'fail')
  assert.equal(designOnly.scanTone, 'fail')
  assert.equal(designOnly.design, '62根')
  assert.equal(short.labelTone, undefined)
  assert.equal(short.scanTone, 'fail')
  assert.equal(short.design, '53根')
  assert.equal(short.designTone, undefined)
  assert.equal(card.rows.find((row) => row.label === '直径偏差'), undefined)
  const countDev = card.rows.find((row) => row.label === '根数偏差')
  assert.equal(countDev.scan, '-3根')
  assert.equal(countDev.tone, 'fail')
})

test('explicit pass status stays green when numbers have no defect', () => {
  const card = buildRebarSummary({
    surveypointStatus: '符合',
    diameterDeviationMm: 0,
    countDeviation: 0,
    subIndicators: [],
  }, '')
  assert.equal(card.sample, '-')
  assert.equal(card.failed, false)
  assert.equal(card.rows.length, 1)
})

test('group row key matches geometry layer and rebar type', () => {
  assert.equal(
    rebarGroupKey({ indicatorKey: 'rebar.bottom.radial' }),
    'rebar.bottom.radial',
  )
  assert.equal(
    rebarGroupKey({ layer: 'top', rebarType: 'circular' }),
    'rebar.top.circular',
  )
  assert.equal(
    rebarGroupKey({ scope: { layer: 'bottom', rebarType: 'radial' } }),
    'rebar.bottom.radial',
  )
  assert.equal(rebarGroupKey({}), '')
  assert.equal(
    isRebarGroupShown(
      { layer: 'top', rebarType: 'radial' },
      ['rebar.top.radial'],
    ),
    false,
  )
  assert.equal(
    isRebarGroupShown(
      { layer: 'bottom', rebarType: 'radial' },
      ['rebar.top.radial'],
    ),
    true,
  )
  assert.equal(isRebarGroupShown({}, ['rebar.top.radial']), true)
  const card = buildRebarSummary({
    surveypointStatus: '合格',
    subIndicators: [{
      indicatorKey: 'rebar.top.radial',
      indicatorName: '上层径向筋',
      scanSpecs: [{ diameterMm: 36, count: 1 }, { diameterMm: 30, count: 0 }],
      designSpecs: [{ diameterMm: 36, count: 1 }, { diameterMm: 32, count: 1 }],
    }],
  }, 'F04')
  const group = card.rows.find((row) => row.type === 'group')
  assert.equal(group.key, 'rebar.top.radial')
  assert.equal(group.label, '上层径向筋')
  assert.deepEqual(card.rows.find((row) => row.label === 'Φ36mm').rebarSpec, {
    groupKey: 'rebar.top.radial', diameterMm: 36,
  })
  assert.equal(card.rows.find((row) => row.label === 'Φ32mm').rebarSpec, null)
  assert.equal(card.rows.find((row) => row.label === 'Φ30mm').rebarSpec, null)
})

test('before cloud defaults to bottom radial and circular rebar', () => {
  const hidden = defaultHiddenRebarGroups({ before: true })
  assert.deepEqual(hidden, ['rebar.top.radial', 'rebar.top.circular'])
  assert.equal(
    isRebarGroupShown({ layer: 'bottom', rebarType: 'radial' }, hidden),
    true,
  )
  assert.equal(
    isRebarGroupShown({ layer: 'bottom', rebarType: 'circular' }, hidden),
    true,
  )
  assert.equal(
    isRebarGroupShown({ layer: 'top', rebarType: 'radial' }, hidden),
    false,
  )
  const afterOnly = defaultHiddenRebarGroups({ after: true })
  assert.deepEqual(afterOnly, ['rebar.bottom.radial', 'rebar.bottom.circular'])
  assert.deepEqual(defaultHiddenRebarGroups({ before: true, after: true }), [])
  assert.deepEqual(defaultHiddenRebarGroups({ before: true, split: true }), [])
})

test('cloud toggle only changes that side of rebar groups', () => {
  const beforeOn = hiddenRebarGroupsAfterCloudToggle(
    ['rebar.top.radial', 'rebar.top.circular'],
    'before',
    true,
  )
  assert.deepEqual(beforeOn, ['rebar.top.radial', 'rebar.top.circular'])
  const beforeOff = hiddenRebarGroupsAfterCloudToggle(beforeOn, 'before', false)
  assert.deepEqual(beforeOff, [
    'rebar.top.radial',
    'rebar.top.circular',
    'rebar.bottom.radial',
    'rebar.bottom.circular',
  ])
  const afterOn = hiddenRebarGroupsAfterCloudToggle(beforeOff, 'after', true)
  assert.deepEqual(afterOn, ['rebar.bottom.radial', 'rebar.bottom.circular'])
})

test('clicked rebar popup shows diameter, length and trace id', () => {
  assert.deepEqual(
    rebarBarPopupContent({
      rebarType: 'circular',
      diameterMm: 40.113,
      lengthM: 23.179,
      indicatorName: '上层环向筋',
      traceId: 'top:circular:17',
    }),
    {
      title: '环向钢筋',
      diameterText: '40.113mm',
      lengthText: '23.179m',
      traceText: 'top:circular:17',
    },
  )
  const radial = rebarBarPopupContent({
    rebarType: 'radial',
    diameterMm: 32,
    lengthM: 7.662,
    traceId: 'bottom:radial:281',
  })
  assert.equal(radial.title, '纵向钢筋')
  assert.equal(radial.diameterText, '32mm')
  assert.equal(radial.lengthText, '7.662m')
  assert.equal(radial.traceText, 'bottom:radial:281')
  assert.deepEqual(
    rebarBarPopupContent({ indicatorName: '下层径向筋' }),
    { title: '纵向钢筋', diameterText: '-', lengthText: '-', traceText: '-' },
  )
  assert.deepEqual(rebarBarPopupContent(null), {
    title: '钢筋',
    diameterText: '-',
    lengthText: '-',
    traceText: '-',
  })
})

test('rebar card stays after cloud reload closes the popup', () => {
  const open = {
    visible: true,
    x: 12,
    y: 24,
    indicator: 'rebar',
    stats: { countDeviation: 1 },
    feature: null,
    placement: 'center',
    sampleName: 'F04',
  }
  const kept = rebarCardKeptAcrossReload(open)
  const closedByNestedClear = { ...open, visible: false }
  const restored = kept ?? closedByNestedClear
  assert.equal(restored.visible, true)
  assert.equal(restored.indicator, 'rebar')
  assert.equal(restored.placement, 'center')
  assert.equal(restored.sampleName, 'F04')
  assert.equal(restored.stats.countDeviation, 1)
  assert.equal(rebarCardKeptAcrossReload({ ...open, visible: false }), null)
  assert.equal(
    rebarCardKeptAcrossReload({ ...open, indicator: 'dimension' }),
    null,
  )
  assert.equal(
    rebarCardKeptAcrossReload({ ...open, placement: 'anchor' }),
    null,
  )
})
