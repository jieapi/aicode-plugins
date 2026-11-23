# CPA Gateway（AiCode 插件）

在容器内拉起 [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI)（CLI Proxy API），把它注册成 AiCode 的 OpenAI 兼容提供商，并在侧栏提供启停、日志与配置入口。

## 图标

`icons/logo.png`（256×256，77 KB），取自 CLIProxyAPI 项目头像；清单 `icon` 指向它，宿主按最大边 160px 采样。

## 安装（开发者侧载）

1. 「设置 → 插件」右上角开启「开发者侧载」。
2. 本目录已位于 `~/.aicode/plugin-dev/jieapi.cpa-gateway/`。
3. 回到插件页，「开发中」列表里安装并启用。
4. 打开侧栏底部「CPA 网关」或插件详情里的配置页。

## 首次使用

1. 点「下载 / 更新」：默认会先问 GitHub API 要最新 release，再拉取 `CLIProxyAPI_<版本>_linux_<arch>_no-plugin.tar.gz`（约 23 MB，落到插件数据目录 `data://bin/`）。版本不写死；想锁定某个版本就在设置里填，留空即跟随最新。
2. 下载慢就打开「使用 gh-proxy.com 加速下载」开关（第三方前缀，默认关闭）。
3. 点「启动」。首次启动会自动生成配置与 API Key，并把 Key 同步到「设置 → 提供商」里带「插件」标记的 `CPA 网关` 条目。
3. 登录上游：把页面上的命令贴到容器终端，例如
   ```bash
   <插件数据目录>/bin/cli-proxy-api -config <插件数据目录>/config.yaml -codex-device-login -no-browser
   ```
   凭据写入 `data://auth/`，运行中的网关会通过文件监听自动加载，模型随后出现在 `/v1/models`。
4. 回到「设置 → 提供商」，从 `CPA 网关` 条目拉取模型并选用。

## 上游登录：Web 管理面板

CPA 自带一个中文 Web 管理面板，插件启动网关后会把它挂在：

```
http://127.0.0.1:18913/management.html
```

插件页「Web 管理面板」区块有「打开管理面板」按钮（用系统浏览器开）和管理 Key 的复制按钮；面板首次打开要粘这个 Key。面板能添加上游账号、看请求日志、改模型配置。

- 面板地址带固定后缀 `management.html`，不在根路径；
- 管理 API（`/v0/management/*`）必须有 `management.secret-key`，为空时直接 404。插件生成配置时已自动写入（`mgmt-` 开头的随机串，存在 `settings.json`）；
- `allow-remote: false`，只监听本机，局域网其它设备连不上。

## 备选：终端登录命令

面板里不顺手时，也可以直接跑 CPA 的登录子命令（插件页「上游登录」区块可一键复制）：

| 命令 | 说明 |
| --- | --- |
| `-codex-device-login` | 设备码，手机最省事（终端打出网址 + 码） |
| `-claude-login` | Claude Pro/Max，本地回调端口 OAuth |
| `-codex-login` | Codex 浏览器回调 OAuth |
| `-kimi-login` / `-kimi-ai-login` | Kimi .com / Kimi.ai |
| `-antigravity-login` / `-devin-login` / `-meta-login` / `-xai-login` | 对应渠道 |
| `-vertex-import <json>` | Vertex 服务账号密钥 |

带 `-no-browser` 不会尝试拉起浏览器（容器里本来也打不开）。

::: warning 地区限制（实测）
登录请求从容器直发，出口必须在各渠道支持的地区。香港、大陆出口会直接返回 `403 unsupported_country_region_territory`。
:::

凭据落在 `data://auth/*.json`，网关通过文件监听自动加载，插件页「上游凭据」与「模型」计数跟着变。

## 结构

按官方推荐结构：TypeScript 写逻辑，Vue 3 单文件组件写页面。

```
plugin.json          清单：providers + app.started hook + drawer.footer 入口 + 3 个工具
package.json         构建与运行期依赖（@jieapi/plugin-sdk）
build.mjs            esbuild：src/index.ts → dist/main.js（单文件 CJS）
build-pages.mjs      Vite：src/pages/*.html → dist/pages/（Vue 映射到宿主 window.Vue）
tsconfig.json / types/
src/index.ts         definePlugin + handler 表
src/state.ts         进程与阶段状态
src/lib/env.ts       路径、端口、常量、日志
src/lib/settings.ts  settings.json 读写与 config.yaml 渲染
src/lib/binary.ts    版本解析、下载、可执行文件探测
src/lib/service.ts   启停、TCP 探活、模型缓存、Key 同步
src/pages/config.html  壳（引宿主 theme.css / vue / aicode.js）
src/pages/config.ts    createApp + AicodeUI
src/pages/config.vue   界面（SFC，主题变量 + aicode-* 组件）
schemas/             工具参数 schema
```

```bash
npm install     # 首次
npm run build   # 运行时 + 页面
npm run typecheck
```

开发改 `src/`，不要改 `dist/`（构建产物）。

## 运行期布局

| 路径 | 内容 |
| --- | --- |
| `data://bin/cli-proxy-api`（宿主= `~/.aicode/plugins/data/jieapi.cpa-gateway/`） | 下载的二进制，不随插件包分发 |
| `data://config.yaml` | 插件生成的配置（端口、API Key、auth-dir、独立 kv-store） |
| `data://settings.json` | 版本（空=自动最新）、gh-proxy 开关、自动启动、API Key、管理 Key |
| `data://cpa.log` | 服务 stdout/stderr，页面底部展示尾部 |
| `data://state/kv.db` | 该实例独占的 bbolt，避免与手动运行的实例抢锁 |
| `data://auth/*.json` | 上游 OAuth 凭据，与手动运行的实例共享 |

## 关键实现点

- **自启动**：`runtime.resident: true` + `app.started` hook，App 主进程启动完成后按 `autoStart` 拉起服务；App 退出时进程随之结束。
- **端口固定 18913**：清单里的 `baseUrl` 是静态声明，端口改了就与提供商条目对不上，所以不开放端口配置。
- **版本不写死**：`settings.version` 留空时，下载前用 `curl` 调 `api.github.com/repos/router-for-me/CLIProxyAPI/releases/latest` 解析 `tag_name`，结果记在 `resolvedVersion` 并展示；写死版本则跳过这一步。
- **下载不阻塞桥调用**：`aicode.invoke` 单次只等 60 秒，而下载动辄上百秒，所以 `ui.prepare` 只点火，页面轮询 `phase`（`downloading → extracting → stopped`）。
- **Key 自动同步**：启动成功后 `host.providers.setApiKey` 把 Key 写进提供商条目；`config.yaml` 里的 `access.api-keys` 与它保持一致。
- **崩溃自愈**：非主动停止时 3 秒后自动重启，最多 3 次，连续失败信息写进 `lastError` 并在页面顶部提示。

## 已知限制

- 上游没有凭据时 `/v1/models` 返回空数组，提供商里没有模型可选 —— 属于 CPA 的正常行为，不是插件问题。
- 与其他手动运行的 CPA 实例共享 `data://auth` 凭据，但各自 kv-store 独立；同时跑多个实例时，登录命令建议先用默认配置（不带 `-config`）。
- 插件门面只支持 OpenAI 兼容格式；Claude/Gemini 原生协议由 CPA 内部转换。
