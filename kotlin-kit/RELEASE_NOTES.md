# Kotlin Kit 2.1.8

首个版本：Kotlin / Android 构建工作台，在右侧项目工具抽屉中按构建类型与 Flavor 变体构建项目，查看诊断、测试与产物。

## 新增

- 识别 debug、release、beta 等自定义构建类型与 Flavor 变体，按变体选择要执行的任务。
- 支持自定义 Gradle 任务、编译诊断与 JUnit 测试报告。
- 构建类型与 Flavor 配置编辑，从模板创建项目并生成 Gradle Wrapper。
- 产物列表与安装：支持系统安装器安装 APK，可选 Shizuku 免安装器安装与设备控制（查询安装状态、启动或停止应用、读取 logcat、卸载测试包）。
- 检测并配置 JDK、Android SDK、Gradle 等项目环境，记录构建历史。

## 说明

- 纯页面插件，无 runtime 进程。
- Shizuku 设备控制需在插件详情中开启本插件的 Shizuku 权限。

---

## English

First release: a Kotlin / Android build workbench in the workspace tool drawer. Build projects by build type and flavor variant, and inspect diagnostics, tests and artifacts.

### Added

- Detects debug, release, beta and custom build types plus flavor variants and runs tasks per variant.
- Custom Gradle tasks, compiler diagnostics and JUnit test reports.
- Build type and flavor configuration editing, project templates and Gradle Wrapper generation.
- Artifacts list with system-installer APK install, and optional Shizuku install plus device controls (install state, app start/stop, logcat, uninstall).
- Project environment detection and configuration for JDK, Android SDK and Gradle, with build history.

### Notes

- Pure page plugin without a runtime process.
- Shizuku device controls require enabling this plugin's Shizuku permission in the plugin details page.
