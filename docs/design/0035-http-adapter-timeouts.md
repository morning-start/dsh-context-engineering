# 0035 · HTTP adapter timeout UI

- 日期：2026-12-27
- 状态：已实现，沙盒 CDP 验证通过
- 触发：补 [0033](0033-http-adapter-settings.md) 的剩余 HTTP adapter timeout UI（config/env 已支持 timeoutMs）。
- 关系：在 memory 全局设置页为 embedding/rerank 各加一个毫秒超时数字项；无 schema/算法/卡片数量变更。

## 1. Engineering 配置

CONFIG_PATCHES 新增：

- `memory.embeddingTimeoutMs` → config.embedding.timeoutMs，min 1000 / max 600000 / integer；
- `memory.rerankTimeoutMs` → config.rerank.timeoutMs，同范围。

memory service readMemoryServiceConfig 已有 timeoutMs（默认 20000，clamp 1000..600000）；createMemoryHttpPorts 实际使用它。无新 API。

## 2. UI

设置页 memory 区 HTTP adapter 分组新增两个 NumberSetting：

- Embedding 超时 (ms) / Embedding timeout (ms)，默认 20000，step 1000；
- Rerank 超时 (ms) / Rerank timeout (ms)，同样；
- 保存走 saveConfig → /api/config → memory row 重载；随后 createMemoryHttpPorts 使用新 timeout。

## 3. 修改文件

- `packages/context-engineering/src/index.ts`：两个 CONFIG_PATCHES。
- `packages/context-engineering/client.js`：中英 labels + 两个 NumberSetting。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **155 tests / 0 fail**（无新增单测）。
- 沙盒 CDP（3101，1440×1100）：
  - 设置页 labels 含 `Embedding 超时 (ms)` / `Rerank 超时 (ms)`，embedding 默认 20000；
  - embedding timeout 20000→30000 保存 → input 回 30000，overview `details.memory.config.embedding.timeoutMs=30000`，notice 已保存；
  - 恢复 20000 → config 20000；`Runtime.exceptionThrown=[]`；
  - 既有 cdp-verify 全链路通过。
- 有 UI 改动并已重启沙盒验证。

## 5. 边界 / 后续

- 无 Test connection 按钮/保存前网络探测；超时只影响实际召回时的 HTTP 请求。
- apiKey 仍只能通过 apiKeyEnv（或 raw config apiKey）设置，无明文 UI。
- Provider bootstrap、真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启仍未迁。
