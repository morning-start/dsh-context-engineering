# 0016 · 混合召回接入可选 embedding / rerank 端口

- 日期：2026-12-27
- 状态：已实现并通过单测/沙盒 UI 验证
- 触发：用户要求继续迁移 embedding/rerank 信号；承接 `migration-status` 中「Hybrid 的 embedding/rerank/链接传播信号」。
- 关系：在 [0015](0015-hierarchical-summary.md) 之后推进 memory 领域；本轮只迁 **embedding 相似度 + rerank 重排**，链接传播/importance 已由 [0017](0017-hybrid-importance-links.md) 迁移，consolidate 仍是后续切片。
- 注意：本轮先补 SDK 端口与 HR 算法消费/回退；DSH 默认 host 目前没有 embedding/rerank 适配器，默认路径不带端口、保持原确定性行为；自定义宿主可通过 `createMemoryService({ ports: { embedding, rerank } })` 使用。

## 1. 动机与范围

Engineering 的 `hybrid-recall` 之前只有 lexical IDF×kind、evidence、recency、entity；`RecallSignalSet.embedding` 恒 0，也没有 rerank 调用。Forge `semantic-hybrid-recall v2` 的接口支持：

- 可选 `embedding` 端口：`embed(texts, {purpose:'recall'})` → 向量（数组或 `{vectors}`）；
- 可选 `rerank` 端口：`rerank({query, documents, topK})` → 数组或 `{results}`；
- 没有端口时保持确定性路径，端口失败忽略。

本轮把这四个部分迁完：SDK 端口、HR 向量加权/候选阈值、HR rerank 后处理（与 forge 的 +0.5 normalized 规则一致）、失败/缺端口回退。图形锚定在图锚定召回里已有；链接传播（store links/hops）与 importance/consolidate 不在本轮。

## 2. SDK 端口

`packages/context-memory` 依赖的 `sdk/memory-sdk/src/index.ts` 增加：

```ts
export interface EmbeddingPort {
  embed(texts: readonly string[], options?: { readonly purpose?: string }): Promise<unknown> | unknown
}
export interface RerankRequest {
  readonly query: string
  readonly documents: readonly string[]
  readonly topK: number
}
export interface RerankPort {
  rerank(request: RerankRequest): Promise<unknown> | unknown
}
export interface MemoryPorts {
  readonly model?: ModelPort
  readonly now?: () => number
  readonly embedding?: EmbeddingPort
  readonly rerank?: RerankPort
}
```

`createMemoryService` 已有 `ports` 透传，因此 `embedding/rerank` 自动传给 recaller；本轮不改 service 签名。当前 `packages/context-memory/src/index.ts` 仍只注入 model host port；默认 DSH host 没有 embedding/rerank 适配器。

## 3. HR 算法

`hybrid-recall` 由 v1 → **v2**；新增 settings（`HYBRID_SCHEMA`）:

| key | 默认/范围 | 作用 |
|---|---|---|
| `embeddingWeight` | 1 / 0–5 | 向量余弦信号权重 |
| `minEmbeddingSimilarity` | 0.2 / 0–1 | 仅靠向量进入候选的下限 |

行为（对齐 forge）：

1. 若有 `ports.embedding.embed`，调用 `embed([query, ...claimTexts], {purpose:'recall'})`；文本优先 `claim.text`，否则 `support[0].quote`。
2. 接受返回数组或 `{vectors}`；必须与输入等长；逐 claim 计算 query 与 claim 向量余弦，clamp 到 `[0,1]` 后写入 `signals.embedding`。失败/非法形状返回空分表并忽略（不会抛给调用方）。
3. 候选门槛：`lexical>0 || entity>0 || embedding >= minEmbeddingSimilarity`。
4. 基础分：`lexicalNorm + embeddingWeight*embedding + evidenceWeight*evidence + recencyWeight*recency + entityWeight*entity`。
5. 可选 rerank：仅当 `scored.length>1`、`ports.rerank.rerank` 可用；发送 `{query, documents: claimText[], topK: min(limit*2, scored.length)}`；解析数组 / `{results:[{index,score}]}` / 纯数字数组；`maxAbs` 归一后每项 `score += 0.5*clamp01(value/maxAbs)`，重新排序；失败时保留原顺序。
6. `meta` 增加 `embeddingUsed`（有任一合法 embedding 分数）、`embeddingScored`、`reranked`（true 表示 rerank 实际生效）。
7. 无端口：`embeddingUsed=false/embeddingScored=0/reranked=false`，结果与旧确定性 HR 同（除 meta 新增字段）。

## 4. UI

- `ALGORITHM_ZH['hybrid-recall']` 描述更新为「…宿主提供 embedding / rerank 时再叠加向量相似度与重排，否则仍确定性运行」；tags 改为 `综合召回 / 实体信号 / 可选向量`（仍 3 个，总 tags 数不变）。
- `SETTING_ZH` 新增 `embeddingWeight='向量相似度权重'`、`minEmbeddingSimilarity='向量命中阈值'`；HR 详情从 4 number 变 **6 number**。
- 默认召回仍 HR；不新增卡片/不改变选择面计数。

## 5. 修改文件

- `sdk/memory-sdk/src/index.ts`：EmbeddingPort / RerankPort / MemoryPorts 扩展。
- `packages/context-memory/src/algorithms.ts`：HR schema/version/async run、余弦/embedding/rerank 解析/回退、meta。
- `packages/context-memory/test/memory.test.mjs`：embedding 高相似度进入候选/权重排序、阈值拒绝、embed 失败忽略；rerank 重排、失败保留原序。
- `packages/context-engineering/client.js`：HR 描述/tags + 2 个中文 setting 标签。
- `tmp/cdp-verify.mjs`（测试辅助）：HR 设置改为按 aria-label 定位字段，避免新字段改变第一个 input 后误点；保存后读回 evidenceWeight .35、reset .3。

## 6. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **133 tests / 0 fail**（131 + 2）；memory 包 **28 pass / 0 fail**（原 26 + 2）。
- Memory 单测：
  - embedding 返回 `[[1,0],[.95,.3],[0,1]]`：无词面/实体重迭的 semantic claim 以 `embeddingWeight:5` 排第一；`signals.embedding>0.9`；`meta.embeddingUsed=true / embeddingScored=2`；阈值 0.99 时 semantic 被拒；embed 抛错时退回仅 lexical，`embeddingUsed=false`。
  - rerank 返回 `{results:[{index:0,score:0},{index:1,score:1}]}`：同分 claim 中 b 排第一，`meta.reranked=true`，请求 `query/documents/topK` 正确；rerank 抛错时保持 a 第一、`reranked=false`。
- 沙盒 CDP（suite-check 3101）：selection 仍 23 卡 / lifecycle `{recommended:3,stable:8,experimental:5,deprecated:7}` / tags 70；HR 详情 6 个 number，中文 labels「向量相似度权重 / 向量命中阈值 / 证据权重 / 新近权重 / 时间半衰期（天） / 实体权重」；`evidenceWeight 0.3→0.35` 保存回读 `{evidenceWeight:0.35}`、reset 回 0.3 / overrides null；`Runtime.exceptionThrown=[]`；既有 cdp-verify 全链路通过。
- 截图：此次 UI 只改 HR 描述/tags/两个设置，不改变选择面卡片数量；已重新生成 23 卡浅/深截图保持最新。

## 7. 已知边界 / 后续

- 当前默认 DSH host 没有 embedding/rerank 适配器；本轮提供端口、算法消费与回退，真实宿主端接入还需在 provider/llm 侧提供 embedding/rerank 服务（或由自定义 `createMemoryService` 注入）。
- 链接传播与 importance 已由 [0017](0017-hybrid-importance-links.md) 迁移；consolidate/reconcile 等写侧流程仍是 memory 领域的后续切片。
- Embedding/rerank 结果质量与延迟未在真实模型/服务上评估；本轮只验证端口形状、权重、阈值、重排与失败回退。
- `deterministic`/`usesModel` 仍保持 true/false：没有新端口时 HR 确定性；端口行为由宿主提供者决定。若未来把此算法标记为模型依赖，可再调整 lifecycle/描述。
