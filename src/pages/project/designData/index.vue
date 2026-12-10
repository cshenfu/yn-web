<template>
  <div class="design-data-page">
    <div class="form-panel map-side-panel" :class="{ collapsed: isCollapsed }">
      <SideCollapseBtn :collapsed="isCollapsed" @toggle="toggleCollapse" />

      <div class="breadcrumb">
        <span class="breadcrumb-link" @click="goProjectManage">项目管理</span>
        <span class="separator">/</span>
        <span>{{ projectName }}</span>
      </div>

      <div class="form-wrapper">
        <h2 class="form-title">设计数据</h2>

        <div class="tab-buttons">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            class="tab-btn"
            :class="{ active: activeTab === tab.key }"
            @click="handleTabSwitch(tab.key)"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- 说明 -->
        <div class="tip-text">
          说明：设计数据目录及文件格式要求，详见
          <span class="tip-link" @click="handleViewRequirement">设计数据要求</span>。
        </div>

        <div class="tab-content">
          <RoadTab
            v-if="activeTab === 'road'"
            ref="tabRef"
            :project-id="projectId"
          />
          <FanBaseTab
            v-else-if="activeTab === 'fanBase'"
            ref="tabRef"
            :project-id="projectId"
          />
          <LiftingTab
            v-else-if="activeTab === 'liftingPlatform'"
            ref="tabRef"
            :project-id="projectId"
          />
          <SubstationTab
            v-else-if="activeTab === 'substation'"
            ref="tabRef"
            :project-id="projectId"
          />
        </div>

        <div class="form-actions">
          <el-button @click="handleCancel">取消</el-button>
          <el-button type="primary" @click="handleSave" :disabled="uploadDisabled">保存</el-button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ariaProps, ElMessageBox } from 'element-plus'
import SideCollapseBtn from '@/components/side-collapse-btn/index.vue'
import { useSharedCesiumMap } from '@/composables/useSharedCesiumMap'
import RoadTab from './tabs/RoadTab.vue'
import FanBaseTab from './tabs/FanBaseTab.vue'
import LiftingTab from './tabs/LiftingTab.vue'
import SubstationTab from './tabs/SubstationTab.vue'

defineOptions({ name: 'designData' })

const route = useRoute()
const router = useRouter()
const { resizeMapViewSoon } = useSharedCesiumMap()
const isCollapsed = ref(false)
const projectName = computed(() => route.query.projectName || '项目详情')
const projectId = computed(() => route.query.projectId || '')
const uploadDisabled = computed(() => {
  console.log(tabRef.value)
  return tabRef.value?.isUploading ?? false
})
const tabs = [
  { key: 'road', label: '道路' },
  { key: 'fanBase', label: '风机基础' },
  { key: 'liftingPlatform', label: '吊装平台' },
  { key: 'substation', label: '升压站' }
]

const activeTab = ref('road')
const tabRef = ref(null)


// const getInfo = async() =>{
//   try{
//     const res = await api
//   }
// } 

const handleTabSwitch = async (newTabKey) => {
  if (newTabKey === activeTab.value) return

  const currentTab = tabRef.value
  if (currentTab?.isDirty) {
    try {
      await ElMessageBox.confirm(
        '当前内容尚未保存，是否先保存再切换？',
        '提示',
        {
          confirmButtonText: '保存并切换',
          cancelButtonText: '不保存，直接切换',
          distinguishCancelAndClose: true,
          type: 'warning'
        }
      )
      // 用户点"保存并切换"
      const ok = await currentTab.save()
      if (!ok) return // 校验未通过，留在当前 tab
    } catch (action) {
      if (action === 'cancel') {
        // 用户点"不保存，直接切换"，清除 dirty 标记
        currentTab.reset()
      } else {
        // 用户点右上角关闭，留在当前 tab
        return
      }
    }
  }

  activeTab.value = newTabKey
}

const handleSave = async () => {
  const ok = await tabRef.value?.save()
  console.log(ok)
  // if (ok) {
  //   router.push('/projectManage')
  // }
}

const handleCancel = () => {
  router.push('/projectManage')
}

const handleViewRequirement = () => {
  window.open('/modelTemplate/项目设计数据处理规范.pdf', '_blank', 'noopener,noreferrer')
}

const toggleCollapse = () => {
  isCollapsed.value = !isCollapsed.value
  resizeMapViewSoon()
}

const goProjectManage = () => {
  router.push('/projectManage')
}
</script>

<style scoped>
.design-data-page {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: clip;
  pointer-events: none;
  background: transparent;
}

.form-panel {
  pointer-events: auto;
  position: absolute;
  left: 0;
  top: 0;
  z-index: 20;
  width: 750px;
  height: 100%;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 4px 0 18px rgba(0, 0, 0, 0.14);
  transition: transform 0.25s ease, box-shadow 0.25s ease;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}

.form-panel.collapsed {
  transform: translateX(-100%);
  box-shadow: none;
}

.breadcrumb {
  flex-shrink: 0;
  height: 52px;
  padding: 0 28px;
  display: flex;
  align-items: center;
  font-size: 14px;
  color: #606266;
  box-sizing: border-box;
}

.breadcrumb-link {
  color: #acacac;
  cursor: pointer;
}

.breadcrumb-link:hover {
  color: #303133;
}

.separator {
  margin: 0 8px;
  color: #c0c4cc;
}

.form-wrapper {
  flex: 1;
  overflow-y: auto;
  padding: 0 28px 20px;
  box-sizing: border-box;
}

.form-title {
  margin: 16px 0 20px;
  text-align: center;
  font-size: 22px;
  font-weight: 600;
  color: #303133;
}

.tab-buttons {
  display: flex;
  gap: 12px;
  margin-bottom: 20px;
}

.tab-btn {
  flex: 1;
  height: 40px;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  background: #f5f7fa;
  color: #606266;
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s;
}

.tab-btn:hover {
  border-color: #409eff;
  color: #409eff;
}

.tab-btn.active {
  background: #409eff;
  border-color: #409eff;
  color: #ffffff;
  font-weight: 500;
}

.tip-text {
  margin: -6px 0 16px;
  font-size: 13px;
  color: #909399;
  line-height: 1.6;
}

.tip-link {
  color: #2776ff;
  cursor: pointer;
}
.tip-link:hover {
  text-decoration: underline;
}

.tab-content {
  min-height: 100px;
}

.form-actions {
  margin-top: 24px;
  display: flex;
  justify-content: center;
  gap: 16px;
  padding-bottom: 20px;
}
</style>
