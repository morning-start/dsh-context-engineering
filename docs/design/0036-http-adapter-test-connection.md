# 0036 · Memory HTTP adapter Test connection

- 日期：2026-12-27
- 状态：已实现，单测/沙盒 CDP 验证通过
- 触发：补 [0033](0033-http-adapter-settings.md)/[0035](0035-http-adapter-timeouts.md) 后剩余的 HTTP adapter Test connection。
- 关系：新增 bundle API 与设置页两个测试按钮，直接使用 memory row 原始配置（含 apiKey 在 server 侧解析）创建端口并做真实最小请求。无 schema/算法/卡片数量变更。

## 1. API

`POST /context-engineering/api/memory-adapters/test?kind=embedding|rerank`：

1. 校验 kind；否则 400 engineering/invalid-adapter-kind。
2. loader 取 dsh-context-memory row 原始 `options.config`（**不经过 sanitized public config**，因此 apiKey/apiKeyEnv/headers 可用）。
3. `createMemoryHttpPorts({config:raw})`：
   - 无对应 port → 400 engineering/adapter-not-configured；
   - embedding：`embed(['context-engineering connection test'], {purpose:'recall'})`，要求非空向量数组；成功返回 200 `{ok:true,kind,message:'Embedding OK (N vector, D dims)',vectors,dimension}`；
   - rerank：`rerank({query:'context-engineering connection test',documents:['pnpm tests','unrelated note'],topK:2})`，要求 results 非空；成功返回 200 `{ok:true,kind,message:'Rerank OK (N results)',results}`；
4. 网络/HTTP/解析错误 → 502 `{ok:false,error:{code:'engineering/adapter-test-failed',message}}`。
- 路由在 createEngineeringStatusHandler POST 分支；异常转 engineering/write-failed。
- 请求由 bundle server 发起（本机进程），不是浏览器直连 endpoint；无超时额外覆盖，使用 adapter 配置 timeoutMs。

## 2. UI

设置页 memory 的 HTTP adapter 分组增加：

- 「测试 Embedding 连接」/ Test Embedding connection（data-engineering-adapter-test=embedding）
- 「测试 Rerank 连接」/ Test Rerank connection（rerank）
- 点击后 POST 上述 API（只读测试，不写 config），busy=test:embedding/rerank 禁用按钮；
- 结果以 role=status、data-engineering-adapter-test-result=<kind> 显示成功 message 或错误 message（成功色/警告色）；
- 中英标签 `testEmbedding`、`testRerank`、`testing` 新增。
- 测试按钮位于 URL/model/apiKeyEnv/timeout 字段之后。

## 3. 修改文件

- `packages/context-engineering/src/index.ts`：import createMemoryHttpPorts；POST route；handleMemoryAdapterTestRequest。
- `packages/context-engineering/client.js`：中英 labels；settings `adapterTest` state；testAdapter callback；两个按钮 + 结果行。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **155 tests / 0 fail**（无新增单测）。
- 沙盒 CDP（3101 + 本地 test server 3199）：
  - 设置页填入 `http://127.0.0.1:3199/embeddings` / `.../rerank` 保存；
  - 点「测试 Embedding 连接」→ 结果 `Embedding OK (1 vector, 2 dims)`；
  - 点「测试 Rerank 连接」→ 结果 `Rerank OK (2 results)`；
  - 清空两个 URL 后 overview config 的 url 均为 ''；
  - `Runtime.exceptionThrown=[]`；既有 cdp-verify 全链路通过。
- 本地 test server 由临时 node http server 提供（不提交），测试后停止。

## 5. 边界 / 后续

- Test connection 会发送真实 HTTP 请求（一条 embedding / 一次两条文档 rerank），不保存结果。
- 仅测试配置中的 endpoint/model/key/headers；不验证嵌入质量、不调用 rerank 排序一致性。
- 未做 `timeoutMs` 单独测试；仍待真实 DSH Agent scope restrict E2E、session skills/cwd 重建、Provider bootstrap、direct 在线重启。
