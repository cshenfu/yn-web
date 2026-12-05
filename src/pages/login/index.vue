<template>
  <!-- 整体外层容器：居中、全屏、白色背景 -->
  <div class="login-page">
    <!-- 登录卡片容器：水平 flex 布局 -->
    <div class="login-card">
      <!-- 左侧图片区域 -->
      <div class="login-left">
        <img class="login-bg" src="@/assets/img/login-bg.png" alt="登录背景" />
        <img
          class="brand-logo"
          src="@/assets/img/head/nav-828/logo.png"
          alt="华电云南发电有限公司"
        >
      </div>

      <!-- 右侧登录表单 -->
      <div class="login-right">
        <div class="login-form-wrapper">
          <img
            class="login-mobile-logo"
            src="@/assets/img/head/nav-828/logo.png"
            alt="华电云南发电有限公司"
          >
          <div class="login-title">
            <p class="greet">欢迎登录</p>
            <h2 class="platform">风电场施工数字孪生平台1</h2>
          </div>

          <el-form
            ref="loginFormRef"
            :model="loginForm"
            :rules="loginRules"
            class="login-form"
            label-position="top"
            hide-required-asterisk
          >
            <el-form-item label="账号" prop="username">
              <el-input
                v-model.trim="loginForm.username"
                placeholder="请输入账号"
              />
            </el-form-item>

            <el-form-item label="密码" prop="password">
              <el-input
                v-model.trim="loginForm.password"
                type="password"
                placeholder="输入登录密码"
                show-password
              />
            </el-form-item>

            <el-form-item class="login-submit-item">
              <el-button
                class="login-btn"
                :loading="loading"
                @click="handleLogin"
              >
                登录
              </el-button>
            </el-form-item>
          </el-form>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useRoute, useRouter } from 'vue-router'
import { login } from '@/api/modules/login'

// 路由
const router = useRouter()
const route = useRoute()

// 表单 ref
const loginFormRef = ref(null)

// 加载状态
const loading = ref(false)

// 表单数据
const loginForm = reactive({
username: '',
password: ''
})

// 表单校验规则
const loginRules = {
username: [
  { required: true, message: '请输入账号', trigger: 'blur' }
],
password: [{ required: true, message: '请输入密码', trigger: 'blur' }]
}

/**
 * 空闲时预加载登录后首屏代码（布局含 Cesium、项目总览），避免点击登录后才开始下载。
 *
 * @returns {void}
 */
const prefetchHomeChunks = () => {
  const load = () => {
    import('@/layout/index.vue').catch(() => {})
    import('@/pages/project/projectOverview/index.vue').catch(() => {})
  }
  if (window.requestIdleCallback) window.requestIdleCallback(load, { timeout: 2000 })
  else setTimeout(load, 500)
}

onMounted(prefetchHomeChunks)

// 错误码提示
const errMsg = {
1002000001: '您的账户被禁用',
1002000002: '您的服务已停用'
}

// 登录方法
const handleLogin = async () => {
if (!loginFormRef.value) return

try {
  await loginFormRef.value.validate()
} catch {
  return
}

loading.value = true

const data = {
  username: loginForm.username,
  password: loginForm.password,
  enterpriseUid: 'HdYunNan'
}

try {
  const res = await login(data)

  if (res && res.code === 200 && res.data) {
    // 存储登录信息
    sessionStorage.setItem('accessToken', res.data.accessToken || '')
    sessionStorage.setItem('refreshToken', res.data.refreshToken || '')
    sessionStorage.setItem('userId', res.data.userId || '')
    sessionStorage.setItem('userName', loginForm.username)

    // 兼容部分页面读取 localStorage
    localStorage.setItem('token', res.data.accessToken || '')
    localStorage.setItem(
      'userInfo',
      JSON.stringify({
        userId: res.data.userId || '',
        username: loginForm.username
      })
    )

    ElMessage.success('登录成功')
    router.replace(route.query.redirect || '/')
  } else {
    // 失败处理
    const code = res && res.code
    const regex = /^1002/
    if (code && regex.test(code) && code !== 1002000000 && errMsg[code]) {
      ElMessageBox.alert(
        `${errMsg[code]}\n\n如有问题可联系平台客服：155-6259-8617`,
        '温馨提示',
        { type: 'error', confirmButtonText: '知道了' }
      )
    } else {
      ElMessage.error((res && res.msg) || '登录失败')
    }
  }
} catch (err) {
  console.error('登录失败', err)
  ElMessage.error('登录失败，请稍后重试')
} finally {
  loading.value = false
}
}
</script>

<style scoped>
.login-page {
  width: 100vw;
  height: 100vh;
  background-color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0;
}

.login-card {
  width: 100%;
  height: 100%;
  display: flex;
  overflow: hidden;
}

.login-left {
  position: relative;
  width: calc(1048 / 1920 * 100%);
  height: 100%;
  flex-shrink: 0;
}

.login-bg {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.brand-logo {
  position: absolute;
  left: 57px;
  top: 48px;
  width: clamp(140px, 9.9vw, 190px);
  height: clamp(38px, 2.7vw, 52px);
  display: block;
  object-fit: contain;
  z-index: 1;
}

.login-right {
  flex: 1;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #fff;
}

.login-form-wrapper {
  width: 470px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 32px;
}

.login-title {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
}

.greet,
.platform {
  margin: 0;
  font-family: 'PingFang SC', 'PingFangSC', 'Microsoft YaHei', sans-serif;
  font-size: 32px;
  line-height: 38px;
  color: #020817;
}

.greet {
  font-weight: 400;
}

.platform {
  font-weight: 600;
  letter-spacing: 0;
}

.login-form {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 32px;
}

.login-form :deep(.el-form-item) {
  margin-bottom: 0;
}

.login-form :deep(.el-form-item__label) {
  font-family: 'Source Han Sans SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 16px;
  line-height: 19px;
  color: #6b7280;
  font-weight: 400;
  padding: 0;
  margin-bottom: 8px;
  height: 23px;
  justify-content: flex-start;
  align-items: center;
}

.login-form :deep(.el-form-item__content) {
  line-height: normal;
}

.login-form :deep(.el-form-item:not(.login-submit-item) .el-form-item__content) {
  position: relative;
  align-items: flex-start;
  overflow: visible;
}

.login-form :deep(.el-input) {
  --el-input-height: 48px;
  width: 100%;
  height: 48px;
}

.login-form :deep(.el-input__wrapper) {
  box-sizing: border-box;
  padding: 12px 16px;
  height: 48px;
  min-height: 48px;
  background: #fff;
  box-shadow: none;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}

.login-form :deep(.el-input__wrapper:hover),
.login-form :deep(.el-input__wrapper:focus-within) {
  box-shadow: none;
  border-color: #436eee;
}

.login-form :deep(.el-form-item.is-error .el-input__wrapper) {
  box-shadow: none;
  border-color: #e5e7eb;
}

.login-form :deep(.el-form-item.is-error .el-input__wrapper:focus-within) {
  border-color: #436eee;
}

.login-form :deep(.el-input__inner) {
  font-family: 'Source Han Sans SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 16px;
  line-height: 19px;
  height: 24px;
  color: #020817;
}

.login-form :deep(.el-input__inner::placeholder) {
  color: #b1b3bb;
}

.login-form :deep(.el-input__wrapper:focus-within .el-input__inner) {
  color: #436eee;
}

.login-form :deep(.el-input__password) {
  color: #6b7280;
}

.login-form :deep(.el-form-item__error) {
  position: absolute;
  left: 0;
  top: 48px;
  font-family: 'Source Han Sans SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 12px;
  line-height: 14px;
  color: #ee1d52;
  padding-top: 8px;
}

.login-submit-item {
  margin-top: 10px;
}

.login-submit-item :deep(.el-form-item__content) {
  width: 100%;
}

.login-btn {
  width: 100%;
  height: 48px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: #0052d9;
  font-family: 'Source Han Sans SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 18px;
  line-height: 21px;
  font-weight: 400;
  color: #ffffff;
}

.login-btn:hover,
.login-btn:focus {
  background: #1a66e0;
  color: #ffffff;
}

.login-btn:active {
  background: #0047c2;
  color: #ffffff;
}

.login-mobile-logo {
  display: none;
}

@media (max-width: 768px) {
  .login-left {
    display: none;
  }

  .login-right {
    align-items: flex-start;
    overflow: auto;
    padding: 48px 0 24px;
  }

  .login-form-wrapper {
    width: 100%;
    padding: 0 24px;
    box-sizing: border-box;
  }

  .login-mobile-logo {
    display: block;
    width: 100%;
    height: auto;
    margin-bottom: 8px;
    border-radius: 8px;
  }

  .greet,
  .platform {
    font-size: 24px;
    line-height: 32px;
  }
}
</style>
