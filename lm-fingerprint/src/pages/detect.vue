<template>
  <div class="aicode-page detect-page">
    <header class="aicode-page-header">
      <aicode-icon-button label="返回" @click="closePage">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="15 18 9 12 15 6"></polyline>
        </svg>
      </aicode-icon-button>
      <h1 class="aicode-page-title">模型指纹检测</h1>
      <aicode-icon-button label="刷新参考库" :disabled="refreshingRef || running" @click="loadReference(true)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36"></path>
          <polyline points="21 3 21 9 15 9"></polyline>
        </svg>
      </aicode-icon-button>
    </header>

    <div class="content">
      <p class="sub">用 AiCode 已配置的供应商采样整数 · <span>{{ refStatus }}</span></p>

      <aicode-group title="检测目标">
        <aicode-row title="供应商" :subtitle="providerLabel" @click="openPicker('provider')" />
        <aicode-divider />
        <aicode-row title="模型" :subtitle="modelLabel" @click="openPicker('model')" />
      </aicode-group>

      <aicode-group title="采样参数">
        <div class="aicode-scope-row param-segment-row">
          <span class="aicode-scope-label">样本数</span>
          <aicode-segmented v-model="count" :options="countOptions" :disabled="running" />
        </div>
        <aicode-divider />
        <aicode-field label="推理强度（可选）">
          <aicode-input v-model="effort" :placeholder="effortPlaceholder"
            :disabled="running || !effortSupported" />
        </aicode-field>
        <aicode-divider />
        <aicode-field label="单条输出上限">
          <aicode-input v-model="maxTokens" type="number" min="256" max="8192" step="256"
            :disabled="running" />
        </aicode-field>
        <aicode-divider />
        <div class="aicode-row switch-row">
          <div class="aicode-row-main">
            <span class="aicode-row-title">严格模式</span>
            <span class="aicode-row-subtitle">需要 3 条完整有效回复，缺失不评分</span>
          </div>
          <aicode-switch v-model="strict" :disabled="running" />
        </div>
      </aicode-group>

      <span class="hint">{{ hint }}</span>
      <div class="actions">
        <aicode-button v-if="!running" variant="primary" class="run-bar" :disabled="!referenceReady"
          @click="run">开始检测</aicode-button>
        <aicode-button v-if="running" class="run-bar" @click="cancel">取消</aicode-button>
      </div>

      <div v-if="errorMessage" class="error">{{ errorMessage }}</div>

      <aicode-card v-if="samples.length" class="padded-card">
        <div class="samples">
          <div v-for="(sample, index) in samples" :key="index" class="sample">
            <span class="state">{{ sample.state }}</span>
            <div class="bar"><i :style="{ width: sampleBarWidth(sample) }"></i></div>
            <span class="count">{{ sample.detail || (sample.count + ' / ' + sample.expected) }}</span>
            <aicode-button v-if="canRetry(index)" compact class="retry-btn" :disabled="running"
              @click="retrySample(index)">重试</aicode-button>
          </div>
        </div>
      </aicode-card>

      <aicode-card v-if="analysis" class="padded-card">
        <div class="top">
          <div>
            <div class="sub">第一候选</div>
            <div class="name">{{ analysis.predictionName || analysis.prediction || '未识别' }}</div>
          </div>
          <div>
            <div class="sub">闭集概率</div>
            <div class="prob">{{ formatProbability(analysis.probability) }}</div>
          </div>
          <div>
            <div class="sub">家族</div>
            <div>{{ analysis.family || '—' }}</div>
          </div>
          <div>
            <div class="sub">判定</div>
            <div>{{ analysis.decisionText || analysis.decision || '—' }}</div>
          </div>
        </div>
        <div class="evidence">{{ evidenceText }}</div>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>模型</th>
                <th>家族</th>
                <th class="num">排名分</th>
                <th class="num">概率</th>
                <th style="width: 32%"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(candidate, index) in candidates" :key="candidate.model || index">
                <td>{{ index + 1 }}</td>
                <td>{{ candidate.display_name || candidate.model }}</td>
                <td>{{ candidate.family || '—' }}</td>
                <td class="num">{{ typeof candidate.score === 'number' ? candidate.score.toFixed(4) : '—' }}</td>
                <td class="num">{{ formatProbability(candidate.probability) }}</td>
                <td>
                  <div class="bar"><i :style="{ width: candidateBarWidth(candidate) }"></i></div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="rowline" style="margin-top: 10px">
          <aicode-button compact @click="copyResult">复制结果 JSON</aicode-button>
          <span class="hint result-meta">{{ resultMeta }}</span>
        </div>
      </aicode-card>

      <p class="disclaimer">
        结果是参考库内的闭集统计排序，可能出错，不能证明或否定 API 或模型的真伪。检测会真实调用所选供应商并计费（通常 3 个请求）。参考库随插件运行时自动更新。等待首个响应最长 60 秒，开始输出后不再限时，可随时取消。
      </p>
    </div>

    <aicode-bottom-sheet v-model="pickerOpen" :title="pickerTitle">
      <aicode-card>
        <template v-for="(item, index) in pickerItems" :key="item.value">
          <aicode-divider v-if="index > 0" />
          <aicode-row :title="item.title" :subtitle="item.subtitle" :chevron="false"
            :badge="item.selected ? '当前' : ''" badge-kind="plugin"
            @click="selectPicker(item.value)" />
        </template>
      </aicode-card>
    </aicode-bottom-sheet>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';

interface ProviderInfo {
  id: string;
  name?: string;
  isDefault?: boolean;
  isPlugin?: boolean;
  selectedModel?: string;
  defaultModel?: string;
  [key: string]: unknown;
}

interface ModelInfo {
  id: string;
  supportsReasoning?: boolean;
  reasoningLevels?: string[];
  modelType?: string;
  [key: string]: unknown;
}

interface Challenge {
  prompt: string;
  expected_count: number;
}

interface SampleOutput {
  text: string;
  expected_count: number;
  error: string | null;
}

interface SampleView {
  state: string;
  count: number;
  expected: number;
  detail: string;
}

interface RunContext {
  providerId: string;
  model: string;
  params: Record<string, unknown>;
  strict: boolean;
}

const FIRST_OUTPUT_TIMEOUT_MS = 60000;
const READ_WAIT_MS = 12000;
const DECISION_REASONS: Record<string, string> = {
  'reference-calibrated-ranking': '置信度是参考库内的闭集相对概率，不包含库外模型。',
  'uncalibrated-ranking': '校准参数与当前检测器不匹配，置信度不可用；候选顺序由排名分数决定。',
  'sequence-shape': '相邻数字的变化方式与参考库中的语言模型回答不同，常见于程序生成、排序或打乱顺序的数字。',
  'partial-sample-ranking': '有效样本不足 3 条，只有部分排名，没有置信度。',
  'complete-three-answers': '需要 3 条完整有效的回答才能评分。'
};

const aicode = (window as any).aicode;

const refStatus = ref('参考库：加载中…');
const referenceReady = ref(false);
const refreshingRef = ref(false);
const errorMessage = ref('');
const hint = ref('参考库就绪后可开始');

const providers = ref<ProviderInfo[]>([]);
const models = ref<ModelInfo[]>([]);
const providerId = ref('');
const modelId = ref('');
const providersLoading = ref(true);
const modelsLoading = ref(true);
const providerLoadError = ref('');
const modelLoadError = ref('');

const count = ref('3');
const countOptions = [
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' }
];
const strict = ref(false);
const effort = ref('');
const maxTokens = ref('4096');

const running = ref(false);
const cancelled = ref(false);
let streamIds: string[] = [];

const samples = ref<SampleView[]>([]);
const outputs = ref<SampleOutput[]>([]);
const lastChallenges = ref<Challenge[]>([]);
const lastContext = ref<RunContext | null>(null);
const analysis = ref<any>(null);

const pickerOpen = ref(false);
const pickerKind = ref<'provider' | 'model' | null>(null);

const providerLabel = computed(() => {
  if (providersLoading.value) return '加载中…';
  if (providerLoadError.value) return providerLoadError.value;
  if (!providers.value.length) return '没有可用供应商';
  const provider = providers.value.find((item) => item.id === providerId.value);
  if (!provider) return providerId.value ? '未知供应商' : '未选择';
  return (provider.name || provider.id) + (provider.isPlugin ? '（插件）' : '');
});

const modelLabel = computed(() => {
  if (modelsLoading.value) return '加载中…';
  if (modelLoadError.value) return modelLoadError.value;
  const model = models.value.find((item) => item.id === modelId.value);
  if (model) return model.id;
  if (!modelId.value && providerId.value && !models.value.length) return '该供应商没有可用的聊天模型';
  return modelId.value || '未选择';
});

const selectedModel = computed(() => models.value.find((item) => item.id === modelId.value));
const effortSupported = computed(() => {
  const model = selectedModel.value;
  return !model || model.supportsReasoning !== false;
});
const effortPlaceholder = computed(() => {
  const model = selectedModel.value;
  if (!effortSupported.value) return '该模型不支持推理强度';
  const levels = model && Array.isArray(model.reasoningLevels) && model.reasoningLevels.length
    ? model.reasoningLevels.join(' / ')
    : 'low / medium / high';
  return levels;
});

watch(effortSupported, (supported) => {
  if (!supported) effort.value = '';
});

const pickerTitle = computed(() => (pickerKind.value === 'provider' ? '选择供应商' : '选择模型'));
const pickerItems = computed(() => {
  if (pickerKind.value === 'provider') {
    return providers.value.map((provider) => ({
      value: provider.id,
      title: provider.name || provider.id,
      subtitle: provider.isPlugin ? '插件提供商' : '已配置',
      selected: provider.id === providerId.value
    }));
  }
  if (pickerKind.value === 'model') {
    return models.value.map((model) => ({
      value: model.id,
      title: model.id,
      subtitle: model.supportsReasoning ? '支持推理强度' : '标准模型',
      selected: model.id === modelId.value
    }));
  }
  return [];
});

const candidates = computed<any[]>(() => (analysis.value && Array.isArray(analysis.value.candidates) ? analysis.value.candidates : []));
const candidatesMaxScore = computed(() => {
  const max = candidates.value.reduce((value, candidate) => Math.max(value, Math.abs(candidate.score || 0)), 0);
  return max || 1;
});
const evidenceText = computed(() => {
  const evidence = (analysis.value && analysis.value.evidence) || {};
  if (!evidence.reason) return '';
  return '说明：' + (DECISION_REASONS[evidence.method] || evidence.reason);
});
const resultMeta = computed(() => {
  if (!analysis.value) return '';
  const result = analysis.value;
  const used = result.usedOutputs != null ? result.usedOutputs : '?';
  const total = Array.isArray(result.diagnostics) ? result.diagnostics.length : 3;
  return '有效样本 ' + used + '/' + total + ' · 参考库 ' + formatDate(result.builtAt);
});

function messageOf(error: unknown): string {
  return error && typeof (error as any).message === 'string' ? (error as any).message : String(error);
}

function toast(message: string) {
  try { aicode.toast(message); } catch (_) { /* older host */ }
}

function formatDate(iso?: string): string {
  if (!iso) return '未知';
  const date = new Date(iso);
  if (isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function formatProbability(value: unknown): string {
  if (typeof value !== 'number') return '—';
  if (value >= 0.001) return (value * 100).toFixed(1) + '%';
  return value.toExponential(2);
}

function integerCount(text: string): number {
  const matches = String(text || '').match(/\d+/g);
  return matches ? matches.length : 0;
}

function sampleBarWidth(sample: SampleView): string {
  const ratio = sample.expected ? Math.min(1, sample.count / sample.expected) : 0;
  return (ratio * 100).toFixed(1) + '%';
}

function candidateBarWidth(candidate: any): string {
  const probability = typeof candidate.probability === 'number' ? candidate.probability : null;
  const width = probability != null
    ? probability * 100
    : (Math.abs(candidate.score || 0) / candidatesMaxScore.value) * 100;
  return Math.max(0, Math.min(100, width)).toFixed(1) + '%';
}

function canRetry(index: number): boolean {
  const output = outputs.value[index];
  return !!(output && output.error);
}

function closePage() {
  try { aicode.ui.close(); } catch (_) { history.back(); }
}

async function loadReference(refresh = false) {
  refreshingRef.value = true;
  refStatus.value = '参考库：加载中…';
  referenceReady.value = false;
  try {
    const result = await aicode.invoke('tools.reference', { refresh: refresh === true });
    refStatus.value = '参考库：' + formatDate(result && result.builtAt);
    referenceReady.value = true;
    if (!running.value) hint.value = '就绪：采样后本地评分';
  } catch (error) {
    refStatus.value = '参考库：加载失败';
    if (!running.value) hint.value = '参考库未就绪';
    errorMessage.value = '参考库加载失败：' + messageOf(error) + '\n可点右上角「刷新」重试。';
  } finally {
    refreshingRef.value = false;
  }
}

async function loadModels() {
  modelsLoading.value = true;
  modelLoadError.value = '';
  models.value = [];
  modelId.value = '';
  const targetProvider = providerId.value;
  if (!targetProvider) {
    modelsLoading.value = false;
    return;
  }
  try {
    const result = await aicode.model.listModels(targetProvider);
    // 句柄只接受聊天模型；嵌入等其它类型会直接返回 MODEL_UNSUPPORTED。
    const list = (result && result.models ? result.models : [])
      .filter((model: ModelInfo) => !model.modelType || model.modelType === 'chat');
    models.value = list;
    modelsLoading.value = false;
    if (!list.length) return;
    const provider = providers.value.find((item) => item.id === targetProvider);
    const preferredId = provider && (provider.selectedModel || provider.defaultModel);
    modelId.value = preferredId && list.some((model: ModelInfo) => model.id === preferredId)
      ? String(preferredId)
      : list[0].id;
    if (result && result.truncated) hint.value = '模型较多，列表已截断';
  } catch (error) {
    modelsLoading.value = false;
    modelLoadError.value = '加载失败';
    errorMessage.value = '读取模型失败：' + messageOf(error);
  }
}

async function loadProviders() {
  providersLoading.value = true;
  providerLoadError.value = '';
  modelsLoading.value = true;
  modelLoadError.value = '';
  models.value = [];
  try {
    const result = await aicode.model.listProviders();
    const list = result && result.providers ? result.providers : [];
    const usable = list.filter((provider: ProviderInfo) =>
      provider && (provider as any).enabled !== false && (provider as any).hasKey !== false);
    providers.value = usable;
    providersLoading.value = false;
    if (!usable.length) {
      providerId.value = '';
      modelId.value = '';
      modelsLoading.value = false;
      modelLoadError.value = '—';
      errorMessage.value = 'AiCode 中没有可用（已启用且有 Key）的供应商。';
      return;
    }
    const preferred = usable.find((provider: ProviderInfo) => provider.isDefault === true) || usable[0];
    providerId.value = preferred.id;
    await loadModels();
  } catch (error) {
    providersLoading.value = false;
    providerLoadError.value = '加载失败';
    providers.value = [];
    providerId.value = '';
    modelId.value = '';
    modelsLoading.value = false;
    modelLoadError.value = '—';
    errorMessage.value = '读取供应商失败：' + messageOf(error);
  }
}

function openPicker(kind: 'provider' | 'model') {
  if (running.value) return;
  if (kind === 'provider') {
    if (!providers.value.length) { toast('没有可用的供应商'); return; }
  } else {
    if (modelsLoading.value) { toast('模型加载中…'); return; }
    if (!models.value.length) { toast('该供应商没有可用的聊天模型'); return; }
  }
  pickerKind.value = kind;
  pickerOpen.value = true;
}

function selectPicker(value: string) {
  if (pickerKind.value === 'provider') {
    if (providerId.value !== value) {
      providerId.value = value;
      pickerOpen.value = false;
      void loadModels();
      return;
    }
  } else if (pickerKind.value === 'model') {
    if (modelId.value !== value) modelId.value = value;
  }
  pickerOpen.value = false;
}

function buildParams(): Record<string, unknown> {
  const params: Record<string, unknown> = {
    maxOutputTokens: Math.min(8192, Math.max(256, Number(maxTokens.value) || 4096))
  };
  if (effort.value.trim()) params.reasoningEffort = effort.value.trim();
  return params;
}

async function sampleOne(
  handleId: string,
  challenge: Challenge,
  index: number,
  params: Record<string, unknown>
): Promise<SampleOutput> {
  const view = samples.value[index];
  view.state = '等待响应';
  view.count = 0;
  view.expected = challenge.expected_count;
  view.detail = '';

  let text = '';
  let reasoning = '';
  let streamId = '';
  let firstOutputDeadline = 0;
  let receivedOutput = false;

  function refreshProgress() {
    const countValue = integerCount(text);
    view.state = text ? '采样中' : reasoning ? '思考中' : '等待响应';
    view.count = countValue;
    view.expected = challenge.expected_count;
    view.detail = countValue === 0 && reasoning ? '思考 ' + reasoning.length + ' 字' : '';
  }

  try {
    const started = await aicode.model.start({
      handleId,
      messages: [{ role: 'user', content: challenge.prompt }],
      params
    });
    streamId = started.streamId;
    streamIds.push(streamId);
    firstOutputDeadline = Date.now() + FIRST_OUTPUT_TIMEOUT_MS;

    let cursor: number | undefined;
    for (;;) {
      if (cancelled.value) {
        if (streamId) await aicode.model.cancel(streamId).catch(() => {});
        throw new Error('已取消');
      }
      if (!receivedOutput && Date.now() > firstOutputDeadline) {
        if (streamId) await aicode.model.cancel(streamId).catch(() => {});
        throw new Error('等待首个响应超时（60 秒）');
      }
      const waitMs = receivedOutput
        ? READ_WAIT_MS
        : Math.max(0, Math.min(READ_WAIT_MS, firstOutputDeadline - Date.now()));
      const read = await aicode.model.read({ streamId, cursor, waitMs });
      for (const event of read.events || []) {
        if (event && event.type === 'text' && typeof event.text === 'string') {
          text += event.text;
          receivedOutput = true;
        } else if (event && event.type === 'reasoning' && typeof event.text === 'string') {
          reasoning += event.text;
          receivedOutput = true;
        }
      }
      cursor = read.cursor;
      refreshProgress();
      if (cancelled.value) throw new Error('已取消');
      if (!read.done) continue;
      if (read.status !== 'success') {
        throw new Error((read.error && read.error.message) || '采样失败（' + (read.status || 'unknown') + '）');
      }
      const finalText = read.final && typeof read.final.content === 'string' && read.final.content
        ? read.final.content
        : text;
      view.state = '完成';
      view.count = integerCount(finalText);
      view.expected = challenge.expected_count;
      view.detail = '';
      return { text: finalText, expected_count: challenge.expected_count, error: null };
    }
  } catch (error) {
    const message = messageOf(error);
    view.state = message === '已取消' ? '已取消' : '失败';
    view.count = integerCount(text);
    view.expected = challenge.expected_count;
    view.detail = '';
    return { text: '', expected_count: challenge.expected_count, error: message };
  }
}

async function run() {
  if (running.value) return;
  if (!providerId.value || !modelId.value) { toast('请选择供应商和模型'); return; }
  if (strict.value && count.value !== '3') {
    count.value = '3';
    toast('严格模式已把样本数改为 3');
  }

  running.value = true;
  cancelled.value = false;
  streamIds = [];
  samples.value = [];
  outputs.value = [];
  lastChallenges.value = [];
  lastContext.value = null;
  analysis.value = null;
  errorMessage.value = '';
  hint.value = '采样中…';

  const params = buildParams();
  const context: RunContext = {
    providerId: providerId.value,
    model: modelId.value,
    params,
    strict: strict.value
  };

  try {
    const challengeResult = await aicode.invoke('tools.challenges', { count: Number(count.value) });
    const challenges = challengeResult.challenges as Challenge[];
    samples.value = challenges.map((challenge) => ({
      state: '等待',
      count: 0,
      expected: challenge.expected_count,
      detail: ''
    }));

    const created = await aicode.model.create({ providerId: context.providerId, model: context.model });
    const handleId = created.handle.id;
    const results = await Promise.all(
      challenges.map((challenge, index) => sampleOne(handleId, challenge, index, params))
    );
    await aicode.model.close(handleId).catch(() => {});

    if (cancelled.value) { hint.value = '已取消'; return; }

    outputs.value = results;
    lastChallenges.value = challenges;
    lastContext.value = context;
    hint.value = '评分中…';
    analysis.value = await aicode.invoke('tools.analyze', {
      outputs: results.map((output) => ({ text: output.text, expected_count: output.expected_count })),
      strict: context.strict
    });
    const failed = results.filter((output) => output.error);
    hint.value = failed.length ? '完成，' + failed.length + ' 条采样失败，可单独重试' : '完成';
  } catch (error) {
    errorMessage.value = '检测失败：' + messageOf(error);
    hint.value = '失败';
  } finally {
    running.value = false;
  }
}

async function retrySample(index: number) {
  if (running.value) return;
  const context = lastContext.value;
  const challenges = lastChallenges.value;
  const results = outputs.value;
  if (!context || !challenges[index] || !results[index] || !results[index].error) return;

  running.value = true;
  cancelled.value = false;
  streamIds = [];
  errorMessage.value = '';
  hint.value = '重试第 ' + (index + 1) + ' 条…';

  try {
    const created = await aicode.model.create({ providerId: context.providerId, model: context.model });
    const handleId = created.handle.id;
    let result: SampleOutput;
    try {
      result = await sampleOne(handleId, challenges[index], index, context.params);
    } finally {
      await aicode.model.close(handleId).catch(() => {});
    }
    if (cancelled.value) { hint.value = '已取消'; return; }
    results[index] = result;
    hint.value = '评分中…';
    analysis.value = await aicode.invoke('tools.analyze', {
      outputs: results.map((output) => ({ text: output.text, expected_count: output.expected_count })),
      strict: context.strict
    });
    const failed = results.filter((output) => output.error);
    hint.value = failed.length ? '完成，' + failed.length + ' 条采样失败，可单独重试' : '完成';
  } catch (error) {
    errorMessage.value = '重试失败：' + messageOf(error);
    hint.value = '失败';
  } finally {
    running.value = false;
  }
}

async function cancel() {
  if (!running.value) return;
  cancelled.value = true;
  hint.value = '正在取消…';
  for (const streamId of streamIds.slice()) {
    await aicode.model.cancel(streamId).catch(() => {});
  }
}

async function copyResult() {
  if (!analysis.value) return;
  try {
    await aicode.clipboard.write(JSON.stringify(analysis.value, null, 2));
    toast('已复制结果 JSON');
  } catch (_) {
    toast('复制失败');
  }
}

onMounted(() => {
  try { aicode.ui.onBack(() => false); } catch (_) { /* ignore */ }
  void loadProviders();
  void loadReference(false);
});
</script>

<style>
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: var(--aicode-font-sans, system-ui, -apple-system, "Segoe UI", sans-serif);
  font-size: calc(14px * var(--aicode-font-scale, 1));
  line-height: 1.5;
  color: var(--aicode-on-surface, inherit);
  background: var(--aicode-page-bg, transparent);
  -webkit-text-size-adjust: 100%;
}
.detect-page { width: 100%; max-width: 860px; margin: 0 auto; padding-bottom: 28px; }
.content { display: flex; flex-direction: column; gap: 10px; padding: 4px 16px 0; }
.sub {
  margin: 0;
  color: var(--aicode-on-surface-variant, rgba(127, 127, 127, .8));
  font-size: calc(12px * var(--aicode-font-scale, 1));
}
.aicode-icon-button:disabled { opacity: .4; }
.param-segment-row { padding: 12px 16px; }
.param-segment-row .aicode-scope-label { flex: none; }
.param-segment-row .aicode-segmented { flex: 1; }
.switch-row { cursor: default; }
.switch-row:active { background: transparent; }
.hint {
  display: block;
  margin: 2px 0 0;
  text-align: center;
  color: var(--aicode-on-surface-variant, rgba(127, 127, 127, .8));
  font-size: calc(12px * var(--aicode-font-scale, 1));
}
.actions { display: flex; flex-direction: column; gap: 8px; margin: 4px 0 2px; }
.run-bar { width: 100%; min-height: 48px; border-radius: 14px; font-size: calc(16px * var(--aicode-font-scale, 1)); font-weight: 600; }
.padded-card { padding: 12px 14px; }
.samples { display: flex; flex-direction: column; gap: 8px; }
.sample { display: grid; grid-template-columns: 64px 1fr auto auto; gap: 8px; align-items: center; font-size: calc(12px * var(--aicode-font-scale, 1)); }
.sample .state { opacity: .8; }
.sample .retry-btn.aicode-button { min-height: 26px; padding: 2px 8px; font-size: 11px; }
.bar { height: 6px; border-radius: 4px; background: var(--aicode-surface-variant, rgba(127, 127, 127, .22)); overflow: hidden; }
.bar > i { display: block; height: 100%; width: 0; background: var(--aicode-primary, #4f7cff); transition: width .2s; }
.error {
  border: 1px solid var(--aicode-error, #ff5a5a);
  background: color-mix(in srgb, var(--aicode-error, #ff5a5a) 10%, transparent);
  color: var(--aicode-error, #ff6b6b);
  border-radius: 12px;
  padding: 10px 12px;
  font-size: calc(13px * var(--aicode-font-scale, 1));
  white-space: pre-wrap;
}
.top { display: flex; gap: 14px; align-items: baseline; flex-wrap: wrap; }
.top .name { font-size: 22px; font-weight: 700; }
.top .prob { font-size: 15px; font-weight: 600; }
table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: calc(12px * var(--aicode-font-scale, 1)); }
th, td { text-align: left; padding: 6px; border-bottom: 1px solid rgba(127, 127, 127, .18); white-space: nowrap; }
th { opacity: .6; font-weight: 500; }
td.num, th.num { text-align: right; }
td .bar { min-width: 70px; }
.evidence { font-size: calc(12px * var(--aicode-font-scale, 1)); opacity: .75; margin-top: 8px; }
.disclaimer { font-size: calc(11px * var(--aicode-font-scale, 1)); opacity: .55; margin: 16px 0 0; }
.rowline { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.rowline .hint { margin: 0; text-align: left; }
.scroll { overflow-x: auto; }
</style>
