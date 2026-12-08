<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getTimeLineData } from '@/api/modules/pointcloud'

defineOptions({ name: 'ConstructionTimeline' })

const props = defineProps({
  /** 项目 ID */
  projectId: { type: String, default: '' },
  /** 是否处于激活状态：激活时懒加载首帧，取消激活时暂停播放 */
  active: { type: Boolean, default: false },
  /** 移动端布局（底部让出图层面板 42vh） */
  isMobile: { type: Boolean, default: false },
})

const emit = defineEmits(['snapshot-change', 'progress-position', 'timeline-hover'])

/** 每帧播放间隔（ms） */
const PLAY_INTERVAL = 2000

const snapshotData = ref([])
const dataDates = ref(new Set())
const timelineLoaded = ref(false)
const timelineLoading = ref(false)
const currentIndex = ref(0)
const isPlaying = ref(false)

let playTimer = null
/** 请求序号，丢弃过期响应（快速拖动 / 播放并发） */
let requestSeq = 0

const availableDates = computed(() => [...dataDates.value].sort())
const totalDays = computed(() => Math.max(availableDates.value.length - 1, 0))
const currentDate = computed(() => availableDates.value[currentIndex.value] || '')
const timelinePercent = computed(() => (
  totalDays.value > 0 ? (currentIndex.value / totalDays.value) * 100 : 0
))

/* ---------- 悬停 popup ---------- */
const rangeRef = ref(null)
const timelineBarRef = ref(null)
const hoverIndex = ref(-1)
const hoverRatio = ref(0)

const hoverDate = computed(() => {
  if (hoverIndex.value < 0) return ''
  return availableDates.value[hoverIndex.value] || ''
})

const hoverLeft = computed(
  () => `calc(7px + ${hoverRatio.value} * (100% - 14px))`
)

/* ---------- 日历 ---------- */
const calendarRef = ref(null)
const calendarOpen = ref(false)
/** 日历当前展示的月份（每月 1 号） */
const calendarViewDate = ref(new Date())
const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

const calendarTitle = computed(() => {
  const d = calendarViewDate.value
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
})

/** 周一开头的日历格子，非当月补位，范围外禁用 */
const calendarCells = computed(() => {
  const base = calendarViewDate.value
  const year = base.getFullYear()
  const month = base.getMonth()
  const firstDay = new Date(year, month, 1)
  const offset = (firstDay.getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const total = Math.ceil((offset + daysInMonth) / 7) * 7
  const todayStr = formatDate(new Date())

  const cells = []
  for (let i = 0; i < total; i++) {
    const d = new Date(year, month, 1 - offset + i)
    const dateStr = formatDate(d)
    cells.push({
      date: dateStr,
      day: d.getDate(),
      inMonth: d.getMonth() === month,
      disabled: d.getMonth() !== month || !dataDates.value.has(dateStr),
      isToday: dateStr === todayStr,
      isActive: dateStr === currentDate.value,
      hasData: d.getMonth() === month && dataDates.value.has(dateStr),
    })
  }
  return cells
})

const canPrevMonth = computed(() => canGoMonth(-1))
const canNextMonth = computed(() => canGoMonth(1))

/**
 * 目标月份是否与可选范围有交集。
 *
 * @param {number} step - -1 上一月，1 下一月
 * @returns {boolean}
 */
function canGoMonth(step) {
  const base = calendarViewDate.value
  const target = new Date(base.getFullYear(), base.getMonth() + step, 1)
  const monthStart = formatDate(target)
  const monthEnd = formatDate(
    new Date(target.getFullYear(), target.getMonth() + 1, 0)
  )
  return availableDates.value.some((date) => date >= monthStart && date <= monthEnd)
}

function goMonth(step) {
  if (!canGoMonth(step)) return
  const base = calendarViewDate.value
  calendarViewDate.value = new Date(
    base.getFullYear(),
    base.getMonth() + step,
    1
  )
}

function toggleCalendar() {
  if (calendarOpen.value) closeCalendar()
  else openCalendar()
}

function openCalendar() {
  if (!availableDates.value.length) return
  // 打开时定位到当前日期所在月份
  const d = parseDate(currentDate.value)
  calendarViewDate.value = new Date(d.getFullYear(), d.getMonth(), 1)
  calendarOpen.value = true
  nextTick(() => {
    document.addEventListener('pointerdown', onDocPointerdown)
    document.addEventListener('keydown', onDocKeydown)
  })
}

function closeCalendar() {
  if (!calendarOpen.value) return
  calendarOpen.value = false
  document.removeEventListener('pointerdown', onDocPointerdown)
  document.removeEventListener('keydown', onDocKeydown)
}

function onDocPointerdown(event) {
  if (calendarRef.value && !calendarRef.value.contains(event.target)) {
    closeCalendar()
  }
}

function onDocKeydown(event) {
  if (event.key === 'Escape') closeCalendar()
}

/**
 * 点击日历某一天：跳到该帧并发请求快照。
 *
 * @param {{ date: string, disabled: boolean }} cell - 日历格子
 * @returns {void}
 */
function selectDate(cell) {
  if (cell.disabled) return
  if (isPlaying.value) stopPlay()
  const idx = availableDates.value.indexOf(cell.date)
  if (idx < 0) return
  currentIndex.value = idx
  requestSnapshot(cell.date)
  closeCalendar()
}

/* ---------- 日期工具 ---------- */
function parseDate(str) {
  const [y, m, d] = str.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function formatDate(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * 请求某天的施工快照。不传 date 时后端默认今天。
 *
 * @param {string} [date] - yyyy-MM-dd
 * @returns {Promise<void>}
 */
async function requestSnapshot(date) {
  if (!props.projectId) return
  const seq = ++requestSeq
  timelineLoading.value = true
  try {
    const params = { id: props.projectId }
    if (date) params.time = date
    const res = await getTimeLineData(params)
    if (seq !== requestSeq) return
    if (res.code === 200 && res.data) {
      const { date: respDate, dimensions, dataDates: respDataDates } = res.data
      timelineLoaded.value = true
      snapshotData.value = dimensions ?? []
      dataDates.value = new Set(Array.isArray(respDataDates) ? respDataDates : [])
      // 首次进入施工进度页时定位到最新的有效施工日期；
      // 用户拖动或选择日期后，则保持请求的目标日期。
      const targetDate = date || availableDates.value[availableDates.value.length - 1] || respDate
      const targetDateIndex = availableDates.value.indexOf(targetDate)
      if (targetDateIndex >= 0) {
        currentIndex.value = targetDateIndex
        if (!date && targetDate !== respDate) {
          await requestSnapshot(targetDate)
          return
        }
      } else if (availableDates.value.length) {
        currentIndex.value = availableDates.value.length - 1
      }
      emit('snapshot-change', {
        date: respDate || targetDate || '',
        dimensions: snapshotData.value,
      })
    } else {
      console.warn('施工时间轴接口异常：', res.msg)
    }
  } catch (error) {
    if (seq === requestSeq) console.error('施工时间轴请求失败：', error)
  } finally {
    if (seq === requestSeq) timelineLoading.value = false
  }
}

/* ---------- 播放控制 ---------- */
function clearPlayTimer() {
  if (playTimer) {
    clearTimeout(playTimer)
    playTimer = null
  }
}

/** 递归 setTimeout：等上一帧请求完成后再排下一帧，避免请求堆积 */
function scheduleNext() {
  clearPlayTimer()
  playTimer = setTimeout(async () => {
    if (!isPlaying.value) return
    if (currentIndex.value >= totalDays.value) {
      stopPlay()
      return
    }
    currentIndex.value += 1
    await requestSnapshot(currentDate.value)
    if (isPlaying.value) scheduleNext()
  }, PLAY_INTERVAL)
}

function startPlay() {
  if (!availableDates.value.length) return
  if (currentIndex.value >= totalDays.value) currentIndex.value = 0
  isPlaying.value = true
  scheduleNext()
}

function stopPlay() {
  isPlaying.value = false
  clearPlayTimer()
}

function togglePlay() {
  if (isPlaying.value) stopPlay()
  else startPlay()
}

/* ---------- 拖动 ---------- */
/** 拖动中：只更新 UI，不发请求；同时暂停播放 */
function onRangeInput(event) {
  const idx = Number(event.target.value)
  if (!Number.isFinite(idx)) return
  if (isPlaying.value) stopPlay()
  currentIndex.value = idx
}

/** 松开（或键盘确认）：才真正请求快照 */
function onRangeChange(event) {
  const idx = Number(event.target.value)
  if (!Number.isFinite(idx) || !timelineLoaded.value) return
  currentIndex.value = idx
  requestSnapshot(currentDate.value)
}

/** 将工作量面板锚定到时间轴当前进度点的正上方。 */
async function emitProgressPosition() {
  await nextTick()
  const el = rangeRef.value
  if (!el || !props.active) return
  const rect = el.getBoundingClientRect()
  const barRect = timelineBarRef.value?.getBoundingClientRect()
  const ratio = totalDays.value > 0 ? currentIndex.value / totalDays.value : 0
  const inset = 7
  const left = rect.left + inset + (rect.width - inset * 2) * ratio
  emit('progress-position', { left, top: barRect?.top ?? rect.top })
}

/* ---------- 悬停 ---------- */
function onRangeMove(event) {
  const el = rangeRef.value
  if (!el || totalDays.value <= 0) return
  const rect = el.getBoundingClientRect()
  const ratio = Math.min(
    Math.max((event.clientX - rect.left - 7) / (rect.width - 14), 0),
    1
  )
  hoverRatio.value = ratio
  hoverIndex.value = Math.round(ratio * totalDays.value)
}

function onRangeEnter() {
  emit('timeline-hover', true)
}

function onRangeLeave() {
  hoverIndex.value = -1
  emit('timeline-hover', false)
}

/* ---------- 生命周期 ---------- */
watch(
  [currentIndex, () => props.active, timelinePercent],
  () => emitProgressPosition(),
  { flush: 'post' }
)

function onWindowResize() {
  emitProgressPosition()
}

watch(
  () => props.active,
  async (active) => {
    if (active) {
      if (!timelineLoaded.value) await requestSnapshot()
    } else {
      stopPlay()
      closeCalendar()
    }
  },
  { immediate: true }
)

onMounted(() => {
  window.addEventListener('resize', onWindowResize)
  emitProgressPosition()
})

watch(
  () => props.projectId,
  async () => {
    stopPlay()
    closeCalendar()
    requestSeq++
    timelineLoaded.value = false
    snapshotData.value = []
    dataDates.value = new Set()
    currentIndex.value = 0
    if (props.active) await requestSnapshot()
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('resize', onWindowResize)
  stopPlay()
  closeCalendar()
})

/** 供父组件手动刷新（例如项目切换后） */
function reload() {
  timelineLoaded.value = false
  if (props.active) requestSnapshot()
}

defineExpose({ reload, play: startPlay, pause: stopPlay })
</script>

<template>
  <transition name="fade">
    <div
      v-if="active"
      ref="timelineBarRef"
      :class="['timeline-bar', { 'is-mobile': isMobile }]"
      :style="{ '--progress': timelinePercent + '%' }"
    >
      <button
        type="button"
        class="timeline-play"
        :disabled="totalDays <= 0"
        :aria-label="isPlaying ? '暂停' : '播放'"
        @click="togglePlay"
      >
        <svg v-if="!isPlaying" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <path d="M8 5v14l11-7z" />
        </svg>
        <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
        </svg>
      </button>

      <div class="timeline-main">
        <div class="timeline-head">
          <span class="timeline-title">施工时间轴</span>
          <span class="timeline-current">{{ currentDate || '--' }}</span>
          <span class="timeline-count">
            {{ availableDates.length ? currentIndex + 1 : 0 }}/{{ availableDates.length }}
          </span>
        </div>

        <div
          class="timeline-range-wrap"
          @mouseenter="onRangeEnter"
          @mousemove="onRangeMove"
          @mouseleave="onRangeLeave"
        >
          <input
            ref="rangeRef"
            class="timeline-range"
            type="range"
            min="0"
            :max="totalDays"
            step="1"
            :value="currentIndex"
            :disabled="totalDays <= 0"
            @input="onRangeInput"
            @change="onRangeChange"
          />
          <div
            v-if="hoverIndex >= 0"
            class="timeline-popup"
            :style="{ left: hoverLeft }"
          >
            {{ hoverDate }}
          </div>
        </div>

        <div class="timeline-scale">
          <span>{{ availableDates[0] || '--' }}</span>
          <span>{{ availableDates[availableDates.length - 1] || '--' }}</span>
        </div>
      </div>

      <!-- 日历入口 -->
      <div ref="calendarRef" class="timeline-calendar">
        <button
          type="button"
          class="timeline-cal-btn"
          :disabled="!availableDates.length"
          aria-label="选择日期"
          @click="toggleCalendar"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2" stroke-linecap="round"
            stroke-linejoin="round">
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M3 10h18M8 3v4M16 3v4" />
          </svg>
        </button>

        <transition name="fade">
          <div v-if="calendarOpen" class="calendar-pop">
            <header class="calendar-head">
              <button
                type="button"
                class="calendar-nav"
                :disabled="!canPrevMonth"
                aria-label="上一月"
                @click="goMonth(-1)"
              >‹</button>
              <b>{{ calendarTitle }}</b>
              <button
                type="button"
                class="calendar-nav"
                :disabled="!canNextMonth"
                aria-label="下一月"
                @click="goMonth(1)"
              >›</button>
            </header>

            <div class="calendar-week">
              <span v-for="w in WEEK_LABELS" :key="w">{{ w }}</span>
            </div>

            <div class="calendar-grid">
              <button
                v-for="cell in calendarCells"
                :key="cell.date"
                type="button"
                :class="[
                  'calendar-cell',
                  {
                    'is-out': !cell.inMonth,
                    'is-today': cell.isToday,
                    'is-active': cell.isActive,
                  'has-data': cell.hasData,
                  },
                ]"
                :disabled="cell.disabled"
                @click="selectDate(cell)"
              >
                {{ cell.day }}
              </button>
            </div>
          </div>
        </transition>
      </div>
    </div>
  </transition>
</template>

<style scoped>
.timeline-bar {
  position: fixed;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  z-index: 570;
  display: flex;
  align-items: center;
  gap: 12px;
  width: min(760px, calc(100% - 2 * var(--hud-left, 16px)));
  padding: 12px 16px;
  box-sizing: border-box;
  border-radius: 12px;
  color: #0b1a2c;
  font-family: 'PingFang SC', 'PingFangSC', 'Microsoft YaHei', sans-serif;
  background: linear-gradient(
    180deg,
    rgba(225, 239, 255, 0.85) 0%,
    rgba(159, 202, 253, 0.92) 100%
  );
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.45),
    0 8px 20px rgba(18, 70, 150, 0.16);
  backdrop-filter: blur(13.59px);
  pointer-events: auto;
}

.timeline-play {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: linear-gradient(180deg, #5aa4ff 0%, #2f78f2 100%);
  color: #fff;
  cursor: pointer;
  flex-shrink: 0;
  box-shadow: inset 0 1px 0 rgba(150, 205, 252, 0.55);
  transition: filter 0.15s;
}
.timeline-play:hover:not(:disabled) { filter: brightness(1.08); }
.timeline-play:disabled { opacity: 0.5; cursor: not-allowed; }

.timeline-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.timeline-head {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  line-height: 16px;
}
.timeline-title { color: #3a4553; font-weight: 500; }
.timeline-current {
  color: #1169f5;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.timeline-count {
  margin-left: auto;
  color: #3a4553;
  font-variant-numeric: tabular-nums;
}

.timeline-range-wrap {
  position: relative;
  padding: 10px 0;
  margin: -10px 0;
}

.timeline-range {
  display: block;
  width: 100%;
  height: 4px;
  margin: 0;
  appearance: none;
  -webkit-appearance: none;
  border-radius: 2px;
  outline: none;
  cursor: pointer;
  background: linear-gradient(
    90deg,
    #2f78f2 0%,
    #5aa4ff var(--progress, 0%),
    rgba(57, 67, 78, 0.18) var(--progress, 0%),
    rgba(57, 67, 78, 0.18) 100%
  );
}
.timeline-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid #2f78f2;
  box-shadow: 0 1px 4px rgba(18, 70, 150, 0.35);
  cursor: pointer;
}
.timeline-range::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid #2f78f2;
  cursor: pointer;
}
.timeline-range:disabled { cursor: not-allowed; opacity: 0.6; }

.timeline-popup {
  position: absolute;
  bottom: 16px;
  transform: translateX(-50%);
  padding: 5px 8px;
  border-radius: 6px;
  background: rgba(20, 40, 75, 0.92);
  color: #fff;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
  z-index: 2;
}
.timeline-popup::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -4px;
  width: 8px;
  height: 8px;
  transform: translateX(-50%) rotate(45deg);
  background: inherit;
}

.timeline-scale {
  display: flex;
  justify-content: space-between;
  color: #3a4553;
  font-size: 11px;
  line-height: 14px;
  font-variant-numeric: tabular-nums;
}

/* ---------------- 日历 ---------------- */
.timeline-calendar {
  position: relative;
  flex-shrink: 0;
}

.timeline-cal-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid rgba(70, 140, 230, 0.35);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.55);
  color: #1a56c4;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.timeline-cal-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.85);
  border-color: rgba(70, 140, 230, 0.6);
}
.timeline-cal-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.calendar-pop {
  position: absolute;
  right: 0;
  bottom: calc(100% + 10px);
  z-index: 10;
  width: 252px;
  padding: 12px;
  box-sizing: border-box;
  border-radius: 10px;
  background: rgba(242, 248, 255, 0.97);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.7),
    0 10px 28px rgba(18, 70, 150, 0.24);
  backdrop-filter: blur(12px);
  color: #0b1a2c;
}

.calendar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.calendar-head b {
  font-size: 13px;
  font-weight: 600;
  color: #1a2635;
}

.calendar-nav {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #2f78f2;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s;
}
.calendar-nav:hover:not(:disabled) { background: rgba(47, 120, 242, 0.12); }
.calendar-nav:disabled { color: #b6bfc9; cursor: not-allowed; }

.calendar-week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  margin-bottom: 4px;
  color: #3a4553;
  font-size: 11px;
  text-align: center;
}

.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
}

.calendar-cell {
  position: relative;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #1a2635;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}
.calendar-cell:hover:not(:disabled):not(.is-active) {
  background: rgba(47, 120, 242, 0.14);
}
.calendar-cell.is-out { color: #9aa5b1; }
.calendar-cell.is-today { box-shadow: inset 0 0 0 1px #2f78f2; }
.calendar-cell.is-active {
  background: linear-gradient(180deg, #5aa4ff 0%, #2f78f2 100%);
  color: #fff;
  font-weight: 600;
}
.calendar-cell.has-data::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 2px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #16a34a;
  transform: translateX(-50%);
}
.calendar-cell:disabled {
  color: #c3cbd4;
  cursor: not-allowed;
  box-shadow: none;
}

.fade-enter-active,
.fade-leave-active { transition: opacity 0.18s; }
.fade-enter-from,
.fade-leave-to { opacity: 0; }

/* 移动端：与 42vh 图层面板对齐，放在面板上方 */
.timeline-bar.is-mobile {
  left: 12px;
  right: 12px;
  bottom: calc(42vh + 12px);
  transform: none;
  width: auto;
  padding: 10px 12px;
}
.timeline-bar.is-mobile .calendar-pop {
  width: min(252px, calc(100vw - 48px));
}
</style>