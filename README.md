# AiCode Plugins

AiCode 官方插件 monorepo。每个一级子目录是一个独立插件，插件仍按自己的 `id` 和版本单独打包、发布与安装。

## 插件目录

- `cpa-gateway`：CPA Gateway
- `desktop-pet`：Desktop Pet
- `remote-ports`：Remote Ports

## 构建

各插件保留自己的 `package.json`、锁文件和构建脚本。首次使用时分别安装依赖：

```bash
npm ci --prefix cpa-gateway
npm ci --prefix desktop-pet
```

构建全部正式插件：

```bash
npm run build
```

只构建一个插件：

```bash
npm run build -- cpa-gateway
```

没有源码构建脚本的插件会保留仓库中已有的构建产物，例如 `remote-ports`。

## 类型检查

```bash
npm run typecheck
```

## 打包

包名统一为 `{id}_{version}.zip`，可按目录名或插件 ID 指定插件：

```bash
npm run package
npm run package -- jieapi.cpa-gateway
```

产物写入 `.artifacts/`。压缩包根目录直接包含 `plugin.json`，页面、图标、工具 schema 和运行时入口按清单引用自动收集。

插件商店索引位于 `jieapi/AiCode-Plugins-Store`；多个插件可以共享本仓库，但每个插件必须发布独立的 ZIP 资产。
