<script setup>
import { computed } from 'vue'

const props = defineProps({
  date: { type: String, default: '' },
  dimensions: { type: Array, default: () => [] },
  position: { type: Object, default: () => ({ left: 0, top: 0 }) },
})

const DOMAIN_ORDER = [
  { type: 1, name: '道路' },
  { type: 2, name: '风机基础' },
  { type: 3, name: '吊装平台' },
  { type: 4, name: '升压站' },
]

const groups = computed(() => DOMAIN_ORDER.map((domain) => {
  const source = props.dimensions.find((item) => Number(item?.dimensionType) === domain.type)
  const items = Array.isArray(source?.items) ? source.items : []
  return { ...domain, name: source?.dimensionName || domain.name, items }
}))

const anchorStyle = computed(() => ({
  '--anchor-left': `${Number(props.position?.left) || 0}px`,
  top: `${Number(props.position?.top) || 0}px`,
}))

const displayDate = computed(() => {
  if (!props.date) return '日期待加载'
  const matched = props.date.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return matched ? `${matched[1]}年${Number(matched[2])}月${Number(matched[3])}日` : props.date
})
</script>

<template>
  <section class="workload-card" :style="anchorStyle" aria-label="施工工作量">
    <header class="workload-head">
      <div class="workload-date">{{ displayDate }}</div>
    </header>

    <div class="workload-groups">
      <section v-for="group in groups" :key="group.type" class="workload-group">
        <div class="group-title">{{ group.name }}</div>
        <div v-if="!group.items.length" class="group-empty">无施工数据</div>
        <div v-else class="group-items">
          <div v-for="(item, index) in group.items" :key="`${item.name}-${index}`" class="workload-item">
            <span class="item-name" :title="item.name">{{ item.name }}</span>
            <span v-if="item.processName" class="item-process" :title="item.processName">{{ item.processName }}</span>
            <span
              v-if="item.status"
              :class="['item-status', item.status === '完工' ? 'is-done' : item.status === '施工中' ? 'is-doing' : 'is-other']"
            >
              {{ item.status }}
            </span>
          </div>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.workload-card {
  position: fixed;
  top: 0;
  left: min(max(150px, var(--anchor-left)), calc(100vw - 150px));
  transform: translate(-50%, calc(-100% - 12px));
  z-index: 565;
  display: flex;
  flex-direction: column;
  width: min(300px, calc(100vw - 32px));
  max-height: calc(100vh - 180px);
  overflow: hidden;
  border: 1px solid rgba(70, 140, 230, 0.28);
  border-radius: 14px;
  color: #081422;
  font-family: 'PingFang SC', 'PingFangSC', 'Microsoft YaHei', sans-serif;
  background: linear-gradient(180deg, rgba(225, 239, 255, 0.9), rgba(159, 202, 253, 0.94));
  box-shadow: inset 0 1px 0 rgba(255,255,255,.55), 0 8px 22px rgba(18,70,150,.18);
  backdrop-filter: blur(12px);
  pointer-events: auto;
}
.workload-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 38px;
  padding: 0 12px;
  border-bottom: 1px solid rgba(0,82,217,.13);
}
.workload-date {
  font-size: 13px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.workload-tag {
  flex-shrink: 0;
  padding: 2px 6px;
  border-radius: 8px;
  background: rgba(255,255,255,.55);
  color: #52657d;
  font-size: 10px;
  line-height: 14px;
}
.workload-groups {
  min-height: 0;
  overflow-y: auto;
  padding: 4px 12px 8px;
}
.workload-groups::-webkit-scrollbar { width: 3px; }
.workload-groups::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: rgba(47,120,242,.28);
}
.workload-group + .workload-group {
  border-top: 1px solid rgba(0,82,217,.12);
}
.group-title {
  padding: 6px 0 3px;
  color: #1a56a5;
  font-size: 11px;
  font-weight: 600;
  line-height: 15px;
}
.group-items {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.workload-item {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 21px;
  min-width: 0;
  font-size: 11px;
  line-height: 15px;
}
.item-name {
  flex-shrink: 0;
  max-width: 118px;
  overflow: hidden;
  color: #253448;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item-process {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: #52657d;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item-status {
  flex-shrink: 0;
  margin-left: auto;
  font-size: 10px;
  white-space: nowrap;
}
.item-status.is-done { color: #159b68; }
.item-status.is-doing { color: #c98512; }
.item-status.is-other { color: #7b8795; }
.group-empty {
  padding: 1px 0 5px;
  color: #8995a3;
  font-size: 11px;
  line-height: 17px;
}
@media (max-width: 640px) {
  .workload-card {
    left: min(max(135px, var(--anchor-left)), calc(100vw - 135px));
    transform: translate(-50%, calc(-100% - 8px));
    width: min(270px, calc(100vw - 20px));
    max-height: 32vh;
    border-radius: 12px;
  }
  .workload-head { min-height: 34px; padding: 0 10px; }
  .workload-groups { padding: 3px 10px 6px; }
}
</style>
