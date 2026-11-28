<template>
  <div>
    <div v-if="loading && !detail" class="gh-state">
      <span class="gh-spinner"></span>
      <span>正在读取运行记录…</span>
    </div>

    <div v-else-if="error" class="gh-error">{{ error }}</div>

    <template v-else-if="detail">
      <div class="gh-detail-head">
        <h2 class="gh-detail-title">{{ detail.displayTitle || detail.name }}</h2>
        <div class="gh-detail-meta">
          <span class="gh-badge" :class="'tone-' + state.tone">{{ state.label }}</span>
          <span>{{ detail.workflowName || detail.name }}</span>
          <span>·</span>
          <span>{{ detail.headBranch }}</span>
          <span>·</span>
          <span>{{ eventLabel(detail.event) }}</span>
        </div>
      </div>

      <div class="gh-card">
        <div class="gh-fields">
          <div class="gh-field">
            <div class="gh-field-label">触发时间</div>
            <div class="gh-field-value">{{ shortDate(detail.createdAt) }}</div>
          </div>
          <div class="gh-field">
            <div class="gh-field-label">运行号</div>
            <div class="gh-field-value">{{ detail.databaseId }}</div>
          </div>
        </div>
        <div class="gh-btn-row" style="padding-top: 0">
          <aicode-button v-if="detail.status === 'completed'" :disabled="busy" @click="rerun(true)">
            重跑失败任务
          </aicode-button>
          <aicode-button v-if="detail.status === 'completed'" :disabled="busy" @click="rerun(false)">全部重跑</aicode-button>
          <aicode-button v-else :disabled="busy" @click="cancel">取消运行</aicode-button>
          <aicode-button :disabled="busy" @click="openUrl(detail.url)">浏览器打开</aicode-button>
        </div>
      </div>

      <template v-if="detail.jobs?.length">
        <div class="gh-section-title">任务（{{ detail.jobs.length }}）</div>
        <div class="gh-card">
          <div v-for="job in detail.jobs" :key="job.databaseId" class="gh-job">
            <div class="gh-job-head">
              <span class="gh-status-dot" :class="'tone-' + jobState(job).tone"></span>
              <span class="gh-job-name">{{ job.name }}</span>
              <span class="gh-badge" :class="'tone-' + jobState(job).tone">{{ jobState(job).label }}</span>
            </div>
            <div class="gh-job-meta">
              {{ formatDuration(job.startedAt, job.completedAt) || shortDate(job.startedAt) }}
            </div>
            <div v-if="job.steps?.length" class="gh-steps">
              <div v-for="step in job.steps" :key="step.number" class="gh-step">
                <span class="gh-status-dot" :class="'tone-' + stepState(step).tone"></span>
                <span>{{ step.name }}</span>
              </div>
            </div>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { cancelWorkflow, rerunWorkflow, viewRun, type RunDetail, type RunJob, type RunStep } from '../lib/gh';
import { eventLabel, formatDuration, runState, shortDate, type StateStyle } from '../lib/format';

const props = defineProps<{ repo: string; number: number; reload: number }>();
const emit = defineEmits<{ changed: [] }>();

const detail = ref<RunDetail | null>(null);
const loading = ref(false);
const error = ref('');
const busy = ref(false);

const state = computed(() => runState(detail.value ?? { status: 'queued' }));

function jobState(job: RunJob): StateStyle {
  return runState({ status: job.status, conclusion: job.conclusion });
}

function stepState(step: RunStep): StateStyle {
  return runState({ status: step.status, conclusion: step.conclusion });
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    detail.value = await viewRun(props.repo, props.number);
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure);
  } finally {
    loading.value = false;
  }
}

watch(() => [props.repo, props.number, props.reload], () => void load(), { immediate: true });

async function rerun(failedOnly: boolean): Promise<void> {
  busy.value = true;
  try {
    await rerunWorkflow(props.repo, props.number, failedOnly);
    await aicode.toast('已提交重跑');
    emit('changed');
    await load();
  } catch (failure) {
    await aicode.toast(failure instanceof Error ? failure.message : String(failure));
  } finally {
    busy.value = false;
  }
}

async function cancel(): Promise<void> {
  busy.value = true;
  try {
    await cancelWorkflow(props.repo, props.number);
    await aicode.toast('已取消运行');
    emit('changed');
    await load();
  } catch (failure) {
    await aicode.toast(failure instanceof Error ? failure.message : String(failure));
  } finally {
    busy.value = false;
  }
}

function openUrl(url: string): void {
  void aicode.ui.openUrl(url);
}
</script>
