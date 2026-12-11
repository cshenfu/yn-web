<template>
  <div>
    <div class="section-block">
      <div class="section-title">
        <span class="title-bar"></span>
        风机基础模型
      </div>

      <div class="add-scheme-row">
        <span class="add-scheme-btn" @click="addFanBaseScheme">+ 添加方案</span>
      </div>

      <div
        v-for="(scheme, index) in fanBaseSchemes"
        :key="scheme.id"
        class="fan-base-scheme-block"
      >
        <div class="scheme-header">
          <div class="scheme-title-row">
            <template v-if="scheme.editing">
              <el-input
                v-model="scheme.nameInput"
                size="small"
                style="width: 160px"
                @blur="confirmSchemeName(index)"
                @keyup.enter="confirmSchemeName(index)"
                ref="schemeNameInputRefs"
              />
            </template>
            <template v-else>
              <span class="scheme-name">{{ scheme.name }}</span>
              <el-icon class="scheme-edit-icon" @click="startEditSchemeName(index)">
                <Edit />
              </el-icon>
            </template>
            <el-icon class="scheme-close-icon" @click="removeFanBaseScheme(index)">
              <Close />
            </el-icon>
          </div>
        </div>

        <el-form label-width="120px" class="scheme-form">
          <!-- 风机基础图纸 -->
          <el-form-item label="风机基础图纸">
            <OmniUploader
              v-model="scheme.dwgModel"
              accept=".dwg,.pdf,.doc,.docx,.jpg,.png"
              biz-type="风基础图纸等"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => isUploading = true"
              @end="() => isUploading = false"
              @success="(dto, file) => handleFanUploadSuccess(index, 'dwg', dto, file)"
              @remove="() => handleFanUploadRemove(index, 'dwg')"
              @error="handleUploadError"
            />
            <div class="upload-hint">支持dwg,pdf,doc,docx,jpg,png格式</div>
          </el-form-item>

          <!-- 关键数据 -->
          <el-form-item label="关键数据" required>
            <OmniUploader
              v-model="scheme.keyDataModel"
              accept=".xlsx"
              biz-type="关键数据"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => isUploading = true"
              @end="() => isUploading = false"
              @success="(dto, file) => handleFanUploadSuccess(index, 'keyData', dto, file)"
              @remove="() => handleFanUploadRemove(index, 'keyData')"
              @error="handleUploadError"
            />
            <div class="upload-hint">
              支持xlsx格式，请
              <span class="download-link" @click.stop="handleDownloadTemplate('fanBaseKey')">下载模板</span>
            </div>
          </el-form-item>

          <!-- 土方量数据 -->
          <el-form-item label="土方量数据" required>
            <OmniUploader
              v-model="scheme.earthDataModel"
              accept=".xlsx"
              biz-type="土石方量"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => isUploading = true"
              @end="() => isUploading = false"
              @success="(dto, file) => handleFanUploadSuccess(index, 'earthData', dto, file)"
              @remove="() => handleFanUploadRemove(index, 'earthData')"
              @error="handleUploadError"
            />
            <div class="upload-hint">
              支持xlsx格式，请
              <span class="download-link" @click.stop="handleDownloadTemplate('fanBaseEarth')">下载模板</span>
            </div>
          </el-form-item>

          <!-- 土石方情况 -->
          <el-form-item label="土石方情况" required>
            <el-radio-group v-model="scheme.soilType">
              <el-radio label="岩质">岩质</el-radio>
              <el-radio label="土质">土质</el-radio>
            </el-radio-group>
          </el-form-item>

          <!-- 施工工序 -->
          <el-form-item label="施工工序" required>
            <div class="process-section">
              <div class="process-btn-row">
                <button
                  v-for="proc in fanBaseProcessOptions"
                  :key="proc.key"
                  type="button"
                  class="process-btn"
                  :class="{ active: isFanProcessSelected(index, proc.key) }"
                  @click="toggleFanProcess(index, proc)"
                >
                  {{ proc.key }}
                </button>
              </div>
              <div class="process-hint">
                说明：请按照实际扫描的工序选择，系统会按照该工序及顺序计算工程量。
              </div>
              <div v-if="scheme.processes.length" class="process-sequence">
                <template v-for="(proc, pIndex) in scheme.processes" :key="pIndex">
                  <span v-if="pIndex > 0" class="arrow">→</span>
                  <span class="process-tag">
                    {{ proc.key }}
                    <template v-if="proc.needThickness">
                      （厚度
                      <el-input
                        v-model="proc.thickness"
                        size="small"
                        placeholder="0"
                        style="width: 56px; margin: 0 4px"
                      />
                      cm）
                    </template>
                  </span>
                </template>
              </div>
            </div>
          </el-form-item>
        </el-form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, nextTick, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { Edit, Close } from '@element-plus/icons-vue'
import OmniUploader from '@/components/upload/Upload.vue'
import * as api from '@/api/modules/project'
import { parseFanBaseKeyData } from '@/utils/parseFanBaseKeyData'

const props = defineProps({
  projectId: { type: [String, Number], default: '' }
})

const userName = sessionStorage.getItem('userName')

// ─── 状态标记 ─────────────────────────────────────────────────
const isDirty         = ref(false)
const isUploading     = ref(false)
const isEdit          = ref(false)
const turbineDetailId = ref(null)

// 每个方案的服务端 id（普通对象，不参与响应式，不触发 watch）
const schemeServerIdMap = {}

// ─── 枚举映射 ─────────────────────────────────────────────────
const SOIL_CONDITION_MAP = { '岩质': 1, '土质': 2 }
const SOIL_CONDITION_REVERSE_MAP = { 1: '岩质', 2: '土质' }

const PROCESS_CODE_MAP = {
  '土石方':     1,
  '垫层':       2,
  '绑扎钢筋':   3,
  '浇筑模板':   4,
  '混凝土基础': 5,
  '基础回填':   6,
  '平台恢复':   7,
}
const PROCESS_CODE_REVERSE_MAP = Object.fromEntries(
  Object.entries(PROCESS_CODE_MAP).map(([k, v]) => [v, k])
)
// 历史数据中 step 存的是旧名称（错别字），回显时做一次归一化
const PROCESS_KEY_ALIAS_MAP = {
  '教主模板': '浇筑模板',
  '平台回复': '平台恢复',
}

// ─── 工序选项 ─────────────────────────────────────────────────
const fanBaseProcessOptions = [
  { key: '土石方',     needThickness: false },
  { key: '垫层',       needThickness: true  },
  { key: '绑扎钢筋',   needThickness: false },
  { key: '浇筑模板',   needThickness: false },
  { key: '混凝土基础', needThickness: false },
  { key: '基础回填',   needThickness: false },
  { key: '平台恢复',   needThickness: false },
]

// ─── 文件 DTO（普通对象，不参与响应式，不触发 watch）────────────
// key: 本地 scheme.id → { dwgDto, keyDataDto, earthDataDto }
const fanFileDtos = {}
const getFanFileDto = (schemeLocalId) => {
  if (!fanFileDtos[schemeLocalId]) {
    fanFileDtos[schemeLocalId] = { dwgDto: null, keyDataDto: null, earthDataDto: null }
  }
  return fanFileDtos[schemeLocalId]
}

// ─── 已解析数据（普通对象，不参与响应式，不触发 watch）──────────
// key: 本地 scheme.id → { parsedEarthwork, parsedKeyData }
const fanParsedData = {}
const getFanParsedData = (schemeLocalId) => {
  if (!fanParsedData[schemeLocalId]) {
    fanParsedData[schemeLocalId] = { parsedEarthwork: null, parsedKeyData: null }
  }
  return fanParsedData[schemeLocalId]
}

// ─── 土方量解析（复用道路的 checkStoneXls 接口）──────────────
const _parseEarthworkFile = async (schemeLocalId, file) => {
  try {
    const formData = new FormData()
    formData.append('file', file)
    const res = await api.checkStoneXls(formData)
    getFanParsedData(schemeLocalId).parsedEarthwork = res?.data || []
  } catch (err) {
    ElMessage.error('解析土石方量文件失败，请检查文件格式')
    getFanParsedData(schemeLocalId).parsedEarthwork = null
  }
}

// ─── 关键数据解析 ─────────────────────────────────────────────
const _parseKeyDataFile = async (schemeLocalId, file) => {
  try {
    const result = await parseFanBaseKeyData(file)
    getFanParsedData(schemeLocalId).parsedKeyData = result
    ElMessage.success('关键数据解析成功')
  } catch (err) {
    ElMessage.error(`关键数据解析失败：${err.message}`)
    getFanParsedData(schemeLocalId).parsedKeyData = null
  }
}

// ─── 上传回调 ─────────────────────────────────────────────────
const handleFanUploadSuccess = (index, field, dto, file) => {
  const scheme = fanBaseSchemes.value[index]
  const dtos   = getFanFileDto(scheme.id)

  if (field === 'dwg') {
    dtos.dwgDto = { ...dto }

  } else if (field === 'keyData') {
    dtos.keyDataDto = { ...dto }
    if (file) _parseKeyDataFile(scheme.id, file)

  } else if (field === 'earthData') {
    dtos.earthDataDto = { ...dto }
    if (file) _parseEarthworkFile(scheme.id, file)
  }
}

const handleFanUploadRemove = (index, field) => {
  const scheme = fanBaseSchemes.value[index]
  const dtos   = getFanFileDto(scheme.id)
  const parsed = getFanParsedData(scheme.id)

  if (field === 'dwg') {
    dtos.dwgDto = null

  } else if (field === 'keyData') {
    dtos.keyDataDto        = null
    parsed.parsedKeyData   = null

  } else if (field === 'earthData') {
    dtos.earthDataDto      = null
    parsed.parsedEarthwork = null
  }
}

const handleUploadError = (err) => {
  ElMessage.error(`上传失败：${err?.message || '请稍后重试'}`)
}

// ─── 方案列表 ─────────────────────────────────────────────────
let schemeIdCounter = 0

const createFanBaseScheme = () => {
  const localId = ++schemeIdCounter
  return {
    id:            localId,
    name:          `基础方案${localId}`,
    nameInput:     `基础方案${localId}`,
    editing:       false,
    soilType:      '土质',
    processes:     [],
    // OmniUploader v-model（回显时赋文件对象，供组件显示文件名）
    dwgModel:      null,
    keyDataModel:  null,
    earthDataModel: null,
  }
}

const fanBaseSchemes      = ref([])
const schemeNameInputRefs = ref([])

const addFanBaseScheme = () => {
  fanBaseSchemes.value.push(createFanBaseScheme())
}

const removeFanBaseScheme = (index) => {
  const scheme = fanBaseSchemes.value[index]
  delete fanFileDtos[scheme.id]
  delete fanParsedData[scheme.id]
  fanBaseSchemes.value.splice(index, 1)
}

// ─── 方案名称编辑 ─────────────────────────────────────────────
const startEditSchemeName = async (index) => {
  fanBaseSchemes.value[index].nameInput = fanBaseSchemes.value[index].name
  fanBaseSchemes.value[index].editing   = true
  await nextTick()
  const inputs = schemeNameInputRefs.value
  if (inputs?.[index]) {
    const el    = inputs[index].$el || inputs[index]
    const input = el.querySelector?.('input')
    if (input) input.focus()
  }
}

const confirmSchemeName = (index) => {
  const val = fanBaseSchemes.value[index].nameInput.trim()
  if (!val) { ElMessage.warning('方案名称不能为空'); return }
  fanBaseSchemes.value[index].name    = val
  fanBaseSchemes.value[index].editing = false
}

// ─── 工序操作 ─────────────────────────────────────────────────
const isFanProcessSelected = (schemeIndex, key) =>
  fanBaseSchemes.value[schemeIndex].processes.some((p) => p.key === key)

const toggleFanProcess = (schemeIndex, proc) => {
  const processes     = fanBaseSchemes.value[schemeIndex].processes
  const existingIndex = processes.findIndex((p) => p.key === proc.key)
  if (existingIndex !== -1) {
    processes.splice(existingIndex, 1)
  } else {
    processes.push({ key: proc.key, needThickness: proc.needThickness, thickness: '' })
  }
}

const handleDownloadTemplate = (type) => {
  const templates = {
    fanBaseKey: '风机基础关键数据模板1.xlsx',
    fanBaseEarth: '风机基础土石方量1.xlsx'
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

// ─── 数据回显 ─────────────────────────────────────────────────
const getTurbineInfo = async () => {
  try {
    const res  = await api.getTurbineDetail(props.projectId)
    const data = res?.data
    if (!data) return

    isEdit.value          = true
    turbineDetailId.value = data.id

    const list = data.turbineFoundationTypes
    if (list?.length) {
      schemeIdCounter = 0

      fanBaseSchemes.value = list.map((item) => {
        const localId = ++schemeIdCounter
        if (item.id != null) schemeServerIdMap[localId] = item.id

        // 文件回显：同时给 OmniUploader v-model 和 DTO 赋值
        const dtos   = getFanFileDto(localId)
        let dwgModel      = null
        let keyDataModel  = null
        let earthDataModel = null

        if (item.turbineFiles?.length) {
          const dwgFile   = item.turbineFiles.find(f => f.fileBusinessType === '风基础图纸等')
          const keyFile   = item.turbineFiles.find(f => f.fileBusinessType === '关键数据')
          const earthFile = item.turbineFiles.find(f => f.fileBusinessType === '土石方量')

          if (dwgFile)   { dtos.dwgDto       = { ...dwgFile };   dwgModel       = { ...dwgFile }   }
          if (keyFile)   { dtos.keyDataDto   = { ...keyFile };   keyDataModel   = { ...keyFile }   }
          if (earthFile) { dtos.earthDataDto = { ...earthFile }; earthDataModel = { ...earthFile } }
        }

        // 解析数据回显（写入普通对象，不触发 watch）
        const parsed = getFanParsedData(localId)
        if (item.earthworkVolumeStr?.length) parsed.parsedEarthwork = item.earthworkVolumeStr
        if (item.keyData)                    parsed.parsedKeyData   = item.keyData

        // 施工工序回显：优先按 roadProcessCode 映射，避免历史数据里的旧 step 名称覆盖新名称
        const seenKeys = new Set()
        const processes = (item.constructionSequence || []).reduce((list, seq) => {
          const rawKey = PROCESS_CODE_REVERSE_MAP[seq.roadProcessCode] || seq.step || ''
          const key    = PROCESS_KEY_ALIAS_MAP[rawKey] || rawKey
          const opt    = fanBaseProcessOptions.find(p => p.key === key)
          if (!opt || seenKeys.has(key)) return list
          seenKeys.add(key)
          list.push({
            key,
            needThickness: opt.needThickness,
            thickness:     seq.thickness != null ? String(seq.thickness) : '',
          })
          return list
        }, [])

        return {
          id:            localId,
          name:          item.schemeName || `基础方案${localId}`,
          nameInput:     item.schemeName || `基础方案${localId}`,
          editing:       false,
          soilType:      SOIL_CONDITION_REVERSE_MAP[item.soilCondition] || '土质',
          processes,
          dwgModel,
          keyDataModel,
          earthDataModel,
        }
      })
    }

    await nextTick()
    isDirty.value = false
  } catch (err) {
    console.log(err)
  }
}

// ─── 脏标记 ──────────────────────────────────────────────────
watch(fanBaseSchemes, () => { isDirty.value = true }, { deep: true })

// ─── DTO 构建工具 ─────────────────────────────────────────────
const toFileDTO = (dto, bizType) => ({
  fileBusinessType: bizType,
  fileName:         dto.fileName  || dto.name       || '',
  filePath:         dto.filePath  || dto.objectKey  || '',
  fileSuffix:       dto.fileSuffix || '',
})

// ─── 保存 ─────────────────────────────────────────────────────
const save = async () => {
  if (fanBaseSchemes.value.length === 0) {
    ElMessage.error('请至少添加一个基础方案')
    return false
  }

  for (const scheme of fanBaseSchemes.value) {
    const dtos = getFanFileDto(scheme.id)
    if (!dtos.keyDataDto)              { ElMessage.error(`【${scheme.name}】请上传关键数据`);   return false }
    if (!dtos.earthDataDto)            { ElMessage.error(`【${scheme.name}】请上传土方量数据`); return false }
    if (scheme.processes.length === 0) { ElMessage.error(`【${scheme.name}】请选择施工工序`);  return false }
  }

  const turbineFoundationTypes = fanBaseSchemes.value.map((scheme, index) => {
    const dtos   = getFanFileDto(scheme.id)
    const parsed = getFanParsedData(scheme.id)

    const turbineFiles = [
      dtos.dwgDto       && toFileDTO(dtos.dwgDto,       '风基础图纸等'),
      dtos.keyDataDto   && toFileDTO(dtos.keyDataDto,   '关键数据'),
      dtos.earthDataDto && toFileDTO(dtos.earthDataDto, '土石方量'),
    ].filter(Boolean)

    const constructionSequence = scheme.processes.map((p) => ({
      step:            p.key,
      roadProcessCode: PROCESS_CODE_MAP[p.key],
      thickness:       p.needThickness ? (Number(p.thickness) || null) : null,
    }))

    const item = {
      schemeName:          scheme.name,
      schemeOrder:         index + 1,
      projectId:props.projectId,
      soilCondition:       SOIL_CONDITION_MAP[scheme.soilType],
      turbineFiles,
      constructionSequence,
      earthworkVolumeStr:  parsed.parsedEarthwork?.length ? parsed.parsedEarthwork : undefined,
      keyData:             parsed.parsedKeyData || undefined,
    }

    if (isEdit.value && schemeServerIdMap[scheme.id] != null) {
      item.id = schemeServerIdMap[scheme.id]
    }

    return item
  })

  const payload = isEdit.value
    ? { id: turbineDetailId.value, turbineFoundationTypes }
    : { projectId: Number(props.projectId), turbineFoundationTypes }

  try {
    if (isEdit.value) {
      await api.updateTurbineProject(payload)
    } else {
      await api.createTurbineProject(payload)
    }
    isEdit.value  = true
    isDirty.value = false
    ElMessage.success('风机基础数据保存成功')
    return true
  } catch {
    ElMessage.error('保存失败，请稍后重试')
    return false
  }
}

const reset = () => { isDirty.value = false }

onMounted(async () => { await getTurbineInfo() })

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

.add-scheme-row {
  margin-bottom: 10px;
}

.add-scheme-btn {
  color: #409eff;
  font-size: 14px;
  cursor: pointer;
  user-select: none;
}

.add-scheme-btn:hover {
  opacity: 0.8;
}

.fan-base-scheme-block {
  margin: 10px 0;
  padding: 16px;
  background: #f5f7fa;
  border-radius: 6px;
}

.scheme-header {
  margin-bottom: 14px;
}

.scheme-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.scheme-name {
  font-size: 14px;
  font-weight: 600;
  color: #303133;
}

.scheme-edit-icon {
  font-size: 14px;
  color: #909399;
  cursor: pointer;
}

.scheme-edit-icon:hover {
  color: #409eff;
}

.scheme-close-icon {
  margin-left: auto;
  font-size: 14px;
  color: #909399;
  cursor: pointer;
}

.scheme-close-icon:hover {
  color: #f56c6c;
}

.scheme-form {
  margin-top: 0;
}

.process-section {
  width: 100%;
}

.process-btn-row {
  display: flex;
  flex-wrap: nowrap;
  gap: 8px;
  margin-bottom: 8px;
}

.process-btn {
  padding: 4px 12px;
  border: 1px solid #d9d9d9;
  border-radius: 4px;
  background: #ffffff;
  color: #303133;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.2s;
}

.process-btn:hover {
  border-color: #409eff;
  color: #409eff;
}

.process-btn.active {
  background: #ecf5ff;
  color: #409eff;
  border-color: #409eff;
}

.process-hint {
  font-size: 12px;
  color: #909399;
  line-height: 18px;
  margin-bottom: 10px;
}

.process-sequence {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 10px;
  background: #ffffff;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  min-height: 40px;
}

.process-tag {
  display: inline-flex;
  align-items: center;
  font-size: 13px;
  color: #303133;
}

.arrow {
  color: #909399;
  font-size: 13px;
  padding: 0 2px;
}
</style>
