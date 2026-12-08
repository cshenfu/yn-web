import { publicService } from '@/api/base';

// ===================== 项目管理接口 ProjectDetInfoController ===================== //

/**
 * 1.1 创建项目
 */
export async function createProject(data) {
  return await publicService.post('/admin-api/det/info/project/create', data);
}

/**
 * 1.2 更新项目
 */
export async function updateProject(data) {
  return await publicService.put('/admin-api/det/info/project/update', data);
}

/**
 * 1.3 删除项目
 */
export async function deleteProject(id) {
  return await publicService.del(`/admin-api/det/info/project/delete?id=${id}`);
}

/**
 * 1.4 获取项目详情
 */
export async function getProjectDetail(id) {
  return await publicService.get(`/admin-api/det/info/project/get?id=${id}`);
}

/**
 * 1.5 分页查询项目列表
 */
export async function getProjectPage(params) {
  return await publicService.get('/admin-api/det/info/project/page',params);
}

/**
 * 1.6 获取项目查询选项（状态、负责人）
 */
export async function getProjectQueryOptions(params) {
  return await publicService.get('/admin-api/det/info/project/query-options', params);
}

export async function getMockData(data) {
  return await publicService.get(`/mock/huadian_demo/listTasksByProjectId?projectId=${data}`);
}



// ***************************创建道路*****************************************
export async function createRoadProject(data) {
  return await publicService.post('/admin-api/det/design-road/create', data);
}

// 更新道路
export async function updateRoadProject(data) {
  return await publicService.put('/admin-api/det/design-road/update', data);
}

// 检测土石方量表格内容
export async function checkStoneXls(data) {
  return await publicService.post('/admin-api/det/upload/file/design-road/upload-earthwork-xls', data,{__isModifyHeader:true});
}


// 通过ID获取道路信息
export async function getRoadDetail(id) {
  return await publicService.get(`/admin-api/det/design-road/get-by-project?projectId=${id}`);
}

/**
 * 查询项目下道路、风机基础、吊装平台、升压站已有施工任务的名称与工序。
 *
 * @param {number|string} projectId - 项目 ID
 * @returns {Promise<object>} data 为 { roadList, deviceList, hoistPlatformList, substationList }，
 *   每项结构 { targetName, processList: [{ name, code }] }
 */
export async function getExistTaskData(projectId) {
  return await publicService.post(
    `/admin-api/det/show/getExistTaskData?projectId=${projectId}`,
  );
}


// ***************************创建风机基础*****************************************
export async function createTurbineProject(data) {
  return await publicService.post('/admin-api/det/info/design-turbine-foundation/create', data);
}

// 更新风机基础
export async function updateTurbineProject(data) {
  return await publicService.put('/admin-api/det/info/design-turbine-foundation/update', data);
}

// 删除类型
export async function deletTurbine(id) {
  return await publicService.post('/admin-api/det/info/design-turbine-foundation/type/delete', id);
}


// 通过ID获取风机基础信息
export async function getTurbineDetail(id) {
  return await publicService.get(`/admin-api/det/info/design-turbine-foundation/get-by-project?projectId=${id}`);
}

// ***************************创建吊装平台*****************************************
export async function createHoistPlatform(data) {
  return await publicService.post('/admin-api/det/info/design-hoist-platform/create', data);
}

// 更新风机基础
export async function updateHoistPlatform(data) {
  return await publicService.put('/admin-api/det/info/design-hoist-platform/update', data);
}

// // 删除类型
// export async function deletTurbine(id) {
//   return await publicService.post('/admin-api/det/info/design-hoist-platform/delete', id);
// }


// 通过ID获取风机基础信息
export async function getHoistPlatformDetail(id) {
  return await publicService.get(`/admin-api/det/info/design-hoist-platform/list-by-project?projectId=${id}`);
}

// ***************************创建升压站*****************************************
export async function createsubstation(data) {
  return await publicService.post('/admin-api/det/info/design-substation/create', data);
}

// 更新风机基础
export async function updatesubstation(data) {
  return await publicService.put('/admin-api/det/info/design-substation/update', data);
}

// 删除类型
export async function deletsubstation(id) {
  return await publicService.del('/admin-api/det/info/design-substation/type/delete', id);
}


// 通过ID获取风机基础信息
export async function getsubstationDetail(id) {
  return await publicService.get(`/admin-api/det/info/design-substation/get-by-project?projectId=${id}`);
}

// 上传大文件

// 删除文件
export async function deletBigFile(id) {
  return await publicService.del(`/admin-api/det/big/file/deleteById?id=${id}`);
}

// 获取文件列表
export async function getFileList(data) {
  return await publicService.get(`/admin-api/det/big/file/getFileListByProjectIdAndType`,data);
}


// 文件管理分页查询
export async function getBigFilePage(params) {
  return await publicService.get('/admin-api/det/big/file/page', params);
}

// 保存文件处理
export async function saveBigFile(data) {
  return await publicService.post('/admin-api/det/big/file/saveDetNewFileProcess', data);
}

// 获取key和路径
export async function getKeyUrl(data) {
  return await publicService.get(`/admin-api/det/fs/getDetNewFileByProjectId`,data);
}


// 纵断高程海拔解析

export async function elevationFile(file) {
  const fd = new FormData()
fd.append('file', file)

return await publicService.post(
    `/admin-api/det/design-road/import-profile-elevation`,
    fd
)
}



// 获取工序枚举

export async function queryProcessCodeByDesignType(data) {
  const fd = new FormData()
  fd.append('designType', data)
  return await publicService.post(`/admin-api/det/info/project/queryProcessCodeByDesignType`,fd);
}



// 获取工序枚举

export async function parseFileTitle(data) {
  const fd = new FormData()
  fd.append('fileName', data.fileName)
  fd.append('fileType', data.fileType)
  return await publicService.post(`/admin-api/det/big/file/parseFileTitle`,fd);
}



// 计算追踪
export async function getTaskData(data) {
  return await publicService.post(`/admin-api/det/task/page`,data);
}

// 按当前任务类型发起项目数据重新计算；type 不传时由后端执行全部重算
export async function recalculateProject(params) {
  return await publicService.post('/admin-api/det/task/recalculate', null, { params });
}

// 取消计算任务
export async function cancelTask(data) {
  return await publicService.post('/admin-api/det/task/cancel', data);
}

// 重新发起单个计算任务
export async function restartTask(params) {
  return await publicService.get('/admin-api/det/task/task/restart', params);
}
