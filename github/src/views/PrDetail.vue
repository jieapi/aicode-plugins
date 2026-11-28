<template>
  <div>
    <div v-if="loading && !detail" class="gh-state">
      <span class="gh-spinner"></span>
      <span>正在读取 Pull request…</span>
    </div>

    <div v-else-if="error" class="gh-error">{{ error }}</div>

    <template v-else-if="detail">
      <div class="gh-detail-head">
        <h2 class="gh-detail-title">{{ detail.title }}</h2>
        <div class="gh-detail-meta">
          <span class="gh-badge" :class="'tone-' + state.tone">{{ state.label }}</span>
          <span>#{{ detail.number }}</span>
          <span>·</span>
          <span>{{ detail.author?.login }}</span>
          <span>·</span>
          <span>{{ detail.headRefName }} → {{ detail.baseRefName }}</span>
        </div>
      </div>

      <div class="gh-card">
        <div class="gh-btn-row">
          <aicode-button v-if="detail.state === 'OPEN'" variant="primary" :disabled="busy" @click="mergeOpen = true">
            合并
          </aicode-button>
          <aicode-button v-if="detail.state === 'OPEN'" :disabled="busy" @click="setState(false)">关闭</aicode-button>
          <aicode-button v-else :disabled="busy" @click="setState(true)">重新打开</aicode-button>
          <aicode-button :disabled="busy" @click="startComment">评论</aicode-button>
          <aicode-button :disabled="busy" @click="openUrl(detail.url)">浏览器打开</aicode-button>
        </div>

        <div v-if="commentOpen" style="padding: 0 14px 14px">
          <textarea v-model="commentText" class="gh-input" placeholder="写下评论，支持 Markdown"></textarea>
          <div class="gh-form-actions">
            <aicode-button @click="commentOpen = false">取消</aicode-button>
            <aicode-button variant="primary" :disabled="!commentText.trim() || busy" @click="submitComment">
              发送
            </aicode-button>
          </div>
        </div>
      </div>

      <div class="gh-section-title">描述</div>
      <div class="gh-card">
        <div v-if="detail.body" class="gh-body aicode-markdown" v-html="renderMarkdown(detail.body)"></div>
        <div v-else class="gh-body-empty">没有填写描述</div>
      </div>

      <div class="gh-section-title">变更</div>
      <div class="gh-card">
        <div class="gh-fields">
          <div class="gh-field">
            <div class="gh-field-label">提交</div>
            <div class="gh-field-value">{{ detail.commits?.length ?? 0 }}</div>
          </div>
          <div class="gh-field">
            <div class="gh-field-label">文件</div>
            <div class="gh-field-value">{{ detail.files?.length ?? 0 }}</div>
          </div>
          <div class="gh-field">
            <div class="gh-field-label">新增</div>
            <div class="gh-field-value" style="color: var(--aicode-success)">+{{ detail.additions }}</div>
          </div>
          <div class="gh-field">
            <div class="gh-field-label">删除</div>
            <div class="gh-field-value" style="color: var(--aicode-error)">-{{ detail.deletions }}</div>
          </div>
        </div>
      </div>

      <template v-if="checks.length">
        <div class="gh-section-title">检查</div>
        <div class="gh-card">
          <div v-for="(check, index) in checks" :key="index" class="gh-check">
            <span class="gh-status-dot" :class="'tone-' + checkState(check).tone"></span>
            <span class="gh-check-name">{{ checkName(check) }}</span>
            <span class="gh-badge" :class="'tone-' + checkState(check).tone">{{ checkState(check).label }}</span>
          </div>
        </div>
      </template>

      <template v-if="detail.files?.length">
        <div class="gh-section-title">文件（{{ detail.files.length }}）</div>
        <div class="gh-card">
          <div v-for="file in detail.files" :key="file.path" class="gh-file">
            <span class="gh-file-name">{{ file.path }}</span>
            <span class="gh-file-stat">+{{ file.additions }}</span>
            <span class="gh-file-stat del">-{{ file.deletions }}</span>
          </div>
        </div>
      </template>

      <template v-if="detail.commits?.length">
        <div class="gh-section-title">提交（{{ detail.commits.length }}）</div>
        <div class="gh-card">
          <div v-for="commit in detail.commits" :key="commit.oid" class="gh-row" style="cursor: default">
            <span class="gh-row-main">
              <span class="gh-row-title">{{ commit.messageHeadline }}</span>
              <span class="gh-row-sub">{{ commit.oid.slice(0, 7) }} · {{ commit.authors?.[0]?.login || commit.authors?.[0]?.name || '未知' }}</span>
            </span>
          </div>
        </div>
      </template>

      <div class="gh-section-title">讨论{{ timeline.length ? `（${timeline.length}）` : '' }}</div>
      <template v-if="timeline.length">
        <div v-for="item in timeline" :key="item.key" class="gh-comment-card">
          <div class="gh-comment-head">
            <span class="gh-avatar">{{ initial(item.author) }}</span>
            <span class="gh-comment-author">{{ item.author }}</span>
            <span v-if="item.kind === 'review'" class="gh-badge" :class="'tone-' + reviewTone(item.state ?? '')">
              {{ reviewLabel(item.state ?? '') }}
            </span>
            <span class="gh-comment-time">{{ relativeTime(item.createdAt) }}</span>
            <button class="gh-link gh-reply-link" type="button" @click="startReply(item)">回复</button>
          </div>
          <div v-if="item.body" class="gh-comment-body aicode-markdown" v-html="renderMarkdown(item.body)"></div>
          <div v-else class="gh-comment-body" style="color: var(--aicode-subtle-text); font-size: 13px">没有附加说明</div>

          <div v-if="replyTarget?.key === item.key" class="gh-reply-box">
            <div class="gh-quote">回复 @{{ item.author }}：{{ quote(item.body) }}</div>
            <textarea v-model="replyText" class="gh-input" placeholder="写下回复，支持 Markdown"></textarea>
            <div class="gh-form-actions">
              <aicode-button @click="cancelReply">取消</aicode-button>
              <aicode-button variant="primary" :disabled="!replyText.trim() || busy" @click="submitReply">
                发送
              </aicode-button>
            </div>
          </div>
        </div>
      </template>
      <div v-else class="gh-card">
        <div class="gh-body-empty">还没有评论或审查记录</div>
      </div>
    </template>

    <aicode-bottom-sheet v-model="mergeOpen" title="合并 Pull request">
      <p class="gh-note">检查未通过时 gh 会拒绝合并；需要自动合并请先在 GitHub 上开启 auto-merge。</p>
      <aicode-switch v-model="deleteBranch" />
      <p class="gh-note" style="padding-top: 6px">合并后删除远程分支</p>
      <div class="gh-btn-row" style="padding: 12px 0 0">
        <aicode-button variant="primary" :disabled="busy" @click="merge('squash')">压缩合并</aicode-button>
        <aicode-button :disabled="busy" @click="merge('merge')">合并提交</aicode-button>
        <aicode-button :disabled="busy" @click="merge('rebase')">变基合并</aicode-button>
      </div>
    </aicode-bottom-sheet>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  commentOn,
  mergePullRequest,
  setPullRequestState,
  viewPullRequest,
  type PrCheck,
  type PrDetail
} from '../lib/gh';
import { checkName, checkState, initial, prState, relativeTime, reviewLabel, reviewTone } from '../lib/format';
import { renderMarkdown } from '../lib/markdown';

interface TimelineItem {
  key: string;
  kind: 'review' | 'comment';
  author: string;
  state?: string;
  body: string;
  createdAt: string;
}

const props = defineProps<{ repo: string; number: number; reload: number }>();
const emit = defineEmits<{ changed: [] }>();

const detail = ref<PrDetail | null>(null);
const loading = ref(false);
const error = ref('');
const busy = ref(false);
const mergeOpen = ref(false);
const deleteBranch = ref(false);
const commentOpen = ref(false);
const commentText = ref('');
const replyTarget = ref<TimelineItem | null>(null);
const replyText = ref('');

const state = computed(() => prState(detail.value ?? { state: 'OPEN' }));
const checks = computed<PrCheck[]>(() => detail.value?.statusCheckRollup ?? []);

const timeline = computed<TimelineItem[]>(() => {
  if (!detail.value) return [];
  const reviews = (detail.value.reviews ?? []).map((review, index) => ({
    key: `review-${index}`,
    kind: 'review' as const,
    author: review.author?.login ?? '未知',
    state: review.state,
    body: review.body ?? '',
    createdAt: review.submittedAt ?? ''
  }));
  const comments = (detail.value.comments ?? []).map((comment, index) => ({
    key: `comment-${index}`,
    kind: 'comment' as const,
    author: comment.author?.login ?? '未知',
    body: comment.body ?? '',
    createdAt: comment.createdAt ?? ''
  }));
  return [...reviews, ...comments].sort(
    (left, right) => (Date.parse(left.createdAt) || 0) - (Date.parse(right.createdAt) || 0)
  );
});

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    detail.value = await viewPullRequest(props.repo, props.number);
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure);
  } finally {
    loading.value = false;
  }
}

watch(() => [props.repo, props.number, props.reload], () => void load(), { immediate: true });

function quote(body: string): string {
  const text = body.replace(/\s+/g, ' ').trim();
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

function startComment(): void {
  commentOpen.value = !commentOpen.value;
  if (commentOpen.value) cancelReply();
}

function startReply(item: TimelineItem): void {
  replyTarget.value = item;
  replyText.value = '';
  commentOpen.value = false;
}

function cancelReply(): void {
  replyTarget.value = null;
  replyText.value = '';
}

async function merge(method: 'merge' | 'squash' | 'rebase'): Promise<void> {
  busy.value = true;
  try {
    await mergePullRequest(props.repo, props.number, method, deleteBranch.value);
    mergeOpen.value = false;
    await aicode.toast('已合并');
    emit('changed');
    await load();
  } catch (failure) {
    await aicode.toast(failure instanceof Error ? failure.message : String(failure));
  } finally {
    busy.value = false;
  }
}

async function setState(open: boolean): Promise<void> {
  busy.value = true;
  try {
    await setPullRequestState(props.repo, props.number, open);
    await aicode.toast(open ? '已重新打开' : '已关闭');
    emit('changed');
    await load();
  } catch (failure) {
    await aicode.toast(failure instanceof Error ? failure.message : String(failure));
  } finally {
    busy.value = false;
  }
}

async function submitComment(): Promise<void> {
  busy.value = true;
  try {
    await commentOn(props.repo, 'pr', props.number, commentText.value.trim());
    commentText.value = '';
    commentOpen.value = false;
    await aicode.toast('评论已发送');
    await load();
  } catch (failure) {
    await aicode.toast(failure instanceof Error ? failure.message : String(failure));
  } finally {
    busy.value = false;
  }
}

async function submitReply(): Promise<void> {
  const target = replyTarget.value;
  if (!target) return;
  busy.value = true;
  try {
    const label = target.kind === 'review' ? `（${reviewLabel(target.state ?? '')}）` : '';
    const summary = target.body ? quote(target.body) : '没有附加说明';
    const quoted = `> @${target.author}${label}: ${summary}\n\n`;
    await commentOn(props.repo, 'pr', props.number, quoted + replyText.value.trim());
    cancelReply();
    await aicode.toast('回复已发送');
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
