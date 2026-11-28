<template>
  <div class="gh-page">
    <header class="gh-header">
      <button class="gh-icon-btn" type="button" :aria-label="detail ? '返回列表' : '关闭'" @click="goBack">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <line x1="19" y1="12" x2="5" y2="12"></line>
          <polyline points="12 19 5 12 12 5"></polyline>
        </svg>
      </button>
      <div class="gh-header-main">
        <div class="gh-title">{{ detail ? `#${detail.number}` : 'GitHub' }}</div>
        <button class="gh-subtitle" type="button" @click="openRepoSheet">
          <span>{{ repo || '未识别仓库' }}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </button>
      </div>
      <button class="gh-icon-btn" :class="{ spinning: refreshing }" type="button" aria-label="刷新" @click="refresh">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="23 4 23 10 17 10"></polyline>
          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
        </svg>
      </button>
    </header>

    <main class="gh-main">
      <div v-if="booting" class="gh-state">
        <span class="gh-spinner"></span>
        <span>正在检测 gh 环境…</span>
      </div>

      <div v-else-if="!ghInstalled" class="gh-connect">
        <h2>安装 GitHub CLI</h2>
        <p>当前执行环境没有 gh 命令，页面数据全部由它提供。可以直接在这里安装：Debian / Ubuntu 走包管理器，其它环境下载官方二进制到 /usr/local/bin。</p>
        <div class="gh-form-actions" style="justify-content: flex-start">
          <aicode-button variant="primary" :disabled="installing" @click="install">
            {{ installing ? '正在安装…' : '安装 gh' }}
          </aicode-button>
          <aicode-button :disabled="installing" @click="bootstrap">重新检测</aicode-button>
        </div>
        <p v-if="installing" class="gh-note" style="padding-top: 12px">需要访问 GitHub 下载，网络慢时可能耗时较久，请保持页面打开。</p>
      </div>

      <div v-else-if="!login" class="gh-connect">
        <h2>连接 GitHub</h2>
        <p>页面数据由当前执行环境的 gh CLI 提供。先在终端完成一次登录：</p>
        <div class="gh-code">
          <span>gh auth login</span>
          <button class="gh-link" type="button" @click="copy('gh auth login')">复制</button>
        </div>
        <p>也可以使用 Personal Access Token（repo 权限即可）。Token 保存在插件私有目录，不会出现在命令记录里。</p>
        <div class="gh-form-actions" style="justify-content: flex-start">
          <aicode-button variant="primary" @click="tokenSheet = true">填写 Token</aicode-button>
          <aicode-button :disabled="rechecking" @click="recheck">重新检测</aicode-button>
        </div>
        <p class="gh-note" style="padding: 12px 0 0">{{ versionText }}</p>
      </div>

      <div v-else-if="!repo" class="gh-connect">
        <h2>选择仓库</h2>
        <p>当前工作区没有识别到 GitHub 仓库，可以手动填写 owner/repo，或在填写后从最近使用里切换。</p>
        <div class="gh-form-actions" style="justify-content: flex-start">
          <aicode-button variant="primary" @click="openRepoSheet">填写仓库</aicode-button>
          <aicode-button :disabled="rechecking" @click="recheck">重新识别</aicode-button>
        </div>
      </div>

      <template v-else>
        <div v-if="!detail && outdated && !bannerDismissed" class="gh-banner">
          <span>gh {{ ghVersionNumber }} 版本较旧，建议升级</span>
          <button class="gh-link" type="button" :disabled="installing" @click="upgrade">
            {{ installing ? '升级中…' : '升级' }}
          </button>
          <button class="gh-link" type="button" @click="bannerDismissed = true">忽略</button>
        </div>

        <PrDetail
          v-if="detail?.kind === 'pr'"
          :repo="repo"
          :number="detail.number"
          :reload="refreshAll"
          @changed="listReload++"
        />
        <IssueDetail
          v-else-if="detail?.kind === 'issue'"
          :repo="repo"
          :number="detail.number"
          :reload="refreshAll"
          @changed="listReload++"
        />
        <RunDetail
          v-else-if="detail?.kind === 'run'"
          :repo="repo"
          :number="detail.number"
          :reload="refreshAll"
          @changed="listReload++"
        />
        <ListPane v-else :kind="activeTab" :repo="repo" :reload="listKey" @open="openDetail" />
      </template>
    </main>

    <nav v-if="login && repo && !detail" class="gh-tabbar">
      <div class="gh-tabbar-inner">
        <button
          v-for="tab in tabs"
          :key="tab.value"
          class="gh-tab"
          :class="{ active: activeTab === tab.value }"
          type="button"
          @click="activeTab = tab.value"
        >
          <span v-html="tab.icon"></span>
          <span>{{ tab.label }}</span>
        </button>
      </div>
    </nav>

    <aicode-bottom-sheet v-model="repoSheet" title="仓库">
      <p class="gh-note">填写 owner/repo，或直接粘贴仓库链接。</p>
      <input v-model="repoInput" class="gh-text-input" placeholder="jieapi/AiCode" @keyup.enter="applyRepo(repoInput)" />
      <div class="gh-form-actions">
        <aicode-button :disabled="repoBusy" @click="useDetected">使用当前仓库</aicode-button>
        <aicode-button variant="primary" :disabled="repoBusy" @click="applyRepo(repoInput)">保存</aicode-button>
      </div>
      <template v-if="recentRepos.length">
        <div class="gh-section-title">最近使用</div>
        <div class="gh-card">
          <button v-for="item in recentRepos" :key="item" class="gh-row" type="button" @click="applyRepo(item)">
            <span class="gh-row-main">
              <span class="gh-row-title">{{ item }}</span>
            </span>
          </button>
        </div>
      </template>
    </aicode-bottom-sheet>

    <aicode-bottom-sheet v-model="tokenSheet" title="Personal Access Token">
      <p class="gh-note">Token 以 GH_TOKEN 注入 gh 命令；保存空值会清除并回到 gh 自身登录状态。</p>
      <input v-model="tokenInput" class="gh-text-input" type="password" placeholder="ghp_…" />
      <div class="gh-form-actions">
        <aicode-button @click="tokenSheet = false">取消</aicode-button>
        <aicode-button variant="primary" :disabled="tokenBusy" @click="saveTokenAndCheck">保存并验证</aicode-button>
      </div>
    </aicode-bottom-sheet>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import IssueDetail from '../views/IssueDetail.vue';
import ListPane from '../views/ListPane.vue';
import PrDetail from '../views/PrDetail.vue';
import RunDetail from '../views/RunDetail.vue';
import { checkAuth, detectRepo, ghVersionInfo, installGh, pageContext, parseRepo, saveToken } from '../lib/gh';
import { compareVersion } from '../lib/format';

type Tab = 'pr' | 'issue' | 'run';

const booting = ref(true);
const rechecking = ref(false);
const refreshing = ref(false);
const ghInstalled = ref(true);
const installing = ref(false);
const login = ref<string | null>(null);
const repo = ref('');
const versionText = ref('');
const ghVersionNumber = ref('');
const bannerDismissed = ref(false);
const activeTab = ref<Tab>('pr');
const detail = ref<{ kind: Tab; number: number } | null>(null);
const refreshAll = ref(0);
const listReload = ref(0);
const repoSheet = ref(false);
const repoInput = ref('');
const repoBusy = ref(false);
const recentRepos = ref<string[]>([]);
const tokenSheet = ref(false);
const tokenInput = ref('');
const tokenBusy = ref(false);

let disposeBack: (() => void) | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let listScrollTop = 0;

const tabs = [
  {
    value: 'pr' as Tab,
    label: 'PR',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="18" r="3"></circle><circle cx="6" cy="6" r="3"></circle><path d="M13 6h3a2 2 0 0 1 2 2v7"></path><line x1="6" y1="9" x2="6" y2="21"></line></svg>'
  },
  {
    value: 'issue' as Tab,
    label: 'Issue',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>'
  },
  {
    value: 'run' as Tab,
    label: 'Actions',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>'
  }
];

const listKey = computed(() => refreshAll.value + listReload.value);
const outdated = computed(
  () =>
    ghInstalled.value &&
    ghVersionNumber.value !== '' &&
    compareVersion(ghVersionNumber.value, '2.40.0') < 0
);

async function bootstrap(): Promise<void> {
  booting.value = true;
  const ctx = await pageContext();
  document.documentElement.dataset.theme = ctx.theme === 'dark' ? 'dark' : 'light';
  const info = await ghVersionInfo();
  ghInstalled.value = info.installed;
  ghVersionNumber.value = info.version;
  versionText.value = info.installed ? `gh ${info.version}` : '未检测到 gh';
  recentRepos.value = await readRecent();
  login.value = info.installed ? await checkAuth() : null;
  if (login.value) {
    repo.value = await resolveRepo();
  }
  booting.value = false;
}

async function install(): Promise<void> {
  installing.value = true;
  try {
    await installGh();
    await aicode.toast('gh 安装完成');
    await bootstrap();
  } catch (failure) {
    await aicode.toast(failure instanceof Error ? failure.message : String(failure));
  } finally {
    installing.value = false;
  }
}

async function upgrade(): Promise<void> {
  installing.value = true;
  try {
    await installGh(true);
    await aicode.toast('gh 已升级');
    await bootstrap();
  } catch (failure) {
    await aicode.toast(failure instanceof Error ? failure.message : String(failure));
  } finally {
    installing.value = false;
  }
}

async function resolveRepo(): Promise<string> {
  const detected = await detectRepo();
  if (detected) {
    await rememberRepo(detected);
    return detected;
  }
  try {
    const saved = await aicode.secrets.get('repo');
    return saved.value || '';
  } catch {
    return '';
  }
}

async function readRecent(): Promise<string[]> {
  try {
    const saved = await aicode.secrets.get('repos');
    const list = saved.value ? (JSON.parse(saved.value) as unknown) : [];
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

async function rememberRepo(value: string): Promise<void> {
  const list = [value, ...recentRepos.value.filter((item) => item !== value)].slice(0, 8);
  recentRepos.value = list;
  await aicode.secrets.set('repo', value).catch(() => undefined);
  await aicode.secrets.set('repos', JSON.stringify(list)).catch(() => undefined);
}

function openRepoSheet(): void {
  repoInput.value = repo.value;
  repoSheet.value = true;
}

async function applyRepo(value: string): Promise<void> {
  const trimmed = value.trim();
  const parsed = parseRepo(trimmed) ?? trimmed;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(parsed)) {
    await aicode.toast('仓库格式应为 owner/repo');
    return;
  }
  repoBusy.value = true;
  try {
    repo.value = parsed;
    detail.value = null;
    listReload.value++;
    await rememberRepo(parsed);
    repoSheet.value = false;
  } finally {
    repoBusy.value = false;
  }
}

async function useDetected(): Promise<void> {
  repoBusy.value = true;
  try {
    const detected = await detectRepo();
    if (!detected) {
      await aicode.toast('没有识别到 GitHub 仓库');
      return;
    }
    await applyRepo(detected);
  } finally {
    repoBusy.value = false;
  }
}

async function saveTokenAndCheck(): Promise<void> {
  tokenBusy.value = true;
  try {
    await saveToken(tokenInput.value);
    login.value = await checkAuth();
    if (!login.value) {
      await aicode.toast('Token 无效或没有访问权限');
      return;
    }
    tokenSheet.value = false;
    tokenInput.value = '';
    if (!repo.value) repo.value = await resolveRepo();
    await aicode.toast(`已连接 ${login.value}`);
  } finally {
    tokenBusy.value = false;
  }
}

async function recheck(): Promise<void> {
  rechecking.value = true;
  try {
    login.value = await checkAuth();
    if (!login.value) {
      await aicode.toast('仍未检测到可用的 gh 登录');
      return;
    }
    if (!repo.value) repo.value = await resolveRepo();
  } finally {
    rechecking.value = false;
  }
}

function refresh(): void {
  refreshing.value = true;
  refreshAll.value++;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshing.value = false;
  }, 700);
}

function openDetail(number: number): void {
  listScrollTop = window.scrollY;
  detail.value = { kind: activeTab.value, number };
}

function closeDetail(): void {
  detail.value = null;
  setTimeout(() => window.scrollTo({ top: listScrollTop }), 0);
}

function goBack(): void {
  if (detail.value) {
    closeDetail();
    return;
  }
  void aicode.ui.close();
}

function copy(text: string): void {
  void aicode.clipboard.write(text).then(() => aicode.toast('已复制'));
}

onMounted(() => {
  void bootstrap();
  void aicode.ui.onBack(() => {
    if (detail.value) {
      closeDetail();
      return true;
    }
    return false;
  }).then((dispose) => {
    disposeBack = dispose;
  });
});

onUnmounted(() => {
  disposeBack?.();
  if (refreshTimer) clearTimeout(refreshTimer);
});
</script>
