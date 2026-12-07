/**
 * 外部静态资源与 Potree 引擎加载器：
 * - 统一管理 Potree 依赖脚本的执行顺序（async = false，并行下载、按序执行）
 * - 复用同一加载 Promise，供 main.js 预加载与点云页按需等待
 * - 支持失败后清理受影响的后续脚本与半初始化状态，下次进入自动重试
 */

/** Potree 样式表列表 */
export const POTREE_CSS_URLS = [
  '/build/potree/potree.css',
  '/libs/jquery-ui/jquery-ui.min.css',
  '/libs/openlayers3/ol.css',
  '/libs/spectrum/spectrum.css',
  '/libs/jstree/themes/mixed/style.css',
]

/** 独立外部样式表列表（不阻塞 Potree 就绪） */
export const EXTRA_CSS_URLS = [
  '/libs/Cesium/Widgets/CesiumWidget/CesiumWidget.css',
]

/** Potree 脚本列表，严格按依赖顺序排列（jquery / proj4 须先于插件与 potree.js） */
export const POTREE_JS_URLS = [
  '/libs/jquery/jquery-3.1.1.min.js',
  '/libs/proj4/proj4.js',
  '/libs/other/BinaryHeap.js',
  '/libs/tween/tween.min.js',
  '/libs/i18next/i18next.js',
  '/libs/jquery-ui/jquery-ui.min.js',
  '/libs/spectrum/spectrum.js',
  '/libs/jstree/jstree.js',
  '/libs/d3/d3.js',
  '/libs/openlayers3/ol.js',
  '/libs/three.js/build/three.js',
  '/build/potree/potree.js',
  '/libs/plasio/js/laslaz.js',
  '/libs/shapefile/shapefile.js',
]

/** 独立外部脚本列表（不阻塞 Potree 就绪） */
export const EXTRA_JS_URLS = [
  '/libs/Cesium/Cesium.js',
]

const POTREE_CORE_URL = '/build/potree/potree.js'

/**
 * 读取当前构建配置的基础路径，兼容纯 Node 测试环境。
 *
 * @returns {string} 静态资源基础路径，默认 '/'
 */
function getDefaultBaseUrl() {
  try {
    return import.meta.env.BASE_URL || '/'
  } catch {
    return '/'
  }
}

/**
 * 拼接基础路径与相对资源路径，避免重复斜杠。
 *
 * @param {string} baseUrl - 静态资源基础路径（如 '/' 或 '/yn/'）
 * @param {string} url - 外部资源相对路径
 * @returns {string} 拼接后的完整路径
 */
export function resolveAssetUrl(baseUrl, url) {
  const base = baseUrl && baseUrl.endsWith('/') ? baseUrl : `${baseUrl || ''}/`
  const clean = String(url || '').replace(/^\/+/, '')
  return base + clean
}

/**
 * 判断全局 Potree 及其核心运行时依赖（jQuery）是否已可用。
 *
 * @param {object} [globalObj] - 全局对象，默认 globalThis
 * @returns {boolean} Potree.Viewer 与 $ 均已就绪时为 true
 */
export function isPotreeRuntimeReady(globalObj = globalThis) {
  return typeof globalObj?.Potree?.Viewer === 'function'
    && typeof globalObj?.$ === 'function'
}

/**
 * 向文档注入样式表；失败时仅记录告警并正常结束，避免阻塞脚本加载。
 *
 * @param {Document} doc - 目标文档
 * @param {string} href - 样式表完整路径
 * @returns {Promise<boolean>} 加载成功为 true，失败为 false
 */
function defaultLoadStyle(doc, href) {
  return new Promise((resolve) => {
    const link = doc.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    link.onload = () => resolve(true)
    link.onerror = () => {
      console.warn('[potreeResources] 样式加载失败：', href)
      resolve(false)
    }
    doc.head.appendChild(link)
  })
}

/**
 * 向文档注入脚本，支持按 DOM 顺序执行（async = false）。
 *
 * @param {Document} doc - 目标文档
 * @param {string} src - 脚本完整路径
 * @param {boolean} asyncMode - 是否异步乱序执行
 * @returns {Promise<HTMLScriptElement>} 加载成功的脚本节点
 */
function defaultLoadScript(doc, src, asyncMode) {
  return new Promise((resolve, reject) => {
    const script = doc.createElement('script')
    script.src = src
    script.async = asyncMode
    script.onload = () => resolve(script)
    script.onerror = () => {
      script.remove?.()
      reject(new Error(`脚本加载失败: ${src}`))
    }
    ;(doc.body || doc.head).appendChild(script)
  })
}

/**
 * 卸载指定脚本列表对应的缓存与 DOM 节点，供重试时重新执行。
 *
 * @param {object} state - 加载器内部状态
 * @param {string[]} urls - 需要清理的脚本路径列表
 * @returns {void}
 */
function evictLoadedScripts(state, urls) {
  for (const url of urls) {
    state.loadedScripts.delete(url)
    const el = state.scriptElements.get(url)
    el?.remove?.()
    state.scriptElements.delete(url)
  }
}

/**
 * 清理半初始化状态的 Potree 全局对象与核心脚本，确保下次重试能重新执行。
 *
 * @param {object} state - 加载器内部状态
 * @param {object} globalObj - 全局对象
 * @returns {void}
 */
function resetBrokenPotree(state, globalObj) {
  if (isPotreeRuntimeReady(globalObj)) return
  evictLoadedScripts(state, [POTREE_CORE_URL])
  if (globalObj && typeof globalObj.Potree?.Viewer !== 'function') {
    delete globalObj.Potree
  }
}

/**
 * 并行加载尚未加载的样式表。
 *
 * @param {object} ctx - 加载器上下文
 * @param {string[]} urls - 样式相对路径列表
 * @returns {Promise<boolean[]>} 各样式加载结果
 */
function loadStyleGroup(ctx, urls) {
  const { state, doc, baseUrl, loadStyle } = ctx
  const tasks = urls.map(async (url) => {
    if (state.loadedStyles.has(url)) return true
    const ok = await loadStyle(doc, resolveAssetUrl(baseUrl, url))
    if (ok) state.loadedStyles.add(url)
    return ok
  })
  return Promise.all(tasks)
}

/**
 * 加载尚未加载的脚本列表；ordered 为 true 时以 async = false 保序执行，
 * 若某前置脚本失败则同时清理其后续受影响脚本以便完整重试。
 *
 * @param {object} ctx - 加载器上下文
 * @param {string[]} urls - 脚本相对路径列表
 * @param {boolean} ordered - 是否严格按列表顺序执行
 * @returns {Promise<void>} 全部加载完成时 resolve
 */
async function loadScriptGroup(ctx, urls, ordered) {
  const { state, doc, baseUrl, loadScript } = ctx
  const pending = urls.filter((url) => !state.loadedScripts.has(url))
  if (!pending.length) return
  const tasks = pending.map(async (url) => {
    const el = await loadScript(doc, resolveAssetUrl(baseUrl, url), !ordered)
    state.loadedScripts.add(url)
    if (el) state.scriptElements.set(url, el)
  })
  const results = await Promise.allSettled(tasks)
  const failedIndex = results.findIndex((item) => item.status === 'rejected')
  if (failedIndex < 0) return
  if (ordered) evictLoadedScripts(state, pending.slice(failedIndex))
  throw results[failedIndex].reason
}

/**
 * 执行一次完整的 Potree 样式与有序脚本加载，并校验运行时就绪。
 *
 * @param {object} ctx - 加载器上下文
 * @returns {Promise<object>} 全局 Potree 命名空间
 */
async function runPotreeLoad(ctx) {
  await Promise.all([
    loadStyleGroup(ctx, POTREE_CSS_URLS),
    loadScriptGroup(ctx, POTREE_JS_URLS, true),
  ])
  if (!isPotreeRuntimeReady(ctx.globalObj)) {
    throw new Error('Potree 引擎初始化不完整：未检测到 Potree.Viewer')
  }
  return ctx.globalObj.Potree
}

/**
 * 确保 Potree 及全部依赖脚本已按序加载完成；并发调用复用同一 Promise，失败后允许重试。
 *
 * @param {object} ctx - 加载器上下文
 * @returns {Promise<object>} 就绪后的全局 Potree 对象
 */
function ensurePotreeInContext(ctx) {
  const { state, doc, globalObj } = ctx
  if (state.potreePromise) return state.potreePromise
  const allLoaded = POTREE_JS_URLS.every((u) => state.loadedScripts.has(u))
  if (isPotreeRuntimeReady(globalObj) && (allLoaded || !state.loadedScripts.size)) {
    return Promise.resolve(globalObj.Potree)
  }
  if (!doc) return Promise.reject(new Error('当前环境缺少 document，无法加载 Potree'))
  state.potreePromise = runPotreeLoad(ctx).catch((err) => {
    state.potreePromise = null
    resetBrokenPotree(state, globalObj)
    throw err
  })
  return state.potreePromise
}

/**
 * 并行加载不阻塞 Potree 的额外外部资源（如旧版 Cesium 静态资源）。
 *
 * @param {object} ctx - 加载器上下文
 * @returns {Promise<void>} 加载完成时 resolve
 */
function loadExtraInContext(ctx) {
  const { state, doc } = ctx
  if (state.extraPromise) return state.extraPromise
  if (!doc) return Promise.resolve()
  state.extraPromise = Promise.all([
    loadStyleGroup(ctx, EXTRA_CSS_URLS),
    loadScriptGroup(ctx, EXTRA_JS_URLS, false),
  ]).then(() => {}).catch((err) => {
    state.extraPromise = null
    throw err
  })
  return state.extraPromise
}

/**
 * 创建可复用、可重试的外部资源加载器实例。
 *
 * @param {object} [options] - 可注入依赖（便于单元测试）
 * @param {string} [options.baseUrl] - 静态资源基础路径
 * @param {Document} [options.doc] - 文档对象
 * @param {object} [options.globalObj] - 全局对象
 * @param {(doc: Document, src: string, asyncMode: boolean) => Promise<*>} [options.loadScript]
 * 自定义脚本加载实现
 * @param {(doc: Document, href: string) => Promise<boolean>} [options.loadStyle]
 * 自定义样式加载实现
 * @returns {{
 *   ensurePotreeReady: () => Promise<object>,
 *   loadExternalResources: () => Promise<boolean>,
 * }} 加载器 API
 */
export function createExternalResourceLoader(options = {}) {
  const ctx = {
    baseUrl: options.baseUrl ?? getDefaultBaseUrl(),
    doc: options.doc ?? (typeof document !== 'undefined' ? document : null),
    globalObj: options.globalObj ?? globalThis,
    loadScript: options.loadScript ?? defaultLoadScript,
    loadStyle: options.loadStyle ?? defaultLoadStyle,
    state: {
      loadedStyles: new Set(),
      loadedScripts: new Set(),
      scriptElements: new Map(),
      potreePromise: null,
      extraPromise: null,
    },
  }

  /**
   * 启动全部外部资源预加载，捕获异常并输出统一日志。
   *
   * @returns {Promise<boolean>} 全部加载成功为 true，存在失败为 false
   */
  const loadExternalResources = async () => {
    try {
      await Promise.all([ensurePotreeInContext(ctx), loadExtraInContext(ctx)])
      console.log('✅ 所有外部资源加载完成')
      return true
    } catch (err) {
      console.error('❌ 外部资源加载失败：', err)
      return false
    }
  }

  return {
    ensurePotreeReady: () => ensurePotreeInContext(ctx),
    loadExternalResources,
  }
}

const defaultLoader = createExternalResourceLoader()

/**
 * 确保全局 Potree 引擎与依赖已按序加载完成。
 *
 * @returns {Promise<object>} 全局 Potree 对象
 */
export const ensurePotreeReady = () => defaultLoader.ensurePotreeReady()

/**
 * 启动应用外部静态资源加载（Potree 依赖 + 其余公共脚本）。
 *
 * @returns {Promise<boolean>} 全部加载成功为 true
 */
export const loadExternalResources = () => defaultLoader.loadExternalResources()
