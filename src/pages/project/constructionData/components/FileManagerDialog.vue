<template>
  <el-dialog
    :model-value="modelValue"
    title="文件管理"
    width="1000px"
    top="8vh"
    append-to-body
    class="file-manager-dialog"
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
    @opened="handleDialogOpened"
  >
    <div class="file-dialog">
      <!-- 顶部工具栏 -->
      <div class="file-dialog-toolbar">
        <div class="file-summary">
          <span class="folder-path" :title="folderPath">
            {{ folderPath || '—' }}
          </span>
          <span>共{{ fileList.length }}个文件</span>
          <span>总大小{{ totalSize }}</span>
          <el-icon
            class="dialog-refresh-icon"
            :class="{ spinning: loading }"
            title="刷新"
            @click="loadFiles"
          >
            <Refresh />
          </el-icon>
        </div>

        <div class="toolbar-actions">
          <el-input
            v-model="keyword"
            class="file-keyword-input"
            placeholder="搜索当前页"
            clearable
            :suffix-icon="Search"
          />
          <button
            class="dialog-upload-btn"
            :disabled="loading || uploading"
            @click="emit('upload', item)"
          >
            {{ uploading ? `${uploadProgress}%` : '上传数据' }}
          </button>
        </div>
      </div>

      <!-- 表格区：唯一滚动区域 -->
      <div class="file-dialog-table">
        <el-table
          ref="tableRef"
          v-loading="loading"
          :data="visibleFileList"
          border
          height="100%"
          class="file-manager-table"
        >
          <el-table-column label="文件名称" prop="fileName" min-width="260" show-overflow-tooltip />
          <el-table-column label="创建时间" min-width="180">
            <template #default="{ row }">
              {{ formatFileDate(row.createTime) }}
            </template>
          </el-table-column>
          <el-table-column label="文件大小" min-width="140">
            <template #default="{ row }">
              {{ formatFileSize(row.fileSize ?? row.size) }}
            </template>
          </el-table-column>
          <template #empty>
            <div class="table-empty">{{ tableEmptyText }}</div>
          </template>

          <el-table-column label="操作" width="120" align="center">
            <template #default="{ row }">
              <el-button
                link
                type="danger"
                :loading="deletingFileId === row.id"
                @click="handleDelete(row)"
              >
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <!-- 分页：固定在弹窗底部 -->
      <div class="file-dialog-pagination">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :total="fileList.length"
          :page-sizes="[10, 20, 50, 100]"
          layout="total, sizes, prev, pager, next, jumper"
          background
          size="small"
        />
      </div>
    </div>
  </el-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, Search } from '@element-plus/icons-vue'
import { getFileList, deletBigFile } from '@/api/modules/project'
import { filterCurrentPage } from '@/pages/project/calculationTracking/pageKeyword.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  projectId: { type: [String, Number], required: true },
  item: { type: Object, default: null },
  uploading: { type: Boolean, default: false },
  uploadProgress: { type: Number, default: 0 }
})

const emit = defineEmits(['update:modelValue', 'upload', 'refresh'])

const loading = ref(false)
const keyword = ref('')
const fileList = ref([])
const deletingFileId = ref(null)
const tableRef = ref(null)

/* ---------------- 分页 ---------------- */
const currentPage = ref(1)
const pageSize = ref(10)

const pagedFileList = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return fileList.value.slice(start, start + pageSize.value)
})

// 每页条数变化回到第一页
watch(pageSize, () => {
  currentPage.value = 1
})

// 数据变少时修正页码（如删除当前页最后一条）
watch(
  () => fileList.value.length,
  (len) => {
    const maxPage = Math.max(1, Math.ceil(len / pageSize.value))
    if (currentPage.value > maxPage) currentPage.value = maxPage
  }
)

/* ---------------- 汇总信息（基于全量） ---------------- */
const folderPath = computed(() => {
  const filePath = fileList.value[0]?.filePath || ''
  const index = filePath.lastIndexOf('/')
  return index > 0 ? filePath.slice(0, index + 1) : filePath
})

const formatFileDate = (value) => {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

const formatFileSize = (value) => {
  if (value === null || value === undefined || value === '') return '-'
  if (typeof value === 'string') return value
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`
}

/**
 * 收集文件行在表格中的展示文本。
 *
 * @param {object} row - 文件行
 * @returns {string[]} 文件名、创建时间、文件大小
 */
const getFileSearchTexts = (row) => [
  row?.fileName,
  formatFileDate(row?.createTime),
  formatFileSize(row?.fileSize ?? row?.size),
]

/**
 * 按搜索框过滤当前页。关键字为空白时展示整页。
 *
 * @returns {object[]} 当前页命中的文件
 */
const visibleFileList = computed(() =>
  filterCurrentPage(pagedFileList.value, keyword.value, getFileSearchTexts),
)

/**
 * 表格空状态文案。当前页有数据但关键字未命中时提示无匹配。
 *
 * @returns {string} 空状态文案
 */
const tableEmptyText = computed(() => {
  if (keyword.value.trim() && pagedFileList.value.length > 0) return '当前页无匹配结果'
  return '暂无数据'
})

const totalSize = computed(() => {
  const total = fileList.value.reduce((sum, file) => {
    const size = Number(file.fileSize ?? file.size)
    return Number.isFinite(size) ? sum + size : sum
  }, 0)
  return total ? formatFileSize(total) : '暂无数据'
})

/* ---------------- 数据加载 ---------------- */
const loadFiles = async () => {
  if (!props.item || loading.value) return
  loading.value = true
  try {
    const res = await getFileList({
      projectId: props.projectId,
      type: props.item.type
    })
    if (res.code === 200) {
      fileList.value = Array.isArray(res.data) ? res.data : []
    } else {
      ElMessage.error(res.msg || '获取文件列表失败')
    }
  } catch (error) {
    ElMessage.error(error?.message || '获取文件列表失败')
  } finally {
    loading.value = false
  }
}

/* ---------------- 删除 ---------------- */
const handleDelete = async (file) => {
  try {
    await ElMessageBox.confirm(
      `确定删除文件“${file.fileName}”吗？`,
      '删除确认',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }

  deletingFileId.value = file.id
  try {
    const res = await deletBigFile(file.id)
    if (res.code !== 200) {
      ElMessage.error(res.msg || '删除文件失败')
      return
    }
    ElMessage.success('删除成功')
    await loadFiles()
    emit('refresh')
  } catch (error) {
    ElMessage.error(error?.message || '删除文件失败')
  } finally {
    deletingFileId.value = null
  }
}

/* ---------------- 弹窗打开 / 尺寸修正 ---------------- */
const handleDialogOpened = () => {
  // 百分比高度场景下，打开后让表格重新计算布局，避免表头/表体错位
  tableRef.value?.doLayout?.()
}

watch(
  () => [props.modelValue, props.item?.key, props.item?.type],
  ([visible]) => {
    if (visible) {
      currentPage.value = 1
      keyword.value = ''
      loadFiles()
    }
  },
  { immediate: true }
)

defineExpose({ refresh: loadFiles })
</script>

<style scoped>
.toolbar-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
}

.file-keyword-input {
  width: 200px;
}

.file-keyword-input :deep(.el-input__wrapper) {
  height: 28px;
}

.table-empty {
  color: #909399;
}

/* ================= 弹窗：固定尺寸，内部纵向 flex ================= */
:deep(.file-manager-dialog) {
  /* 固定宽高（top="8vh" 控制纵向位置） */
  width: 1000px;
  height: 640px;
  /* 小屏保护 */
  max-width: 94vw;
  max-height: calc(100vh - 16vh);
  margin-bottom: 0;

  display: flex;
  flex-direction: column;
  overflow: hidden;
}

:deep(.file-manager-dialog .el-dialog__header) {
  flex: 0 0 auto;
  margin-right: 0;
  padding: 16px 20px 12px;
}

:deep(.file-manager-dialog .el-dialog__body) {
  flex: 1;
  min-height: 0; /* 关键：允许内部滚动 */
  display: flex;
  flex-direction: column;
  padding: 0 20px 16px;
  overflow: hidden; /* 弹窗本身不滚动 */
}

/* 弹窗内容：工具条 / 表格 / 分页 */
.file-dialog {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* ================= 工具条 ================= */
.file-dialog-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}

.file-summary {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 18px;
  color: #606266;
  font-size: 13px;
}

.folder-path {
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #303133;
}

.dialog-refresh-icon {
  color: #c0c4cc;
  cursor: pointer;
}
.dialog-refresh-icon:hover {
  color: #2776ff;
}
.dialog-refresh-icon.spinning {
  animation: spin 1s linear infinite;
}

.dialog-upload-btn {
  flex: 0 0 auto;
  height: 28px;
  padding: 0 12px;
  border: 1px solid #2776ff;
  border-radius: 4px;
  background: #fff;
  color: #2776ff;
  cursor: pointer;
}
.dialog-upload-btn:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

/* ================= 表格区（唯一滚动区） ================= */
.file-dialog-table {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.file-manager-table {
  width: 100%;
  height: 100%;
}

/* ================= 分页 ================= */
.file-dialog-pagination {
  flex: 0 0 auto;
  display: flex;
  justify-content: flex-end;
  padding-top: 12px;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to   { transform: rotate(360deg); }
}
</style>