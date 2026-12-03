/**
 * 图层控制面板状态：数据源开关 / 透明度、分组显隐、状态筛选、搜索、选中与信息卡，
 * 并把这些状态同步到 LayerScene。
 */
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  triggerRef,
  watch,
} from 'vue'
import { DATA_TYPE_GROUP, GROUP_DEFS, SOURCE_DEFS, STATUS_KEYS } from './layerConfig'
import { loadLayerModel, loadRoadBuildLines } from './layerData'
import { getItemAnchor, LayerScene } from './layerCesium'

const VIEWER_WAIT_TIMEOUT = 15_000

const VIEWER_WAIT_INTERVAL = 200

/**
 * 等待 Viewer 就绪（共享地图异步初始化）。
 *
 * @param {() => object|null} getViewer - 获取 Viewer
 * @param {() => boolean} isCancelled - 返回 true 时放弃等待
 * @returns {Promise<object|null>} Viewer，超时或取消时为 null
 */
async function waitForViewer(getViewer, isCancelled) {
  const deadline = Date.now() + VIEWER_WAIT_TIMEOUT
  while (Date.now() < deadline && !isCancelled()) {
    const viewer = getViewer?.()
    if (viewer && !viewer.isDestroyed()) return viewer
    await new Promise((resolve) => setTimeout(resolve, VIEWER_WAIT_INTERVAL))
  }
  return null
}

/**
 * 分组初始状态：全部可见，道路默认展开。
 *
 * @returns {object} 分组 key → { visible, open }
 */
function createGroupState() {
  return Object.fromEntries(GROUP_DEFS.map((def) => [
    def.key,
    { visible: true, open: def.key === 'road' },
  ]))
}

/**
 * 数据源初始状态。
 *
 * @returns {object} 数据源 key → { on, opacity }
 */
function createSourceState() {
  return Object.fromEntries(SOURCE_DEFS.map((def) => [
    def.key,
    { on: true, opacity: def.defaultOpacity },
  ]))
}

/**
 * 汇总要素的全部几何顶点，供相机飞行。
 *
 * @param {object} item - LayerItem
 * @returns {Array<{lng: number, lat: number}>} 顶点
 */
function collectItemPositions(item) {
  const geometries = item.build.length ? item.build : item.design
  return geometries.flatMap((geometry) => geometry.positions)
}

/**
 * 图层控制面板状态与地图联动。
 *
 * @param {object} options - 配置
 * @param {import('vue').Ref<string>} options.projectId - 项目 ID
 * @param {import('vue').Ref<boolean>} options.active - 面板是否激活（不激活时图层隐藏）
 * @param {object} options.map - 地图适配器
 * @param {() => object|null} options.map.getViewer - 获取 Cesium.Viewer
 * @param {(project: object) => void} [options.map.focusProject] - 飞到项目
 * @param {(line: {positions: Array}) => void} [options.map.focusLine] - 飞到折线 / 面范围
 * @param {(point: {lng: number, lat: number}) => void} [options.map.focusPoint] - 飞到点
 * @returns {object} 面板状态与操作
 */
export function useLayerControl({ projectId, active, map }) {
  const loading = ref(false)
  const buildLoading = ref(false)
  const items = shallowRef([])
  const project = shallowRef(null)
  const groupState = reactive(createGroupState())
  const sources = reactive(createSourceState())
  const statusOff = ref(new Set())
  const keyword = ref('')
  const selectedId = ref(null)
  const card = reactive({ visible: false, x: 0, y: 0 })

  let scene = null
  let loadSeq = 0
  let disposed = false
  let flownProjectId = null
  /** 最近一次时间轴快照，兼容时间轴先于图层模型返回的情况。 */
  let snapshotDimensions = null

  const itemIndex = computed(() => new Map(items.value.map((item) => [item.id, item])))
  const selectedItem = computed(() => itemIndex.value.get(selectedId.value) ?? null)

  /**
   * 要素在地图上是否显示：分组可见且施工状态未被筛掉。
   *
   * @param {string} itemId - 要素 ID
   * @returns {boolean} 是否显示
   */
  function isItemVisible(itemId) {
    const item = itemIndex.value.get(itemId)
    if (!item || !groupState[item.groupKey]?.visible) return false
    return !item.status || !statusOff.value.has(item.status)
  }

  /**
   * 要素是否在列表中显示：状态未被筛掉且名称匹配搜索词。
   *
   * @param {object} item - LayerItem
   * @returns {boolean} 是否显示
   */
  function isItemListed(item) {
    if (item.status && statusOff.value.has(item.status)) return false
    const word = keyword.value.trim().toLowerCase()
    return !word || item.name.toLowerCase().includes(word)
  }

  const groups = computed(() => GROUP_DEFS.map((def) => {
    const all = items.value.filter((item) => item.groupKey === def.key)
    return {
      ...def,
      ...groupState[def.key],
      total: all.length,
      items: all.filter(isItemListed),
    }
  }).filter((group) => group.total > 0))

  const statusCounts = computed(() => Object.fromEntries(STATUS_KEYS.map((key) => [
    key,
    items.value.filter((item) => item.status === key).length,
  ])))

  const visibleGroupCount = computed(() => groups.value.filter((g) => g.visible).length)

  /**
   * 把数据源开关与面板激活状态同步到地图。
   *
   * @returns {void}
   */
  function syncSourceFlags() {
    if (!scene) return
    const isActive = Boolean(active.value)
    scene.setSourceFlags({ design: sources.design.on, build: sources.build.on }, isActive)
    if (!isActive) card.visible = false
  }

  /**
   * 把分组显隐与状态筛选同步到地图；选中要素被隐藏时取消选中。
   *
   * @returns {void}
   */
  function syncVisibility() {
    scene?.applyVisibility(isItemVisible)
    if (selectedId.value && !isItemVisible(selectedId.value)) select(null)
  }

  /**
   * 让信息卡跟随选中要素的锚点。
   *
   * @returns {void}
   */
  function updateCardPosition() {
    const anchor = selectedItem.value && active.value ? getItemAnchor(selectedItem.value) : null
    const point = anchor ? scene?.toViewportPoint(anchor) : null
    if (!point) {
      card.visible = false
      return
    }
    const x = Math.round(point.x)
    const y = Math.round(point.y)
    if (card.visible && card.x === x && card.y === y) return
    Object.assign(card, { visible: true, x, y })
  }

  /**
   * 相机飞到要素。
   *
   * @param {object|null} item - LayerItem
   * @returns {void}
   */
  function locate(item) {
    if (!item) return
    if (item.groupKey === 'area' && project.value && map.focusProject) {
      map.focusProject(project.value)
      return
    }
    const positions = collectItemPositions(item)
    if (item.groupKey === 'turbine' && positions[0]) map.focusPoint?.(positions[0])
    else if (positions.length) map.focusLine?.({ positions })
  }

  /**
   * 选中要素并高亮；传 null 取消选中。
   *
   * @param {string|null} itemId - 要素 ID
   * @param {{fly?: boolean}} [options] - fly 为 true 时相机飞到要素
   * @returns {void}
   */
  function select(itemId, options = {}) {
    selectedId.value = itemId
    const item = selectedItem.value
    scene?.highlight(item)
    if (!item) card.visible = false
    if (item && options.fly) locate(item)
    if (item && !groupState[item.groupKey].open) groupState[item.groupKey].open = true
  }

  /**
   * 首次加载某项目时飞到项目范围。
   *
   * @param {string} id - 项目 ID
   * @returns {void}
   */
  function flyToProjectOnce(id) {
    if (flownProjectId === id || !active.value) return
    flownProjectId = id
    if (project.value && map.focusProject) {
      map.focusProject(project.value)
      return
    }
    const positions = items.value.flatMap(collectItemPositions)
    if (positions.length) map.focusLine?.({ positions })
  }

  /**
   * 异步加载道路施工中心线，逐条绘制。
   *
   * @param {string} id - 项目 ID
   * @param {Map<string, number[]>} roadProcesses - 路段名 → 工序 code
   * @param {number} seq - 加载序号，过期则停止
   * @returns {Promise<void>}
   */
  async function loadRoadBuilds(id, roadProcesses, seq) {
    const roads = items.value.filter((item) => item.groupKey === 'road')
    if (!roads.length) return
    buildLoading.value = true
    const onLoaded = (item) => {
      scene?.renderItemBuild(item)
      triggerRef(items)
      if (item.id === selectedId.value) scene?.highlight(item)
    }
    await loadRoadBuildLines(id, roads, roadProcesses, onLoaded, () => seq !== loadSeq)
    if (seq === loadSeq) buildLoading.value = false
  }

  /**
   * 加载项目要素并绘制到地图。
   *
   * @param {string} id - 项目 ID
   * @returns {Promise<void>}
   */
  async function load(id) {
    const seq = ++loadSeq
    select(null)
    items.value = []
    scene?.render([])
    if (!id) return
    loading.value = true
    try {
      const model = await loadLayerModel(id)
      if (seq !== loadSeq || disposed) return
      project.value = model.project
      items.value = model.items
      scene?.render(model.items)
      syncVisibility()
      if (snapshotDimensions) applySnapshot(snapshotDimensions)
      flyToProjectOnce(id)
      loadRoadBuilds(id, model.roadProcesses, seq)
    } finally {
      if (seq === loadSeq) loading.value = false
    }
  }

  /**
   * 根据时间轴快照更新施工数据状态：未施工灰色、施工中黄色、已完工绿色。
   * 只影响施工数据，不改变设计数据；不使用汇总数量或 hasData 判断状态。
   *
   * @param {Array<object>} dimensions - preview 接口 dimensions
   * @returns {void}
   */
  function applySnapshot(dimensions) {
    snapshotDimensions = Array.isArray(dimensions) ? dimensions : []
    const statusByGroup = new Map()
    snapshotDimensions.forEach((dimension) => {
      const groupKey = DATA_TYPE_GROUP[Number(dimension?.dimensionType)]
      if (!groupKey) return
      const completedNames = new Set(
        (Array.isArray(dimension.completedNames) ? dimension.completedNames : [])
          .map((name) => String(name ?? '').trim())
          .filter(Boolean),
      )
      const inProgressNames = new Set(
        (Array.isArray(dimension.inProgressItems) ? dimension.inProgressItems : [])
          .map((item) => String(item?.name ?? '').trim())
          .filter(Boolean),
      )
      statusByGroup.set(groupKey, { completedNames, inProgressNames })
    })

    // 场区范围是固定设计边界，不参与施工快照状态更新，也不重新绘制。
    const changedItems = []
    items.value.forEach((item) => {
      if (item.groupKey === 'area') return

      const groupStatus = statusByGroup.get(item.groupKey)
      // 当前日期快照中没有该类型的数据时，也必须按“未施工”处理，
      // 不能回退到 construction-data 的实时状态，否则历史日期会显示成当前颜色。
      const nextStatus = !groupStatus
        ? 'pending'
        : groupStatus.completedNames.has(item.name)
          ? 'done'
          : groupStatus.inProgressNames.has(item.name)
            ? 'doing'
            : 'pending'

      if (item.snapshotStatus === nextStatus) return
      item.snapshotStatus = nextStatus
      changedItems.push(item)
    })
    triggerRef(items)

    // 只重绘发生状态变化的施工几何，保留设计数据和场区范围现有实体。
    if (!scene) return
    changedItems.forEach((item) => scene.renderItemBuild(item))
  }

  /**
   * 创建地图图层并开始加载。
   *
   * @returns {Promise<void>}
   */
  async function start() {
    const viewer = await waitForViewer(map.getViewer, () => disposed)
    if (!viewer || disposed) return
    scene = new LayerScene(viewer)
    await scene.init()
    if (disposed) {
      scene.destroy()
      return
    }
    scene.onClick((itemId) => select(itemId))
    scene.onPostRender(updateCardPosition)
    syncSourceFlags()
    SOURCE_DEFS.forEach((def) => scene.setSourceOpacity(def.key, sources[def.key].opacity))
    await load(projectId.value)
  }

  /**
   * 切换分组显隐。
   *
   * @param {string} key - 分组 key
   * @returns {void}
   */
  function toggleGroupVisible(key) {
    groupState[key].visible = !groupState[key].visible
  }

  /**
   * 切换分组展开。
   *
   * @param {string} key - 分组 key
   * @returns {void}
   */
  function toggleGroupOpen(key) {
    groupState[key].open = !groupState[key].open
  }

  /**
   * 折叠全部分组。
   *
   * @returns {void}
   */
  function collapseAllGroups() {
    Object.values(groupState).forEach((state) => { state.open = false })
  }

  /**
   * 切换某施工状态的筛选。
   *
   * @param {string} status - 施工状态 key
   * @returns {void}
   */
  function toggleStatus(status) {
    const next = new Set(statusOff.value)
    if (next.has(status)) next.delete(status)
    else next.add(status)
    statusOff.value = next
  }

  /**
   * 重置状态筛选与搜索。
   *
   * @returns {void}
   */
  function resetFilters() {
    statusOff.value = new Set()
    keyword.value = ''
  }

  watch(() => [sources.design.on, sources.build.on, active.value], syncSourceFlags)
  watch(() => sources.design.opacity, (value) => scene?.setSourceOpacity('design', value))
  watch(() => sources.build.opacity, (value) => scene?.setSourceOpacity('build', value))
  watch(() => [statusOff.value, GROUP_DEFS.map((d) => groupState[d.key].visible)], syncVisibility)
  watch(projectId, (id) => { if (scene) load(id) })
  watch(active, (isActive) => { if (isActive && project.value) flyToProjectOnce(projectId.value) })

  onMounted(start)
  onBeforeUnmount(() => {
    disposed = true
    loadSeq += 1
    scene?.destroy()
    scene = null
  })

  return {
    loading,
    buildLoading,
    groups,
    sources,
    statusOff,
    statusCounts,
    keyword,
    selectedId,
    selectedItem,
    project,
    visibleGroupCount,
    card,
    select,
    locate,
    toggleGroupVisible,
    toggleGroupOpen,
    collapseAllGroups,
    toggleStatus,
    resetFilters,
    applySnapshot,
  }
}
