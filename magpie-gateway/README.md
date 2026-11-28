# Magpie Gateway（AiCode 插件）

在容器内运行 [magpie](https://usemagpie.ai)（`magpie serve --web`），把它注册成 AiCode 的 OpenAI 兼容提供商，并直接打开 magpie 自带的网页控制台管理订阅、API Key、模型与路由。

## 图标

`icons/icon.png`（256×256），取自 magpie 官网图标。

## 安装（开发者侧载）

1. 本目录位于 `~/.aicode/plugin-dev/jieapi.magpie-gateway/`。
2. 「设置 → 插件」右上角开启「开发者侧载」。
3. 在「开发中」列表安装并启用。
4. 打开侧栏底部「Magpie 网关」或插件详情里的配置页。

## 首次使用

1. 点「下载 / 更新」：从 GitHub 拉取 `magpie-cli-linux-<arch>`（约 100 MB）到插件数据目录 `data://bin/`。版本默认跟随最新 release；下载慢就打开「下载走镜像加速」。容器里先试镜像前缀，都会回退直连。
2. 点「启动」：以 `magpie serve --web` 拉起网关，同时启动网页控制台。
3. 点「打开控制台」：在 Providers 里添加订阅账号、API Key 或自定义端点，在 Routing 里选择模型与路由组。
4. 回到插件页点「同步模型」：模型写进「设置 → 提供商 → Magpie 网关」，然后在 AiCode 里选用。

## 端口与接入

| 用途 | 地址 |
| --- | --- |
| OpenAI 兼容网关 | `http://127.0.0.1:3425/v1` |
| Anthropic 协议 | `http://127.0.0.1:3425/v1/messages` |
| 网页控制台 | `http://127.0.0.1:3430/?k=<webKey>` |

网关只监听 `127.0.0.1`，钥匙任意。插件固定用 `magpie-local` 作为提供商 API Key，并把它写进提供商条目。

## 结构

```
plugin.json          清单：providers + app.started hook + drawer.footer 入口 + 3 个工具
package.json         构建与运行期依赖（@jieapi/plugin-sdk）
build.mjs            esbuild：src/index.ts → dist/main.js（单文件 CJS）
build-pages.mjs      Vite：src/pages/*.html → dist/pages/
src/index.ts         definePlugin + handler 表
src/state.ts         进程与阶段状态
src/lib/env.ts       路径、端口、常量、日志
src/lib/settings.ts  settings.json 读写、MAGPIE_WEB_KEY、子进程环境
src/lib/binary.ts    版本解析、断点续传下载、ELF 校验
src/lib/service.ts   启停、TCP 探活、模型同步、Key 同步、崩溃自愈
src/pages/           控制页（Vue 3，复用宿主 window.Vue）
schemas/             工具参数 schema
```

```bash
npm install
npm run build      # 运行时 + 页面
npm run typecheck
```

改 `src/`，不要改 `dist/`。

## 运行期布局

| 路径 | 内容 |
| --- | --- |
| `data://bin/magpie-cli-linux-<arch>` | 下载的 magpie CLI，不随插件包分发 |
| `data://settings.json` | 版本、`MAGPIE_WEB_KEY`、自启与镜像开关 |
| `data://home/config/magpie/` | magpie 的 `XDG_CONFIG_HOME`：providers、accounts、gateway |
| `data://home/state/magpie/` | magpie 的 `XDG_STATE_HOME` |
| `data://magpie.log` | 网关 stdout/stderr，控制页底部展示尾部 |
| `data://tmp/` | 下载中的临时文件（断点续传） |

## 关键实现点

- **自启动**：`runtime.resident: true` + `app.started` hook，按 `autoStart` 拉起服务；App 退出时插件进程与 magpie 一起结束。
- **端口固定**：清单里的 `baseUrl` 是静态声明，端口改了就与提供商条目对不上，所以不开放端口配置。
- **固定控制台钥匙**：`MAGPIE_WEB_KEY` 由插件生成并持久化，控制台链接重启后不变，可直接收藏或从复制按钮取。
- **下载不阻塞桥调用**：`aicode.invoke` 一次只等 60 秒，下载只点火，页面轮询 `phase` 看进度。
- **模型同步**：启动后从 `/v1/models` 读当前模型，增量 `host.providers.addModel`；页面可手动再同步。
- **崩溃自愈**：非主动停止时 3 秒后自动重启，最多 3 次，失败原因写到页面顶部。

## 已知限制

- 未在控制台添加任何提供商时 `/v1/models` 返回空数组，提供商里没有模型可选 —— magpie 的正常行为。
- 控制台里的订阅登录会跳转厂商登录页；容器本身不带浏览器，请在 AiCode 内置浏览器里完成。
- magpie 只监听 `127.0.0.1`；需要给局域网其它设备用时，在控制台 Settings 打开 Share on local network 并自建 gateway key，本插件不做该配置。
