/**
 * Potree Viewer 生命周期：创建、点云加载卸载、LRU 与相机记忆。
 */

import { ref } from 'vue'
import {
  applyLeftPanRightRotate,
  applySurfaceAnchoredZoom,
} from '@/utils/potreeOrbitMouseUtils.js'
import { enablePotreeNavigationCube } from '@/utils/potreeNavigationCube.js'
import {
  fitPointCloudNorth45,
  fitPointCloudTightCenter,
  frameWorldBounds,
  stopStandardViewFlight,
} from '@/utils/potreeViewFitUtils.js'
import { EMPTY_CLOUD_HINT } from './processData.js'
import { releasePointCloud } from './potreeCloudDispose.js'
import { createPointCloudPool } from './potreeCloudPool.js'
import {
  applyPointPixelSize,
  clampPointPixelSize,
  POINT_PIXEL_DEFAULT,
} from '@/utils/pointPixelSize.js'
import {
  attachBeforePointCloud,
  bindCameraSync,
  copyPotreeView,
  createBeforeViewer,
  destroyBeforeViewer,
} from './splitCompareUtils.js'

/** 单 Viewer 渲染点数上限，传给 setPointBudget */
const POINT_BUDGET = 3_700_000
/** 单屏时 LRU 淘汰后保留的已加载点数 */
const LRU_KEEP_PTS = 400_000
/** 分屏时主副屏共用 LRU，保留点数提高一倍 */
const LRU_KEEP_PTS_SPLIT = 800_000
/** 周期性淘汰旧 octree 节点的间隔，单位 ms */
const LRU_CLEAN_MS = 8_000

/**
 * 从 LRU 链表摘掉一个节点。
 *
 * @param {object} lru - Potree.lru
 * @param {object} node - 链表节点
 * @returns {void}
 */
function unlinkLruNode(lru, node) {
  if (node.prev) node.prev.next = node.next
  if (node.next) node.next.prev = node.prev
  if (lru.first === node) lru.first = node.next
  if (lru.last === node) lru.last = node.prev
}

/**
 * 释放单个 geometry 节点占用的 GPU 缓冲。
 *
 * @param {object} geom - geometryNode
 * @returns {number} 释放的点数
 */
function disposeGeomNode(geom) {
  const pts = geom.numPoints ?? 0
  if (geom.geometry) {
    geom.geometry.dispose()
    geom.geometry = null
  }
  geom.loaded = false
  return pts
}

/**
 * 按点数上限淘汰旧 octree 节点。
 *
 * @param {number} [keepPoints] - 保留点数上限
 * @returns {void}
 */
function evictOldBinNodes(keepPoints = LRU_KEEP_PTS) {
  if (typeof Potree === 'undefined' || !Potree.lru) return
  const lru = Potree.lru
  let node = lru.last
  while (node && lru.numPoints > keepPoints) {
    const prev = node.prev
    const geom = node.geometryNode
    if (geom) {
      const pts = disposeGeomNode(geom)
      lru.numPoints = Math.max(0, lru.numPoints - pts)
      unlinkLruNode(lru, node)
      if (geom.id && lru.items) delete lru.items[geom.id]
    }
    node = prev
  }
}

/**
 * 探测 metadata.json 是否可解析，避免 404/HTML 让加载圈一直转。
 *
 * @param {string} url - metadata.json 地址
 * @returns {Promise<boolean>} 可加载时为 true
 */
async function probePotreeUrl(url) {
  try {
    const res = await fetch(url)
    if (!res.ok) return false
    const data = await res.json()
    return !!data
  } catch {
    return false
  }
}

/**
 * 管理 Potree Viewer、点云加载与 LRU。
 *
 * @param {object} options - 配置
 * @param {() => string} options.getPageType - 当前模块类型
 * @param {() => (Function|undefined)} options.getClearLayers - 卸载点云时清理图层
 * @param {() => (object|null|undefined)} [options.getInitialFitBounds] - 默认聚焦包围盒
 * @returns {object} Viewer API
 */
export function usePotreeViewer({ getPageType, getClearLayers, getInitialFitBounds }) {
  const cloudLoading = ref(false)
  const cloudReady = ref(false)
  const cloudEmptyHint = ref('')
  const beforeCloudLoading = ref(false)
  const pointPixelSize = ref(POINT_PIXEL_DEFAULT)

  let viewer = null
  let currentPointCloud = null
  let shapeNode = null
  let sceneGroundZ = 0
  let savedCameraState = null
  let lastCloudRoadKey = null
  let cloudLoadSeq = 0
  let visibilityHandler = null
  let lruCleanupTimer = null
  let lruKeepTarget = LRU_KEEP_PTS
  let beforeViewer = null
  let beforeLoadSeq = 0
  let cameraSync = null
  const driveMainCamera = () => cameraSync?.driveMain()

  /**
   * 取当前 Viewer。
   *
   * @returns {object|null} Potree Viewer
   */
  const getViewer = () => viewer

  /**
   * 当前是否挂着点云（含隐藏中的同工序点云）。
   *
   * @returns {boolean} 有点云时为 true
   */
  const hasPointCloud = () => !!currentPointCloud || cloudPool.hasAnyLoaded()

  /**
   * 点云包围盒最低 Z，供宽度线贴地。
   *
   * @returns {number} 地面 Z
   */
  const getSceneGroundZ = () => sceneGroundZ

  /**
   * 上一次成功加载点云对应的实体标识。
   *
   * @returns {string|null} 模块::实体值
   */
  const getLastCloudRoadKey = () => lastCloudRoadKey

  /**
   * 记录当前点云所属实体，供换工序时判断是否保相机。
   *
   * @param {string|null} key - 模块::实体值
   * @returns {void}
   */
  const setLastCloudRoadKey = (key) => {
    lastCloudRoadKey = key
  }

  /**
   * 丢掉已保存的相机，下次加载会重新拟合。
   *
   * @returns {void}
   */
  const clearSavedCamera = () => {
    savedCameraState = null
  }

  /**
   * 清空实体-点云对应关系。
   *
   * @returns {void}
   */
  const clearLastCloudRoadKey = () => {
    lastCloudRoadKey = null
  }

  /**
   * 保存当前相机 yaw / pitch / radius。
   *
   * @returns {void}
   */
  const saveCameraState = () => {
    const view = viewer?.scene?.view
    if (!view) return
    savedCameraState = {
      position: view.position.clone(),
      yaw: view.yaw,
      pitch: view.pitch,
      radius: view.radius,
    }
  }

  /**
   * 把上次保存的相机写回 Viewer，并清空记忆。
   *
   * @returns {void}
   */
  const restoreCameraState = () => {
    const view = viewer?.scene?.view
    if (!view || !savedCameraState) return
    view.position.copy(savedCameraState.position)
    view.yaw = savedCameraState.yaw
    view.pitch = savedCameraState.pitch
    view.radius = savedCameraState.radius
    savedCameraState = null
  }

  /**
   * 拟合新点云视角：有记忆则恢复；有业务聚焦范围（如钢筋）优先聚焦该范围，
   * 道路朝西俯视并略拉近，其余模块把注视点放在点云真实范围中心。
   *
   * @returns {void}
   */
  const applyLoadedCloudView = () => {
    if (savedCameraState) {
      restoreCameraState()
      return
    }
    requestAnimationFrame(() => {
      if (!viewer) return
      const focusBounds = getInitialFitBounds?.()
      if (focusBounds) {
        frameWorldBounds(viewer, focusBounds)
        return
      }
      if (getPageType() === 'road') fitPointCloudNorth45(viewer)
      else fitPointCloudTightCenter(viewer)
    })
  }

  /**
   * 启动周期性 LRU 清理。
   *
   * @returns {void}
   */
  const startLruCleanup = () => {
    stopLruCleanup()
    lruCleanupTimer = setInterval(
      () => evictOldBinNodes(lruKeepTarget),
      LRU_CLEAN_MS,
    )
  }

  /**
   * 停止周期性 LRU 清理。
   *
   * @returns {void}
   */
  const stopLruCleanup = () => {
    if (!lruCleanupTimer) return
    clearInterval(lruCleanupTimer)
    lruCleanupTimer = null
  }

  /**
   * 把已加载的点云挂到场景并拟合视角。
   *
   * @param {object} event - Potree.loadPointCloud 回调事件
   * @param {number} seq - 本次加载序号
   * @param {() => void} [onReady] - 加载完成回调
   * @returns {void}
   */
  const onPointCloudLoaded = (event, seq, onReady) => {
    if (seq !== cloudLoadSeq) {
      releasePointCloud(event.pointcloud)
      return
    }
    currentPointCloud = event.pointcloud
    cloudReady.value = true
    viewer.scene.addPointCloud(currentPointCloud)
    applyPointPixelSize(currentPointCloud.material, pointPixelSize.value)
    applyLoadedCloudView()
    startLruCleanup()
    const worldBb = currentPointCloud.boundingBox
      ?.clone()
      .applyMatrix4(currentPointCloud.matrixWorld)
    if (worldBb) sceneGroundZ = worldBb.min.z
    cloudLoading.value = false
    onReady?.()
  }

  /**
   * 卸载当前点云并作废进行中的加载。
   *
   * @returns {void}
   */
  const unloadPointCloud = () => {
    cloudLoadSeq += 1
    cloudPool.clear()
    if (!viewer) return
    cloudLoading.value = false
    getClearLayers()?.()
    stopLruCleanup()
    viewer.scene.pointclouds.forEach((pc) => {
      releasePointCloud(pc)
      viewer.scene.scenePointCloud.remove(pc)
    })
    viewer.scene.pointclouds = []
    if (shapeNode) {
      viewer.scene.scene.remove(shapeNode)
      shapeNode = null
    }
    currentPointCloud = null
    cloudReady.value = false
  }

  /**
   * 加载点云；过期回调直接丢弃，避免切模块后旧点云回写。
   *
   * 单 URL 语义：总是重载（与历史行为一致），加载后登记到点云池。
   *
   * @param {string} url - metadata.json 地址
   * @param {() => void} [onReady] - 加载完成回调
   * @returns {Promise<boolean>} 成功挂上时为 true
   */
  const loadPointCloud = (url, onReady) => {
    if (!viewer || !url) return Promise.resolve(false)
    if (hasPointCloud()) {
      saveCameraState()
      unloadPointCloud()
    }
    const seq = ++cloudLoadSeq
    cloudLoading.value = true
    return probePotreeUrl(url).then((ok) => {
      if (seq !== cloudLoadSeq) return false
      if (!ok) {
        cloudLoading.value = false
        cloudEmptyHint.value = EMPTY_CLOUD_HINT
        return false
      }
      return loadPointCloudAfterProbe(url, seq, onReady)
    })
  }

  /**
   * probe 通过后把点云挂到主 Viewer。
   *
   * @param {string} url - metadata.json 地址
   * @param {number} seq - 本次加载序号
   * @param {() => void} [onReady] - 加载完成回调
   * @returns {Promise<boolean>} 成功挂上时为 true
   */
  const loadPointCloudAfterProbe = (url, seq, onReady) => {
    return new Promise((resolve) => {
      Potree.loadPointCloud(url, 'pointcloud', (event) => {
        if (seq !== cloudLoadSeq) {
          releasePointCloud(event.pointcloud)
          resolve(false)
          return
        }
        onPointCloudLoaded(event, seq, onReady)
        cloudPool.registerLoaded(url, currentPointCloud)
        resolve(true)
      })
    })
  }

  /**
   * 探测并加载单朵点云供点云池挂载；会话过期时立即释放。
   *
   * @param {string} url - metadata.json 地址
   * @param {number} poolSeq - 点云池会话序号
   * @param {number} idx - 点云名称下标
   * @returns {Promise<object|null>} PointCloudOctree，失败或过期为 null
   */
  const loadPooledPointCloud = async (url, poolSeq, idx) => {
    const ok = await probePotreeUrl(url)
    if (!ok || !viewer || poolSeq !== cloudPool.getSeq()) return null
    return new Promise((resolve) => {
      Potree.loadPointCloud(url, `pointcloud_${idx}`, (event) => {
        if (!viewer || poolSeq !== cloudPool.getSeq()) {
          releasePointCloud(event.pointcloud)
          resolve(null)
          return
        }
        resolve(event.pointcloud)
      })
    })
  }

  /**
   * 把池中新加载的点云挂入主场景，仅首朵云触发视角拟合与 LRU。
   *
   * @param {object} pc - PointCloudOctree 实例
   * @param {boolean} isFirst - 是否本池首朵挂入的点云
   * @returns {void}
   */
  const attachPooledCloud = (pc, isFirst) => {
    viewer.scene.addPointCloud(pc)
    applyPointPixelSize(pc.material, pointPixelSize.value)
    if (isFirst) {
      applyLoadedCloudView()
      startLruCleanup()
    }
  }

  /**
   * 按已加载点云集合更新最低地面 Z 与 Viewer 状态。
   *
   * @param {object} status - createPointCloudPool 上报的状态快照
   * @returns {void}
   */
  const handlePoolStatusChange = (status) => {
    currentPointCloud = status.current
    cloudReady.value = status.hasVisible
    cloudLoading.value = status.isLoadingVisible
    const groundZs = [...status.loaded.values()]
      .map((p) => p.boundingBox?.clone().applyMatrix4(p.matrixWorld)?.min.z)
      .filter(Number.isFinite)
    if (groundZs.length) sceneGroundZ = Math.min(...groundZs)
  }

  const cloudPool = createPointCloudPool({
    loadOne: loadPooledPointCloud,
    onCloudAttached: attachPooledCloud,
    onResetPool: () => {
      if (hasPointCloud()) saveCameraState()
      unloadPointCloud()
    },
    onStatusChange: handlePoolStatusChange,
  })

  /**
   * 同步工序点云显隐：同工序仅切 visible 并懒加载缺失云，不销毁已有云与矢量层；
   * 跨工序才卸载旧池并加载新组。
   *
   * @param {string[]|string} urls - 需要展示的 metadata.json 地址列表
   * @param {() => void} [onReady] - 就绪回调（至少一朵可见云已挂载时触发）
   * @param {{groupUrls?: string[]}} [options] - 同工序全部候选地址池
   * @returns {Promise<boolean>} 所有目标展示点云都已加载成功时为 true
   */
  const loadPointCloudGroup = async (urls, onReady, options = {}) => {
    if (!viewer) return false
    cloudEmptyHint.value = ''
    const result = await cloudPool.sync(urls, options.groupUrls)
    if (result.stale) return false
    if (
      !cloudReady.value
      && !cloudPool.hasPendingLoads()
      && cloudPool.hasDesiredVisible()
    ) {
      cloudEmptyHint.value = EMPTY_CLOUD_HINT
    }
    if (result.anyLoaded) onReady?.()
    return result.ok
  }

  /**
   * 标签页切走时暂停渲染，切回时恢复。
   *
   * @returns {void}
   */
  const bindVisibilityHandler = () => {
    visibilityHandler = () => {
      const hidden = document.hidden
      if (hidden) {
        viewer?.pause?.()
        beforeViewer?.pause?.()
        return
      }
      viewer?.resume?.()
      beforeViewer?.resume?.()
    }
    document.addEventListener('visibilitychange', visibilityHandler)
  }

  /**
   * 在指定容器创建 Viewer。
   *
   * @param {HTMLElement} el - #potree_render_area
   * @returns {void}
   */
  const createViewer = (el) => {
    if (viewer) destroy()
    viewer = new Potree.Viewer(el)
    viewer.setEDLEnabled(true)
    viewer.setFOV(60)
    viewer.setPointBudget(POINT_BUDGET)
    viewer.loadSettingsFromURL()
    viewer.setBackground('none')
    viewer.scene.scene.background = null
    applyLeftPanRightRotate(viewer)
    applySurfaceAnchoredZoom(viewer)
    enablePotreeNavigationCube(viewer, {
      onStandardView: driveMainCamera,
    })
    bindVisibilityHandler()
    window.__potreeViewer = viewer
  }

  /**
   * 销毁 Viewer 与监听，释放渲染器。
   *
   * @returns {void}
   */
  const destroy = () => {
    exitSplitCompare()
    stopLruCleanup()
    unloadPointCloud()
    if (visibilityHandler) {
      document.removeEventListener('visibilitychange', visibilityHandler)
      visibilityHandler = null
    }
    if (viewer) {
      viewer.orbitControls?.stop?.()
      stopStandardViewFlight(viewer)
      viewer.pause?.()
      viewer.renderer?.setAnimationLoop?.(null)
      viewer.renderer?.dispose?.()
      if (window.__potreeViewer === viewer) window.__potreeViewer = null
    }
    viewer = null
  }

  /**
   * 把施工前点云装进副 Viewer。
   *
   * @param {string} beforeUrl - 施工前 metadata.json
   * @param {number} seq - 副屏加载序号
   * @returns {Promise<boolean>} 成功时为 true
   */
  const loadBeforePointCloud = (beforeUrl, seq) => {
    return new Promise((resolve) => {
      Potree.loadPointCloud(beforeUrl, 'pointcloud_before', (event) => {
        if (seq !== beforeLoadSeq || !beforeViewer) {
          releasePointCloud(event.pointcloud)
          resolve(false)
          return
        }
        attachBeforePointCloud(beforeViewer, event, pointPixelSize.value)
        copyPotreeView(viewer, beforeViewer)
        resolve(true)
      })
    })
  }

  /**
   * 进入分屏：主屏仅展示施工后（保留施工前缓存隐藏），右屏加载施工前并联动相机。
   *
   * @param {{before: string, after: string}} urls - 施工前 / 施工后地址
   * @returns {Promise<boolean>} 成功进入时为 true
   */
  const enterSplitCompare = async (urls) => {
    if (!viewer || !urls?.before || !urls?.after) return false
    const beforeEl = document.getElementById('potree_render_area_before')
    if (!beforeEl) return false
    exitSplitCompare()
    const afterOk = await loadPointCloudGroup(
      [urls.after],
      undefined,
      { groupUrls: [urls.before, urls.after] },
    )
    if (!afterOk || !viewer) return false
    const beforeOk = await probePotreeUrl(urls.before)
    if (!beforeOk) return false
    return startBeforePane(urls.before)
  }

  /**
   * 创建右屏 Viewer、加载施工前点云并开始相机联动。
   *
   * @param {string} beforeUrl - 施工前 metadata.json
   * @returns {Promise<boolean>} 成功时为 true
   */
  const startBeforePane = async (beforeUrl) => {
    const beforeEl = document.getElementById('potree_render_area_before')
    if (!beforeEl || !viewer) return false
    beforeViewer = createBeforeViewer(beforeEl)
    viewer.setPointBudget(POINT_BUDGET)
    copyPotreeView(viewer, beforeViewer)
    const seq = ++beforeLoadSeq
    beforeCloudLoading.value = true
    const loaded = await loadBeforePointCloud(beforeUrl, seq)
    beforeCloudLoading.value = false
    if (!loaded || seq !== beforeLoadSeq || !beforeViewer) {
      exitSplitCompare()
      return false
    }
    lruKeepTarget = LRU_KEEP_PTS_SPLIT
    cameraSync = bindCameraSync(viewer, beforeViewer)
    copyPotreeView(viewer, beforeViewer)
    return true
  }

  /**
   * 退出分屏：停联动、销毁右屏，主屏点云保留。
   *
   * @returns {void}
   */
  const exitSplitCompare = () => {
    beforeLoadSeq += 1
    beforeCloudLoading.value = false
    cameraSync?.unbind?.()
    cameraSync = null
    destroyBeforeViewer(beforeViewer)
    beforeViewer = null
    lruKeepTarget = LRU_KEEP_PTS
    viewer?.setPointBudget(POINT_BUDGET)
  }

  /**
   * 当前是否挂着施工前副屏。
   *
   * @returns {boolean} 分屏中为 true
   */
  const isSplitCompareActive = () => !!beforeViewer

  /**
   * 分屏施工前 Viewer。未分屏时为 null。
   *
   * @returns {object|null} 副 Viewer
   */
  const getBeforeViewer = () => beforeViewer

  /**
   * 把当前像素大小写到一个 Viewer 里已加载的点云。
   *
   * @param {object|null} target - Potree Viewer
   * @returns {void}
   */
  const paintViewerPointSize = (target) => {
    const clouds = target?.scene?.pointclouds
    if (!clouds) return
    clouds.forEach((pc) => applyPointPixelSize(pc.material, pointPixelSize.value))
  }

  /**
   * 设置点云屏幕像素，并立刻作用到主屏和分屏。
   *
   * @param {number} pixels - 目标像素
   * @returns {void}
   */
  const setPointPixelSize = (pixels) => {
    pointPixelSize.value = clampPointPixelSize(pixels)
    paintViewerPointSize(viewer)
    paintViewerPointSize(beforeViewer)
  }

  return {
    cloudLoading,
    cloudReady,
    cloudEmptyHint,
    beforeCloudLoading,
    pointPixelSize,
    setPointPixelSize,
    getViewer,
    hasPointCloud,
    getSceneGroundZ,
    getLastCloudRoadKey,
    setLastCloudRoadKey,
    clearSavedCamera,
    clearLastCloudRoadKey,
    createViewer,
    loadPointCloud,
    loadPointCloudGroup,
    getBeforeViewer,
    driveMainCamera,
    unloadPointCloud,
    enterSplitCompare,
    exitSplitCompare,
    isSplitCompareActive,
    destroy,
  }
}
