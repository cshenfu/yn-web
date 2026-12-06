/**
 * 施工前后分屏：副 Viewer 创建销毁、相机拷贝与联动。
 */

import {
  applyLeftPanRightRotate,
  applySurfaceAnchoredZoom,
} from '@/utils/potreeOrbitMouseUtils.js'
import { stopStandardViewFlight } from '@/utils/potreeViewFitUtils.js'
import { releasePointCloud } from './potreeCloudDispose.js'
import {
  applyPointPixelSize,
  POINT_PIXEL_DEFAULT,
} from '@/utils/pointPixelSize.js'

/**
 * 把源 Viewer 的轨道相机写到目标 Viewer。
 *
 * @param {object|null} fromViewer - 源 Potree Viewer
 * @param {object|null} toViewer - 目标 Potree Viewer
 * @returns {void}
 */
export function copyPotreeView(fromViewer, toViewer) {
  const from = fromViewer?.scene?.view
  const to = toViewer?.scene?.view
  if (!from || !to || !from.position || !to.position) return
  to.yaw = from.yaw
  to.pitch = from.pitch
  to.radius = from.radius
  to.position.copy(from.position)
}

/**
 * 副屏不跑全局 TWEEN.update，避免和主屏各调一次把飞行加速一倍。
 *
 * @param {object} viewer - 副 Potree Viewer
 * @returns {void}
 */
function muteSecondaryTweenUpdate(viewer) {
  const originalUpdate = viewer.update.bind(viewer)
  viewer.update = (delta, timestamp) => {
    const tween = globalThis.TWEEN
    const saved = tween?.update
    if (tween) tween.update = () => {}
    try {
      originalUpdate(delta, timestamp)
    } finally {
      if (tween && saved) tween.update = saved
    }
  }
}

/**
 * 卸载副屏点云并停掉渲染循环。
 *
 * @param {object|null} viewer - 副 Potree Viewer
 * @returns {void}
 */
function disposeSecondaryClouds(viewer) {
  if (!viewer?.scene) return
  const clouds = viewer.scene.pointclouds ?? []
  clouds.forEach((pc) => {
    releasePointCloud(pc)
    viewer.scene.scenePointCloud?.remove(pc)
  })
  viewer.scene.pointclouds = []
}

/**
 * 在施工前容器里创建副 Viewer：无导航立方体、不读 URL 设置。
 *
 * @param {HTMLElement} el - #potree_render_area_before
 * @returns {object} Potree Viewer
 */
export function createBeforeViewer(el) {
  const viewer = new Potree.Viewer(el)
  muteSecondaryTweenUpdate(viewer)
  viewer.setEDLEnabled(true)
  viewer.setFOV(60)
  viewer.setBackground('none')
  viewer.scene.scene.background = null
  applyLeftPanRightRotate(viewer)
  applySurfaceAnchoredZoom(viewer)
  return viewer
}

/**
 * 销毁副 Viewer：停循环、卸点云、释放渲染器。
 *
 * @param {object|null} viewer - 副 Potree Viewer
 * @returns {void}
 */
export function destroyBeforeViewer(viewer) {
  if (!viewer) return
  viewer.orbitControls?.stop?.()
  stopStandardViewFlight(viewer)
  viewer.pause?.()
  viewer.renderer?.setAnimationLoop?.(null)
  disposeSecondaryClouds(viewer)
  viewer.renderer?.dispose?.()
}

/**
 * 把施工前点云挂到副屏，不拟合视角。
 *
 * @param {object} viewer - 副 Potree Viewer
 * @param {object} event - Potree.loadPointCloud 回调
 * @param {number} [pixels] - 屏幕像素大小
 * @returns {void}
 */
export function attachBeforePointCloud(viewer, event, pixels = POINT_PIXEL_DEFAULT) {
  const pc = event?.pointcloud
  if (!viewer || !pc) return
  viewer.scene.addPointCloud(pc)
  applyPointPixelSize(pc.material, pixels)
}

/**
 * 监听两侧轨道操作，把主动侧相机持续拷到另一侧。
 *
 * @param {object} mainViewer - 施工后 Viewer
 * @param {object} beforeViewer - 施工前 Viewer
 * @returns {{unbind: () => void, driveMain: () => void}} 解除联动 / 主屏接管
 */
export function bindCameraSync(mainViewer, beforeViewer) {
  const state = { driver: 'main' }
  const setMain = () => {
    state.driver = 'main'
    beforeViewer.orbitControls?.stop?.()
  }
  const setBefore = () => {
    state.driver = 'before'
    mainViewer.orbitControls?.stop?.()
  }
  const onMainUpdate = () => {
    if (state.driver !== 'main') return
    copyPotreeView(mainViewer, beforeViewer)
  }
  const onBeforeUpdate = () => {
    if (state.driver !== 'before') return
    copyPotreeView(beforeViewer, mainViewer)
  }
  bindDriverEvents(mainViewer.orbitControls, setMain)
  bindDriverEvents(beforeViewer.orbitControls, setBefore)
  mainViewer.addEventListener('update', onMainUpdate)
  beforeViewer.addEventListener('update', onBeforeUpdate)
  return {
    unbind: () => {
      unbindDriverEvents(mainViewer.orbitControls, setMain)
      unbindDriverEvents(beforeViewer.orbitControls, setBefore)
      mainViewer.removeEventListener('update', onMainUpdate)
      beforeViewer.removeEventListener('update', onBeforeUpdate)
    },
    driveMain: setMain,
  }
}

/**
 * 把开始拖动 / 滚轮记为主动侧。
 *
 * @param {object|null} controls - OrbitControls
 * @param {() => void} onDrive - 记为主动侧
 * @returns {void}
 */
function bindDriverEvents(controls, onDrive) {
  if (!controls) return
  controls.addEventListener('start', onDrive)
  controls.addEventListener('mousewheel', onDrive)
}

/**
 * 去掉主动侧监听。
 *
 * @param {object|null} controls - OrbitControls
 * @param {() => void} onDrive - 原回调
 * @returns {void}
 */
function unbindDriverEvents(controls, onDrive) {
  if (!controls) return
  controls.removeEventListener('start', onDrive)
  controls.removeEventListener('mousewheel', onDrive)
}
