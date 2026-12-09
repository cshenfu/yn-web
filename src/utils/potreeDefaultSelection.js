/**
 * 可视化模块进入时的默认路径 / 工序 / 指标选择。
 * 道路工程、风机基础、吊装平台、升压站共用，名称 / 工序均来自 getExistTaskData。
 */

/**
 * @typedef {object} ModuleSelectionContext
 * @property {import('vue').Ref<*>} pathRef - 当前选中的路径/路段
 * @property {import('vue').Ref<*>} processRef - 当前选中的施工工序
 * @property {import('vue').Ref<*>} indicatorRef - 当前选中的对比指标
 * @property {Array|{value?: Array}} pathOptions - 路径下拉选项
 * @property {Array|{value?: Array}} processOptions - 工序下拉选项
 * @property {Array|{value?: Array}} [indicatorOptions] - 指标下拉选项
 * @property {(process: *) => (void|Promise<void>)} applyProcess - 应用工序
 * @property {(indicator: *) => void} [applyIndicator] - 应用指标
 * @property {import('vue').Ref<string>} [processViewModeRef] - 当前/上一工序视图
 * @property {import('vue').Ref<*>} [savedProcessRef] - 记住的当前工序
 * @property {() => void} [resetCamera] - 进入模块时重置相机记忆
 * @property {() => void} [onClearPath] - 路径清空时的清理
 * @property {() => (void|Promise<void>)} [preload] - 套用默认选择前的预加载
 * @property {import('vue').Ref<boolean>} [loadingRef] - 进入模块时的 loading 开关
 * @property {string[]} [processSequence] - 工序先后顺序，用于上一工序回溯
 * @property {(options: Array<{value: *}>) => ({value: *}|null|undefined)} [findPreferredPath]
 *   进入模块时优先选中的路径（如外部跳转指定路段），找不到时回退第一项
 */

/**
 * 取出下拉选项列表（兼容数组与 Vue computed/ref）。
 *
 * @param {Array<{value: *}>|{value?: Array<{value: *}>}|null|undefined} options
 * @returns {Array<{value: *}>} 选项列表
 */
export function resolveSelectOptions(options) {
  if (Array.isArray(options)) return options
  if (Array.isArray(options?.value)) return options.value
  return []
}

/**
 * 读取当前选中下拉项的展示名称。
 *
 * @param {Array|{value?: Array}|null|undefined} options - 下拉选项
 * @param {*} value - 当前选中值
 * @returns {string} 选项 label；找不到时回退为选中值文本
 */
export function getSelectOptionLabel(options, value) {
  if (value == null || value === '') return ''
  const found = resolveSelectOptions(options).find(item => item.value === value)
  return found?.label || String(value)
}

/**
 * 取下拉第一项。
 *
 * @param {Array<{value: *}>|{value?: Array<{value: *}>}|null|undefined} options
 * @returns {{value: *}|null} 第一项，没有则 null
 */
export function getFirstSelectOption(options) {
  return resolveSelectOptions(options)[0] ?? null
}

/**
 * 进入模块时的路径默认项：优先 findPreferredPath 命中项，否则取第一项。
 *
 * @param {ModuleSelectionContext} ctx - 模块选择上下文
 * @returns {{value: *}|null} 默认路径选项，没有则 null
 */
function resolveInitialPathOption(ctx) {
  const options = resolveSelectOptions(ctx.pathOptions)
  return ctx.findPreferredPath?.(options) || options[0] || null
}

/**
 * 施工工序默认项：严格取下拉第一项。
 *
 * @param {Array<{value: *}>|{value?: Array<{value: *}>}|null|undefined} options
 * @returns {{value: *}|null} 默认工序选项，没有则 null
 */
export function getDefaultProcessOption(options) {
  return getFirstSelectOption(options)
}

/**
 * 下拉值是否已选。工序 code 可能为 0（原始地貌），不能用真假判断。
 *
 * @param {*} value - 下拉值
 * @returns {boolean} 非 null / undefined / 空串时为 true
 */
export function hasSelectValue(value) {
  return value != null && value !== ''
}

/** 页面类型 → getExistTaskData 返回中的列表字段 */
const EXIST_TASK_LIST_KEYS = {
  road: 'roadList',
  foundation: 'deviceList',
  lifting: 'hoistPlatformList',
  booster: 'substationList',
}

/**
 * 取当前模块在 getExistTaskData 中的任务列表。
 *
 * @param {object|null|undefined} existTaskData - getExistTaskData 返回的 data
 * @param {string} pageType - 页面类型 road | foundation | lifting | booster
 * @returns {Array<{targetName: string, processList: Array<{name: string, code: *}>}>} 任务列表
 */
function getExistTaskList(existTaskData, pageType) {
  const list = existTaskData?.[EXIST_TASK_LIST_KEYS[pageType]]
  return Array.isArray(list) ? list : []
}

/**
 * 名称下拉：取当前模块各任务的 targetName。
 *
 * @param {object|null|undefined} existTaskData - getExistTaskData 返回的 data
 * @param {string} pageType - 页面类型
 * @returns {Array<{label: string, value: string}>} 名称选项
 */
export function buildTaskEntityOptions(existTaskData, pageType) {
  return getExistTaskList(existTaskData, pageType)
    .filter((item) => item?.targetName)
    .map((item) => ({ label: item.targetName, value: item.targetName }))
}

/**
 * 工序下拉：取当前名称对应任务的 processList。
 *
 * @param {object|null|undefined} existTaskData - getExistTaskData 返回的 data
 * @param {string} pageType - 页面类型
 * @param {string|null|undefined} entityValue - 当前选中的名称
 * @returns {Array<{label: string, value: *}>} 工序选项
 */
export function buildTaskProcessOptions(existTaskData, pageType, entityValue) {
  const task = getExistTaskList(existTaskData, pageType)
    .find((item) => item?.targetName === entityValue)
  return (task?.processList ?? [])
    .map((step) => ({ label: step.name, value: step.code }))
    .filter((item) => hasSelectValue(item.value) && item.label)
}

/**
 * 将工序视图重置为「当前工序」。
 *
 * @param {ModuleSelectionContext} ctx - 模块选择上下文
 * @returns {void}
 */
function resetProcessViewMode(ctx) {
  if (ctx.processViewModeRef) ctx.processViewModeRef.value = 'current'
  if (ctx.savedProcessRef) ctx.savedProcessRef.value = null
}

/**
 * 清空对比指标选中值。没有可选项或路径/工序被清空时调用。
 *
 * @param {ModuleSelectionContext|null|undefined} ctx - 模块选择上下文
 * @returns {void}
 */
function clearIndicatorSelection(ctx) {
  if (ctx?.indicatorRef) ctx.indicatorRef.value = null
}

/**
 * 进入模块：指定实体（缺省第一实体）→ 第一工序，并加载该工序（含点云）。
 *
 * @param {ModuleSelectionContext} ctx - 模块选择上下文
 * @returns {Promise<boolean>} 是否成功套用默认路径和工序
 */
export async function applyDefaultPathProcess(ctx) {
  if (!ctx) return false
  resetProcessViewMode(ctx)
  ctx.resetCamera?.()

  const initialPath = resolveInitialPathOption(ctx)
  if (!initialPath) {
    ctx.pathRef.value = null
    ctx.processRef.value = null
    clearIndicatorSelection(ctx)
    ctx.onClearPath?.()
    return false
  }

  ctx.pathRef.value = initialPath.value
  await ctx.preload?.()
  const defaultProcess = getDefaultProcessOption(ctx.processOptions)
  if (!defaultProcess) {
    ctx.processRef.value = null
    clearIndicatorSelection(ctx)
    return false
  }

  ctx.processRef.value = defaultProcess.value
  await ctx.applyProcess(defaultProcess.value)
  return true
}

/**
 * 路径切换后：工序改选第一项并加载；路径清空则清工序。
 *
 * @param {ModuleSelectionContext} ctx - 模块选择上下文
 * @param {*} pathValue - 新选中的路径值，空则视为清空
 * @returns {Promise<boolean>} 是否成功套用默认工序
 */
export async function applyDefaultProcessOnPathChange(ctx, pathValue) {
  if (!ctx) return false
  resetProcessViewMode(ctx)
  ctx.resetCamera?.()

  if (!pathValue) {
    ctx.processRef.value = null
    clearIndicatorSelection(ctx)
    ctx.onClearPath?.()
    return false
  }

  await ctx.preload?.()
  const defaultProcess = getDefaultProcessOption(ctx.processOptions)
  if (!defaultProcess) {
    ctx.processRef.value = null
    clearIndicatorSelection(ctx)
    return false
  }

  ctx.processRef.value = defaultProcess.value
  await ctx.applyProcess(defaultProcess.value)
  return true
}

/**
 * 工序数据就绪后：对比指标默认第一项并加载图层。
 *
 * @param {ModuleSelectionContext} ctx - 模块选择上下文
 * @returns {boolean} 是否成功套用默认指标
 */
export function applyDefaultIndicator(ctx) {
  if (!ctx?.indicatorRef) return false
  const first = getFirstSelectOption(ctx.indicatorOptions)
  if (!first || typeof ctx.applyIndicator !== 'function') {
    ctx.indicatorRef.value = null
    return false
  }
  ctx.indicatorRef.value = first.value
  ctx.applyIndicator(first.value)
  return true
}

/**
 * 进入模块一键套用第一实体 / 第一工序 / 第一指标。
 * 指标在 applyProcess 完成后由调用方或 applyProcess 内再套用。
 *
 * @param {ModuleSelectionContext} ctx - 模块选择上下文
 * @returns {Promise<boolean>} 是否成功套用默认路径和工序
 */
export async function applyDefaultModuleSelection(ctx) {
  return applyDefaultPathProcess(ctx)
}

/**
 * 当前真实工序：上一工序视图下取记住的当前工序。
 *
 * @param {ModuleSelectionContext|null|undefined} ctx - 模块选择上下文
 * @returns {*|null} 当前真实工序值
 */
export function getActiveProcessValue(ctx) {
  if (!ctx?.processRef) return null
  if (ctx.processViewModeRef?.value === 'previous') {
    return ctx.savedProcessRef?.value ?? null
  }
  return ctx.processRef.value ?? null
}

/**
 * 解析工序先后顺序：优先用显式 sequence，否则用当前下拉选项顺序。
 *
 * @param {ModuleSelectionContext|null|undefined} ctx - 模块选择上下文
 * @returns {string[]} 工序 code 列表
 */
function resolveProcessSequence(ctx) {
  const sequence = ctx?.processSequence
  if (Array.isArray(sequence)) return sequence
  if (Array.isArray(sequence?.value)) return sequence.value
  return resolveSelectOptions(ctx?.processOptions).map((item) => item.value)
}

/**
 * 上一道工序；第一道或没有上一道时为 null。
 * 顺序取当前下拉选项，不写死 original_terrain / earthwork 等 code。
 *
 * @param {ModuleSelectionContext|null|undefined} ctx - 模块选择上下文
 * @returns {string|null} 上一工序 code
 */
export function getPreviousProcessValue(ctx) {
  const sequence = resolveProcessSequence(ctx)
  const index = sequence.indexOf(getActiveProcessValue(ctx))
  return index > 0 ? sequence[index - 1] : null
}

/**
 * 是否显示「数据 / 当前工序 / 上一工序」切换条。
 *
 * @param {ModuleSelectionContext|null|undefined} ctx - 模块选择上下文
 * @returns {boolean} 已选工序或处于上一工序视图时为 true
 */
export function isProcessViewTabsVisible(ctx) {
  return hasSelectValue(ctx?.processRef?.value) || hasSelectValue(ctx?.savedProcessRef?.value)
}

/**
 * 是否允许切换当前/上一工序视图。
 *
 * @param {ModuleSelectionContext|null|undefined} ctx - 模块选择上下文
 * @param {string} mode - 目标视图 current | previous
 * @returns {boolean} 可以切换时为 true
 */
function canSwitchProcessView(ctx, mode) {
  if (!ctx?.processRef || !ctx.processViewModeRef || !ctx.savedProcessRef) return false
  if (!hasSelectValue(ctx.processRef.value) && ctx.processViewModeRef.value !== 'previous') {
    return false
  }
  if (mode === ctx.processViewModeRef.value) return false
  return mode === 'current' || mode === 'previous'
}

/**
 * 切到上一工序：记住当前工序并加载上一道。
 *
 * @param {ModuleSelectionContext} ctx - 模块选择上下文
 * @returns {Promise<boolean>} 是否切换成功
 */
async function switchToPreviousProcess(ctx) {
  const prev = getPreviousProcessValue(ctx)
  if (!hasSelectValue(prev)) return false
  ctx.savedProcessRef.value = ctx.processRef.value
  ctx.processViewModeRef.value = 'previous'
  ctx.processRef.value = prev
  await ctx.applyProcess(prev)
  return true
}

/**
 * 切回当前工序：恢复记住的工序并加载。
 *
 * @param {ModuleSelectionContext} ctx - 模块选择上下文
 * @returns {Promise<boolean>} 是否切换成功
 */
async function switchToCurrentProcess(ctx) {
  if (!hasSelectValue(ctx.savedProcessRef.value)) return false
  ctx.processViewModeRef.value = 'current'
  ctx.processRef.value = ctx.savedProcessRef.value
  ctx.savedProcessRef.value = null
  await ctx.applyProcess(ctx.processRef.value)
  return true
}

/**
 * 数据条「当前工序 / 上一工序」切换，各模块共用。
 *
 * @param {ModuleSelectionContext|null|undefined} ctx - 模块选择上下文
 * @param {string} mode - 目标视图 current | previous
 * @returns {Promise<boolean>} 是否切换成功
 */
export async function applyProcessViewTab(ctx, mode) {
  if (!canSwitchProcessView(ctx, mode)) return false
  if (mode === 'previous') return switchToPreviousProcess(ctx)
  return switchToCurrentProcess(ctx)
}
