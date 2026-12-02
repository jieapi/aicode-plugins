# Kilo Gateway

把 [Kilo AI Gateway](https://kilo.ai/docs/gateway)（`ai-gateway.kilo.ai`）接入 AiCode 的 OpenAI 兼容提供商，并在插件启动时自动扫描、注册当前免费模型。

## 功能

- 在本机 `127.0.0.1:3987` 起一个转发代理，把 `/v1/*` 透传到 `https://ai-gateway.kilo.ai/api/v1/*`，流式响应原样转发。
- 启动时检查一次：距上次成功扫描满 24 小时就重新拉取 `/models`，把 `isFree: true` 或 ID 以 `:free` 结尾的模型通过宿主接口注册进「Kilo 网关」提供商，并写入上下文窗口。
- 下架清理只针对插件自己注册过的模型，不误删用户手动添加的条目；上游临时返回空列表时保留现有注册。
- 免费模型可匿名调用；也可以保存自己的 Kilo API Key，代理会替它加上 `Authorization`，走账号额度。宿主注入的占位 Key 不会发给上游。
- 不做定时器：只在插件进程启动（App 启动、插件启用或打开配置页）时检查，配置页也可以随时手动扫描。

## 使用

1. 安装并启用插件。
2. 打开「Kilo 网关」页面，点「立即扫描」获取当前免费模型。首次安装时插件启动也会自动扫描。
3. 到「设置 → 提供商 → Kilo 网关」启用该提供商，选择模型即可对话。
4. 可选：在插件页填入 Kilo API Key（`app.kilo.ai` 个人资料页底部）。不填则匿名访问，Kilo 按 IP 限制约 200 次/小时。

## 开发

```bash
npm install
npm run typecheck
npm run build
npm run package -- kilo-gateway   # 在仓库根目录执行
```

运行时代码在 `src/`，构建产物为 `dist/main.js`；配置页在 `src/pages/`，构建到 `dist/pages/`。

## 说明

- 提供商 ID 固定为 `kilo`，本地端口固定为 `3987`，与 `plugin.json` 中的 `baseUrl` 保持一致。
- 扫描失败后 1 小时内不会在下次启动时重试，避免反复请求上游；手动扫描不受限制。
- API Key 保存在宿主插件加密存储中，不写入插件数据目录，也不会回显。