---
name: plugin-dev
description: 用于编写 AiCode 插件、为插件增加能力（技能/子代理/工具/页面/Hook/提供商/浮层），或插件无法运行时进行侧载调试；涵盖仓库结构、plugin.json 清单、SDK handler、页面槽位与本地验证
---

# 编写 AiCode 插件

AiCode 插件以 `.zip` 包安装：包内包含 `plugin.json` 清单与资源文件，按需附带运行时进程和 WebView 页面。安装后在「设置 → 插件」中启停，启用后相关能力出现在技能列表、工具表或界面槽位。

## 相关仓库

| 仓库 | 用途 |
| --- | --- |
| `jieapi/AiCode` | 宿主 App：清单 schema（`plugins/schema/plugin.schema.json`）、独立模板 `plugins/template/`、示例 `plugins/samples/`、文档源码 `docs-site/docs/advanced/plugin/` |
| 作者自有插件仓库 | 插件源码与 GitHub Release 安装包 |
| `jieapi/AiCode-Plugins-Store` | 插件商店索引，仅维护 `index.json`，不含源码与安装包 |
| 用户设备 | 安装后技能、工具与页面生效 |

打包、发布与上架见本插件的 `plugin-release` 技能。

## 参考文档

清单字段、接口签名、槽位取值与打包规则以宿主文档为准：

- 容器内：`~/.aicode/docs/advanced/plugin/`
- 在线：`https://aicode.murk.top/advanced/plugin/`

## 1. 能力选型

| 目标 | 清单键 | 需要 runtime | 需要页面 |
| --- | --- | --- | --- |
| 为 AI 提供规范、检查清单与写作约定 | `skills` | 否 | 否 |
| 为 AI 提供专用子代理角色（如只读审查） | `agents` | 否 | 否 |
| 接入现有 MCP 服务 | `mcp` | 否 | 否 |
| 让 AI 调用插件实现的逻辑 | `tools` | 是 | 否 |
| 监听运行、改写参数、参与审批、扩展备份 | `hooks` / `backup` | 是 | 否 |
| 增加设置页、侧栏入口、菜单动作 | `uiEntries`、`configPage`、`workspaceTools` | 视情况 | 是 |
| 注册 OpenAI 兼容提供商 / 使用 Shizuku / 系统浮层 | `providers`、`shizuku`、`overlay` | 视情况 | 否 |
| 自定义执行后端 / Agent 工作流 / 外部会话源 | `executionBackends`、`workflows`、`sessions` | 是 | 否 |
| 由插件直接调用模型 | `modelAccess` | 是 | 否 |

`contributes` 每类最多 64 项，且至少声明一项，否则清单无效；声明 `handler` 的条目必须同时声明 `runtime`。

推荐技术栈：逻辑使用 TypeScript 与 esbuild 构建单文件 CJS 产物，页面使用 Vue 3 与 Vite。仅提供技能、子代理或 MCP 配置时无需构建链，直接编写文件即为交付产物。

## 2. 仓库与目录

- **单插件仓库**（常见做法）：仓库根目录即插件根，`plugin.json` 位于最外层。
- **多插件仓库**：一个仓库包含多个插件，每个插件一个一级目录，清单位于 `/<插件目录>/plugin.json`。

```text
my-plugin/
├── plugin.json                  # 必填
├── package.json / lock          # 存在构建步骤或运行期依赖时需要
├── build.mjs / build-pages.mjs  # 从模板复制
├── src/index.ts                 # definePlugin 注册 handler
├── src/handlers/*.ts
├── src/pages/*.vue|*.ts|*.html
├── schemas/*.input.json         # 工具参数
├── skills/<id>/SKILL.md
├── agents/<id>.md
├── icons/icon.png
└── dist/                        # 构建产物，宿主只读取此处
```

创建项目：`npx degit jieapi/AiCode/plugins/template my-plugin`，或复制 `plugins/template/` 目录。

## 3. 编写 plugin.json

必填字段：`manifestVersion`（固定为 1）、`id`、`name`、`version`、`publisher`、`repository`、`description`、`license`、`engines`、`contributes`。

| 字段 | 规则 |
| --- | --- |
| `id` | `发布者.插件名`，两段均为小写字母开头、最长 32 字符；**发布后不可修改**，用户按 id 覆盖安装，商店条目亦按 id 关联 |
| `publisher` | 小写，须等于 `id` 第一段，并与商店索引的 `author` 一致 |
| `repository` | 作者自有 HTTPS 仓库地址，安装包由该仓库的 GitHub Release 提供 |
| `engines.pluginApi` | 须包含宿主当前版本，当前为 `^1.0.0` |
| `icon` | 内置图标名，或以 `.png` / `.webp` 结尾的包内相对路径 |
| `name` / `description` | 语言映射（`default` + `zh-CN`）：`name` 最长 120 字符且不含换行，`description` 最长 2000 字符 |

清单中出现宿主不支持的字段会导致安装被拒绝，不要声明暂无用途的字段。校验方式：

```bash
python3 -m pip install --user jsonschema
python3 -c "import json,jsonschema;jsonschema.validate(json.load(open('plugin.json')),json.load(open('plugin.schema.json')));print('ok')"
```

## 4. 能力实现

### 技能（`skills/<id>/SKILL.md`）

- frontmatter 中生效的字段为 `name` 与 `description`；`description` 决定 AI 何时加载，应说明适用场景而非仅列功能名，过长会被压缩为单行。
- 安装后名称由宿主生成为 `插件id:技能id`，文件中的 `name` 不生效；调整名称需修改清单 `id`。
- 正文不可为空，最大 512 KiB；不要在正文中硬编码插件安装路径，SSH 模式下插件仍安装在手机端。

### 子代理（`agents/<id>.md`）

frontmatter 支持 `mode`、`tools`、`inject`；不可声明 `provider` / `model`，二者会动用使用者的付费渠道，声明后安装被拒绝，子代理一律继承父会话。

### 工具与运行时

```ts
import { definePlugin, hostCall } from '@jieapi/plugin-sdk';

definePlugin({
  handlers: {
    'tools.echo': async (args) => {
      await hostCall('host.notify', { title: 'hi', body: String(args.text ?? '') });
      return { ok: true, logs: ['sent'] };   // logs 最多 50 行，仅写入日志
    }
  }
});
```

- handler 键须与清单 `handler` 完全一致，否则运行期返回 `METHOD_UNKNOWN`。
- `hostCall('host.xxx')` 的方法名以 SDK `types/host.d.ts` 为准；返回值可为任意 JSON，抛出异常即视为工具失败。
- SDK 包版本与 `engines.pluginApi` 不是同一套编号，版本范围以模板 `package.json` 为准。
- 使用第三方库时声明 `runtime.dependencies`（npm 对应 `package.json`，pip 对应 `requirements.txt`），不要将 `node_modules` 打入安装包；安装后在插件详情执行「准备依赖」，宿主按 lockfile 指纹建立缓存。
- 需要常驻运行（本地服务、文件监听）时声明 `runtime.resident: true`，并添加 `app.started` hook 完成初始化。

### 页面

- `uiEntries[].slot` 仅可取值：`settings.general|ai|environment|permissions|data|help`、`drawer.footer`、`chat.header.menu`、`chat.welcome`、`chat.session.menu`、`files.tree.menu`、`editor.selection.menu`、`backup.data`；同一插件在每个槽位最多声明 2 个入口。
- `settings.*` 仅接受 `page`；`files.tree.menu`、`editor.selection.menu` 仅接受 `handler`；其余槽位二者二选一，不可同时声明。
- `page` 指向构建后的 HTML（最大 512 KiB），JS 与 CSS 放在同目录 `assets/`，assets 须与 HTML 一并打入安装包。
- 页面通过 `aicode.*` 调用宿主接口，通过 `aicode.invoke('tools.xxx', {...})` 调用本插件的 handler。

### Hook

只读事件（`app.started`、`plugin.installed/enabled/disabled/uninstalled`、`agent.run.*`、`agent.request.*`、`agent.tool.*`、`agent.compaction`）默认以 `observe` 模式运行；可修改内容或参与审批的事件须显式声明 `mode: transform` 或 `review`，声明错误会导致安装被拒绝。`backup.*` 事件还需同时声明 `contributes.backup`。

## 5. 侧载验证

```bash
npm run typecheck && npm run build      # 产物输出至 dist/
```

1. 在「设置 → 插件」右上角设置中开启「开发者侧载」。
2. 将项目目录（含 `plugin.json` 与最新 `dist/`）放置到 `~/.aicode/plugin-dev/<名称>/`；本地模式为容器内路径，远程 SSH 模式为服务器 home 目录。侧载会跳过 `node_modules` 与 `.git`。
3. 在「开发中」标签打开项目详情，执行安装并启用。
4. 持续开发使用 `npm run watch`，构建产物变化后自动重载，也可在详情页手动重载。修改 `src/` 后重新构建，不要直接编辑 `dist/`。

验证顺序：配置页可打开 → 配置可保存 → AI 调用工具并弹出授权 → 页面操作可触发 handler → 停用与卸载后无残留。

排查方式：在「设置 → 日志」中搜索插件 id；页面空白先确认 `dist/pages/*.html` 与 `assets/` 齐全、路径大小写一致；handler 报错先确认插件进程已启动（容器内需具备 node 或 python3，缺失时在终端执行「环境安装」）。

## 常见问题

| 现象 | 原因 |
| --- | --- |
| 安装提示「此版本不支持的字段」 | 清单声明了宿主不支持的键 |
| 安装提示「声明了 handler 但未声明运行时」 | 缺少 `runtime` |
| 侧载列表未出现项目 | 目录内缺少 `plugin.json`，或未开启「开发者侧载」 |
| 修改代码后无变化 | 修改的是 `dist/`；应修改 `src/` 并重新构建，或启动 `npm run watch` |
| 技能列表未出现该技能 | `contributes.skills[].file` 路径错误，或正文为空（空正文会被丢弃） |
| 工具调用返回 `METHOD_UNKNOWN` | handler 键与清单不一致，或自行实现协议时未处理 `ui.invoke` |
| 子代理安装被拒绝 | frontmatter 声明了 `provider` / `model` |
| 页面 404 或空白 | 页面未构建、assets 未打入安装包，或该槽位仅接受 `handler` 却声明了 `page` |

打包、发布与上架见 `plugin-release` 技能。
