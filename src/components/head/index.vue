<template>
    <div class="head">
        <!-- <img src="../../assets/img/login/login-logo.png" alt=""> -->
        <div class="head-set">
            <span>风电场施工数字孪生平台1</span>
            <div class="btn-box">
                <button class="btn-item">数据总览</button>
                <button class="btn-item">道路工程</button>
                <button class="btn-item">风机基础</button>
                <button class="btn-item">吊装平台</button>
                <button class="btn-item">升压站</button>
            </div>
        </div>
    </div>

</template>

<script setup>

</script>

<style scoped>
.head {
  width: 100%;
  height: 72px;
  background-color: #1677ff; /* 顶部蓝色背景 */
  display: flex;
  align-items: flex-end;
  box-sizing: border-box;
  position: absolute;
  left: 0;
  top: 0;
  z-index: 100;
}

.logo {
  height: 50px;
  object-fit: contain;
  z-index: 10;
}

/* 核心：白色半透明 + 左侧圆滑梯形 */
.head-set {
  height: 62px;
  flex: 1;
  margin-left: 20px;
  background: rgba(255, 255, 255, 0.85); /* 半透明白 */
  border-radius: 12px 0 0 0; /* 右侧圆角，左侧不留圆角 */
  
  clip-path: path('M 140,0 C 96,0 72,14 60,30 C 48,48 24,59 0,62 L 10000,62 L 10000,0 Z');

  display: flex;
  flex-direction: column;
  justify-content: center;
  padding-left: 130px;
  box-sizing: border-box;
  gap: 6px;
}

.btn-box {
  display: flex;
  gap: 12px;
}

.btn-item {
  padding: 4px 12px;
  border: none;
  border-radius: 4px;
  background: #e8f3ff;
  cursor: pointer;
  font-size: 14px;
}
.btn-item:hover {
  background: #d0e7ff;
}
</style>