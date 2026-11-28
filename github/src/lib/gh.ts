/**
 * 插件页面与容器内 gh CLI 之间的唯一通道。
 * 所有命令都经由宿主 aicode.bash 在当前工作区执行，认证优先使用 gh 自身的 hosts.yml，
 * 没有可用登录时再用页面里保存的 Personal Access Token（写入插件私有目录，命令串中不出现明文）。
 */

export interface PageContextInfo {
  workspace: string;
  workspaceName: string;
  dataDir: string;
  languageTag: string;
  theme: string;
}

export interface GhRunResult {
  output: string;
  exitCode: number | null;
  truncated: boolean;
}

export class GhError extends Error {
  readonly detail: string;

  constructor(message: string, detail = '') {
    super(message);
    this.name = 'GhError';
    this.detail = detail;
  }
}

const TOKEN_VIRTUAL = 'data://gh-token';

let contextPromise: Promise<PageContextInfo> | null = null;
let tokenReady: boolean | null = null;

export function shellQuote(value: string): string {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

export function pageContext(): Promise<PageContextInfo> {
  if (!contextPromise) {
    contextPromise = aicode
      .context()
      .then((ctx) => {
        if (!('workspace' in ctx)) throw new Error('overlay page has no workspace');
        return {
          workspace: ctx.workspace || '~/workspace',
          workspaceName: ctx.workspaceName || '',
          dataDir: ctx.dataDir || '',
          languageTag: ctx.languageTag || 'zh-CN',
          theme: ctx.theme || 'light'
        };
      })
      .catch(() => ({
        workspace: '~/workspace',
        workspaceName: '',
        dataDir: '',
        languageTag: 'zh-CN',
        theme: 'light'
      }));
  }
  return contextPromise;
}

async function hasToken(): Promise<boolean> {
  if (tokenReady === null) {
    try {
      const stat = await aicode.fs.stat(TOKEN_VIRTUAL);
      tokenReady = stat.exists;
    } catch {
      tokenReady = false;
    }
  }
  return tokenReady;
}

export async function saveToken(token: string): Promise<void> {
  const value = token.trim();
  if (!value) {
    await aicode.fs.delete(TOKEN_VIRTUAL).catch(() => undefined);
    tokenReady = false;
    return;
  }
  await aicode.fs.write(TOKEN_VIRTUAL, value);
  tokenReady = true;
}

async function commandPrefix(ctx: PageContextInfo): Promise<string> {
  let prefix = 'export PATH="$HOME/.local/bin:/usr/local/bin:$PATH"; export GH_PAGER=cat; export GIT_TERMINAL_PROMPT=0; ';
  if (await hasToken()) {
    const file = `${ctx.dataDir}/gh-token`;
    prefix += `export GH_TOKEN="$(cat ${shellQuote(file)})"; `;
  }
  return prefix + `cd ${shellQuote(ctx.workspace)} && `;
}

export async function runGh(args: string[], options: { repo?: string; timeout?: number } = {}): Promise<GhRunResult> {
  const ctx = await pageContext();
  const parts = args.map(shellQuote).join(' ');
  const repo = options.repo ? ` -R ${shellQuote(options.repo)}` : '';
  const command = `${await commandPrefix(ctx)}gh ${parts}${repo} 2>&1`;
  const result = await aicode.bash(command, { timeout: options.timeout ?? 60 });
  if (result.exitCode !== 0) {
    throw new GhError(clip(describeFailure(result.output)), result.output);
  }
  if (result.truncated) {
    throw new GhError('命令输出过大被截断，请刷新重试');
  }
  return result;
}

function clip(text: string, max = 240): string {
  const value = text.trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function describeFailure(output: string): string {
  const text = output.trim();
  if (!text) return '命令执行失败，没有输出';
  if (/gh: (command )?not found|gh: not found/i.test(text)) {
    return '当前执行环境没有 gh 命令，请先在终端安装 GitHub CLI';
  }
  const line = text.split('\n').find((item) => item.trim()) ?? text;
  return line.trim();
}

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw new GhError('命令没有返回内容');
  try {
    return JSON.parse(trimmed);
  } catch {
    // gh 的警告行可能混在 stdout 前面，取首尾的 JSON 边界再试一次。
  }
  const starts = [trimmed.indexOf('['), trimmed.indexOf('{')].filter((index) => index >= 0);
  const start = starts.length ? Math.min(...starts) : -1;
  const end = Math.max(trimmed.lastIndexOf(']'), trimmed.lastIndexOf('}'));
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      // 交给下面的统一错误。
    }
  }
  throw new GhError(clip(trimmed.split('\n')[0]));
}

export async function ghJson<T>(args: string[], options: { repo?: string; timeout?: number } = {}): Promise<T> {
  const result = await runGh(args, options);
  return parseJson(result.output) as T;
}

export interface GhVersionInfo {
  installed: boolean;
  version: string;
}

export async function ghVersionInfo(): Promise<GhVersionInfo> {
  try {
    const result = await runGh(['--version'], { timeout: 20 });
    const line = result.output.split('\n')[0].trim();
    const match = line.match(/gh version ([0-9][0-9.]*)/);
    return { installed: true, version: match ? match[1] : line };
  } catch {
    return { installed: false, version: '' };
  }
}

const BINARY_INSTALL_STEPS = [
  'set -e',
  'arch=$(uname -m)',
  'case "$arch" in',
  '  aarch64|arm64) asset=arm64 ;;',
  '  x86_64|amd64) asset=amd64 ;;',
  '  *) echo "unsupported architecture: $arch"; exit 1 ;;',
  'esac',
  'if ! command -v curl >/dev/null 2>&1 || ! command -v python3 >/dev/null 2>&1; then',
  '  echo "需要 curl 与 python3 才能下载 gh"',
  '  exit 1',
  'fi',
  'tag=$(curl -fsSL https://api.github.com/repos/cli/cli/releases/latest | python3 -c "import sys,json;print(json.load(sys.stdin)[\'tag_name\'])" 2>/dev/null || true)',
  'if [ -z "$tag" ]; then echo "无法获取 gh 版本，请检查网络后重试"; exit 1; fi',
  'ver=${tag#v}',
  'tmp=$(mktemp -d)',
  'echo "下载 gh $ver ($asset)"',
  'curl -fsSL "https://github.com/cli/cli/releases/download/${tag}/gh_${ver}_linux_${asset}.tar.gz" -o "$tmp/gh.tgz"',
  'tar -xzf "$tmp/gh.tgz" -C "$tmp"',
  'target=/usr/local/bin',
  'if [ ! -w "$target" ]; then target="$HOME/.local/bin"; fi',
  'mkdir -p "$target"',
  'install -m 755 "$tmp/gh_${ver}_linux_${asset}/bin/gh" "$target/gh"',
  'rm -rf "$tmp"',
  '"$target/gh" --version',
  'echo "已安装到 $target/gh"'
];

const APT_INSTALL_STEPS = [
  'set -e',
  'if command -v apt-get >/dev/null 2>&1; then',
  '  apt-get update -qq >/dev/null 2>&1 || true',
  '  if apt-get install -y gh >/dev/null 2>&1 && command -v gh >/dev/null 2>&1; then',
  '    gh --version',
  '    exit 0',
  '  fi',
  'fi'
];

/** 安装 gh：优先系统包管理器，失败后下载官方二进制。需要当前执行环境有网络。 */
export async function installGh(skipPackageManager = false): Promise<void> {
  const script = (skipPackageManager
    ? BINARY_INSTALL_STEPS
    : APT_INSTALL_STEPS.concat(BINARY_INSTALL_STEPS)
  ).join('\n');
  const result = await aicode.bash(script, { timeout: 300 });
  if (result.exitCode !== 0) {
    throw new GhError(clip(describeFailure(result.output)), result.output);
  }
}

export async function ghVersion(): Promise<string> {
  const info = await ghVersionInfo();
  return info.installed ? `gh ${info.version}` : '未检测到 gh';
}

export async function checkAuth(): Promise<string | null> {
  try {
    const result = await runGh(['api', 'user', '--jq', '.login'], { timeout: 30 });
    const login = result.output.trim().split('\n').pop() ?? '';
    return login || null;
  } catch {
    return null;
  }
}

export function parseRepo(remote: string): string | null {
  const value = remote.trim().replace(/\.git$/, '');
  const match =
    value.match(/^git@[^:]+:([^/]+\/[^/]+)$/) ??
    value.match(/^ssh:\/\/[^/]+\/([^/]+\/[^/]+)$/) ??
    value.match(/^https?:\/\/[^/]+\/([^/]+\/[^/]+)$/) ??
    value.match(/^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)$/);
  return match ? match[1] : null;
}

export async function detectRepo(): Promise<string | null> {
  try {
    const result = await runGh(['repo', 'view', '--json', 'nameWithOwner'], { timeout: 30 });
    const data = parseJson(result.output) as { nameWithOwner?: string };
    if (data.nameWithOwner) return data.nameWithOwner;
  } catch {
    // 继续用 git 配置兜底，gh 在非 GitHub 远端或未认证时会失败。
  }
  try {
    const result = await aicode.bash(`git config --get remote.origin.url 2>/dev/null`, { timeout: 20 });
    return parseRepo(result.output);
  } catch {
    return null;
  }
}

export interface PrListItem {
  number: number;
  title: string;
  state: string;
  isDraft: boolean;
  author: { login: string };
  createdAt: string;
  updatedAt: string;
  headRefName: string;
  baseRefName: string;
  url: string;
}

export interface PrCheck {
  __typename?: string;
  name?: string;
  context?: string;
  status?: string;
  state?: string;
  conclusion?: string;
  detailsUrl?: string;
  targetUrl?: string;
  workflowName?: string;
}

export interface PrDetail extends PrListItem {
  body: string;
  additions: number;
  deletions: number;
  files: { path: string; additions: number; deletions: number }[];
  commits: { oid: string; messageHeadline: string; authors: { login?: string; name?: string }[] }[];
  reviews: { state: string; author: { login: string }; body: string; submittedAt?: string }[];
  comments: { author: { login: string }; body: string; createdAt: string }[];
  mergeable: string;
  mergeStateStatus: string;
  statusCheckRollup: PrCheck[];
  labels: { name: string; color: string }[];
}

export interface IssueListItem {
  number: number;
  title: string;
  state: string;
  stateReason?: string | null;
  author: { login: string } | null;
  labels: { name: string; color: string }[];
  createdAt: string;
  updatedAt: string;
  url: string;
}

export interface IssueComment {
  author: { login: string } | null;
  body: string;
  createdAt: string;
}

export interface IssueDetail extends IssueListItem {
  body: string;
  comments: IssueComment[];
}

export interface RunListItem {
  databaseId: number;
  name: string;
  displayTitle: string;
  workflowName: string;
  status: string;
  conclusion: string;
  headBranch: string;
  event: string;
  createdAt: string;
  url: string;
}

export interface RunStep {
  name: string;
  number: number;
  status: string;
  conclusion: string;
}

export interface RunJob {
  databaseId: number;
  name: string;
  status: string;
  conclusion: string;
  startedAt: string;
  completedAt: string;
  steps: RunStep[];
}

export interface RunDetail extends RunListItem {
  jobs: RunJob[];
}

export interface PageResult<T> {
  items: T[];
  hasMore: boolean;
}

export interface WorkflowItem {
  id: number;
  name: string;
  path: string;
  state: string;
}

const PER_PAGE = 20;
const PR_DETAIL_FIELDS =
  'number,title,state,isDraft,author,body,additions,deletions,files,commits,reviews,comments,mergeable,mergeStateStatus,headRefName,baseRefName,url,statusCheckRollup,labels,createdAt,updatedAt';
const ISSUE_DETAIL_FIELDS = 'number,title,state,author,body,labels,comments,createdAt,updatedAt,url';
const RUN_DETAIL_FIELDS = `databaseId,name,displayTitle,workflowName,status,conclusion,headBranch,event,createdAt,url,jobs`;

const PR_QUERY =
  '[.[] | {number: .number, title: .title, state: .state, isDraft: .draft, author: (.user.login // null), createdAt: .created_at, updatedAt: .updated_at, headRefName: .head.ref, baseRefName: .base.ref, url: .html_url, merged: (.merged_at != null)}]';

interface RestPrRow {
  number: number;
  title: string;
  state: string;
  isDraft?: boolean;
  author?: string | null;
  createdAt: string;
  updatedAt: string;
  headRefName: string;
  baseRefName: string;
  url: string;
  merged?: boolean;
}

export async function listPullRequests(
  repo: string,
  state: string,
  page = 1
): Promise<PageResult<PrListItem>> {
  const rows = await ghJson<RestPrRow[]>(
    [
      'api',
      `repos/${repo}/pulls?state=${state}&per_page=${PER_PAGE}&page=${page}&sort=updated&direction=desc`,
      '--jq',
      PR_QUERY
    ],
    { timeout: 60 }
  );
  return {
    items: rows.map((row) => ({
      number: row.number,
      title: row.title,
      state: row.merged ? 'MERGED' : String(row.state).toUpperCase(),
      isDraft: Boolean(row.isDraft),
      author: { login: row.author ?? '未知' },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      headRefName: row.headRefName,
      baseRefName: row.baseRefName,
      url: row.url
    })),
    hasMore: rows.length === PER_PAGE
  };
}

export function viewPullRequest(repo: string, number: number): Promise<PrDetail> {
  return ghJson<PrDetail>(['pr', 'view', String(number), '--json', PR_DETAIL_FIELDS], { repo, timeout: 90 });
}

interface RestIssueRow {
  number: number;
  title: string;
  state: string;
  stateReason?: string | null;
  author?: string | null;
  labels?: { name: string; color: string }[];
  createdAt: string;
  updatedAt: string;
  url: string;
  isPr?: boolean;
}

/** REST 返回的 issue 对象很大，在 gh 侧用 --jq 裁到需要的字段，避免输出被截断。 */
const ISSUE_QUERY =
  '[.[] | {number: .number, title: .title, state: .state, stateReason: .state_reason, author: (.user.login // null), labels: [.labels[] | {name: .name, color: .color}], createdAt: .created_at, updatedAt: .updated_at, url: .html_url, isPr: (.pull_request != null)}]';

/** Issue 的 `stateReason` 只有 REST 接口暴露，gh 2.23 的 --json 字段表里没有。 */
export async function listIssues(
  repo: string,
  state: string,
  page = 1
): Promise<PageResult<IssueListItem>> {
  const rows = await ghJson<RestIssueRow[]>(
    [
      'api',
      `repos/${repo}/issues?state=${state}&per_page=${PER_PAGE}&page=${page}&sort=updated`,
      '--jq',
      ISSUE_QUERY
    ],
    { timeout: 60 }
  );
  const items = rows
    .filter((row) => !row.isPr)
    .map((row) => ({
      number: row.number,
      title: row.title,
      state: String(row.state).toUpperCase(),
      stateReason: row.stateReason ?? null,
      author: row.author ? { login: row.author } : null,
      labels: row.labels ?? [],
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      url: row.url
    }));
  return { items, hasMore: rows.length === PER_PAGE };
}

export async function issueStateReason(repo: string, number: number): Promise<string | null> {
  const result = await runGh(['api', `repos/${repo}/issues/${number}`, '--jq', '.state_reason'], {
    timeout: 30
  });
  const value = result.output.trim();
  return !value || value === 'null' ? null : value;
}

export function viewIssue(repo: string, number: number): Promise<IssueDetail> {
  return ghJson<IssueDetail>(['issue', 'view', String(number), '--json', ISSUE_DETAIL_FIELDS], {
    repo,
    timeout: 60
  });
}

const RUN_QUERY =
  '.workflow_runs | [.[] | {databaseId: .id, name: .name, displayTitle: .display_title, workflowName: .name, status: .status, conclusion: (.conclusion // ""), headBranch: .head_branch, event: .event, createdAt: .created_at, url: .html_url}]';

interface RestRunRow {
  databaseId: number;
  name: string;
  displayTitle: string;
  workflowName: string;
  status: string;
  conclusion: string;
  headBranch: string;
  event: string;
  createdAt: string;
  url: string;
}

export async function listRuns(
  repo: string,
  page = 1,
  workflowId?: number
): Promise<PageResult<RunListItem>> {
  const base = workflowId
    ? `repos/${repo}/actions/workflows/${workflowId}/runs`
    : `repos/${repo}/actions/runs`;
  const rows = await ghJson<RestRunRow[]>(
    ['api', `${base}?per_page=${PER_PAGE}&page=${page}`, '--jq', RUN_QUERY],
    { timeout: 60 }
  );
  return {
    items: rows.map((row) => ({
      databaseId: row.databaseId,
      name: row.name,
      displayTitle: row.displayTitle,
      workflowName: row.workflowName,
      status: row.status,
      conclusion: row.conclusion,
      headBranch: row.headBranch,
      event: row.event,
      createdAt: row.createdAt,
      url: row.url
    })),
    hasMore: rows.length === PER_PAGE
  };
}

const WORKFLOW_QUERY = '[.workflows[] | {id: .id, name: .name, path: .path, state: .state}]';

export async function listWorkflows(repo: string): Promise<WorkflowItem[]> {
  return ghJson<WorkflowItem[]>(
    ['api', `repos/${repo}/actions/workflows?per_page=50`, '--jq', WORKFLOW_QUERY],
    { timeout: 60 }
  );
}

export function viewRun(repo: string, id: number): Promise<RunDetail> {
  return ghJson<RunDetail>(['run', 'view', String(id), '--json', RUN_DETAIL_FIELDS], { repo, timeout: 90 });
}

export async function mergePullRequest(
  repo: string,
  number: number,
  method: 'merge' | 'squash' | 'rebase',
  deleteBranch: boolean
): Promise<void> {
  const args = ['pr', 'merge', String(number), `--${method}`];
  if (deleteBranch) args.push('--delete-branch');
  await runGh(args, { repo, timeout: 120 });
}

export async function setPullRequestState(repo: string, number: number, open: boolean): Promise<void> {
  await runGh(['pr', open ? 'reopen' : 'close', String(number)], { repo, timeout: 60 });
}

export async function setIssueState(repo: string, number: number, open: boolean): Promise<void> {
  await runGh(['issue', open ? 'reopen' : 'close', String(number)], { repo, timeout: 60 });
}

export async function commentOn(
  repo: string,
  kind: 'pr' | 'issue',
  number: number,
  body: string
): Promise<void> {
  await runGh([kind, 'comment', String(number), '-b', body], { repo, timeout: 60 });
}

export async function createIssue(repo: string, title: string, body: string): Promise<string> {
  const result = await runGh(['issue', 'create', '-t', title, '-b', body], { repo, timeout: 90 });
  return result.output.trim();
}

export async function rerunWorkflow(repo: string, id: number, failedOnly: boolean): Promise<void> {
  const args = ['run', 'rerun', String(id)];
  if (failedOnly) args.push('--failed');
  await runGh(args, { repo, timeout: 120 });
}

export async function cancelWorkflow(repo: string, id: number): Promise<void> {
  await runGh(['run', 'cancel', String(id)], { repo, timeout: 60 });
}
