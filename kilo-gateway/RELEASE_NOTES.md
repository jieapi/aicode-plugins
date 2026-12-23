# Kilo 网关 0.1.1

## 修复

- 修复宿主 1.14.1 上启动时提示 `provider not declared by this plugin`、以及新版宿主上提示 `provider not registered by this plugin`，免费模型扫描与密钥同步失败的问题：保留清单中的提供商声明，同时在运行时登记提供商，兼容 1.0.0 与 1.1.0 两套插件 API。

---

## English

### Fixed

- Fixed `provider not declared by this plugin` on host 1.14.1 and `provider not registered by this plugin` on newer hosts, which broke API key sync and free model scanning: keep the provider declaration in the manifest and register the provider at runtime, supporting both plugin API 1.0.0 and 1.1.0.
