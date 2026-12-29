# 0033 · HTTP embedding / rerank adapter 设置 UI

- 日期：2026-12-27
- 状态：已实现，沙盒 CDP 验证通过
- 触发：补 [0027](0027-host-http-embedding-rerank.md) 留下的 Web UI 配置（goal 剩余「HTTP adapter Web UI」）。
- 关系：UI 写 memory row 的 embedding/rerank 配置；实际 HTTP ports 仍由 memory plugin apply 的 createMemoryHttpPorts 创建。无 schema/算法/卡片数量变更。

## 1. Memory config 暴露（UI 读）

`MemoryServiceConfig` 增 sanitized `embedding` / `rerank` 公共视图：

- `{ url, model, apiKeyEnv, timeoutMs }`（**不返回 apiKey**）；
- readMemoryServiceConfig 从 raw config 的 embedding/rerank 段读取，url/model/apiKeyEnv trim，timeout 默认 20000 clamp 1000..600000；
- 原始 config 中的 apiKey 仍只由 index 的 createMemoryHttpPorts 读取，不出现在 UI overview config。

## 2. Engineering config patches

STRING_PATCHES 新增（row dsh-context-memory）：

- `memory.embeddingUrl` → config.embedding.url
- `memory.embeddingModel` → config.embedding.model
- `memory.embeddingApiKeyEnv` → config.embedding.apiKeyEnv
- `memory.rerankUrl` → config.rerank.url
- `memory.rerankModel` → config.rerank.model
- `memory.rerankApiKeyEnv` → config.rerank.apiKeyEnv

`/api/config` 字符串验证扩展：

- memory.*Url：空或 http(s) URL、<=500、无空白；
- memory.*Model：空或 <=160、无空白；
- memory.*ApiKeyEnv：空或合法环境变量名 `[A-Za-z_][A-Za-z0-9_]*`；
- 其余原有校验不变。

## 3. UI

设置页 memory 区（global settings）在 reconcile 字段后新增：

- 分组标题「HTTP Embedding / Rerank（可选）」+ hint（完整 URL；留空回退 DSH_CONTEXT_* env；都无则不启用）；
- 6 个 TextSetting：
  - Embedding 服务 URL / 模型 / API Key 环境变量名
  - Rerank 服务 URL / 模型 / API Key 环境变量名
  - 中文 / English 标签齐全；
- TextSetting 增可选 `allowEmpty`（默认 false，旧调用行为不变）；适配器字段允许空字符串保存以清除显式配置（清除后会回退 env 或禁用）。
- 保存走 `saveConfig('memory.embedding...')` → `/api/config` → configEditor 写 memory row 重载；不直接发起 HTTP 请求。

## 4. 修改文件

- `packages/context-memory/src/service.ts`：MemoryServiceConfig embedding/rerank public view + read parse。
- `packages/context-engineering/src/index.ts`：6 个 STRING_PATCHES + string validation 分支。
- `packages/context-engineering/client.js`：中英 labels；TextSetting allowEmpty；memoryEmbedding/memoryRerank 读取；6 TextSetting + 标题/hint。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **155 tests / 0 fail**（无新增单测数量）；既有测试保持通过。
- 沙盒 CDP（3101，1440×1100）：
  - 设置页 `input[type=text]` labels 含 6 个 adapter 字段；初始 URL 为空；
  - 填 `http://127.0.0.1:9/v1/embeddings` 保存 → input 回显，overview `details.memory.config.embedding={url:'http://127.0.0.1:9/v1/embeddings',model:'',apiKeyEnv:'',timeoutMs:20000}`，notice 已保存；
  - 清空 URL 保存 → input 空，config.embedding.url=''，model/apiKeyEnv 空，timeout 默认；
  - `Runtime.exceptionThrown=[]`；
  - 既有 cdp-verify 全链路通过（23 卡 / settings toggles / exceptions []）。
- 本轮有 UI 改动，已重启沙盒验证。

## 6. 边界 / 后续

- 未提供 `timeoutMs` UI（config/env 可设，默认 20s）；未提供 apiKey 明文 UI（仅 apiKeyEnv 名称，鼓励环境变量）。
- 未做「Test connection」按钮/保存前 HTTP 探测；保存不调用 endpoint，实际调用由 HR 在下次召回时发起并 fail-open。
- 未做 Provider bootstrap；同一轮 Provider per-agent/project 工具可见性已有单测。
