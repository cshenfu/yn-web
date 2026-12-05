<template>
  <div class="overview-hero">
    <div class="overview-hero__space"></div>

    <section class="overview-hero__content">
      <div class="overview-hero__stack">
        <div class="overview-hero__eyebrow">
          <span></span>
          NEW ENERGY · DIGITAL SUPERVISION
        </div>
        <h1><em>风电场施工数字孪生平台1</em></h1>
        <p>
          聚焦风电场建设过程的数字化管理，通过融合设计数据、施工数据、空间地理数据、点云及现场影像数据，构建与实际风电场同步的数字孪生场景。平台围绕道路、风机基础、吊装平台、升压站核心工程实体，实现施工过程可视化、工程数据标准化以及设计与实际施工情况智能比对，直观掌握项目建设进度、工程量、施工质量及关键指标，实现“一张图看全场、一套数据管工程”。
        </p>
        <div class="overview-hero__actions">
          <button
            type="button"
            class="overview-hero__secondary"
            @click="$emit('start')"
          >
            ▶&nbsp; 开始使用
          </button>
        </div>
        <div class="overview-hero__metrics">
          <span><b>24h</b> 实时监测</span>
          <span><b>AI</b> 智能分析</span>
          <span><b>360°</b> 全程追溯</span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
defineEmits(['start'])
</script>

<style scoped>
.overview-hero {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: #f5f8ff;
  isolation: isolate;
}

.overview-hero__space {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background: linear-gradient(
    90deg,
    rgba(1, 5, 13, 0.72) 0%,
    rgba(1, 6, 16, 0.48) 52%,
    rgba(0, 3, 10, 0.16) 100%
  );
}

.overview-hero__content {
  position: relative;
  z-index: 2;
  display: flex;
  justify-content: center;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 23% 36px 40px 48px;
  text-align: left;
}

.overview-hero__stack {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: max-content;
  max-width: 100%;
}

.overview-hero__eyebrow {
  display: flex;
  align-items: center;
  gap: 10px;
  color: #4be1ff;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.09em;
}

.overview-hero__eyebrow span {
  flex: none;
  width: 32px;
  height: 2px;
  background: #25dfff;
  box-shadow: 0 0 12px #1bbfff;
}

.overview-hero__content h1 {
  margin: 24px 0 20px;
  color: #fff;
  font-size: clamp(28px, 3.2vw, 48px);
  font-weight: 800;
  letter-spacing: 0;
  line-height: 1.08;
  white-space: nowrap;
}

.overview-hero__content h1 em {
  color: #3d8cff;
  font-style: normal;
  text-shadow: 0 0 30px rgba(42, 128, 255, 0.45);
}

.overview-hero__content p {
  width: 0;
  min-width: 100%;
  max-width: 520px;
  margin: 0;
  color: rgba(224, 235, 255, 0.72);
  font-size: 14px;
  line-height: 2;
}

.overview-hero__actions {
  display: flex;
  margin-top: 27px;
}

.overview-hero__actions button {
  margin: 0;
  height: 38px;
  min-width: 82px;
  padding: 0 14px;
  border-radius: 7px;
  color: #fff;
  cursor: pointer;
  font-size: 13px;
}

.overview-hero__secondary {
  border: 1px solid rgba(190, 213, 255, 0.32);
  background: rgba(255, 255, 255, 0.08);
}

.overview-hero__metrics {
  display: flex;
  gap: 20px;
  margin-top: 29px;
  color: rgba(221, 233, 255, 0.6);
  font-size: 11px;
}

.overview-hero__metrics span {
  display: flex;
  align-items: baseline;
  gap: 5px;
}

.overview-hero__metrics b {
  color: #eaf3ff;
  font-size: 16px;
}
</style>
