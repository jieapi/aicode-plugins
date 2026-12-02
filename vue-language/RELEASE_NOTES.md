# Vue Language 1.0.0

首个版本，为 Vue 单文件组件（`.vue`）提供语法高亮。

## 新增

- `<template>`：复用内置 HTML 语法，并高亮 `v-*`、`:prop`、`@event` 指令与 `{{ }}` 插值。
- `<script>`：JavaScript 语法；`<script lang="ts">` 使用 TypeScript 语法。
- `<style>`：CSS 语法。
- 支持 `.vue` 扩展名，启用插件后打开文件即生效。
- 插件图标使用 Vue 官方 logo。

## 限制

- `lang="scss"`、`lang="less"`、`lang="pug"` 等预处理器暂按 CSS/HTML 处理。

---

## English

First release. Adds syntax highlighting for Vue single-file components.

### Added

- `<template>` uses the built-in HTML grammar plus Vue directives and `{{ }}` interpolations.
- `<script>` uses JavaScript; `<script lang="ts">` uses TypeScript.
- `<style>` uses CSS.
- Highlights `.vue` files as soon as the plugin is enabled.
- Uses the official Vue logo as the plugin icon.

### Limitations

Preprocessors such as `lang="scss"`, `lang="less"` and `lang="pug"` are currently highlighted as CSS/HTML.
