# 0027 · 默认 host HTTP embedding / rerank 适配器

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补齐 goal 中「默认 host embedding/rerank 适配器」。DSH 原生 `llm` 服务只有 stream/chat，没有 embedding/rerank 方法；本轮提供可配置的 HTTP 适配器，由 memory plugin 自动注入到 HR v3。
- 关系：消费 [0016](0016-hybrid-embedding-rerank.md) 的 EmbeddingPort/RerankPort；[0017](0017-hybrid-importance-links.md) 的 HR 可选信号链路现在可由默认 host 配置启用。无 UI 变更。

## 1. 配置 / env

Memory plugin config（row dsh-context-memory，top-level）：

```json
{
  "embedding": {
    "url": "https://host/v1/embeddings",
    "model": "embed-model",
    "apiKeyEnv": "MY_EMBED_KEY",
    "headers": { "x-project": "..." },
    "timeoutMs": 20000
  },
  "rerank": {
    "url": "https://host/rerank",
    "model": "rerank-model",
    "apiKey": "or use apiKeyEnv",
    "timeoutMs": 20000
  }
}
```

也支持环境变量 fallback：

- embedding：`DSH_CONTEXT_EMBEDDING_URL`、`..._MODEL`、`..._API_KEY`
- rerank：`DSH_CONTEXT_RERANK_URL`、`..._MODEL`、`..._API_KEY`

配置字段优先于 env。url 需填写完整 endpoint（POST）。apiKey 不记录日志。

## 2. HTTP 协议

`createMemoryHttpPorts({config, env, fetchImpl})`（导出）：

- EmbeddingPort：
  - POST url，headers content-type JSON；apiKey 存在时 `Authorization: Bearer <key>`；
  - body `{model?, input:[...texts], purpose?}`；
  - 接受响应：`{data:[{embedding|vector}]}`、`{vectors}`、`{embeddings}` 或直接向量数组；返回向量数组；
- RerankPort：
  - POST url，body `{model?, query, documents, top_k}`；
  - 接受 `{results:[{index,relevance_score|score|relevance}]}`、`{data}` 或数组；
  - 归一化为 `{results:[{index,score}]}` 供 HR rerank 解析（HR 会用 +0.5 normalized 方式融合）；
- timeout（默认 20s）用 AbortController；HTTP 非 2xx 抛出 `HTTP <status>: <detail>`；fetch/JSON 失败向上抛，HR 已有 fail-open 忽略端口失败。
- 没有 url 时不创建对应 port（不改变默认确定性 HR）；`globalThis.fetch` 不可用时无 port。
- env/config 只在 memory plugin apply 时创建 ports；config 无 embedding/rerank 字段时和旧行为一致（HR 无端口）。

## 3. host 接线

`packages/context-memory/src/index.ts` apply：

1. 读取 `createHostModelPort(ctx)`（原有）；
2. `createMemoryHttpPorts({ config })`；
3. ports 合并 model + embedding + rerank，非空时传给 `createMemoryService({ ports })`。

Memory service 已有 ports 透传，HR v3 会自动使用；不需要改回忆服务签名。reconcile、TVR、hooks 不受影响。

## 4. 修改文件

- `packages/context-memory/src/http-adapters.ts`（新）：配置/env 读取、HTTP JSON POST、embedding 响应归一化、rerank 响应归一化、timeout、auth headers。
- `packages/context-memory/src/index.ts`：import/export、apply 注入 ports。
- `packages/context-memory/test/memory.test.mjs`：HTTP adapter 成功 payload/响应/headers/auth、env fallback；HTTP 503 reject（HR fail-open 依赖）测试。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **150 tests / 0 fail**（148 + 2）；memory 包 **39 pass / 0 fail**。
- 新测试：
  - fake fetch 校验 embedding body `{model:'embed-1', input:['query','doc'], purpose:'recall'}`、`Authorization: Bearer embed-secret`、返回向量 `[[1,0],[0,1]]`；
  - rerank body `{model:'rerank-1',query:'q',documents:['a','b'],top_k:1}`、自定义 header + auth、响应 relevance_score 归一为 `{index,score}`；
  - env-only embedding URL/model 创建 port，rerank 无 url 不创建；
  - HTTP 503 抛出 `HTTP 503: unavailable`。
- 无 UI 变更，未重启沙盒；上一轮 CDP 保持有效。

## 6. 边界 / 后续

- 这是 HTTP 适配器，不是 DSH 原生 embedding/rerank 服务（运行时 `llm` 无此 API）；需要用户提供兼容 endpoint/model/key。没有自动发现/模型目录/凭据 UI。
- 仅实现了 OpenAI-style embeddings 与常见 rerank 响应形状；不同厂商特殊认证/协议需扩展。
- 307/redirect/大响应限制等未做特殊处理；由 fetch/服务端控制。
- 未迁 Provider per-session 多实例/工具隔离与 bootstrap；reconcile 阈值设置 UI 可选未做。
