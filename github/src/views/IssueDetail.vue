<template>
  <div>
    <div v-if="loading && !detail" class="gh-state">
      <span class="gh-spinner"></span>
      <span>正在读取 Issue…</span>
    </div>

    <div v-else-if="error" class="gh-error">{{ error }}</div>

    <template v-else-if="detail">
      <div class="gh-detail-head">
        <h2 class="gh-detail-title">{{ detail.title }}</h2>
        <div class="gh-detail-meta">
          <span class="gh-badge" :class="'tone-' + state.tone">{{ state.label }}</span>
          <span>#{{ detail.number }}</span>
          <span>·</span>
          <span>{{ detail.author?.login || '未知' }}</span>
          <span>·</span>
          <span>{{ relativeTime(detail.createdAt) }}</span>
        </div>
        <div v-if="detail.labels?.length" class="gh-detail-meta">
          <span v-for="label in detail.labels" :key="label.name" class="gh-label">{{ label.name }}</span>
        </div>
      </div>

      <div class="gh-card">
        <div class="gh-btn-row">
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

      <div class="gh-section-title">讨论{{ comments.length ? `（${comments.length}）` : '' }}</div>
      <template v-if="comments.length">
        <div v-for="item in comments" :key="item.key" class="gh-comment-card">
          <div class="gh-comment-head">
            <span class="gh-avatar">{{ initial(item.author) }}</span>
            <span class="gh-comment-author">{{ item.author }}</span>
            <span class="gh-comment-time">{{ relativeTime(item.createdAt) }}</span>
            <button class="gh-link gh-reply-link" type="button" @click="startReply(item)">回复</button>
          </div>
          <div class="gh-comment-body aicode-markdown" v-html="renderMarkdown(item.body)"></div>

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
        <div class="gh-body-empty">还没有评论</div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { commentOn, issueStateReason, setIssueState, viewIssue, type IssueDetail } from '../lib/gh';
import { initial, issueState, relativeTime } from '../lib/format';
import { renderMarkdown } from '../lib/markdown';

interface TimelineItem {
  key: string;
  author: string;
  body: string;
  createdAt: string;
}

const props = defineProps<{ repo: string; number: number; reload: number }>();
const emit = defineEmits<{ changed: [] }>();

const detail = ref<IssueDetail | null>(null);
const loading = ref(false);
const error = ref('');
const busy = ref(false);
const commentOpen = ref(false);
const commentText = ref('');
const replyTarget = ref<TimelineItem | null>(null);
const replyText = ref('');

const state = computed(() => issueState(detail.value ?? { state: 'OPEN' }));

const comments = computed<TimelineItem[]>(() =>
  (detail.value?.comments ?? []).map((comment, index) => ({
    key: `comment-${index}`,
    author: comment.author?.login ?? '未知',
    body: comment.body ?? '',
    createdAt: comment.createdAt ?? ''
  }))
);

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const [data, reason] = await Promise.all([
      viewIssue(props.repo, props.number),
      issueStateReason(props.repo, props.number).catch(() => null)
    ]);
    detail.value = { ...data, stateReason: reason ?? data.stateReason ?? null };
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

async function setState(open: boolean): Promise<void> {
  busy.value = true;
  try {
    await setIssueState(props.repo, props.number, open);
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
    await commentOn(props.repo, 'issue', props.number, commentText.value.trim());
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
    const quoted = `> @${target.author}: ${quote(target.body) || '没有附加说明'}\n\n`;
    await commentOn(props.repo, 'issue', props.number, quoted + replyText.value.trim());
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
