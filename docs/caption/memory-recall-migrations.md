# Caption: 记忆召回迁移与契约补齐

- Task: 完成当前剩余的召回迁移（`memory-intent-recall`、`memory-tiered-recall`、`memory-graph-anchored`），并补齐它们必需的 memory SDK 契约：support 图锚点字段、召回命中信号/验证元数据、召回请求的图输入与透传。UI 不在本 ledger 范围。
- Criteria:
  - `ClaimSupport` 支持 `edgeId` / `nodeId`；`RecallHit` 支持可选 `signals` 与 `verification`；`RecallRequest` 支持可选 `graph`；service 的 `RecallInput` 能把 `graph` 透传给召回器。
  - `hybrid-recall` 输出可供意图/分层召回使用的 signal 元数据，原有排序不退化。
  - `memory-intent-recall` 迁移完成后能识别最近/排障/规则/偏好/流程/实体/普通意图，支持关闭重排与 boost，排序基于 hybrid 结果。
  - `memory-tiered-recall` 迁移完成后对缺失实体、candidate 状态标记 `needsEscalation`，输出 verification/status，并保留 hybrid 排序。
  - `memory-graph-anchored` 迁移完成后按 support 的 edgeId/nodeId 计算图锚定加权；无图时退化为词面召回，仍支持 graphIndex。
  - 记忆包、SDK 包、全量门禁通过；文档与迁移状态回填；工作区干净。
- Gate: `pnpm build`、`pnpm typecheck`、`pnpm test`；`dsh_project_check`、`dsh_plugin_check`；每个新召回器至少有成功路径与关键边界的单测；契约变更至少有一项 SDK 单测。
- Flow: code change
- Approved: 2026-12-26，用户明确要求「完成这几个迁移，然后补充契约」；本 ledger 覆盖上一轮列出的 intent/tiered/graph-anchored 三个召回迁移及所需契约。

## Plan

1. [x] 契约扩展：support 图字段、RecallHit signals/verification、RecallRequest graph、service 透传与文档 | gate: SDK 契约测试 + memory build | done: 1
2. [x] hybrid 召回保留 signals 供上层复用 | gate: hybrid 测试断言 signals | done: 2
3. [x] 迁移 memory-intent-recall | gate: 意图分类/重排/关闭/boost 单测 | done: 3
4. [x] 迁移 memory-tiered-recall | gate: 缺失实体/candidate/verbatim 验证标记单测 | done: 4
5. [x] 迁移 memory-graph-anchored | gate: 图锚定加权/无图回退/graphIndex 单测 | done: 5
6. [x] 文档、迁移状态、全量门禁与提交 | gate: 门禁通过 + 工作区干净 | done: 6

## Entries

## 1. 契约扩展

- Saw: `ClaimSupport` 只有 episode/seq/quote；`RecallHit` 只有 claim/score；`RecallRequest` 没有 graph 输入；memory service 的 `RecallInput` 也没有 graph 字段。graph-anchored 需要的 edgeId/nodeId、intent/tiered 需要的 signals/verification 都没有契约位置。
- Decided: 在 memory SDK 增加可选字段而不是改必填：`ClaimSupport.edgeId/nodeId`、`RecallRequest.graph`（RecallGraph：edges/nodes）、`RecallHit.signals/intentSignals/verification`；service 的 `RecallInput.graph` 原样透传。
- Did: 更新 `sdk/memory-sdk/src/index.ts` 类型、README 契约说明与 contract test；`packages/context-memory/src/service.ts` 增加 graph 输入与提交到 `runMemoryRecaller` 的 request；增加 service 透传单测（注册 capture-graph recaller，验证 request.graph 与输入一致）。
- Evidence: memory-sdk 5/5 通过；memory 17/17 通过；build 退出 0。service 透传测试断言 `assert.deepEqual(seen, graph)` 通过。
- Outcome: done

## 2. hybrid 暴露 signals

- Saw: hybrid 的内部 `signals` 只用于本地打分，返回的 `RecallHit` 只有 claim/score；后续 intent 的 recency/entity 重排与 tiered 的验证都拿不到信号。
- Decided: 在每个 hybrid 命中上附带 `signals`（lexical/embedding=0/evidence/recency/anchored=0/importance=null/entity），不改变分数和排序；缺省 embedding/anchored 用 0 明确表示当前子集未启用。
- Did: 修改 `packages/context-memory/src/algorithms.ts` 的 hybrid 命中构造，保留原 `scored` 排序；测试增加对 entity=1 与 recency 为数字的断言。
- Evidence: memory build 退出 0；memory test 17/17 通过；hybrid 测试通过。
- Outcome: done

## 3. intent-aware recall 迁移

- Saw: forge IAR 复用 hybrid 结果并按 query 意图重排，读取 hit.signals.recency/entity；suite 的 settings 校验不接受未声明字段，不能把 IAR 的 intent 设置直接传给 hybrid。
- Decided: IAR 先用 IAR schema 归一化设置，再只挑出 HYBRID_SCHEMA 的字段调用 hybridRecaller；重排规则沿用 recent/troubleshooting/rule/preference/procedure/entity/general，kind 命中加 `intentBoost`，recent 加 `0.2*recency`、entity 加 `0.2*entity`；关闭时保留 hybrid 原顺序。
- Did: 在 `packages/context-memory/src/algorithms.ts` 增加 `inferIntent`、IAR schema 与 `intentAwareRecaller`，注册进内置召回器；补意图分类、重排和关闭单测。
- Evidence: `inferIntent` 对 recent/rule/preference/procedure/entity/general 六类断言通过；开启时 rule 命中从 hybrid 的第二名翻到第一名，`intentSignals.kindBoost=0.35`；关闭时 fact 保持第一名。memory 19/19 通过，build 退出 0。
- Outcome: done

## 4. tiered verified recall 迁移

- Saw: forge TVR 在 hybrid 结果上附加 verification，缺 query 精确实体或 claim 为 candidate 时标记 needsEscalation；suite 当前没有原始会话日志读取端口，不能替宿主取回证据。
- Decided: 只迁移验证标记与 meta（enabled/needs/maxEvidence/maxChars），不改 hybrid 排序；不伪造原文证据取回；验证字符串用 claim.text 与 support.quote，缺失实体保留最长项、去掉被更长项覆盖的子实体。
- Did: 增加 `TVR_SCHEMA` 与 `tieredVerifiedRecaller`，复用 hybridRecaller，设置 verifyEnabled/verifyLimit/verifyMaxChars；注册进内置召回器；补 covered/missing/candidate 与关闭验证的单测。
- Evidence: covered 为 verbatim 且不需升级；missing 的 missingEntities 为 `['src/app.ts']` 且 needs-evidence；candidate 标记 candidate=true 且需升级；meta.verification.needs=2；verifyEnabled=false 时 needs=0。memory 20/20 通过，build 退出 0。
- Outcome: done

## 5. graph-anchored recall 迁移

- Saw: forge GAR 需要 support 的 edgeId/nodeId 仍在当前图中，且没有图时退化为词面召回；suite 的 support 契约已在本 ledger 第 1 步补上，但还缺图索引与召回器。
- Decided: 新增 `createGraphIndex` 与纯函数 `recallGraphAnchored`（支持 graph/graphIndex），再包一层 `graphAnchoredRecaller` 从 request.graph 取图；保留 `0.2*anchored` 的无词面候选、词面 IDF、kind 权重和 graphBoost 乘数；命中 signals 带 lexical/anchored。
- Did: 在 `algorithms.ts` 增加 GAR 实现并注册进内置召回器；测试覆盖图锚定排序、无词面但图上仍进入候选、无图回退、`graphIndex` 直接调用。
- Evidence: 有图时 anchored 排第一且分数高于 unanchored，no-lexical 进入候选，meta.graphAnchored=2；无图时 no-lexical 被排除且 graphAnchored=0；`createGraphIndex(graph)` 直接调用同样 anchored 第一。memory 21/21 通过，build 退出 0。
- Outcome: done

## 6. 文档、门禁与提交

- Saw: 三个召回器与契约已经落地，但 README、迁移状态、架构说明还没有列出它们；全量验证也还没跑。
- Decided: README 包表补上 intent-aware-recall / tiered-verified-recall / graph-anchored-recall；迁移状态更新记忆包测试 21 项与剩余项；架构文档记录新增契约；跑全量门禁后分组提交。
- Did: 更新 `README.md`、`docs/migration-status.md`、`docs/design/0001-architecture.md`；提交代码与 SDK 为 `7d7f8ac`，文档为 `ed6e7ef`。
- Evidence: `pnpm build`、`pnpm typecheck`、`pnpm test` 全部退出 0，共 96 项测试（memory-sdk 5、compression-sdk 5、provider-sdk 4、core 12、tool-output 11、compression 18、memory 21、provider 12、suite 8）；`dsh_project_check` 11 pass / 0 fail；`dsh_plugin_check` 0 fail、2 个既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——support 图锚点、RecallHit signals/intentSignals/verification、RecallRequest/RecallInput graph 透传均有契约与测试；intent-aware、tiered-verified、graph-anchored 三个召回器迁移并通过单测；文档与门禁通过。
- Gate: 通过（见条目 1–6 的 Evidence）。
- Unverified: 三个新召回器只有单测覆盖，没有在沙盒浏览器里确认算法列表或 UI 运行详情；TVR 只输出验证标记与 meta，没有实现宿主原文证据取回；hybrid 仍未接 embedding、rerank、链接传播与图锚定信号；memory-sdk 版本仍为 0.1.0，未单独发版。
- Plan: 无 open item；代码/SDK 提交 `7d7f8ac`，文档提交 `ed6e7ef`，本 ledger 随后提交。
