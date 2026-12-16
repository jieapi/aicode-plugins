# 模型指纹检测 0.3.0

## 修复

- 修复模型句柄解析，检测工具与采样流程恢复可用。

## 改进

- 检测页改用 Vue 和宿主组件库重写：底部弹层选择供应商/模型、开关控制严格模式、分段选择样本数、通栏检测按钮。
- 展示模型思考进度；单条采样失败后可单独重试。
- 等待首个响应上限调整为 60 秒，开始输出后不再限时，可随时手动取消。

---

## English

### Fixed

- Fixed model handle parsing so the detection tools and sampling flow work again.

### Improved

- Rebuilt the detection page with Vue and the host component library: bottom-sheet provider/model pickers, a switch for strict mode, segmented sample count, and a full-width action bar.
- Shows reasoning progress and allows retrying a single failed sample.
- The first-response timeout is now 60 seconds; once output starts there is no time limit and sampling can be cancelled manually.
