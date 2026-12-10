/**
 * 后端接口根地址。
 * 部署目录 .env 的 API_BASE_URL 在容器启动时写入 window.__APP_CONFIG__，优先使用。
 * 未设置时用 Vite 构建结果：development / test / production 对应各自 .env 文件。
 */

/**
 * 解析后端接口根地址。
 *
 * @returns {string} 后端接口根地址，未配置时为空字符串
 */
function readPublicServiceUrl() {
    const runtimeConfig = window.__APP_CONFIG__
    const runtimeUrl = runtimeConfig && runtimeConfig.publicServiceUrl
    if (runtimeUrl) {
        return runtimeUrl
    }
    return import.meta.env.VITE_API_BASE_URL || ''
}

const publicServiceUrl = readPublicServiceUrl()

if (!publicServiceUrl) {
    throw new Error(
        '未配置后端接口地址。请在部署目录 .env 设置 API_BASE_URL，或在构建用的 .env 中设置 VITE_API_BASE_URL',
    )
}

/**
 * 返回当前生效的后端地址。
 *
 * @returns {{publicServiceUrl: string}} 后端接口根地址
 */
export function getEnvUrl() {
    return {
        publicServiceUrl,
    }
}
