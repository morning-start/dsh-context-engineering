# 0081 · DSH 兼容范围统一为 >=0.3.0-rc.3 <1.0.0

- 日期：2026-12-30
- 状态：声明、校验、回归断言与隔离宿主验证已完成；本轮不发布 npm 版本
- 背景：运行中的 DSH 为 `0.4.0-rc.2`，旧的 `^0.3.0-rc.3` 会把升级后的宿主排除在外。

## 规则

- bundle `package.json` 的 `engines.dsh` 与适配层对 `@deepseek-ai/dsh-scope` 的 peer 依赖都使用 `>=0.3.0-rc.3 <1.0.0`。
- 本仓没有独立的发行模板或其他待发布 manifest；README 的支持范围与这里保持一致。`0.3.0-rc.5` 验收记录是历史证据，不改写当时的宿主版本。
- 宿主以 `includePrerelease: true` 调用 SemVer 匹配。按 SemVer 排序，`1.0.0` 之前的预发布版（包括 `1.0.0-rc.1`）低于 `1.0.0`，所以也会被这个字面范围接受；`1.0.0` 及更高版本被拒绝。
- `checks.json` 的 `manifest:dsh-version` 精确校验 bundle 范围，防止后续只改文档或只放宽一个入口。回归测试同时校验 bundle、适配层 peer、边界版本和当前宿主 `0.4.0-rc.2`。

## 验证边界

- 当前宿主经 CLI manifest、`Runtime.getVersion` 与安装源码确认为 `0.4.0-rc.2`；适配层使用的 service、事件、工具、模型、token meter 和 MCP/skills 接口中，没有发现本次升级需要迁移的其他破坏性变化。相关升级指南已按实际接口逐项核对；TOC 原生 compaction 与原生配置的改动不影响本插件的 token 尾部压缩路径。
- 全仓构建、类型检查和测试通过：**260 pass / 0 fail**，其中新增 3 条兼容回归断言。`dsh_project_check packages/context-engineering`：**12 pass / 0 warn / 0 fail**。
- 复用隔离沙盒 `engineering-check`，只操作其 home 与工作区。实际运行的 DSH `0.4.0-rc.2` 加载了 bundle 的 6 个 row；鉴权后 `GET /context-engineering/api/overview` 返回 200、`ok: true`，core/compression/memory/provider/tool-output 五个服务均 `present: true`，`missing` 为空。经真实 POST 将 `memory.recall` 从 `true` 改为 `false` 再恢复，overview 状态同步变化；非法值返回 400 与 `engineering/invalid-value`。
- 本轮未修改 UI，也未重跑浏览器视觉验收或真实模型质量评测；隔离宿主验证覆盖加载、只读状态与设置写入/恢复，不冒充全部功能 E2E。未触碰用户 profile，未发布 npm。
