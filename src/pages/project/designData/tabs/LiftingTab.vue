<template>
  <div>
    <div class="section-block">
      <div class="section-title">
        <span class="title-bar"></span>
        吊装平台
      </div>

      <div class="lifting-platform-block">
        <div class="lifting-platform-title">风机吊装平台</div>

        <el-form label-width="120px">
          <!-- 吊装平台图纸 -->
          <el-form-item label="吊装平台图纸">
            <OmniUploader
              v-model="form.dwgModel"
              accept=".dwg,.pdf,.doc,.docx,.jpg,.png"
              biz-type="吊装平台图纸文件"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => isUploading = true"
              @end="() => isUploading = false"
              @success="(dto, file) => handleUploadSuccess('dwg', dto, file)"
              @remove="() => handleUploadRemove('dwg')"
              @error="handleUploadError"
            />
            <div class="upload-hint">支持dwg,pdf,doc,docx,jpg,png格式</div>
          </el-form-item>

          <!-- 平台边界数据 -->
          <el-form-item label="平台边界数据" required>
            <OmniUploader
              v-model="form.boundaryModel"
              accept=".kml,.kmz"
              biz-type="平台边界数据文件"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => isUploading = true"
              @end="() => isUploading = false"
              @success="(dto, file) => handleUploadSuccess('boundary', dto, file)"
              @remove="() => handleUploadRemove('boundary')"
              @error="handleUploadError"
            />
            <div class="upload-hint">
              支持kml,kmz格式（需为面类型数据，一个文件支持多个机位数据）
            </div>
          </el-form-item>

          <!-- 土方量数据 -->
          <el-form-item label="土方量数据" required>
            <OmniUploader
              v-model="form.earthModel"
              accept=".xlsx"
              biz-type="土石方量"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => isUploading = true"
              @end="() => isUploading = false"
              @success="(dto, file) => handleUploadSuccess('earth', dto, file)"
              @remove="() => handleUploadRemove('earth')"
              @error="handleUploadError"
            />
            <div class="upload-hint">
              支持xlsx格式，请
              <span class="download-link" @click.stop="handleDownloadTemplate('liftingEarth')">下载模板</span>
            </div>
          </el-form-item>

          <!-- 挡墙数据 -->
          <el-form-item label="挡墙数据">
            <OmniUploader
              v-model="form.wallModel"
              accept=".xlsx"
              biz-type="挡墙数据"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => isUploading = true"
              @end="() => isUploading = false"
              @success="(dto, file) => handleUploadSuccess('wall', dto, file)"
              @remove="() => handleUploadRemove('wall')"
              @error="handleUploadError"
            />
            <div class="upload-hint">支持xlsx格式</div>
          </el-form-item>

          <!-- 边沟数据 -->
          <el-form-item label="边沟数据">
            <OmniUploader
              v-model="form.ditchModel"
              accept=".xlsx"
              biz-type="边沟数据"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => isUploading = true"
              @end="() => isUploading = false"
              @success="(dto, file) => handleUploadSuccess('ditch', dto, file)"
              @remove="() => handleUploadRemove('ditch')"
              @error="handleUploadError"
            />
            <div class="upload-hint">支持xlsx格式</div>
          </el-form-item>

          <!-- 土石方情况 -->
          <el-form-item label="土石方情况">
            <el-radio-group v-model="form.soilType">
              <el-radio label="岩质">岩质</el-radio>
              <el-radio label="土质">土质</el-radio>
            </el-radio-group>
          </el-form-item>
        </el-form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, watch, nextTick, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import OmniUploader from '@/components/upload/Upload.vue'
import * as api from '@/api/modules/project'
import { parseKml, parseKmz } from '@/utils/fileParser'

const props = defineProps({
  projectId: { type: [String, Number], default: '' }
})

const userName = sessionStorage.getItem('userName')

// ─── 状态标记 ─────────────────────────────────────────────────
const isDirty          = ref(false)
const isUploading      = ref(false)
const isEdit           = ref(false)
const platformDetailId = ref(null)

// ─── 枚举映射 ─────────────────────────────────────────────────
const SOIL_CONDITION_MAP         = { '岩质': 1, '土质': 2 }
const SOIL_CONDITION_REVERSE_MAP = {
  1: '岩质', 2: '土质', '1': '岩质', '2': '土质',
}

// ─── 表单（参与响应式，供 OmniUploader v-model 和 watch）──────
const form = reactive({
  soilType:      '土质',
  dwgModel:      null,
  boundaryModel: null,
  earthModel:    null,
  wallModel:     null,   // 新增：挡墙数据
  ditchModel:    null,   // 新增：边沟数据
})

// ─── 文件 DTO + 解析结果（普通对象，不参与响应式）─────────────
const fileDtos = {
  dwgDto:      null,
  boundaryDto: null,
  earthDto:    null,
  wallDto:     null,   // 新增
  ditchDto:    null,   // 新增
}
const parsedData = {
  hoistRange:         null,
  earthworkVolumeStr: null,
}

// ─── 边界数据解析（kml/kmz → features JSON 字符串）────────────
const _parseBoundaryFile = async (file) => {
  const ext = file.name.split('.').pop().toLowerCase()
  try {
    let parsed = null
    if (ext === 'kml')      parsed = await parseKml(file)
    else if (ext === 'kmz') parsed = await parseKmz(file)
    parsedData.hoistRange = parsed ? JSON.stringify(parsed.features) : null
  } catch (err) {
    ElMessage.warning(`平台边界数据解析失败：${err.message}`)
    parsedData.hoistRange = null
  }
}

// ─── 土方量解析（复用 checkStoneXls）─────────────────────────
const _parseEarthworkFile = async (file) => {
  try {
    const formData = new FormData()
    formData.append('file', file)
    const res = await api.checkStoneXls(formData)
    parsedData.earthworkVolumeStr = res?.data || []
  } catch (err) {
    ElMessage.error('解析土石方量文件失败，请检查文件格式')
    parsedData.earthworkVolumeStr = null
  }
}

// ─── 上传回调 ─────────────────────────────────────────────────
const handleUploadSuccess = (field, dto, file) => {
  if (field === 'dwg') {
    fileDtos.dwgDto = { ...dto }

  } else if (field === 'boundary') {
    fileDtos.boundaryDto = { ...dto }
    if (file) _parseBoundaryFile(file)

  } else if (field === 'earth') {
    fileDtos.earthDto = { ...dto }
    if (file) _parseEarthworkFile(file)

  } else if (field === 'wall') {
    // 挡墙数据：只存 DTO，不解析
    fileDtos.wallDto = { ...dto }

  } else if (field === 'ditch') {
    // 边沟数据：只存 DTO，不解析
    fileDtos.ditchDto = { ...dto }
  }
}

const handleUploadRemove = (field) => {
  if (field === 'dwg') {
    fileDtos.dwgDto = null

  } else if (field === 'boundary') {
    fileDtos.boundaryDto  = null
    parsedData.hoistRange = null

  } else if (field === 'earth') {
    fileDtos.earthDto             = null
    parsedData.earthworkVolumeStr = null

  } else if (field === 'wall') {
    fileDtos.wallDto = null

  } else if (field === 'ditch') {
    fileDtos.ditchDto = null
  }
}

const handleUploadError = (err) => {
  ElMessage.error(`上传失败：${err?.message || '请稍后重试'}`)
}

const handleDownloadTemplate = (type) => {
  const templates = {
    liftingEarth: '道路土石方量.xlsx'
  }
  const fileName = templates[type]
  if (!fileName) {
    ElMessage.warning('未找到对应的数据模板')
    return
  }

  const link = document.createElement('a')
  link.href = `${import.meta.env.BASE_URL}ynTemplate/${encodeURIComponent(fileName)}`
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

// ─── DTO 构建工具 ─────────────────────────────────────────────
const toFileDTO = (dto, bizType) => ({
  fileBusinessType: bizType,
  fileName:         dto.fileName   || dto.name      || '',
  filePath:         dto.filePath   || dto.objectKey || '',
  fileSuffix:       dto.fileSuffix || '',
})

// ─── 数据回显 ─────────────────────────────────────────────────
const getPlatformInfo = async () => {
  try {
    const res  = await api.getHoistPlatformDetail(props.projectId)
    const list = res?.data
    if (!Array.isArray(list) || list.length === 0) return
    const data = list[0]

    isEdit.value           = true
    platformDetailId.value = data.id

    // 土石方情况
    if (data.soilCondition) {
      form.soilType = SOIL_CONDITION_REVERSE_MAP[data.soilCondition] || '土质'
    }

    // 文件回显：v-model + DTO 同时赋值
    if (data.hoistFiles?.length) {
      const dwgFile   = data.hoistFiles.find(f => f.fileBusinessType === '吊装平台图纸文件')
      const boundFile = data.hoistFiles.find(f => f.fileBusinessType === '平台边界数据文件')
      const earthFile = data.hoistFiles.find(f => f.fileBusinessType === '土石方量')
      const wallFile  = data.hoistFiles.find(f => f.fileBusinessType === '挡墙数据')
      const ditchFile = data.hoistFiles.find(f => f.fileBusinessType === '边沟数据')

      if (dwgFile)   { fileDtos.dwgDto      = { ...dwgFile };   form.dwgModel      = { ...dwgFile }   }
      if (boundFile) { fileDtos.boundaryDto = { ...boundFile }; form.boundaryModel = { ...boundFile } }
      if (earthFile) { fileDtos.earthDto    = { ...earthFile }; form.earthModel    = { ...earthFile } }
      if (wallFile)  { fileDtos.wallDto     = { ...wallFile };  form.wallModel     = { ...wallFile }  }
      if (ditchFile) { fileDtos.ditchDto    = { ...ditchFile }; form.ditchModel    = { ...ditchFile } }
    }

    // 解析数据回填
    if (data.hoistRange)                 parsedData.hoistRange         = data.hoistRange
    if (data.earthworkVolumeStr?.length) parsedData.earthworkVolumeStr = data.earthworkVolumeStr

    await nextTick()
    isDirty.value = false
  } catch (err) {
    console.log(err)
  }
}

// ─── 脏标记 ──────────────────────────────────────────────────
watch(form, () => { isDirty.value = true }, { deep: true })

// ─── 保存 ─────────────────────────────────────────────────────
const save = async () => {
  if (!fileDtos.boundaryDto) {
    ElMessage.error('请上传平台边界数据')
    return false
  }
  if (!fileDtos.earthDto) {
    ElMessage.error('请上传土方量数据')
    return false
  }

  const hoistFiles = [
    fileDtos.dwgDto      && toFileDTO(fileDtos.dwgDto,      '吊装平台图纸文件'),
    fileDtos.boundaryDto && toFileDTO(fileDtos.boundaryDto, '平台边界数据文件'),
    fileDtos.earthDto    && toFileDTO(fileDtos.earthDto,    '土石方量'),
    fileDtos.wallDto     && toFileDTO(fileDtos.wallDto,     '挡墙数据'),
    fileDtos.ditchDto    && toFileDTO(fileDtos.ditchDto,    '边沟数据'),
  ].filter(Boolean)

  const payload = {
    soilCondition:      SOIL_CONDITION_MAP[form.soilType],
    hoistFiles,
    hoistRange:         parsedData.hoistRange         || undefined,
    earthworkVolumeStr: parsedData.earthworkVolumeStr?.length
                          ? parsedData.earthworkVolumeStr
                          : undefined,
  }

  if (isEdit.value) {
    payload.id = platformDetailId.value
  } else {
    payload.projectId = Number(props.projectId)
  }

  try {
    if (isEdit.value) {
      await api.updateHoistPlatform(payload)
    } else {
      await api.createHoistPlatform(payload)
    }
    isEdit.value  = true
    isDirty.value = false
    ElMessage.success('吊装平台数据保存成功')
    return true
  } catch {
    ElMessage.error('保存失败，请稍后重试')
    return false
  }
}

const reset = () => { isDirty.value = false }

onMounted(async () => { await getPlatformInfo() })

defineExpose({ isDirty, save, reset, isUploading })
</script>

<style scoped>
.section-block {
  margin-bottom: 20px;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  color: #303133;
  margin-bottom: 14px;
}

.title-bar {
  display: inline-block;
  width: 3px;
  height: 16px;
  border-radius: 2px;
  background: #303133;
}

.upload-hint {
  margin-top: 6px;
  font-size: 12px;
  color: #909399;
  line-height: 18px;
}

.download-link {
  color: #409eff;
  cursor: pointer;
}

.download-link:hover {
  color: #66b1ff;
}

.lifting-platform-block {
  margin: 10px 0;
  padding: 16px;
  background: #f5f7fa;
  border-radius: 6px;
}

.lifting-platform-title {
  font-size: 14px;
  font-weight: 600;
  color: #303133;
  margin-bottom: 14px;
}
</style>
