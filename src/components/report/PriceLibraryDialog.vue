<template>
    <el-dialog
      v-model="dialogVisible"
      class="price-library-dialog"
      width="min(434px, calc(100vw - 32px))"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      destroy-on-close
      @closed="handleClosed"
    >
      <template #header>
        <div class="dialog-title">价格设置</div>
      </template>
  
      <div class="dialog-body">
        <div class="dialog-tip">
          请按照价格模板完善价格，
          <button
            type="button"
            class="template-link"
            @click="handleDownloadTemplate"
          >
            下载价格模板
          </button>
        </div>
  
        <OmniUploader
          v-model="uploadedFile"
          accept=".xlsx"
          biz-type="价格库文件"
          button-text="上传数据"
          :user-name="userName"
          :project-id="projectId"
          :show-progress="true"
          :inline-error="uploadError"
          @start="handleUploadStart"
          @end="handleUploadEnd"
          @success="handleUploadSuccess"
          @remove="handleUploadRemove"
          @error="handleUploadError"
        />
  
        <div
          v-if="validationErrors.length"
          class="validation-errors"
          role="alert"
        >
          <div
            v-for="(message, index) in validationErrors"
            :key="`${index}-${message}`"
            class="validation-error"
          >
            <el-icon class="warning-icon">
              <WarningFilled />
            </el-icon>
            <span>{{ message }}</span>
          </div>
        </div>
      </div>
  
      <template #footer>
        <div class="dialog-footer">
          <el-button
            class="cancel-button"
            :disabled="isUploading"
            @click="handleCancel"
          >
            取消
          </el-button>
          <el-button
            class="confirm-button"
            type="primary"
            :loading="isUploading"
            @click="handleConfirm"
          >
            确认
          </el-button>
        </div>
      </template>
    </el-dialog>
  </template>
  
  <script setup>
  import { computed, ref, watch } from 'vue'
  import { ElMessage } from 'element-plus'
  import { WarningFilled } from '@element-plus/icons-vue'
  import OmniUploader from '@/components/upload/Upload.vue'
  import { putPriceExcel } from '@/api/modules/report'
  import { validatePriceLibraryFile } from './PriceLibraryValidation'
  
  const props = defineProps({
    modelValue: {
      type: Boolean,
      default: false,
    },
    row: {
      type: Object,
      default: () => ({}),
    },
    userName: {
      type: String,
      default: '',
    },
    projectId: {
      type: [String, Number],
      default: null,
    },
    templateUrl: {
      type: String,
      default: '',
    },
    validator: {
      type: Function,
      default: validatePriceLibraryFile,
    },
  })
  
  const emit = defineEmits([
    'update:modelValue',
    'confirm',
    'cancel',
    'download-template',
    'validation-error',
  ])
  
  const uploadedFile = ref(null)
  const selectedRawFile = ref(null)
  const validationErrors = ref([])
  const uploadError = ref('')
  const isUploading = ref(false)
  const hasValidatedFile = ref(false)
  const closingByConfirm = ref(false)
  
  const dialogVisible = computed({
    get: () => props.modelValue,
    set: (value) => emit('update:modelValue', value),
  })
  
  const projectId = computed(() => {
    return props.projectId ?? props.row?.projectId ?? props.row?.id ?? null
  })
  
  watch(
    () => props.modelValue,
    (visible) => {
      if (visible) resetState()
    },
  )
  
  function resetState() {
    uploadedFile.value = null
    selectedRawFile.value = null
    validationErrors.value = []
    uploadError.value = ''
    isUploading.value = false
    hasValidatedFile.value = false
    closingByConfirm.value = false
  }
  
  function handleUploadStart() {
    isUploading.value = true
    uploadedFile.value = null
    selectedRawFile.value = null
    uploadError.value = ''
    validationErrors.value = []
    hasValidatedFile.value = false
  }
  
  function handleUploadEnd() {
    isUploading.value = false
  }
  
  async function handleUploadSuccess(dto, file) {
    uploadedFile.value = dto
    selectedRawFile.value = file || null
    uploadError.value = ''
  
    // 业务规则刻意独立在 priceLibraryValidation.js。
    // 收到实际模板和规则后，只需要替换 validator 实现。
    try {
      const result = await props.validator(file, {
        dto,
        row: props.row,
      })
      validationErrors.value = normalizeValidationErrors(result)
    } catch (error) {
      console.error('价格文件校验失败：', error)
      validationErrors.value = ['文件读取失败，请确认文件未损坏且格式与模板一致']
    }
    hasValidatedFile.value = true
  
    if (validationErrors.value.length) {
      emit('validation-error', validationErrors.value)
    }
  }
  
  function handleUploadRemove() {
    uploadedFile.value = null
    selectedRawFile.value = null
    validationErrors.value = []
    uploadError.value = ''
    hasValidatedFile.value = false
  }
  
  function handleUploadError(error) {
    isUploading.value = false
    hasValidatedFile.value = false
    uploadError.value = error?.message || '文件上传失败，请重试'
  }
  
  function normalizeValidationErrors(result) {
    if (Array.isArray(result)) return result.filter(Boolean).map(String)
    if (Array.isArray(result?.errors)) {
      return result.errors.filter(Boolean).map(String)
    }
    return []
  }
  
  function handleDownloadTemplate() {
    emit('download-template', props.row)

    // public 目录下的静态资源通过站点根路径访问
    const templateUrl =
      props.templateUrl ||
      '/modelTemplate/附表1_建筑工程结算对比明细表模板.xlsx'

    window.open(templateUrl, '_blank', 'noopener,noreferrer')
  }
  
  function handleCancel() {
    dialogVisible.value = false
  }
  
  async function handleConfirm() {
    if (isUploading.value) return
  
    if (!uploadedFile.value) {
      ElMessage.warning('请先上传价格数据')
      return
    }
  
    if (!hasValidatedFile.value) {
      ElMessage.warning('文件校验尚未完成，请稍候')
      return
    }
  
    if (validationErrors.value.length) {
      ElMessage.error('价格数据校验未通过，请修改后重新上传')
      return
    }
  
    if (!selectedRawFile.value) {
      ElMessage.warning('未获取到原始文件，请重新上传')
      return
    }
  
    if (projectId.value === null || projectId.value === undefined || projectId.value === '') {
      uploadError.value = '未找到项目ID，无法保存价格数据'
      ElMessage.error(uploadError.value)
      return
    }
  
    isUploading.value = true
    uploadError.value = ''
  
    try {
      const response = await putPriceExcel(projectId.value, selectedRawFile.value)
  
      if (!isSuccessfulResponse(response)) {
        throw new Error(getResponseMessage(response) || '价格数据保存失败，请重试')
      }
  
      emit('confirm', {
        row: props.row,
        projectId: projectId.value,
        file: selectedRawFile.value,
        dto: uploadedFile.value,
        response,
      })
      ElMessage.success('价格数据保存成功')
      closingByConfirm.value = true
      dialogVisible.value = false
    } catch (error) {
      uploadError.value = getErrorMessage(error)
      ElMessage.error(uploadError.value)
    } finally {
      isUploading.value = false
    }
  }
  
  function isSuccessfulResponse(response) {
    const payload = getResponsePayload(response)
  
    if (Object.prototype.hasOwnProperty.call(payload, 'code')) {
      return Number(payload.code) === 200
    }
  
    if (Object.prototype.hasOwnProperty.call(payload, 'success')) {
      return payload.success !== false
    }
  
    return true
  }
  
  function getResponsePayload(response) {
    if (!response || typeof response !== 'object') return {}
  
    const data = response.data
    if (
      data &&
      typeof data === 'object' &&
      (Object.prototype.hasOwnProperty.call(data, 'code') ||
        Object.prototype.hasOwnProperty.call(data, 'success') ||
        Object.prototype.hasOwnProperty.call(data, 'msg') ||
        Object.prototype.hasOwnProperty.call(data, 'message'))
    ) {
      return data
    }
  
    return response
  }
  
  function getResponseMessage(response) {
    const payload = getResponsePayload(response)
    return payload.msg || payload.message || ''
  }
  
  function getErrorMessage(error) {
    return (
      getResponseMessage(error?.response) ||
      getResponseMessage(error) ||
      error?.message ||
      '价格数据保存失败，请重试'
    )
  }
  
  function handleClosed() {
    if (!closingByConfirm.value) {
      emit('cancel', props.row)
    }
    closingByConfirm.value = false
  }
  </script>
  
  <style scoped>
  .dialog-title {
    color: #303133;
    font-size: 14px;
    font-weight: 600;
    line-height: 22px;
  }
  
  .dialog-body {
    min-height: 176px;
    padding-top: 2px;
  }
  
  .dialog-tip {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    color: #303133;
    font-size: 12px;
    line-height: 20px;
  }
  
  .template-link {
    border: 0;
    padding: 0;
    color: #1677ff;
    font: inherit;
    cursor: pointer;
    background: transparent;
  }
  
  .template-link:hover {
    color: #409eff;
  }
  
  .validation-errors {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 12px;
  }
  
  .validation-error {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    color: #f56c6c;
    font-size: 12px;
    line-height: 18px;
  }
  
  .warning-icon {
    flex: 0 0 auto;
    margin-top: 1px;
    color: #f0c419;
    font-size: 17px;
  }
  
  .dialog-footer {
    display: flex;
    justify-content: center;
    gap: 28px;
    padding-top: 4px;
  }
  
  .cancel-button,
  .confirm-button {
    width: 82px;
    height: 30px;
    margin: 0;
    border-radius: 3px;
    font-size: 13px;
  }
  
  .cancel-button {
    border-color: #bfbfbf;
    color: #fff;
    background: #bfbfbf;
  }
  
  .cancel-button:hover:not(:disabled) {
    border-color: #a8a8a8;
    background: #a8a8a8;
  }
  
  :deep(.price-library-dialog) {
    overflow: hidden;
    border-radius: 6px;
  }
  
  :deep(.price-library-dialog .el-dialog__header) {
    margin-right: 0;
    padding: 16px 20px 8px;
  }
  
  :deep(.price-library-dialog .el-dialog__headerbtn) {
    top: 14px;
    right: 14px;
  }
  
  :deep(.price-library-dialog .el-dialog__body) {
    padding: 0 20px;
  }
  
  :deep(.price-library-dialog .el-dialog__footer) {
    padding: 8px 20px 24px;
  }
  
  :deep(.price-library-dialog .omni-uploader) {
    margin-top: 6px;
  }
  
  :deep(.price-library-dialog .uploader-row) {
    gap: 10px;
  }
  
  :deep(.price-library-dialog .omni-uploader .el-button) {
    height: 24px;
    padding: 3px 12px;
    border-radius: 3px;
    font-size: 12px;
  }
  
  :deep(.price-library-dialog .uploaded-name) {
    max-width: 300px;
    padding: 0;
    color: #909399;
    background: transparent;
  }
  
  :deep(.price-library-dialog .uploaded-name .remove-btn) {
    display: none;
  }
  
  :deep(.price-library-dialog .upload-progress),
  :deep(.price-library-dialog .upload-hint),
  :deep(.price-library-dialog .upload-error) {
    max-width: 100%;
    margin-top: 8px;
  }
  
  @media (max-width: 480px) {
    :deep(.price-library-dialog .el-dialog__body) {
      padding-right: 16px;
      padding-left: 16px;
    }
  
    :deep(.price-library-dialog .el-dialog__footer) {
      padding-right: 16px;
      padding-left: 16px;
    }
  }
  </style>