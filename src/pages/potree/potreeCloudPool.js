/**
 * 同工序点云池：按 URL 缓存已加载点云，切换施工前 / 施工后仅改 visible，
 * 首次开启才懒加载，切工序或换实体时才整池卸载。
 */

/**
 * 去重并过滤非空 URL。
 *
 * @param {string[]|string|null|undefined} urls - 原始地址或地址列表
 * @returns {string[]} 有效地址列表
 */
function normalizeUrls(urls) {
  const list = Array.isArray(urls) ? urls : [urls]
  return [...new Set(list.filter((url) => typeof url === 'string' && url.trim()))]
}

/**
 * 判断当前池内已加载或加载中的点云是否都属于新点云池。
 *
 * @param {Map<string, object>} loaded - 已加载点云表
 * @param {Map<string, Promise<boolean>>} loading - 加载中 Promise 表
 * @param {Set<string>} poolSet - 新工序点云地址集合
 * @returns {boolean} 同池时为 true
 */
function belongsToPool(loaded, loading, poolSet) {
  for (const url of loaded.keys()) {
    if (!poolSet.has(url)) return false
  }
  for (const url of loading.keys()) {
    if (!poolSet.has(url)) return false
  }
  return true
}

/**
 * 把目标可见集合写回每朵已加载点云的 visible。
 *
 * @param {Map<string, object>} loaded - 已加载点云表
 * @param {Map<string, Promise<boolean>>} loading - 加载中 Promise 表
 * @param {Set<string>} desiredVisible - 当前期望可见的 URL 集合
 * @returns {{
 *   current: object|null,
 *   hasVisible: boolean,
 *   isLoadingVisible: boolean,
 * }} 同步后的当前点云与状态标记
 */
function applyLoadedVisibility(loaded, loading, desiredVisible) {
  let firstVisible = null
  let firstLoaded = null
  for (const [url, pc] of loaded.entries()) {
    if (!firstLoaded) firstLoaded = pc
    const visible = desiredVisible.has(url)
    pc.visible = visible
    if (visible && !firstVisible) firstVisible = pc
  }
  const isLoadingVisible = [...desiredVisible].some((url) => loading.has(url))
  return {
    current: firstVisible ?? firstLoaded,
    hasVisible: !!firstVisible,
    isLoadingVisible,
  }
}

/**
 * 创建同工序点云池管理器，负责按 URL 显隐切换与按需懒加载。
 *
 * @param {object} deps - 外部依赖
 * @param {(url: string, seq: number, idx: number) => Promise<object|null>} deps.loadOne
 * 按地址加载单朵点云，失败或过期返回 null
 * @param {(pc: object, isFirst: boolean) => void} deps.onCloudAttached - 新云挂入场景回调
 * @param {() => void} deps.onResetPool - 跨工序切池时卸载旧池（含保存相机）
 * @param {(status: {
 *   current: object|null,
 *   hasVisible: boolean,
 *   isLoadingVisible: boolean,
 *   loaded: Map<string, object>,
 * }) => void} deps.onStatusChange - 状态变化回调
 * @returns {object} 点云池操作 API
 */
export function createPointCloudPool(deps) {
  const loaded = new Map()
  const loading = new Map()
  let desiredVisible = new Set()
  let seq = 0
  let nextIdx = 0

  /**
   * 按最新期望可见集合同步所有点云显隐并通知外部。
   *
   * @returns {{current: object|null, hasVisible: boolean, isLoadingVisible: boolean}}
   */
  const syncStatus = () => {
    const status = applyLoadedVisibility(loaded, loading, desiredVisible)
    deps.onStatusChange({ ...status, loaded })
    return status
  }

  /**
   * 登记单朵直接加载的点云（兼容单 URL 路径）。
   *
   * @param {string} url - metadata.json 地址
   * @param {object} pc - PointCloudOctree 实例
   * @returns {void}
   */
  const registerLoaded = (url, pc) => {
    if (!url || !pc) return
    loaded.set(url, pc)
    desiredVisible = new Set([url])
    syncStatus()
  }

  /**
   * 清空池内引用并递增会话序号，使在途加载自动作废。
   *
   * @returns {void}
   */
  const clear = () => {
    seq += 1
    nextIdx = 0
    loaded.clear()
    loading.clear()
    desiredVisible = new Set()
  }

  /**
   * 是否已有挂在场景里的点云（含隐藏中的点云）。
   *
   * @returns {boolean} 有已加载点云时为 true
   */
  const hasAnyLoaded = () => loaded.size > 0

  /**
   * 对单条缺失 URL 启动在途加载并登记到 loading。
   *
   * @param {string} url - metadata.json 地址
   * @param {number} sessionSeq - 当前会话序号
   * @returns {Promise<boolean>} 加载成功时为 true
   */
  const ensureOneLoading = (url, sessionSeq) => {
    if (loading.has(url)) return loading.get(url)
    const idx = nextIdx
    nextIdx += 1
    const promise = Promise.resolve(deps.loadOne(url, sessionSeq, idx)).then((pc) => {
      if (sessionSeq !== seq) return false
      loading.delete(url)
      if (!pc) {
        syncStatus()
        return false
      }
      const isFirst = loaded.size === 0
      loaded.set(url, pc)
      pc.visible = desiredVisible.has(url)
      deps.onCloudAttached(pc, isFirst)
      syncStatus()
      return true
    })
    loading.set(url, promise)
    return promise
  }

  /**
   * 同步当前工序点云显隐：同池只切 visible 与懒加载缺失项，跨池才卸载重建。
   *
   * @param {string[]|string} visibleInput - 本次需要展示的点云 URL
   * @param {string[]|null|undefined} [poolInput] - 当前工序全部候选点云 URL
   * @returns {Promise<{ok: boolean, anyLoaded: boolean, stale: boolean}>} 同步结果
   */
  const sync = async (visibleInput, poolInput) => {
    const visibleUrls = normalizeUrls(visibleInput)
    const poolUrls = normalizeUrls([...(poolInput ?? []), ...visibleUrls])
    const poolSet = new Set(poolUrls)

    if (!belongsToPool(loaded, loading, poolSet)) {
      deps.onResetPool()
    }

    desiredVisible = new Set(visibleUrls)
    const sessionSeq = seq
    const pending = visibleUrls
      .filter((url) => !loaded.has(url))
      .map((url) => ensureOneLoading(url, sessionSeq))

    syncStatus()
    if (pending.length) {
      await Promise.all(pending)
      if (sessionSeq !== seq) {
        return { ok: false, anyLoaded: false, stale: true }
      }
      syncStatus()
    }
    const ok = visibleUrls.every((url) => loaded.has(url))
    const anyLoaded = visibleUrls.some((url) => loaded.has(url))
    return { ok, anyLoaded, stale: false }
  }

  return {
    sync,
    clear,
    registerLoaded,
    hasAnyLoaded,
    getSeq: () => seq,
    getLoadedCount: () => loaded.size,
    hasPendingLoads: () => loading.size > 0,
    hasDesiredVisible: () => desiredVisible.size > 0,
  }
}
