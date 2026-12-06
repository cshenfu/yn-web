import assert from 'node:assert/strict'
import test from 'node:test'
import { filterCurrentPage } from '../src/pages/project/calculationTracking/pageKeyword.js'

const rows = [
  { id: 1613, name: 'F24061260607' },
  { id: 1604, name: '已完成' },
]

const toTexts = (row) => [row.id, row.name]

test('blank keyword keeps the current page', () => {
  assert.equal(filterCurrentPage(rows, '  ', toTexts), rows)
})

test('keyword matches any displayed field and ignores case', () => {
  assert.deepEqual(filterCurrentPage(rows, 'f2406', toTexts), [rows[0]])
  assert.deepEqual(filterCurrentPage(rows, '1604', toTexts), [rows[1]])
})

test('keyword with no hit returns an empty list', () => {
  assert.deepEqual(filterCurrentPage(rows, '不存在', toTexts), [])
})
