<template>
  <div class="project-view">
    <template v-if="project && module">
      <section class="overview-strip">
        <div class="overview-head">
          <span class="kk-badge kk-badge-primary">{{ projectKindLabel(module.kind) }}</span>
          <code class="overview-path kk-mono">{{ store.projects.rootShort || '.' }}</code>
        </div>
        <div class="metrics">
          <div class="metric"><span>Gradle</span><strong class="kk-mono">{{ project.gradleVersion || 'Wrapper' }}</strong></div>
          <div class="metric"><span>Kotlin</span><strong class="kk-mono">{{ module.config.kotlinVersion || '—' }}</strong></div>
          <div class="metric"><span>AGP</span><strong class="kk-mono">{{ module.config.agpVersion || '—' }}</strong></div>
          <div class="metric"><span>{{ store.config.isAndroidModule ? 'SDK' : 'JVM' }}</span><strong class="kk-mono">{{ metricSdk }}</strong></div>
        </div>
      </section>

      <div class="quick-actions kk-chip-row">
        <button type="button" class="kk-chip kk-chip-sm is-active" @click="store.openCreate()"><AppIcon name="plus" :size="13" />新建项目</button>
        <button type="button" class="kk-chip kk-chip-sm" :class="{ 'is-active': !project.hasWrapper }" @click="fixWrapper"><AppIcon name="hammer" :size="13" />补齐 Wrapper</button>
        <button v-if="store.config.isAndroidModule" type="button" class="kk-chip kk-chip-sm" @click="store.environment.writeLocalSdkProperties()">
          <AppIcon name="folder" :size="13" />写入 SDK 路径
        </button>
        <button type="button" class="kk-chip kk-chip-sm" :disabled="store.exec.running" @click="store.exec.syncTasks()">
          <AppIcon name="refresh" :size="13" />同步任务
        </button>
      </div>

      <h3 class="group-caption">模块参数</h3>
      <div class="kk-row-list">
        <button type="button" class="info-row" @click="copyValue(store.config.effectivePackage || module.config.applicationId || '')">
          <span class="info-label">包名 / applicationId</span>
          <code class="info-value kk-mono">{{ store.config.effectivePackage || module.config.applicationId || '未声明' }}</code>
        </button>
        <div v-if="store.config.isAndroidModule" class="info-row info-static">
          <span class="info-label">SDK 级别</span>
          <code class="info-value kk-mono">compile {{ module.config.compileSdk || '?' }} · min {{ module.config.minSdk || '?' }} · target {{ module.config.targetSdk || '?' }}</code>
        </div>
        <div class="info-row info-static">
          <span class="info-label">Gradle 执行器</span>
          <code class="info-value kk-mono">{{ store.config.runner.display }}</code>
        </div>
        <div class="info-row info-static">
          <span class="info-label">配置文件监听</span>
          <span class="info-value-static">已自动订阅（修改脚本后自动刷新变体）</span>
        </div>
      </div>

      <template v-if="store.config.isAndroidModule">
        <div class="group-title-row">
          <h3 class="group-caption">构建类型与 Flavor</h3>
          <button type="button" class="kk-text-btn" @click="store.openBuildTypeCreator('beta')"><AppIcon name="plus" :size="13" />新增</button>
        </div>
        <div class="kk-card tag-panel">
          <div class="tag-section">
            <span class="kk-label">buildTypes（{{ module.buildTypes.length }}）</span>
            <div class="kk-chip-row">
              <button
                v-for="bt in module.buildTypes"
                :key="bt.name"
                type="button"
                class="kk-chip kk-chip-sm kk-mono"
                :class="{ 'is-active': store.config.buildType === bt.name }"
                @click="store.config.selectBuildType(bt.name)"
              >{{ bt.name }}</button>
            </div>
          </div>
          <div v-if="module.flavors.length > 0" class="tag-section flavor-section">
            <span class="kk-label">productFlavors（{{ module.flavors.length }}）</span>
            <div class="kk-chip-row">
              <span v-for="flavor in module.flavors" :key="flavor.name" class="flavor-pill kk-mono">{{ flavor.name }} <small>{{ flavor.dimension }}</small></span>
            </div>
          </div>
        </div>
      </template>

      <div class="group-title-row">
        <h3 class="group-caption">配置文件</h3>
        <span class="group-note">点击直接查看 / 编辑</span>
      </div>
      <div class="kk-row-list">
        <button v-for="file in fileItems" :key="file.key" type="button" class="kk-list-row file-row" @click="store.files.openFile(file.path, file.label)">
          <AppIcon :name="file.icon" :size="17" class="file-icon" />
          <span class="kk-list-main">
            <span class="kk-list-title">{{ file.label }}</span>
            <span class="kk-list-sub kk-mono">{{ file.sub }}</span>
          </span>
          <AppIcon name="chevron-right" :size="15" class="row-chev" />
        </button>
      </div>

      <div class="group-title-row">
        <h3 class="group-caption">Gradle 任务库</h3>
        <button type="button" class="kk-text-btn" @click="store.openTasks()">打开<AppIcon name="chevron-right" :size="13" /></button>
      </div>
      <button type="button" class="task-teaser" @click="store.openTasks()">
        <div class="teaser-text">
          <strong>{{ store.config.selectedTasks.length > 0 ? `已同步 ${store.config.selectedTasks.length} 个任务` : '浏览 assemble、bundle、test 与自定义任务' }}</strong>
          <span>{{ store.config.selectedTasks.length > 0 ? teaserTasks : '运行 tasks --all 或静态扫描后，可按关键字筛选并一键填入执行区' }}</span>
        </div>
        <AppIcon name="chevron-right" :size="17" />
      </button>
    </template>

    <div v-else class="kk-card kk-empty">
      <AppIcon name="folder" :size="28" />
      <strong>尚未选择项目</strong>
      <p>可以扫描现有 Gradle 工程，或创建一个带 Wrapper 的新项目。</p>
      <aicode-button variant="primary" compact @click="store.openCreate()">新建项目</aicode-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';
import { useWorkbench } from '../workbench/context';
import { projectKindLabel } from '../workbench/domain/planner';

const store = useWorkbench();
const project = computed(() => store.projects.selected);
const module = computed(() => store.projects.selectedModule);

const metricSdk = computed(() => {
  if (!module.value) return '—';
  if (store.config.isAndroidModule) return module.value.config.compileSdk ? `API ${module.value.config.compileSdk}` : 'SDK';
  return `Java ${module.value.config.jvmTarget || '17'}`;
});

const fileItems = computed(() => {
  const p = project.value;
  const m = module.value;
  if (!p || !m) return [];
  const base = p.rootPath;
  const items = [
    { key: 'settings', label: 'settings.gradle(.kts)', sub: '项目名与模块声明', path: p.settingsFile, icon: 'file' },
    { key: 'root-build', label: '根 build.gradle(.kts)', sub: '插件版本与公共配置', path: p.rootBuildFile, icon: 'code' },
    { key: 'module-build', label: `模块构建脚本 ${m.path === ':' ? '(根模块)' : m.path}`, sub: m.buildFile, path: m.buildFile, icon: 'code' },
    { key: 'gradle-props', label: 'gradle.properties', sub: 'JVM 内存、编码与项目属性', path: `${base}/gradle.properties`, icon: 'sliders' },
    { key: 'local-props', label: 'local.properties', sub: store.environment.env.localSdkDir ? `sdk.dir=${store.environment.env.localSdkDir}` : '本机 SDK 路径（不入库）', path: `${base}/local.properties`, icon: 'folder' }
  ];
  if (store.config.isAndroidModule) {
    items.push({
      key: 'manifest', label: 'AndroidManifest.xml', sub: `${m.dir.replace(base, '')}/src/main/AndroidManifest.xml`,
      path: `${m.dir}/src/main/AndroidManifest.xml`, icon: 'file'
    });
  }
  return items;
});

const teaserTasks = computed(() => store.config.selectedTasks.slice(0, 5).map((t) => t.name).join(' · '));

function copyValue(value: string): void {
  if (value) void store.copyText(value, '已复制');
}

function fixWrapper(): void {
  void store.files.ensureWrapper(store.projects.selectedRoot, project.value?.gradleVersion || '');
}
</script>

<style scoped>
.overview-strip { padding: 14px; border-radius: var(--kk-radius); background: var(--kk-surface); border: none; }
.overview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
.overview-path { color: var(--kk-muted); font-size: calc(11px * var(--kk-scale)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.metric { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.metric span { color: var(--kk-muted); font-size: calc(10.5px * var(--kk-scale)); }
.metric strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(13px * var(--kk-scale)); font-weight: 600; font-variant-numeric: tabular-nums; }

.quick-actions { margin: 10px 0 4px; }
.group-caption { margin: 14px 2px 7px; color: var(--kk-muted); font-size: calc(12px * var(--kk-scale)); font-weight: 500; }
.group-title-row { display: flex; align-items: center; justify-content: space-between; margin-right: 2px; }
.group-title-row .group-caption { margin-bottom: 7px; }
.group-note { color: var(--kk-subtle); font-size: calc(11px * var(--kk-scale)); }

.info-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; padding: 11px 13px; border: none; border-bottom: 0.5px solid var(--kk-border); background: transparent; color: var(--kk-text); text-align: left; cursor: pointer; }
.info-row:last-child { border-bottom: none; }
.info-static { cursor: default; }
.info-label { flex: none; color: var(--kk-muted); font-size: calc(12px * var(--kk-scale)); }
.info-value { min-width: 0; text-align: right; font-size: calc(11.5px * var(--kk-scale)); overflow-wrap: anywhere; }
.info-value-static { min-width: 0; text-align: right; color: var(--kk-text); font-size: calc(11px * var(--kk-scale)); }

.tag-panel { padding: 12px 13px; }
.tag-section { display: flex; flex-direction: column; gap: 8px; }
.flavor-section { margin-top: 12px; padding-top: 10px; border-top: 0.5px solid var(--kk-border); }
.flavor-pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; background: var(--kk-capsule); font-size: calc(12px * var(--kk-scale)); }
.flavor-pill small { color: var(--kk-muted); font-size: calc(10px * var(--kk-scale)); }

.file-row { min-height: 52px; }
.file-icon { flex: none; color: var(--kk-muted); }
.row-chev { flex: none; color: var(--kk-subtle); }

.task-teaser { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; padding: 12px 16px; border: none; border-radius: var(--kk-radius); background: var(--kk-surface); color: var(--kk-muted); text-align: left; cursor: pointer; }
.teaser-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.teaser-text strong { color: var(--kk-text); font-size: calc(12.5px * var(--kk-scale)); font-weight: 500; }
.teaser-text span { color: var(--kk-muted); font-size: calc(11px * var(--kk-scale)); line-height: 1.5; overflow-wrap: anywhere; }
.kk-empty { margin-top: 10px; padding: 34px 18px; }
.kk-empty p { margin: 0 0 10px; font-size: calc(12px * var(--kk-scale)); }
</style>
