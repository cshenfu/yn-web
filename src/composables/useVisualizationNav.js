import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { isNarrowViewport } from '@/composables/useMobileViewport'
import {
  isPotreeMenuKey,
  requestLandscapeFullscreen,
} from '@/composables/usePointCloudStage'

/** 可视化分析顶栏菜单 */
export const VISUALIZATION_MENUS = [
  { name: '数据总览', key: 'overview' },
  { name: '道路工程', key: 'road' },
  { name: '风机基础', key: 'fanBase' },
  { name: '吊装平台', key: 'lifting' },
  { name: '升压站', key: 'booster' },
]

const PAGE_TYPE_TO_MENU_KEY = {
  foundation: 'fanBase',
  lifting: 'lifting',
  booster: 'booster',
}

const MENU_KEY_TO_PAGE_TYPE = {
  fanBase: 'foundation',
  lifting: 'lifting',
  booster: 'booster',
}

/**
 * 可视化分析顶栏：高亮当前菜单，并在数据总览与点云页之间跳转。
 *
 * @returns {object} 菜单、当前 key，以及菜单点击、回首页方法
 */
export function useVisualizationNav() {
  const router = useRouter()
  const route = useRoute()

  const activeKey = computed(() => resolveVisualizationMenuKey(route))

  /**
   * 点击可视化顶栏菜单。
   *
   * @param {{key?: string, name?: string}} item - 菜单项
   * @returns {void}
   */
  function handleMenuClick(item) {
    const query = readSharedProjectQuery(route)
    if (item.key === 'overview') {
      router.push({ path: '/cesium', query })
      return
    }
    if (isNarrowViewport() && isPotreeMenuKey(item.key)) {
      requestLandscapeFullscreen()
    }
    if (item.key === 'road') {
      router.push({ path: '/potree', query })
      return
    }
    const pageType = MENU_KEY_TO_PAGE_TYPE[item.key]
    if (pageType) {
      router.push({ path: '/potree', query: { ...query, pageType } })
      return
    }
    ElMessage({ message: '暂无数据', type: 'warning', duration: 2000 })
  }

  /**
   * 点击品牌区回到项目总览。
   *
   * @returns {void}
   */
  function handleGoHome() {
    router.push('/projectOverview')
  }

  return {
    menus: VISUALIZATION_MENUS,
    activeKey,
    handleMenuClick,
    handleGoHome,
  }
}

/**
 * 按当前路由解析可视化顶栏高亮 key。
 *
 * @param {object} route - 当前路由
 * @returns {string} 菜单 key，无法对应时为空串
 */
function resolveVisualizationMenuKey(route) {
  if (route.name === 'cesium') return 'overview'
  if (route.name !== 'potree') return ''
  const pageType = String(route.query.pageType ?? '')
  return PAGE_TYPE_TO_MENU_KEY[pageType] ?? 'road'
}

/**
 * 取出页面间需要保留的项目 query。
 *
 * @param {object} route - 当前路由
 * @returns {object} 含 projectId、projectName、from 的查询参数
 */
function readSharedProjectQuery(route) {
  const { projectId, projectName, from } = route.query
  const query = {}
  if (projectId) query.projectId = projectId
  if (projectName) query.projectName = projectName
  if (from) query.from = from
  return query
}
