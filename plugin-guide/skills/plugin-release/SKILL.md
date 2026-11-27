---
name: plugin-release
description: 用于插件版本升级、打包安装包、在自有仓库发布 GitHub Release 资产，或将插件上架 AiCode 插件商店并提交索引 PR；含安装限制、资产命名规则与索引字段校验
---

# 打包、发布与上架

插件交付分为三个阶段，缺少任一阶段均无法安装：

1. 源码位于作者自有仓库，构建生成 `dist/`；
2. `.zip` 作为 GitHub Release 资产发布，资产名为 `{id}_{version}.zip`；
3. 插件商店索引（`jieapi/AiCode-Plugins-Store` 的 `index.json`）声明插件信息，App 据此定位第 2 阶段的资产。

插件编写与本地调试见本插件的 `plugin-dev` 技能。

## 一、打包

安装包根目录须直接包含 `plugin.json`，不可嵌套 `my-plugin/` 一层。

```bash
npm run typecheck && npm run build

# 按实际存在的目录列出，仅提供技能时只需 plugin.json 与 skills/
zip -r "../my-plugin-1.0.0.zip" plugin.json dist schemas icons skills agents
```

仓库包含多个插件时，建议编写收集脚本：读取 `plugin.json` 中所有可解析为包内路径的字符串，连同 `runtime.dependencies` 对应的 `package.json` 与锁文件一并写入压缩包，输出名固定为 `{id}_{version}.zip`。不要手工维护文件清单，遗漏清单引用的文件会导致安装失败。

包内文件取舍：

| 内容 | 是否打入 |
| --- | --- |
| `plugin.json`、`runtime.entry`、页面 HTML 及其 assets、`schemas/`、`skills/`、`agents/`、`mcp/` | 必须，清单引用的文件一项不可缺失 |
| `package.json` / 锁文件、`requirements.txt` | 仅在声明 `runtime.dependencies` 时需要 |
| `src/`、`tsconfig`、构建脚本、类型声明 | 不需要，保留在源码仓库 |
| `node_modules`、虚拟环境、`.git`、缓存、测试数据、密钥 | 必须排除 |

打包后自检：

```bash
id=$(node -p "require('./plugin.json').id")
version=$(node -p "require('./plugin.json').version")
unzip -tq "${id}_${version}.zip"
unzip -l "${id}_${version}.zip" | head -30    # 确认根目录含 plugin.json、assets 齐全
```

安装限制：压缩包最大 16 MiB、文件数最多 512 个、单文件最大 4 MiB、解压后总计最大 32 MiB；包内路径不得为绝对路径，不得包含 `..` 或反斜杠。声明文件另有单文件上限：`plugin.json` 256 KiB、运行时入口 512 KiB、技能与子代理 Markdown 512 KiB、页面 HTML 512 KiB、工具 schema 256 KiB、MCP 配置 256 KiB。

安装流程、拒绝原因与日志排查见宿主文档：容器内 `~/.aicode/docs/advanced/plugin/`，在线 `https://aicode.murk.top/advanced/plugin/`。

## 二、发布 Release

```bash
# 先将 plugin.json 的 version 改为新版本：SemVer 格式，不带 v 前缀
git add -A && git commit -m "release: 1.0.1" && git push
git tag v1.0.1 && git push origin v1.0.1     # tag 命名不影响安装，仅用于版本标识
```

- **Release 资产名须为 `{id}_{version}.zip`**：App 在 `repository` 对应仓库的 GitHub Release 中按该文件名查找安装包，与 tag 名称无关。
- 一个仓库包含多个插件时可共用 `repository`，但每个插件的每个版本须发布独立资产。
- 已发布的 tag 不应删除或移动；内容需要变更时发布新的补丁版本。
- 建议以 tag 触发的 CI 完成构建与发布：

```yaml
# .github/workflows/release.yml
name: release
on:
  push:
    tags: ['v*']
permissions:
  contents: write
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '20' }
      - run: npm ci
      - run: npm run typecheck && npm run build
      - run: |
          id=$(node -p "require('./plugin.json').id")
          version=$(node -p "require('./plugin.json').version")
          zip -r "${id}_${version}.zip" plugin.json dist schemas
      - uses: softprops/action-gh-release@v2
        with: { files: '*.zip' }
```

不包含 `dist/` 与 `schemas/` 的纯技能插件，将 `zip` 命令的目录参数改为实际存在的目录（如 `plugin.json skills`）。

## 三、上架插件商店

商店仓库 `jieapi/AiCode-Plugins-Store` 仅维护一个 `index.json`，每个插件对应其中一个对象，作者通过 PR 更新自己插件的条目。字段与校验规则以该仓库的 `README.md`、`schema/index.schema.json` 与 `scripts/validate_index.py` 为准。

```json
{
  "id": "your-name.my-plugin",
  "name": { "default": "My Plugin", "zh-CN": "我的插件" },
  "description": { "default": "What it does.", "zh-CN": "功能说明。" },
  "author": "your-name",
  "repository": "https://github.com/your-name/my-plugin",
  "logo": "https://raw.githubusercontent.com/your-name/my-plugin/main/icons/icon.png",
  "homepage": "https://github.com/your-name/my-plugin",
  "license": "MIT",
  "tags": ["tool"],
  "version": "1.0.0",
  "min_app_version": "1.14.0"
}
```

| 字段 | 要求 |
| --- | --- |
| `id` | 与包内 `plugin.json` 完全一致，格式为 `发布者.插件名` |
| `author` | 须等于清单 `publisher`，格式为 `^[a-z][a-z0-9-]*$` |
| `repository` | 发布 Release 的 GitHub 仓库地址，多个插件可共用 |
| `version` | 须存在同名资产 `{id}_{version}.zip`；省略时取该仓库最新 Release 中版本最高的 `{id}_*.zip` |
| `tags` | 1–4 个且不重复，取值：`provider` / `tool` / `skill` / `agent` / `mcp` / `ui` / `integration` / `other` |
| `name` / `description` | 索引中出现的每种语言须与清单逐字一致（CI 会拉取安装包比对），未覆盖的语言仅告警 |
| `logo` / `homepage` | 可选，须为 https 地址 |
| `min_app_version` | 可选，使用新版宿主能力时填写 |

提交前在本地校验：

```bash
python3 -m pip install --user jsonschema
python3 scripts/validate_index.py

git checkout -b add-my-plugin
git commit -am "add your-name.my-plugin 1.0.0"
git push -u origin add-my-plugin
```

PR 的 CI 会校验索引格式、GitHub 仓库、Release 资产是否存在，以及包内 `plugin.json` 的 `id`、`version`、`publisher`、`repository`、`name`、`description` 是否与索引一致。须先发布 Release 再提交 PR，否则校验无法找到资产。

## 四、版本升级与回滚

升级流程：修改 `plugin.json` 的 `version`（`name`、`description` 有变更时一并修改）→ 重新构建与打包 → 发布新 tag 与 Release → 更新 `index.json` 的 `version` → 提交 PR。用户在商店刷新后即可看到新版本；相同 `id` 直接覆盖安装，无需卸载。

回滚流程：不要将索引 `version` 指回旧版本，否则用户端会出现降级安装。正确做法是发布修复版本（如 `1.0.1` → `1.0.2`）并使索引指向该版本；旧版本资产建议保留，可能仍有用户在使用。

## 五、发布前检查

- [ ] `id`、`version`、`publisher`、`repository` 正确，`engines.pluginApi` 包含宿主当前版本
- [ ] 清单引用的文件均存在且大小写一致，`dist/` 为最新构建产物
- [ ] 包根目录为 `plugin.json`，未嵌套目录，未包含 `node_modules`、`src/` 与密钥
- [ ] 压缩包大小、文件数与单文件大小均在限制内，`unzip -t` 通过
- [ ] 真机验证：安装、启用、工具调用、页面操作、停用与卸载
- [ ] Release 资产名为 `{id}_{version}.zip`
- [ ] `index.json` 条目的 `author`、`repository`、`version` 与多语言文本与清单一致，`validate_index.py` 通过

## 常见问题

| 现象 | 原因 |
| --- | --- |
| 安装提示「压缩包根目录里没有 plugin.json」 | 打包时多嵌套了一层目录 |
| 安装提示「清单引用的文件不存在」 | 未构建即打包，或路径大小写与磁盘不一致 |
| 页面空白或图片 404 | 页面 assets 未随 HTML 一并打入安装包 |
| 商店中未出现该插件 | 索引 PR 未合入，或 `repository` 不是发布 Release 的仓库 |
| 商店可显示但下载失败 | 资产名不是 `{id}_{version}.zip`，或 Release 为草稿、已删除 |
| 索引 CI 报与清单不一致 | `author` 与 `publisher` 不同、`repository` 不同、某语言文本不同，或 `version` 与清单不同 |
| 用户安装后仍为旧版本 | 索引 `version` 未更新，或新版本资产名有误 |
| 提示「此版本不支持的字段」 | 使用了旧宿主不支持的字段；提高 `min_app_version` 或调整清单 |
| 打包时报 `symbolic link is not supported` | 仓库中存在符号链接，需替换为实体文件 |
