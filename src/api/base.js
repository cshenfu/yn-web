import { getEnvUrl } from './config';
import { ServiceModule } from './ServiceModel';
import { assign } from 'lodash';

export let requestConfig = {
    token: '',
    role: '',
    taskId: '',
};

export function setToken(token) {
    requestConfig.token = token;
}

export function setReqConfig(config) {
    requestConfig = assign(requestConfig, config);
}

const envUrl = getEnvUrl();

/**
 * 业务接口地址由当前 Vite mode 对应的 .env 文件提供。
 */
export const publicService = new ServiceModule(envUrl.publicServiceUrl);

export const get = publicService.get.bind(publicService);

export const post = publicService.post.bind(publicService);

export const put = publicService.put.bind(publicService);

export const del = publicService.del.bind(publicService);
