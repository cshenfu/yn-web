import assert from 'node:assert/strict'
import test from 'node:test'
import { createPointCloudPool } from '../src/pages/potree/potreeCloudPool.js'

const BEFORE = 'https://example.com/F04_before/metadata.json'
const AFTER = 'https://example.com/F04_after/metadata.json'
const OTHER = 'https://example.com/F05_before/metadata.json'

/**
 * 构造可追踪加载次数、销毁次数和挂载事件的测试点云池。
 *
 * @param {object} [overrides] - 自定义 loadOne 行为
 * @returns {object} 测试上下文
 */
function createPoolHarness(overrides = {}) {
  const loadedUrls = []
  const attached = []
  const clouds = new Map()
  let resetCount = 0
  let lastStatus = null

  const pool = createPointCloudPool({
    loadOne: overrides.loadOne ?? (async (url) => {
      loadedUrls.push(url)
      const pc = { url, visible: true }
      clouds.set(url, pc)
      return pc
    }),
    onCloudAttached: (pc, isFirst) => {
      attached.push({ url: pc.url, isFirst })
    },
    onResetPool: () => {
      resetCount += 1
      pool.clear()
    },
    onStatusChange: (status) => {
      lastStatus = status
    },
  })

  return {
    pool,
    loadedUrls,
    attached,
    clouds,
    getResetCount: () => resetCount,
    getLastStatus: () => lastStatus,
  }
}

test('toggling 施工前 / 施工后 hides and shows clouds without reloading or resetting', async () => {
  const h = createPoolHarness()
  const group = [BEFORE, AFTER]

  await h.pool.sync([BEFORE], group)
  assert.deepEqual(h.loadedUrls, [BEFORE])
  assert.equal(h.clouds.get(BEFORE).visible, true)
  assert.equal(h.getLastStatus().hasVisible, true)

  await h.pool.sync([], group)
  assert.equal(h.getResetCount(), 0)
  assert.equal(h.clouds.get(BEFORE).visible, false)
  assert.equal(h.pool.hasAnyLoaded(), true)
  assert.equal(h.getLastStatus().hasVisible, false)

  await h.pool.sync([BEFORE], group)
  assert.deepEqual(h.loadedUrls, [BEFORE])
  assert.equal(h.clouds.get(BEFORE).visible, true)

  await h.pool.sync([BEFORE, AFTER], group)
  assert.deepEqual(h.loadedUrls, [BEFORE, AFTER])
  assert.equal(h.clouds.get(BEFORE).visible, true)
  assert.equal(h.clouds.get(AFTER).visible, true)
  assert.deepEqual(h.attached, [
    { url: BEFORE, isFirst: true },
    { url: AFTER, isFirst: false },
  ])

  await h.pool.sync([AFTER], group)
  assert.equal(h.getResetCount(), 0)
  assert.deepEqual(h.loadedUrls, [BEFORE, AFTER])
  assert.equal(h.clouds.get(BEFORE).visible, false)
  assert.equal(h.clouds.get(AFTER).visible, true)
})

test('unchecking a cloud while it is still loading keeps it hidden once ready', async () => {
  let resolveAfter
  const afterPromise = new Promise((resolve) => { resolveAfter = resolve })
  const h = createPoolHarness({
    loadOne: (url) => {
      if (url === AFTER) return afterPromise
      return Promise.resolve({ url, visible: true })
    },
  })
  const group = [BEFORE, AFTER]

  await h.pool.sync([BEFORE], group)
  const pending = h.pool.sync([BEFORE, AFTER], group)
  assert.equal(h.getLastStatus().isLoadingVisible, true)

  await h.pool.sync([BEFORE], group)
  assert.equal(h.getLastStatus().isLoadingVisible, false)

  const afterPc = { url: AFTER, visible: true }
  resolveAfter(afterPc)
  await pending
  assert.equal(afterPc.visible, false)

  await h.pool.sync([BEFORE, AFTER], group)
  assert.equal(afterPc.visible, true)
})

test('switching to another process pool resets and unloads old clouds', async () => {
  const h = createPoolHarness()

  await h.pool.sync([BEFORE], [BEFORE, AFTER])
  assert.equal(h.getResetCount(), 0)

  await h.pool.sync([OTHER], [OTHER])
  assert.equal(h.getResetCount(), 1)
  assert.equal(h.pool.getLoadedCount(), 1)
  assert.equal(h.clouds.get(OTHER).visible, true)
})
