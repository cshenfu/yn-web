/**
 * Vite 环境配置。
 *
 * VITE_API_BASE_URL 会在构建时按 --mode 注入：
 * development -> .env.development
 * test        -> .env.test
 * production  -> .env.production
 */
const publicServiceUrl = import.meta.env.VITE_API_BASE_URL

if (!publicServiceUrl) {
    throw new Error(
        `当前构建环境（${import.meta.env.MODE}）未配置 VITE_API_BASE_URL，请检查对应 .env 文件`,
    )
}

export function getEnvUrl() {
    return {
        publicServiceUrl,
    }
}
