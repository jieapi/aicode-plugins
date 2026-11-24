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
npm ci --prefix remote-ports
```

构建全部正式插件：

```bash
npm run build
```

只构建一个插件：

```bash
npm run build -- cpa-gateway
```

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

## 发布插件 Release

每个插件独立发布。发布版本前，先修改对应插件的 `plugin.json`，令 `version` 使用不带 `v` 前缀的 SemVer，例如 `1.0.1`。

本地发布前检查：

```bash
plugin=remote-ports
npm ci --prefix "$plugin"
npm --prefix "$plugin" run typecheck
npm --prefix "$plugin" run build
npm run package -- "$plugin"
id=$(node -p "require('./$plugin/plugin.json').id")
version=$(node -p "require('./$plugin/plugin.json').version")
unzip -tq ".artifacts/${id}_${version}.zip"
```

确认检查和构建通过后，提交并推送 `plugin.json`、源码和锁文件，然后创建与插件版本一致的 tag。tag 格式为：

```text
plugin/<插件目录>/<版本>
```

例如发布 `remote-ports` 1.0.1：

```bash
git add remote-ports/plugin.json remote-ports/package.json remote-ports/package-lock.json remote-ports/src
git commit -m "release(remote-ports): 1.0.1"
git push origin main
git tag plugin/remote-ports/1.0.1
git push origin plugin/remote-ports/1.0.1
```

推送 tag 后，`.github/workflows/release.yml` 会自动执行：

1. 从 tag 解析插件目录和版本，并校验 tag 版本与 `plugin.json` 一致；
2. 执行该插件的 `npm ci`、类型检查和构建；
3. 生成 `.artifacts/{id}_{version}.zip`；
4. 创建同名 GitHub Release 并上传 ZIP 资产。

GitHub Actions 也支持手动运行 `Release plugin` 工作流。输入插件目录名或插件 ID 后，工作流会执行检查、构建和打包，并上传 Actions artifact；手动运行不会自动创建 GitHub Release，正式发布应使用上述 tag 流程。

发布完成后，在 `jieapi/AiCode-Plugins-Store` 的 `index.json` 中更新对应插件的 `version`。`repository` 填写 `https://github.com/jieapi/aicode-plugins`，版本必须与 `plugin.json` 和 Release 资产名 `{id}_{version}.zip` 一致。多个插件可以共用这个仓库，但每个插件必须发布独立的 ZIP 资产。
