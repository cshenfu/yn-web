import { publicService } from '@/api/base';

export async function getMockData(projectId) {
    return await publicService.get(`/admin-api/det/road/show/getShowConstructionData/${projectId}`,);
}


export async function getRoadData(data, config) {
    return await publicService.post(
        `/admin-api/det/show/road/getRoadShowDataByProjectId`,
        data,
        config,
    );
}

export async function getDeviceData(data) {
    return await publicService.post(`/admin-api/det/show/device/getDeviceShowDataByProjectId`,data);
}

// 调试Open获取施工进度按日快照(时间轴播放预览)
export async function getTimeLineData(data = {}) {
  const params = new URLSearchParams()
  params.set('projectId', data.id)
  if (data.time) params.set('date', data.time)
  return await publicService.get(
    `/admin-api/det/overview/construction-progress/preview?${params.toString()}`
  )
}

/**
 * 按项目与吊装平台获取可视化工序成果（点云、土石方等）。
 *
 * @param {object} data - 查询参数
 * @param {number|string} data.projectId - 项目 ID
 * @param {string} data.platformName - 吊装平台编号
 * @param {number|string} data.processCode - 工序编码
 * @param {boolean} [data.previousProcessFlag] - 是否同时返回上一工序
 * @returns {Promise<object>} 接口响应，data 含 processCurrentData
 */
export async function getHoistData(data) {
    return await publicService.post(
        `/admin-api/det/show/hoist/getHoistShowDataByProjectId`,
        data,
    );
}

/**
 * 按项目与建筑物编号获取升压站可视化工序成果。
 *
 * @param {object} data - 查询参数
 * @param {number|string} data.projectId - 项目 ID
 * @param {string} data.buildCode - 建筑物编号，如 S01 综合楼、S04 站内道路
 * @param {number|string} data.processCode - 工序编码
 * @param {boolean} [data.previousProcessFlag] - 是否同时返回上一工序
 * @returns {Promise<object>} 接口响应
 */
export async function getSubstationData(data) {
    return await publicService.post(
        `/admin-api/det/show/substation/getSubstationShowDataByProjectId`,
        data,
    );
}

/**
 * 获取升压站站内道路已有施工任务工序。
 * projectId 按接口约定通过 query 传递，使用 POST 请求。
 *
 * @param {number|string} projectId - 项目 ID
 * @returns {Promise<object>} data.substationList 中包含站内道路的工序列表
 */
export async function getExistSubstationRoadTaskData(projectId) {
    return await publicService.post(
        `/admin-api/det/show/substation/getExistSubstationRoadTaskData?projectId=${projectId}`,
    );
}



// 获取数据总览
export async function getAllViewDataById(projectId) {
    return await publicService.get(`/admin-api/det/overview/summary?projectId=${projectId}`);
}

/**
 * 获取项目施工明细。一次返回道路、风机基础、吊装平台、升压站建筑物。
 *
 * @param {string|number} projectId - 项目 ID
 * @returns {Promise<object>} 接口响应，data 为施工明细数组
 */
export async function getConstructionData(projectId) {
    return await publicService.get(
        `/admin-api/det/overview/construction-data?projectId=${projectId}`,
    );
}


/**
 * 按项目和当前道路编号获取道路设计数据。
 *
 * @param {{projectId: number|string, roadSection: string}} params
 * @returns {Promise<object>} 道路设计数据响应
 */
export async function getRoadDesignData(params, config) {
  return await publicService.get(
    '/admin-api/det/design-road/getRoadDesignData',
    {
      projectId: params.projectId,
      roadSection: params.roadSection,
    },
    config,
  )
}
