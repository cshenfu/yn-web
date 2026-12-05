<template>
  <div>
    <!-- ───────── 施工图纸 ───────── -->
    <div class="section-block">
      <div class="section-title">
        <span class="title-bar"></span>
        施工图纸
      </div>
      <el-form label-width="110px">
        <el-form-item label="升压站图纸">
          <OmniUploader
            v-model="dwgModel"
            accept=".dwg,.pdf,.doc,.docx,.jpg,.png"
            biz-type="升压站图纸文件"
            button-text="点击上传"
            :user-name="userName"
            :show-progress="true"
            @start="() => (isUploading = true)"
            @end="() => (isUploading = false)"
            @success="(dto) => { dwgDto = { ...dto } }"
            @remove="() => { dwgDto = null }"
            @error="handleUploadError"
          />
          <div class="upload-hint">
            支持dwg,pdf,doc,docx,jpg,png格式（最大100M）
          </div>
        </el-form-item>
      </el-form>
    </div>

    <!-- ───────── 关键数据 ───────── -->
    <div class="section-block">
      <div class="section-title">
        <span class="title-bar"></span>
        关键数据
      </div>

      <el-form ref="formRef" :model="form" label-width="110px">
        <el-form-item
          label="施工项目"
          prop="checkedTypes"
          :rules="[
            {
              type: 'array',
              required: true,
              min: 1,
              message: '请至少选择一个施工项目',
              trigger: 'change',
            },
          ]"
        >
          <el-checkbox-group v-model="form.checkedTypes">
            <el-checkbox
              v-for="opt in TYPE_OPTIONS"
              :key="opt.value"
              :label="opt.value"
            >
              {{ opt.label }}
            </el-checkbox>
          </el-checkbox-group>
        </el-form-item>
      </el-form>

      <!-- ── 建筑类型面板（除站内道路外，共用同一套表单）── -->
      <template v-for="opt in BUILDING_TYPE_OPTIONS" :key="opt.value">
        <div
          v-if="form.checkedTypes.includes(opt.value)"
          class="sub-block"
        >
          <div class="sub-title">{{ opt.label }}</div>

          <el-form :model="bldgForms[opt.value]" label-width="140px">
            <!-- 建筑外墙范围 -->
            <el-form-item label="建筑外墙范围" required>
              <OmniUploader
                v-model="bldgForms[opt.value].wallModel"
                accept=".kml,.kmz"
                biz-type="平台边界数据文件"
                button-text="点击上传"
                :user-name="userName"
                :show-progress="true"
                :before-upload="(file) => validateBuildingRangeUpload(opt.value, file)"
                @start="() => (isUploading = true)"
                @end="() => (isUploading = false)"
                @success="(dto, file) => onBldgUpload(opt.value, 'wall', dto, file)"
                @remove="() => onBldgRemove(opt.value, 'wall')"
                @error="handleUploadError"
              />
              <div
                v-if="!bldgForms[opt.value].wallModel && bldgParsed[opt.value].buildingMainRange"
                class="echo-hint"
              >
                已有数据（如需更新请重新上传）
              </div>
              <div class="upload-hint">支持kml/kmz格式（需为面类型数据）</div>
            </el-form-item>

            <!-- 建筑主体高度 -->
            <el-form-item label="建筑主体高度">
              <el-input
                v-model="bldgForms[opt.value].height"
                placeholder="请输入"
                style="width: 200px"
                @input="(v) => onNumericInput(bldgForms[opt.value], 'height', v)"
              >
                <template #append>m</template>
              </el-input>
            </el-form-item>

            <!-- 土石方量 -->
            <el-form-item label="土石方量" required>
              <OmniUploader
                v-model="bldgForms[opt.value].earthModel"
                accept=".xlsx"
                biz-type="土石方量"
                button-text="点击上传"
                :user-name="userName"
                :show-progress="true"
                @start="() => (isUploading = true)"
                @end="() => (isUploading = false)"
                @success="(dto, file) => onBldgUpload(opt.value, 'earth', dto, file)"
                @remove="() => onBldgRemove(opt.value, 'earth')"
                @error="handleUploadError"
              />
              <div
                v-if="!bldgForms[opt.value].earthModel && bldgParsed[opt.value].earthworkVolumeStr?.length"
                class="echo-hint"
              >
                已有数据（如需更新请重新上传）
              </div>
              <div class="upload-hint">
                支持xlsx格式，请
                <span
                  class="download-link"
                  @click.stop="handleDownloadTemplate('substationEarth')"
                >下载数据模板</span>
              </div>
            </el-form-item>

            <!-- 土石方情况 -->
            <el-form-item label="土石方情况">
              <el-radio-group v-model="bldgForms[opt.value].soilType">
                <el-radio label="岩质">岩质</el-radio>
                <el-radio label="土质">土质</el-radio>
              </el-radio-group>
            </el-form-item>

            <!-- 施工工序 -->
            <el-form-item label="施工工序">
              <div class="process-section">
                <div class="process-btn-row">
                  <button
                    v-for="proc in bldgProcessOptions"
                    :key="proc.code"
                    type="button"
                    class="process-btn"
                    :class="{ active: isBldgProcessSelected(opt.value, proc.key) }"
                    @click="toggleBldgProcess(opt.value, proc)"
                  >
                    {{ proc.key }}
                  </button>
                </div>
                <div class="process-hint">
                  说明：请按照实际扫描工序选择，系统会按照该工序及顺序计算工程量。
                </div>
                <div
                  v-if="bldgForms[opt.value].processes.length"
                  class="process-sequence"
                >
                  <template
                    v-for="(p, pi) in bldgForms[opt.value].processes"
                    :key="pi"
                  >
                    <span v-if="pi > 0" class="arrow">→</span>
                    <span class="process-tag">
                      {{ p.key }}
                      <template v-if="p.needThickness">
                        （厚度
                        <el-input
                          v-model="p.thickness"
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
      </template>

      <!-- ── 站内道路面板 ── -->
      <div v-if="form.checkedTypes.includes(ROAD_TYPE_VALUE)" class="sub-block">
        <div class="sub-title">升压站站内道路</div>

        <el-form :model="roadForm" label-width="140px">
          <!-- 宽度行 -->
          <div class="width-row">
            <el-form-item label="路面宽度" required>
              <el-input
                v-model="roadForm.roadWidth"
                placeholder="请输入"
                @input="(v) => onNumericInput(roadForm, 'roadWidth', v)"
              >
                <template #append>m</template>
              </el-input>
            </el-form-item>
            <el-form-item label="路基宽度" required>
              <el-input
                v-model="roadForm.baseWidth"
                placeholder="请输入"
                @input="(v) => onNumericInput(roadForm, 'baseWidth', v)"
              >
                <template #append>m</template>
              </el-input>
            </el-form-item>
          </div>

          <!-- 道路中心线 -->
          <el-form-item label="道路中心线" required>
            <OmniUploader
              v-model="roadForm.centerModel"
              accept=".kml,.kmz"
              biz-type="道路中心线"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => (isUploading = true)"
              @end="() => (isUploading = false)"
              @success="(dto, file) => onRoadUpload('center', dto, file)"
              @remove="() => onRoadRemove('center')"
              @error="handleUploadError"
            />
            <div
              v-if="!roadForm.centerModel && roadParsed.roadCenterLine"
              class="echo-hint"
            >
              已有数据（如需更新请重新上传）
            </div>
            <div class="upload-hint">支持kml/kmz格式（须有道路编号）</div>
          </el-form-item>

          <!-- 路面纵断高程海拔 -->
          <el-form-item label="路面纵断高程海拔">
            <OmniUploader
              v-model="roadForm.elevationModel"
              accept=".xlsx,.kml,.kmz"
              biz-type="路面纵断高程海拔"
              button-text="点击上传"
              :user-name="userName"
              :show-progress="true"
              @start="() => (isUploading = true)"
              @end="() => (isUploading = false)"
              @success="(dto, file) => onRoadUpload('elevation', dto, file)"
              @remove="() => onRoadRemove('elevation')"
              @error="handleUploadError"
            />
            <div
              v-if="!roadForm.elevationModel && roadParsed.verticalElevationStr?.length"
              class="echo-hint"
            >
              已有数据（如需更新请重新上传）
            </div>
            <div class="upload-hint">
              支持xlsx,kml/kmz格式，xlsx请
              <span
                class="download-link"
                @click.stop="handleDownloadTemplate('elevation')"
              >下载数据模板</span>
            </div>
          </el-form-item>

          <!-- 施工工序 -->
          <el-form-item label="施工工序" required>
            <div class="process-section">
              <div class="process-btn-row">
                <button
                  v-for="proc in ROAD_PROCESS_OPTIONS"
                  :key="proc.key"
                  type="button"
                  class="process-btn"
                  :class="{ active: isRoadProcessSelected(proc.key) }"
                  @click="toggleRoadProcess(proc)"
                >
                  {{ proc.key }}
                </button>
              </div>
              <div class="process-hint">
                说明：请按照实际扫描的工序选择，系统会按照该工序及顺序计算工程量。
              </div>
              <div v-if="roadForm.processes.length" class="process-sequence">
                <template
                  v-for="(p, pi) in roadForm.processes"
                  :key="pi"
                >
                  <span v-if="pi > 0" class="arrow">→</span>
                  <span class="process-tag">
                    {{ p.key }}
                    <template v-if="p.needThickness">
                      （厚度
                      <el-input
                        v-model="p.thickness"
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
import { ref, reactive, watch, nextTick, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import OmniUploader from '@/components/upload/Upload.vue'
import * as api from '@/api/modules/project'
import { parseKml, parseKmz, parseXlsx } from '@/utils/fileParser'

const props = defineProps({
  projectId: { type: [String, Number], default: '' },
})

const userName = sessionStorage.getItem('userName')

// ─── 状态标记 ──────────────────────────────────────────────────
const isDirty          = ref(false)
const isUploading      = ref(false)
const isEdit           = ref(false)
const substationMainId = ref(null)

// ─── 类型常量 ──────────────────────────────────────────────────
const TYPE_OPTIONS = [
  { value: 1,  label: '整站场地平整' },
  { value: 2,  label: '综合楼' },
  { value: 3,  label: '生产楼' },
  { value: 4,  label: '附属用房（水泵房）' },
  { value: 5,  label: '危废间' },
  { value: 6,  label: '事故油池' },
  { value: 7,  label: '站内道路' },
  { value: 8,  label: '主变及构架' },
  { value: 9,  label: 'SVG' },
  { value: 10, label: '站用变' },
  { value: 11, label: '出线构架' },
  { value: 12, label: '避雷针' },
  { value: 13, label: '围墙' },
  { value: 14, label: '绿化' },
]

// 站内道路单独处理，其余共用“建筑类”表单
const ROAD_TYPE_VALUE = 7

const BUILDING_TYPE_OPTIONS = TYPE_OPTIONS.filter((o) => o.value !== ROAD_TYPE_VALUE)
const BUILDING_TYPE_CODES   = BUILDING_TYPE_OPTIONS.map((o) => o.value) // [1,2,3,4,5,6,8,9,10,11,12,13,14]

// ─── 枚举映射 ──────────────────────────────────────────────────
/** earthworkCondition: 1=岩质, 2=土质（后端用整数） */
const SOIL_CONDITION_MAP = { 岩质: 1, 土质: 2 }
const SOIL_CONDITION_REVERSE_MAP = {
  1: '岩质', 2: '土质', '1': '岩质', '2': '土质',
}

// ─── 建筑类施工工序（接口动态获取）──────────────────────────────
// 需要填写厚度的工序名称（接口只返回 code→label，不含厚度标识）
const BLDG_PROCESS_NEED_THICKNESS = new Set(['垫层'])

const bldgProcessOptions    = ref([])   // [{ code, key, needThickness }]
const bldgProcessCodeMap    = ref({})   // { [label]: code }
const bldgProcessCodeRevMap = ref({})   // { [code]: label }

const loadBldgProcessOptions = async () => {
  try {
    const res = await api.queryProcessCodeByDesignType(3)
    // 后端 data 可能是 JSON 字符串
    const raw = typeof res?.data === 'string'
      ? JSON.parse(res.data)
      : (res?.data || {})

    const list = Object.entries(raw)
      .map(([code, label]) => {
        const name = String(label)
        return {
          code:          Number(code),
          key:           name,
          needThickness: BLDG_PROCESS_NEED_THICKNESS.has(name),
        }
      })
      .filter((o) => Number.isFinite(o.code))
      .sort((a, b) => a.code - b.code)

    bldgProcessOptions.value    = list
    bldgProcessCodeMap.value    = Object.fromEntries(list.map((o) => [o.key, o.code]))
    bldgProcessCodeRevMap.value = Object.fromEntries(list.map((o) => [o.code, o.key]))
  } catch (err) {
    console.error('[SubstationTab] loadBldgProcessOptions error:', err)
    ElMessage.warning('施工工序加载失败，请刷新后重试')
  }
}

// ─── 站内道路施工工序：复用道路工序枚举（designType=1）────────────
const ROAD_PROCESS_CODE_MAP = ref({})
const ROAD_PROCESS_CODE_REVERSE_MAP = ref({})

const loadRoadProcessOptions = async () => {
  try {
    const res = await api.queryProcessCodeByDesignType(1)
    const raw = typeof res?.data === 'string'
      ? JSON.parse(res.data)
      : (res?.data || {})
    const allowedNames = new Set(ROAD_PROCESS_OPTIONS.map((item) => item.key))
    const codeMap = {}
    const reverseMap = {}

    Object.entries(raw).forEach(([code, label]) => {
      const numericCode = Number(code)
      const name = String(label)
      if (!Number.isFinite(numericCode) || !allowedNames.has(name)) return
      codeMap[name] = numericCode
      reverseMap[numericCode] = name
    })

    ROAD_PROCESS_CODE_MAP.value = codeMap
    ROAD_PROCESS_CODE_REVERSE_MAP.value = reverseMap
  } catch (err) {
    console.error('[SubstationTab] loadRoadProcessOptions error:', err)
    ElMessage.warning('站内道路施工工序加载失败，请刷新后重试')
  }
}

const ROAD_PROCESS_OPTIONS = [
  { key: '土石方', needThickness: false },
  { key: '换填',   needThickness: false },
  { key: '垫层',   needThickness: true  },
  { key: '基层',   needThickness: true  },
  { key: '钢筋',   needThickness: false },
  { key: '面层',   needThickness: true  },
  { key: '挡墙',   needThickness: false },
  { key: '边沟',   needThickness: false },
]

// ─── 主表单 ────────────────────────────────────────────────────
const formRef = ref(null)
const form    = reactive({ checkedTypes: [] })

// ─── 顶层施工图纸（单文件）────────────────────────────────────
const dwgModel = ref(null)
let   dwgDto   = null

// ─── 建筑类表单（key = substationRelaType，除道路外）───────────
const _createBldgForm = () => ({
  height:     '',
  soilType:   '土质',
  wallModel:  null,
  earthModel: null,
  processes:  [],
})

const bldgForms = reactive(
  Object.fromEntries(BUILDING_TYPE_CODES.map((tc) => [tc, _createBldgForm()]))
)

// 非响应式：DTOs + 服务端记录 id
const bldgDtos          = {}   // typeCode → { wallDto, earthDto }
const bldgTypeServerIds = {}   // typeCode → server record id

// 响应式：解析结果
const bldgParsed = reactive({})

BUILDING_TYPE_CODES.forEach((tc) => {
  bldgDtos[tc]   = { wallDto: null, earthDto: null }
  bldgParsed[tc] = { buildingMainRange: null, earthworkVolumeStr: null, area: 0, volume: 0 }
})

// ─── 建筑外墙范围解析（KML/KMZ → JSON string）─────────────────
const parseBuildingRange = async (file) => {
  const ext = file.name.split('.').pop().toLowerCase()
  if (ext === 'kml') return parseKml(file)
  if (ext === 'kmz') return parseKmz(file)
  throw new Error('仅支持 KML/KMZ 文件')
}

const AREA_REQUIRED_TYPES = new Set([2, 3, 4, 5, 14])
const VOLUME_REQUIRED_TYPES = new Set([6])

// 上传前解析并校验，校验不通过时 OmniUploader 不会调用上传接口。
const validateBuildingRangeUpload = async (tc, file) => {
  try {
    const parsed = await parseBuildingRange(file)
    const area = Number(parsed?.area) || 0
    const volume = Number(parsed?.volume) || 0
    const opt = TYPE_OPTIONS.find(item => item.value === tc)
    const label = opt?.label || `施工项目 ${tc}`

    if (AREA_REQUIRED_TYPES.has(tc) && area <= 0) {
      ElMessage.warning(`【${label}】KML/KMZ 中的 area 必须大于 0，当前值为 ${area}`)
      return false
    }
    if (VOLUME_REQUIRED_TYPES.has(tc) && volume <= 0) {
      ElMessage.warning(`【${label}】KML/KMZ 中的 volume 必须大于 0，当前值为 ${volume}`)
      return false
    }
    return true
  } catch (err) {
    ElMessage.warning(`【建筑外墙范围】解析失败，无法上传：${err.message}`)
    return false
  }
}

const _parseBuildingRangeFile = async (tc, file) => {
  try {
    const parsed = await parseBuildingRange(file)
    bldgParsed[tc].buildingMainRange = JSON.stringify(parsed.features)
    bldgParsed[tc].area = Number(parsed.area) || 0
    bldgParsed[tc].volume = Number(parsed.volume) || 0
  } catch (err) {
    ElMessage.warning(`【建筑外墙范围】解析失败：${err.message}`)
    bldgParsed[tc].buildingMainRange = null
    bldgParsed[tc].area = 0
    bldgParsed[tc].volume = 0
  }
}

// ─── 建筑土石方量解析（XLSX → parseXlsx）────────────────────
// 约定：第1列=名称，第2列=挖方量，第3列=填方量
// 优先按常见表头取；表头变了则按列顺序兜底
const _toNumber = (v) => {
  if (v == null || v === '') return 0
  const n = Number(String(v).replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : 0
}

const _parseBldgEarthworkFile = async (tc, file) => {
  try {
    const { rows } = await parseXlsx(file)

    bldgParsed[tc].earthworkVolumeStr = (rows || []).map((r) => {
      // 按对象 value 顺序兜底（xlsx 的 sheet_to_json 默认按列顺序生成 key）
      const values = Object.values(r)

      const rawName =
        r['名称'] ?? r['项目名称'] ?? r['项目'] ?? r['工程名称'] ?? values[0]

      const rawExcavation =
        r['挖方量'] ?? r['挖方量(m³)'] ?? r['挖方(m³)'] ?? r['挖方'] ?? values[1]

      const rawFill =
        r['填方量'] ?? r['填方量(m³)'] ?? r['填方(m³)'] ?? r['填方'] ?? values[2]

      return {
        name:             String(rawName ?? '').trim(),
        excavationVolume: _toNumber(rawExcavation),
        fillVolume:       _toNumber(rawFill),
      }
    })
  } catch (err) {
    ElMessage.error(`解析土石方量文件失败：${err.message}`)
    bldgParsed[tc].earthworkVolumeStr = null
  }
}

// ─── 建筑上传回调 ─────────────────────────────────────────────
const onBldgUpload = (tc, field, dto, file) => {
  if (field === 'wall') {
    bldgDtos[tc].wallDto = { ...dto }
    if (file) _parseBuildingRangeFile(tc, file)
  } else if (field === 'earth') {
    bldgDtos[tc].earthDto = { ...dto }
    if (file) _parseBldgEarthworkFile(tc, file)
  }
}

const onBldgRemove = (tc, field) => {
  if (field === 'wall') {
    bldgDtos[tc].wallDto              = null
    bldgParsed[tc].buildingMainRange  = null
    bldgParsed[tc].area = 0
    bldgParsed[tc].volume = 0
  } else if (field === 'earth') {
    bldgDtos[tc].earthDto             = null
    bldgParsed[tc].earthworkVolumeStr = null
  }
}

// ─── 建筑工序选择 ─────────────────────────────────────────────
const isBldgProcessSelected = (tc, key) =>
  bldgForms[tc].processes.some((p) => p.key === key)

const toggleBldgProcess = (tc, proc) => {
  const procs = bldgForms[tc].processes
  const idx   = procs.findIndex((p) => p.key === proc.key)
  if (idx !== -1) procs.splice(idx, 1)
  else procs.push({ key: proc.key, needThickness: proc.needThickness, thickness: '' })
}

// ─── 站内道路表单 ─────────────────────────────────────────────
const roadForm = reactive({
  roadWidth:      '',
  baseWidth:      '',
  centerModel:    null,
  elevationModel: null,
  processes:      [],
})

const roadDtos = { centerDto: null, elevationDto: null }

const roadParsed = reactive({ roadCenterLine: null, verticalElevationStr: null })
let   roadTypeServerId = null

// ─── 道路中心线解析（KML/KMZ → JSON string）──────────────────
const _parseRoadCenterFile = async (file) => {
  const ext = file.name.split('.').pop().toLowerCase()
  try {
    let parsed = null
    if (ext === 'kml')      parsed = await parseKml(file)
    else if (ext === 'kmz') parsed = await parseKmz(file)
    roadParsed.roadCenterLine = parsed ? JSON.stringify(parsed.features) : null
  } catch (err) {
    ElMessage.warning(`道路中心线解析失败：${err.message}`)
    roadParsed.roadCenterLine = null
  }
}

// ─── 纵断高程解析（XLSX → parseXlsx | KML/KMZ → features）────
const _parseElevationFile = async (file) => {
  const ext = file.name.split('.').pop().toLowerCase()
  try {
    if (ext === 'xlsx') {
      const { rows } = await parseXlsx(file)
      roadParsed.verticalElevationStr = rows.map(r => ({
        roadName:        String(r['道路名称'] ?? ''),
        stakeNumber:     String(r['桩号'] ?? ''),
        designElevation: Number(r['设计高程(m)'] ?? 0) || 0,
        xcoordinate:     r['X'] != null ? Number(r['X']) : undefined,
        ycoordinate:     r['Y'] != null ? Number(r['Y']) : undefined,
      }))
    } else {
      let parsed = null
      if (ext === 'kml')      parsed = await parseKml(file)
      else if (ext === 'kmz') parsed = await parseKmz(file)
      roadParsed.verticalElevationStr = (parsed?.points || []).map(p => ({
        roadName:        p.name || '',
        stakeNumber:     p.name || '',
        designElevation: p.coordinates?.alt ?? 0,
        xcoordinate:     p.coordinates?.lng,
        ycoordinate:     p.coordinates?.lat,
      }))
    }
  } catch (err) {
    ElMessage.warning(`路面纵断高程解析失败：${err.message}`)
    roadParsed.verticalElevationStr = null
  }
}

// ─── 道路上传回调 ─────────────────────────────────────────────
const onRoadUpload = (field, dto, file) => {
  if (field === 'center') {
    roadDtos.centerDto = { ...dto }
    if (file) _parseRoadCenterFile(file)
  } else if (field === 'elevation') {
    roadDtos.elevationDto = { ...dto }
    if (file) _parseElevationFile(file)
  }
}

const onRoadRemove = (field) => {
  if (field === 'center') {
    roadDtos.centerDto              = null
    roadParsed.roadCenterLine       = null
  } else if (field === 'elevation') {
    roadDtos.elevationDto           = null
    roadParsed.verticalElevationStr = null
  }
}

const isRoadProcessSelected = (key) =>
  roadForm.processes.some((p) => p.key === key)

const toggleRoadProcess = (proc) => {
  const procs = roadForm.processes
  const idx   = procs.findIndex((p) => p.key === proc.key)
  if (idx !== -1) procs.splice(idx, 1)
  else procs.push({ key: proc.key, needThickness: proc.needThickness, thickness: '' })
}

// ─── 工具函数 ──────────────────────────────────────────────────
const onNumericInput = (obj, field, value) => {
  obj[field] = String(value)
    .replace(/[^\d.]/g, '')
    .replace(/(\..*)\./g, '$1')
}

const handleUploadError = (err) => {
  ElMessage.error(`上传失败：${err?.message || '请稍后重试'}`)
}

const handleDownloadTemplate = (type) => {
  ElMessage.info(`下载 ${type} 数据模板`)
}

/** 将上传 DTO 转为接口所需的 CommonFileDTO 格式 */
const toFileDTO = (dto, bizType) => ({
  fileBusinessType: bizType,
  fileName:         dto.fileName   || dto.name      || '',
  filePath:         dto.filePath   || dto.objectKey || '',
  fileSuffix:       dto.fileSuffix || '',
})

// ─── 数据回显 ──────────────────────────────────────────────────
const getSubstationInfo = async () => {
  try {
    const res  = await api.getsubstationDetail(props.projectId)
    const data = res?.data
    if (!data) return

    isEdit.value           = true
    substationMainId.value = data.id

    // 顶层施工图纸回显（取第一个文件）
    if (data.constructionFiles?.length) {
      const f        = data.constructionFiles[0]
      dwgDto         = { ...f }
      dwgModel.value = { ...f }
    }

    // 类型列表回显
    if (data.substationTypes?.length) {
      form.checkedTypes = data.substationTypes.map((t) => t.substationRelaType)

      for (const item of data.substationTypes) {
        const tc = item.substationRelaType

        // ── 站内道路
        if (tc === ROAD_TYPE_VALUE) {
          roadTypeServerId = item.id ?? null

          if (item.roadWidth != null) roadForm.roadWidth = String(item.roadWidth)
          if (item.baseWidth != null) roadForm.baseWidth = String(item.baseWidth)

          if (item.roadCenterLine)               roadParsed.roadCenterLine       = item.roadCenterLine
          if (item.verticalElevationStr?.length) roadParsed.verticalElevationStr = item.verticalElevationStr

          roadForm.processes = (item.constructionSequence || []).map((seq) => {
            const key = seq.step || ROAD_PROCESS_CODE_REVERSE_MAP.value[seq.roadProcessCode] || ''
            const opt = ROAD_PROCESS_OPTIONS.find((p) => p.key === key)
            return {
              key,
              needThickness: opt?.needThickness ?? false,
              thickness:     seq.thickness != null ? String(seq.thickness) : '',
            }
          })

          if (item.constructionFiles?.length) {
            item.constructionFiles.forEach((f) => {
              if (f.fileBusinessType === '道路中心线') {
                roadDtos.centerDto      = { ...f }
                roadForm.centerModel    = { ...f }
              } else if (f.fileBusinessType === '路面纵断高程海拔') {
                roadDtos.elevationDto   = { ...f }
                roadForm.elevationModel = { ...f }
              }
            })
          }

          continue
        }

        // ── 建筑类
        if (!BUILDING_TYPE_CODES.includes(tc)) continue

        if (item.id != null) bldgTypeServerIds[tc] = item.id

        const bf = bldgForms[tc]

        if (item.buildingMainHeight != null)
          bf.height = String(item.buildingMainHeight)
        if (item.earthworkCondition != null)
          bf.soilType = SOIL_CONDITION_REVERSE_MAP[item.earthworkCondition] || '土质'

        if (item.buildingMainRange)          bldgParsed[tc].buildingMainRange  = item.buildingMainRange
        bldgParsed[tc].area = Number(item.area) || 0
        bldgParsed[tc].volume = Number(item.volume) || 0
        if (item.earthworkVolumeStr?.length) bldgParsed[tc].earthworkVolumeStr = item.earthworkVolumeStr

        // 工序回显（依赖已加载好的 bldgProcessCodeRevMap / bldgProcessOptions）
        bf.processes = (item.constructionSequence || []).map((seq) => {
          const key = seq.step
                   || bldgProcessCodeRevMap.value[seq.roadProcessCode]
                   || ''
          const opt = bldgProcessOptions.value.find((p) => p.key === key)
          return {
            key,
            needThickness: opt?.needThickness ?? false,
            thickness:     seq.thickness != null ? String(seq.thickness) : '',
          }
        })

        if (item.constructionFiles?.length) {
          item.constructionFiles.forEach((f) => {
            if (f.fileBusinessType === '平台边界数据文件') {
              bldgDtos[tc].wallDto = { ...f }
              bf.wallModel         = { ...f }
            } else if (f.fileBusinessType === '土石方量') {
              bldgDtos[tc].earthDto = { ...f }
              bf.earthModel         = { ...f }
            }
          })
        }
      }
    }

    await nextTick()
    isDirty.value = false
  } catch (err) {
    console.error('[SubstationTab] getSubstationInfo error:', err)
  }
}

// ─── 脏标记 ────────────────────────────────────────────────────
watch([form, bldgForms, roadForm, dwgModel], () => { isDirty.value = true }, { deep: true })

// ─── 保存 ──────────────────────────────────────────────────────
const save = async () => {
  if (!bldgProcessOptions.value.length) {
    ElMessage.error('施工工序未加载，请刷新后重试')
    return false
  }

  // ── 校验
  if (form.checkedTypes.length === 0) {
    ElMessage.error('请至少选择一个施工项目')
    return false
  }

  for (const opt of BUILDING_TYPE_OPTIONS) {
    const tc = opt.value
    if (!form.checkedTypes.includes(tc)) continue
    const bf     = bldgForms[tc]
    const dtos   = bldgDtos[tc]
    const parsed = bldgParsed[tc]

    const hasWall  = !!dtos.wallDto  || !!parsed.buildingMainRange
    const hasEarth = !!dtos.earthDto || !!parsed.earthworkVolumeStr?.length

    if (!hasWall)   { ElMessage.error(`【${opt.label}】请上传建筑外墙范围`); return false }
    if (!hasEarth)  { ElMessage.error(`【${opt.label}】请上传土石方量`);     return false }
    if (AREA_REQUIRED_TYPES.has(tc) && Number(parsed.area) <= 0) {
      ElMessage.error(`【${opt.label}】area 必须大于 0`)
      return false
    }
    if (VOLUME_REQUIRED_TYPES.has(tc) && Number(parsed.volume) <= 0) {
      ElMessage.error(`【${opt.label}】volume 必须大于 0`)
      return false
    }
  }

  if (form.checkedTypes.includes(ROAD_TYPE_VALUE)) {
    if (!Object.keys(ROAD_PROCESS_CODE_MAP.value).length) {
      ElMessage.error('站内道路施工工序未加载，请刷新后重试')
      return false
    }
    const hasCenter = !!roadDtos.centerDto || !!roadParsed.roadCenterLine
    if (!roadForm.roadWidth)             { ElMessage.error('【站内道路】请输入路面宽度');   return false }
    if (!roadForm.baseWidth)             { ElMessage.error('【站内道路】请输入路基宽度');   return false }
    if (!hasCenter)                      { ElMessage.error('【站内道路】请上传道路中心线'); return false }
    if (roadForm.processes.length === 0) { ElMessage.error('【站内道路】请选择施工工序');   return false }
  }

  // ── 构建 substationTypes
  const substationTypes = []

  for (const opt of BUILDING_TYPE_OPTIONS) {
    const tc = opt.value
    if (!form.checkedTypes.includes(tc)) continue

    const bf     = bldgForms[tc]
    const dtos   = bldgDtos[tc]
    const parsed = bldgParsed[tc]

    const constructionFiles = [
      dtos.wallDto  && toFileDTO(dtos.wallDto,  '平台边界数据文件'),
      dtos.earthDto && toFileDTO(dtos.earthDto, '土石方量'),
    ].filter(Boolean)

    const constructionSequence = bf.processes.map((p) => ({
      step:            p.key,
      roadProcessCode: bldgProcessCodeMap.value[p.key],
      thickness:       p.needThickness ? (Number(p.thickness) || null) : null,
    }))

    const typeItem = {
      substationRelaType: tc,
      area: Number(parsed.area) || 0,
      volume: Number(parsed.volume) || 0,
      buildingMainHeight: bf.height ? Number(bf.height) : undefined,
      buildingMainRange:  parsed.buildingMainRange || undefined,
      earthworkCondition: SOIL_CONDITION_MAP[bf.soilType],
      earthworkVolumeStr: parsed.earthworkVolumeStr?.length
        ? parsed.earthworkVolumeStr
        : undefined,
      constructionFiles,
      constructionSequence,
    }

    if (isEdit.value && bldgTypeServerIds[tc] != null) {
      typeItem.id = bldgTypeServerIds[tc]
    }

    substationTypes.push(typeItem)
  }

  // 站内道路
  if (form.checkedTypes.includes(ROAD_TYPE_VALUE)) {
    const roadConstructionFiles = [
      roadDtos.centerDto    && toFileDTO(roadDtos.centerDto,    '道路中心线'),
      roadDtos.elevationDto && toFileDTO(roadDtos.elevationDto, '路面纵断高程海拔'),
    ].filter(Boolean)

    const roadConstructionSequence = roadForm.processes.map((p) => ({
      step:            p.key,
      roadProcessCode: ROAD_PROCESS_CODE_MAP.value[p.key],
      thickness:       p.needThickness ? (Number(p.thickness) || null) : null,
    }))

    const roadItem = {
      substationRelaType:   ROAD_TYPE_VALUE,
      area:                 0,
      volume:               0,
      roadWidth:            roadForm.roadWidth ? Number(roadForm.roadWidth) : undefined,
      baseWidth:            roadForm.baseWidth ? Number(roadForm.baseWidth) : undefined,
      roadCenterLine:       roadParsed.roadCenterLine || undefined,
      verticalElevationStr: roadParsed.verticalElevationStr?.length
        ? roadParsed.verticalElevationStr
        : undefined,
      constructionFiles:    roadConstructionFiles,
      constructionSequence: roadConstructionSequence,
    }

    if (isEdit.value && roadTypeServerId != null) {
      roadItem.id = roadTypeServerId
    }

    substationTypes.push(roadItem)
  }

  // 顶层施工图纸1
  const constructionFiles = dwgDto ? [toFileDTO(dwgDto, '升压站图纸文件')] : []

  const payload = isEdit.value
    ? {
        id: substationMainId.value,
        constructionFiles,
        substationTypes,
      }
    : {
        projectId: Number(props.projectId),
        constructionFiles,
        substationTypes,
      }

  try {
    if (isEdit.value) {
      await api.updatesubstation(payload)
    } else {
      await api.createsubstation(payload)
      await getSubstationInfo()
    }
    isEdit.value  = true
    isDirty.value = false
    ElMessage.success('升压站数据保存成功')
    return true
  } catch {
    ElMessage.error('保存失败，请稍后重试')
    return false
  }
}

const reset = () => {
  isDirty.value = false
}

onMounted(async () => {
  // 先加载建筑与站内道路工序枚举，再回显已有工序，确保名称和编码能正确匹配
  await Promise.all([loadBldgProcessOptions(), loadRoadProcessOptions()])
  await getSubstationInfo()
})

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

/* ─── 提示文字 ──────────────────────────── */
.upload-hint {
  margin-top: 6px;
  font-size: 12px;
  color: #909399;
  line-height: 18px;
}

.echo-hint {
  margin-top: 4px;
  font-size: 12px;
  color: #67c23a;
}

.download-link {
  color: #409eff;
  cursor: pointer;
}

.download-link:hover {
  color: #66b1ff;
}

/* ─── 子类型 block ──────────────────────── */
.sub-block {
  margin: 10px 0;
  padding: 16px;
  background: #f5f7fa;
  border-radius: 6px;
}

.sub-title {
  font-size: 14px;
  font-weight: 600;
  color: #303133;
  margin-bottom: 14px;
}

/* ─── 路宽双列布局 ─────────────────────── */
.width-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.width-row :deep(.el-form-item) {
  margin-bottom: 18px;
}

/* ─── 工序选择器 ────────────────────────── */
.process-section {
  width: 100%;
}

.process-btn-row {
  display: flex;
  flex-wrap: wrap;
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

.process-btn:hover:not(.active) {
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