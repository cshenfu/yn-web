const ynTestApi = 'https://yn.test.wh-ge.com';
const ynProdApi = 'https://yn.prod.wh-ge.com';
const ynTestRustfs = 'https://t-rustfs.wh-ge.com';
const ynProdRustfs = 'https://yn.rustfs.wh-ge.com';

const $config_api = {
    development: {
        publicServiceUrl: ynTestApi,
        rustfsUrl: ynTestRustfs,
    },
    test: {
        publicServiceUrl: ynTestApi,
        rustfsUrl: ynTestRustfs,
    },
    production: {
        publicServiceUrl: ynProdApi,
        rustfsUrl: ynProdRustfs,
    },
};

const $config_tdKey = '429657aadca28e2e467243852a0b388d';