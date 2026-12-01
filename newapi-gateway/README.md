# New API Gateway（AiCode 插件）

在容器内拉起 [New API](https://github.com/QuantumNous/new-api)，把它注册成 AiCode 的 OpenAI 兼容提供商，并在侧栏提供启停、令牌配置与日志入口。

## 图标

`icons/icon.png`（256×256，6 KB），节点汇聚图形；清单 `icon` 指向它，宿主按最大边 160px 采样。

## 安装（开发者侧载）

1. 「设置 → 插件」右上角开启「开发者侧载」。
2. 本目录已位于 `~/.aicode/plugin-dev/jieapi.newapi-gateway/`。
3. 回到插件页，「开发中」列表里安装并启用。
4. 打开侧栏底部「New API 网关」或插件详情里的配置页。

## 首次使用

1. 点「下载 / 更新」：默认问 GitHub API 要最新 release（允许 `rc` 后缀），下载对应架构的裸 ELF（约 132 MB，落 `data://bin/`）。下载走分段并行，慢网也能用；可打开「镜像加速」。版本不写死，留空即跟随最新。
2. 点「启动」，服务监听 `127.0.0.1:3123`，数据落在 `data://data/one-api.db`（SQLite）。
3. 点「打开控制台」完成首次初始化：设置管理员账户 → 在「渠道」添加上游 API Key → 在「令牌」页创建 `sk-` 令牌。
4. 回到插件页，把令牌粘进「API Key」输入框，点「保存并同步」；再点「同步模型」，模型会补进「设置 → 提供商 → New API 网关」。
5. 回到「设置 → 提供商」，从该条目选模型即可对话。

## 结构

```
plugin.json          清单：providers + app.started hook + drawer.footer 入口 + 3 个工具
package.json         构建与运行期依赖（@jieapi/plugin-sdk）
build.mjs            esbuild：src/index.ts → dist/main.js（单文件 CJS）
build-pages.mjs      Vite：src/pages/*.html → dist/pages/（Vue 映射到宿主 window.Vue）
src/index.ts         definePlugin + handler 表
src/state.ts         进程与阶段状态
src/lib/env.ts       路径、端口、常量、日志
src/lib/settings.ts  settings.json 读写、密钥生成、子进程环境
src/lib/binary.ts    版本解析、分段并行下载、ELF 校验
src/lib/service.ts   启停、TCP 探活、初始化状态、模型缓存、Key 同步
src/pages/config.html  壳（引宿主 theme.css / vue / aicode.js）
src/pages/config.ts    createApp + AicodeUI
src/pages/config.vue   界面（SFC，主题变量）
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
| `data://bin/new-api-arm64`（宿主= `~/.aicode/plugins/data/jieapi.newapi-gateway/`） | 下载的二进制，不随插件包分发 |
| `data://data/one-api.db` | New API 的 SQLite 库（渠道、令牌、日志） |
| `data://settings.json` | 版本、gh-proxy 开关、自启动、sk- 令牌、固定会话/加密密钥 |
| `data://newapi.log` | 服务 stdout/stderr，页面底部展示尾部 |
| `data://logs/` | New API 自己的运行日志目录 |

## 关键实现点

- **自启动**：`runtime.resident: true` + `app.started` hook，App 主进程启动完成后按 `autoStart` 拉起服务。
- **端口固定 3123**：清单里的 `baseUrl` 是静态声明，端口改了就与提供商条目对不上。
- **固定 `SESSION_SECRET` / `CRYPTO_SECRET`**：两个密钥首次生成后写进 `settings.json`，否则重启会让登录态失效、已保存的上游密钥解不开。
- **不跑 `--version`**：New API 二进制不认这个参数，跑起来会直接启动服务，所以只用 ELF 头 + 文件大小校验，版本号取自 `settings.resolvedVersion`。
- **分段并行下载**：单连接在移动网络下只有约 100 KB/s，132 MB 要二十分钟；按 8 MB 分段、6 路并发，段文件保留可续传，镜像不支持 Range 时回退单流。
- **令牌手动粘贴**：不保存管理员密码，只把用户填的 `sk-` 令牌经 `host.providers.setApiKey` 写进提供商条目。
- **崩溃自愈**：非主动停止时 3 秒后自动重启，最多 3 次，失败信息写进 `lastError` 并在页面顶部提示。

## 已知限制

- 首次使用必须在控制台手动完成初始化与建令牌；插件页能打开控制台，但不代填账号。
- 上游渠道未配置或令牌无效时 `/v1/models` 返回空数组，属于 New API 的正常行为。
- 只监听 `127.0.0.1`，局域网其它设备连不上；需要外网访问请自行反向代理。