import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EXTRA_JS_URLS,
  POTREE_JS_URLS,
  createExternalResourceLoader,
  resolveAssetUrl,
} from '../src/utils/potreeResources.js'

/**
 * 构造延迟可控的 Promise。
 *
 * @returns {{promise: Promise<*>, resolve: (val?: *) => void, reject: (err?: *) => void}}
 * 延迟句柄
 */
function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/**
 * 构造模拟脚本节点，记录是否被 remove。
 *
 * @param {string} src - 脚本路径
 * @returns {{src: string, removed: boolean, remove: () => void}} 模拟节点
 */
function createMockScriptNode(src) {
  const node = {
    src,
    removed: false,
    remove() {
      node.removed = true
    },
  }
  return node
}

test('resolveAssetUrl joins baseUrl and relative path without duplicate slashes', () => {
  assert.equal(resolveAssetUrl('/', '/build/potree/potree.js'), '/build/potree/potree.js')
  assert.equal(resolveAssetUrl('/yn/', '/build/potree/potree.js'), '/yn/build/potree/potree.js')
  assert.equal(resolveAssetUrl('/yn', 'build/potree/potree.js'), '/yn/build/potree/potree.js')
})

test('POTREE_JS_URLS places jquery and proj4 before plugins and potree.js', () => {
  const indexOf = (suffix) => POTREE_JS_URLS.findIndex((url) => url.endsWith(suffix))
  const jqueryIdx = indexOf('jquery-3.1.1.min.js')
  const proj4Idx = indexOf('proj4.js')
  const potreeIdx = indexOf('potree.js')

  assert.ok(jqueryIdx >= 0 && proj4Idx >= 0 && potreeIdx >= 0)
  assert.ok(jqueryIdx < indexOf('jquery-ui.min.js'))
  assert.ok(jqueryIdx < indexOf('spectrum.js'))
  assert.ok(jqueryIdx < indexOf('jstree.js'))
  assert.ok(jqueryIdx < potreeIdx)
  assert.ok(proj4Idx < potreeIdx)
  assert.ok(potreeIdx < indexOf('laslaz.js'))
})

test('ensurePotreeReady shares in-flight load, enforces order, ignores slow Cesium', async () => {
  const globalObj = {}
  const scriptCalls = []
  const cesiumDeferred = createDeferred()
  const potreeDeferred = createDeferred()

  const loader = createExternalResourceLoader({
    baseUrl: '/yn/',
    doc: {},
    globalObj,
    loadStyle: async () => true,
    loadScript: (_doc, src, asyncMode) => {
      scriptCalls.push({ src, asyncMode })
      if (src.endsWith('Cesium.js')) return cesiumDeferred.promise
      if (src.endsWith('jquery-3.1.1.min.js')) globalObj.$ = () => {}
      if (src.endsWith('potree.js')) {
        return potreeDeferred.promise.then(() => {
          globalObj.Potree = { Viewer: function Viewer() {} }
          return createMockScriptNode(src)
        })
      }
      return Promise.resolve(createMockScriptNode(src))
    },
  })

  const fullLoad = loader.loadExternalResources()
  const waitA = loader.ensurePotreeReady()
  const waitB = loader.ensurePotreeReady()

  assert.equal(waitA, waitB)
  potreeDeferred.resolve()
  const potree = await waitA

  assert.equal(typeof potree.Viewer, 'function')
  const potreeCalls = scriptCalls.filter((call) => !call.src.endsWith('Cesium.js'))
  assert.equal(potreeCalls.length, POTREE_JS_URLS.length)
  assert.ok(potreeCalls.every((call) => call.asyncMode === false))

  const cesiumCalls = scriptCalls.filter((call) => call.src.endsWith('Cesium.js'))
  assert.equal(cesiumCalls.length, EXTRA_JS_URLS.length)
  assert.equal(cesiumCalls[0].asyncMode, true)

  cesiumDeferred.resolve(createMockScriptNode('/yn/libs/Cesium/Cesium.js'))
  assert.equal(await fullLoad, true)
})

test('CSS load failure does not block ensurePotreeReady', async () => {
  const globalObj = {}
  const loader = createExternalResourceLoader({
    baseUrl: '/',
    doc: {},
    globalObj,
    loadStyle: async () => false,
    loadScript: async (_doc, src) => {
      if (src.endsWith('jquery-3.1.1.min.js')) globalObj.$ = () => {}
      if (src.endsWith('potree.js')) globalObj.Potree = { Viewer: function Viewer() {} }
      return createMockScriptNode(src)
    },
  })

  const potree = await loader.ensurePotreeReady()
  assert.equal(typeof potree.Viewer, 'function')
})

test('failed prereq cleans broken Potree and dependent scripts, then retry recovers', async () => {
  const globalObj = {}
  let proj4Attempt = 0
  const calls = []
  const createdNodes = new Map()

  const loader = createExternalResourceLoader({
    baseUrl: '/',
    doc: {},
    globalObj,
    loadStyle: async () => true,
    loadScript: async (_doc, src) => {
      calls.push(src)
      if (src.endsWith('jquery-3.1.1.min.js')) globalObj.$ = () => {}
      if (src.endsWith('proj4.js')) {
        proj4Attempt += 1
        if (proj4Attempt === 1) throw new Error('network glitch on proj4')
        globalObj.proj4 = { defs: () => {} }
      }
      if (src.endsWith('potree.js')) {
        globalObj.Potree = globalObj.proj4 ? { Viewer: function Viewer() {} } : {}
      }
      const node = createMockScriptNode(src)
      createdNodes.set(src, node)
      return node
    },
  })

  await assert.rejects(() => loader.ensurePotreeReady(), /network glitch on proj4/)
  assert.equal(globalObj.Potree, undefined)
  assert.equal(createdNodes.get('/build/potree/potree.js')?.removed, true)

  calls.length = 0
  const potree = await loader.ensurePotreeReady()
  assert.equal(typeof potree.Viewer, 'function')
  assert.equal(calls.includes('/libs/jquery/jquery-3.1.1.min.js'), false)
  assert.equal(calls.includes('/libs/proj4/proj4.js'), true)
  assert.equal(calls.includes('/build/potree/potree.js'), true)
})

test('ensurePotreeReady resolves immediately when Potree runtime already exists', async () => {
  const globalObj = { $: () => {}, Potree: { Viewer: function Viewer() {} } }
  let loadCount = 0
  const loader = createExternalResourceLoader({
    baseUrl: '/',
    doc: {},
    globalObj,
    loadStyle: async () => {
      loadCount += 1
      return true
    },
    loadScript: async () => {
      loadCount += 1
      return createMockScriptNode('')
    },
  })

  const potree = await loader.ensurePotreeReady()
  assert.equal(potree, globalObj.Potree)
  assert.equal(loadCount, 0)
})
