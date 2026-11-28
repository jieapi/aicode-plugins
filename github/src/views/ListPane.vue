<template>
  <div>
    <div class="gh-segmented-wrap">
      <aicode-segmented
        v-model="filter"
        :options="filterOptions"
        :disabled="loading && rows.length === 0"
      />
    </div>

    <div v-if="kind === 'run' && workflows.length" class="gh-chips">
      <button
        class="gh-chip"
        :class="{ active: !activeWorkflowId }"
        type="button"
        @click="selectWorkflow(0)"
      >
        全部构建
      </button>
      <button
        v-for="workflow in workflows"
        :key="workflow.id"
        class="gh-chip"
        :class="{ active: activeWorkflowId === workflow.id }"
        type="button"
        @click="selectWorkflow(workflow.id)"
      >
        {{ workflow.name }}
      </button>
    </div>

    <div v-if="loading && rows.length === 0" class="gh-state">
      <span class="gh-spinner"></span>
      <span>正在读取…</span>
    </div>

    <div v-else-if="error" class="gh-error">{{ error }}</div>

    <div v-else-if="rows.length === 0" class="gh-empty">{{ emptyText }}</div>

    <div v-else class="gh-card">
      <button v-for="row in rows" :key="row.key" class="gh-row" type="button" @click="$emit('open', row.number)">
        <svg v-if="kind === 'pr'" class="gh-mark" :class="'tone-' + row.tone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="18" cy="18" r="3"></circle>
          <circle cx="6" cy="6" r="3"></circle>
          <path d="M13 6h3a2 2 0 0 1 2 2v7"></path>
          <line x1="6" y1="9" x2="6" y2="21"></line>
        </svg>
        <svg v-else-if="kind === 'issue'" class="gh-mark" :class="'tone-' + row.tone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9"></circle>
          <line x1="12" y1="8" x2="12" y2="12"></line>
          <line x1="12" y1="16" x2="12.01" y2="16"></line>
        </svg>
        <svg v-else class="gh-mark" :class="'tone-' + row.tone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9"></circle>
          <template v-if="row.tone === 'success'">
            <polyline points="8 12 11 15 16 9"></polyline>
          </template>
          <template v-else-if="row.tone === 'error'">
            <line x1="9" y1="9" x2="15" y2="15"></line>
            <line x1="15" y1="9" x2="9" y2="15"></line>
          </template>
          <template v-else-if="row.tone === 'warning'">
            <polyline points="12 8 12 12 15 14"></polyline>
          </template>
          <template v-else>
            <line x1="8" y1="12" x2="16" y2="12"></line>
          </template>
        </svg>

        <span class="gh-row-main">
          <span class="gh-row-title">{{ row.title }}</span>
          <span class="gh-row-sub">{{ row.subtitle }}</span>
        </span>

        <span v-if="row.extra" class="gh-row-side">
          <span class="gh-label">{{ row.extra }}</span>
        </span>
      </button>
    </div>

    <div ref="sentinel" class="gh-sentinel"></div>

    <div v-if="loadingMore" class="gh-more">
      <span class="gh-spinner"></span>
    </div>
    <p v-else-if="!hasMore && rows.length > 0" class="gh-note">没有更多了</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  listIssues,
  listPullRequests,
  listRuns,
  listWorkflows,
  type IssueListItem,
  type PrListItem,
  type RunListItem,
  type WorkflowItem
} from '../lib/gh';
import {
  deleteWorkflowCache,
  getLastFilter,
  getLastWorkflow,
  getListCache,
  getWorkflowCache,
  setLastFilter,
  setLastWorkflow,
  setListCache,
  setWorkflowCache
} from '../lib/cache';
import {
  eventLabel,
  issueState,
  prState,
  relativeTime,
  runState,
  type Tone
} from '../lib/format';

interface Row {
  key: string;
  number: number;
  title: string;
  subtitle: string;
  tone: Tone;
  extra?: string;
}

const props = defineProps<{
  kind: 'pr' | 'issue' | 'run';
  repo: string;
  reload: number;
}>();

defineEmits<{ open: [number: number] }>();

const filter = ref('open');
const loading = ref(false);
const loadingMore = ref(false);
const error = ref('');
const hasMore = ref(false);
const page = ref(1);
const activeWorkflowId = ref(0);
const activeWorkflowName = computed(
  () => workflows.value.find((workflow) => workflow.id === activeWorkflowId.value)?.name ?? ''
);
const workflows = ref<WorkflowItem[]>([]);
const sentinel = ref<HTMLElement | null>(null);

const prs = ref<PrListItem[]>([]);
const issues = ref<IssueListItem[]>([]);
const runs = ref<RunListItem[]>([]);

const filterOptions = computed(() =>
  props.kind === 'run'
    ? [
        { value: 'all', label: '全部' },
        { value: 'failed', label: '失败' },
        { value: 'running', label: '进行中' }
      ]
    : [
        { value: 'open', label: '开放' },
        { value: 'closed', label: '已关闭' },
        { value: 'all', label: '全部' }
      ]
);

const rows = computed<Row[]>(() => {
  if (props.kind === 'pr') {
    return prs.value.map((pr) => {
      const state = prState(pr);
      return {
        key: `pr-${pr.number}`,
        number: pr.number,
        title: pr.title,
        subtitle: `#${pr.number} · ${pr.author?.login || '未知'} · ${relativeTime(pr.updatedAt)}`,
        tone: state.tone
      };
    });
  }
  if (props.kind === 'issue') {
    return issues.value.map((issue) => {
      const state = issueState(issue);
      return {
        key: `issue-${issue.number}`,
        number: issue.number,
        title: issue.title,
        subtitle: `#${issue.number} · ${issue.author?.login || '未知'} · ${relativeTime(issue.updatedAt)}`,
        tone: state.tone,
        extra: issue.labels?.length ? issue.labels[0].name : ''
      };
    });
  }
  return runs.value
    .filter((run) => {
      if (filter.value === 'failed') return run.status === 'completed' && run.conclusion !== 'success';
      if (filter.value === 'running') return run.status !== 'completed';
      return true;
    })
    .map((run) => {
      const state = runState(run);
      return {
        key: `run-${run.databaseId}`,
        number: run.databaseId,
        title: run.displayTitle || run.name,
        subtitle: `${run.workflowName || run.name} · ${run.headBranch || '未知分支'} · ${eventLabel(run.event)} · ${relativeTime(run.createdAt)}`,
        tone: state.tone
      };
    });
});

const emptyText = computed(() => {
  if (props.kind === 'pr') return filter.value === 'open' ? '没有待合并的 Pull request' : '没有匹配的 Pull request';
  if (props.kind === 'issue') return filter.value === 'open' ? '没有开放中的 Issue' : '没有匹配的 Issue';
  if (activeWorkflowName.value) return `「${activeWorkflowName.value}」暂无运行记录`;
  return filter.value === 'all' ? '还没有 Actions 运行记录' : '没有匹配的运行记录';
});

let loadedFilter = '';
let pendingLoad = false;
let observer: IntersectionObserver | null = null;

function cacheKey(): string {
  const scope = props.kind === 'run' ? String(activeWorkflowId.value) : filter.value;
  return `${props.kind}|${props.repo}|${scope}`;
}

function applyItems(items: unknown[]): void {
  if (props.kind === 'pr') prs.value = items as PrListItem[];
  else if (props.kind === 'issue') issues.value = items as IssueListItem[];
  else runs.value = items as RunListItem[];
}

function currentItems(): unknown[] {
  if (props.kind === 'pr') return prs.value;
  if (props.kind === 'issue') return issues.value;
  return runs.value;
}

function resetItems(): void {
  prs.value = [];
  issues.value = [];
  runs.value = [];
  hasMore.value = false;
  page.value = 1;
}

async function fetchPage(target: number): Promise<{ items: unknown[]; hasMore: boolean }> {
  if (props.kind === 'pr') {
    const result = await listPullRequests(props.repo, filter.value, target);
    return { items: result.items, hasMore: result.hasMore };
  }
  if (props.kind === 'issue') {
    const result = await listIssues(props.repo, filter.value, target);
    return { items: result.items, hasMore: result.hasMore };
  }
  const result = await listRuns(props.repo, target, activeWorkflowId.value || undefined);
  return { items: result.items, hasMore: result.hasMore };
}

function selectWorkflow(id: number): void {
  if (activeWorkflowId.value === id) return;
  activeWorkflowId.value = id;
  setLastWorkflow(`${props.kind}|${props.repo}`, id);
  resetItems();
  queueLoad(true);
}

function saveCache(key: string, items: unknown[], nextHasMore: boolean, nextPage: number): void {
  setListCache(key, { items, hasMore: nextHasMore, page: nextPage, reload: props.reload });
}

function applyCached(): boolean {
  const key = cacheKey();
  const cached = getListCache(key);
  if (!cached || cached.reload !== props.reload) return false;
  applyItems(cached.items);
  hasMore.value = cached.hasMore;
  page.value = cached.page;
  loadedFilter = filter.value;
  error.value = '';
  loading.value = false;
  loadingMore.value = false;
  return true;
}

async function load(reset: boolean): Promise<void> {
  const key = cacheKey();
  if (reset) {
    const cached = getListCache(key);
    if (cached && cached.reload === props.reload) {
      applyCached();
      return;
    }
    loading.value = true;
    error.value = '';
    loadedFilter = filter.value;
    try {
      const result = await fetchPage(1);
      applyItems(result.items);
      hasMore.value = result.hasMore;
      page.value = 1;
      saveCache(key, result.items, result.hasMore, 1);
    } catch (failure) {
      error.value = failure instanceof Error ? failure.message : String(failure);
    } finally {
      loading.value = false;
    }
    return;
  }

  if (!hasMore.value || loadingMore.value || loading.value) return;
  loadingMore.value = true;
  try {
    const next = page.value + 1;
    const result = await fetchPage(next);
    const merged = currentItems().concat(result.items);
    applyItems(merged);
    hasMore.value = result.hasMore;
    page.value = next;
    saveCache(key, merged, result.hasMore, next);
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure);
  } finally {
    loadingMore.value = false;
  }
}

function queueLoad(reset: boolean): void {
  if (pendingLoad) return;
  pendingLoad = true;
  Promise.resolve().then(() => {
    pendingLoad = false;
    void load(reset);
  });
}

async function loadWorkflows(): Promise<void> {
  if (props.kind !== 'run') {
    workflows.value = [];
    return;
  }
  const cached = getWorkflowCache(props.repo);
  if (cached) {
    workflows.value = cached;
    return;
  }
  try {
    const items = await listWorkflows(props.repo);
    setWorkflowCache(props.repo, items);
    workflows.value = items;
  } catch {
    workflows.value = [];
  }
}

watch(
  () => [props.kind, props.repo],
  () => {
    resetItems();
    activeWorkflowId.value = getLastWorkflow(`${props.kind}|${props.repo}`) ?? 0;
    filter.value = getLastFilter(props.kind) ?? (props.kind === 'run' ? 'all' : 'open');
    void loadWorkflows();
    if (!applyCached()) queueLoad(true);
  },
  { immediate: true }
);

watch(
  () => props.reload,
  () => {
    resetItems();
    deleteWorkflowCache(props.repo);
    void loadWorkflows();
    queueLoad(true);
  }
);

watch(filter, () => {
  setLastFilter(props.kind, filter.value);
  if (props.kind === 'run' || filter.value === loadedFilter) return;
  resetItems();
  if (!applyCached()) queueLoad(true);
});

onMounted(() => {
  if (!sentinel.value) return;
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void load(false);
    },
    { rootMargin: '240px' }
  );
  observer.observe(sentinel.value);
});

onUnmounted(() => {
  observer?.disconnect();
  observer = null;
});
</script>
