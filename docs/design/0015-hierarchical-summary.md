# 0015 · 迁移 hierarchical-summary（HS）摘要树与重注入

- 日期：2026-12-27
- 状态：已实现并在沙盒验证
- 触发：用户「可以。这些管线和 pipeline，还有一些生命周期、注入之类的功能，都做好迁移」；本轮迁移最后一个 forge 压缩算法 HS，并补齐 per-session 算法状态与 pre-step 重注入。
- 关系：在 [0014](0014-self-governing-context-model.md) 之后新增第 13 个压缩算法 / 第 23 张算法卡；SHS 由 experimental 调整为 deprecated（`replacedBy:'hierarchical-summary'`）。复用 [0012](0012-recoverable-cascade.md) 的 `context_restore` 与 bookmark 的 seq 约定。
- 后续 [0078](0078-auto-compression-long-session.md)：宿主 compaction 出现新 epoch 时会清空该摘要树与旧的分层重注入，之后从 native checkpoint 之后重新建树。

## 1. 选择理由与范围

Forge 源：`dsh-context-forge/algorithms/compression-hierarchical-summary.mjs`。HS 是 SHS 的超集：

- 每次压缩 digest 同 SHS，但额外产生一个 level 1 摘要节点（覆盖本次 replaced seq 区间）；
- 同一层达到 3 个节点时合并为父节点（level+1），最多 level 4；模型可用时由模型合并，否则截断拼接；
- 上层（level ≥ 2）节点在后续 pre-step 注入，避免长会话反复压缩时更早阶段完全丢失；
- 树只存摘要文本与来源 covers / children，不存原文；原文由已有 `context_restore` 按 seq 恢复。

Engineering 缺少 forge 的 provider state/session 生命周期。本轮新增最小通用 `CompressionStatePort` 与文件 store，不把 HS 的状态塞进 settings。

## 2. Engineering 状态端口与持久化

### 2.1 SDK 可选端口

`sdk/compression-sdk/src/index.ts` 增加：

```ts
export interface CompressionStatePort {
  load(sessionId: string, key: string): unknown
  save(sessionId: string, key: string, value: unknown): void
}
export interface CompressionPorts {
  readonly model?: ModelPort
  readonly now?: () => number
  readonly state?: CompressionStatePort
}
```

这是可选能力，不影响现有算法/第三方算法。Engine 已把 `ports` 透传给 `algorithm.run(request, ports)`。

### 2.2 Store

新增 `packages/context-compression/src/state.ts`：

- `CompressionStateStore` = `CompressionStatePort`；
- `InMemoryCompressionStateStore`（测试/自定义宿主，JSON 深拷贝）；
- `FileCompressionStateStore` 默认 `<DSH_HOME>/context-engineering/compression/state.json`，结构 `{version:1,sessions:{sessionId:{key:value}}}`；mkdir + tmp + rename 原子写；读取/解析异常按空处理，写失败静默不影响压缩。

`createCompressionService` 新增 `stateStore?` option，默认 File store；engine 的 ports 合并为 `{...options.ports, state: adapter}`，因此模型端口原样保留。HS 状态 key 为 `hierarchical-summary:tree:v1`，按 `request.sessionId` 隔离。

## 3. HS 算法

`HS_SCHEMA = { ...SHS_SCHEMA.fields, summaryChars: number 80–4000 default 500 }`（5 number + 1 boolean）。lifecycle `stable`，`deterministic:false, usesModel:true`。

`hierarchicalSummaryAlgorithm.run`：

1. 过滤 SHS 已知 settings，调用 `structuredHandoffAlgorithm.run` 得到与 SHS 相同的 digest / meta.items（模型概括仍可走 `ports.model`）；
2. `state.load(sessionId, 'hierarchical-summary:tree:v1')` 取树（校验 id/level/covers/text/children/createdAt）；
3. 若 digest 非空且有 covers，添加 level 1 节点 `h-l1-<start>-<end>`（text 为 meta.items 的 `[role] text` 拼接，`summaryChars` 截断；`createdAt=ports.now ?? Date.now`），立即保存；
4. 归并：对 level 1..3，每层按插入顺序取最早 3 个节点，调用 `hsMergeNodes` 生成 `h-l<level+1>-<start>-<end>` 父节点，children 为 3 个 child id；移除 children 后追加 parent；重复到同层不足 3 个。合并文本优先模型 `{"text":"..."}`（解析容忍 JSON 字符串/对象/纯文本），模型不可用或失败退化为 joined 文本截断 `summaryChars`；单轮最多 4 层；
5. 保存最终树；返回 SHS 结果 + `meta.treeNodes` / `meta.treeTopLevels`（高→低）。

模型 merge prompt：角色是「对话摘要的层级合并器」，保留阶段目标/约束/关键决定/未决问题，不编造新事实，中文，只输出 `{"text":...}`；`maxTokens=320`。

注意：HS 的 digest 文本保持 SHS 的 header（forge 同样把 HS 的 digest 复用 SHS），最终显示由 UI 选中算法名与详情标识；HS 的树状态可在 meta 里核对。

## 4. 重注入生命周期

- 新增 `compression:hierarchy` pre-step phase（order 30），由 `createCompressionService` 与 `compression:auto` (order 10) 一起注册，dispose 时都释放。
- `service.hierarchyInjections(sessionId)`：
  - 仅当 `registry.select(config.algorithmId)?.id === 'hierarchical-summary'` 时工作；其他算法或 unknown session 返回 `[]`；
  - 取树中 level≥2 的节点，按 level desc / createdAt desc 排序取前 2；
  - 生成一个 `InjectionContribution`：`slot:'compression:hierarchy'`、`kind:'dsh-context-compression'`、`form:'hierarchy'`、`priority:3`，文本含 `[context-compression · 分层摘要 · hierarchical-summary v1]` 与每 node 的 `[level N · covers start-end] text`。
- phase `run(context)` 只返回 `{ inject: service.hierarchyInjections(context.sessionId) }`（即 `.injections`）；之后由 context-core 的通用 `mergeInjections` 做 slot 去重 / 预算，和 memory recall 使用同一注入管线。
- SHS 生命周期：`stage:'deprecated'`、`replacedBy:'hierarchical-summary'`、note 说明 HS 已迁移。SHS 现在进入兼容折叠组（UI 弃用数 4+3 组）；默认选择仍是 GFC。

## 5. UI

- `ALGORITHM_ZH['hierarchical-summary']`：标题「分层摘要（HS）」、中文描述、tags `分层摘要 / 需模型 / 重注入`。
- `SETTING_ZH.summaryChars='每个上层节点的摘要字数'`。
- 详情由 0010 schema 自动生成 **5 number + 1 boolean**（SHS 的 4 number+1 bool + summaryChars）。
- lifecycle `stable`，压缩内置算法 12→13、总算法 22→23；稳定组 7→8、实验组 6→5、弃用 6→7（SHS 改 deprecated），tags 67→70。

## 6. 修改文件

- `sdk/compression-sdk/src/index.ts`：`CompressionStatePort` + `CompressionPorts.state?`。
- `packages/context-compression/src/state.ts`（新）：File/InMemory state store。
- `packages/context-compression/src/algorithms.ts`：HS schema / tree load-save / merge / collapse / algorithm；SHS lifecycle 改 deprecated。
- `packages/context-compression/src/service.ts`：stateStore option + ports state 适配；`hierarchyInjections`；`compression:hierarchy` phase；常量。
- `packages/context-compression/src/index.ts`：导出 state。
- `packages/context-compression/test/compression.test.mjs`：FileState round-trip、HS tree 4 次调用/三层/模型 merge、HS injection phase、phase 列表预期；built-in id 列表。
- `packages/context-engineering/client.js`：HS 中文元数据 + summaryChars 标签。
- 文档：本文件、README、migration-status、0011 SHS 生命周期说明。

## 7. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **131 tests / 0 fail**（128 + 3）；compression 包 **40 pass / 0 fail**（37 + 3）。
- 单测：
  - FileCompressionStateStore 跨实例 round-trip，错 session/key 返回 undefined。
  - HS 对同一 session 连续 4 个 range：tree 节点数 `1→2→1→2`，top levels 从 `[1]→[2]→[2,1]`；level2 parent `children=3`、`covers={startSeq:10,endSeq:31}`；无模型时 fallback 生成 text。
  - 模型 merge：三次压缩只触发 1 次 merge model 调用，parent.text=`MERGED-1`；prompt 含「待合并的摘要」。
  - 注入：用 service.compressNow 建三层 level1 树，`hierarchyInjections('inject-session')` 返 1 条，slot/kind/form/priority 正确，文本含 `[level 2 · covers 10-31]`；`core.runPhases` 的 report 含该 injection；未知 session 为空；换 GFC 算法为空。
  - phase 列表：注册 `compression:auto` + `compression:hierarchy`，dispose 后清空。
- 沙盒 CDP（suite-check 3101，1440×1100）：
  - selection `cards=23`, `lifecycle={recommended:3,stable:8,experimental:5,deprecated:7}`, `lifecycleBadges=23`, `hasTags=70`, `algorithmSelectZones=23`, `algorithmDetailZones=23`, 默认仍 GFC/HR/UCE；legacy 折叠组显示压缩 4 个 + 记忆 3 个（SHS 已进入弃用组）。
  - HS card `lifecycle=stable`、标题「分层摘要（HS）」、3 tags；详情 5 个 number + 1 个 switch，labels 含「每个上层节点的摘要字数」/「让模型补充概括」。
  - `summaryChars 500→400` 保存回读 `{summaryChars:400}` + notice 已保存；reset 回 500 / override null / notice「已恢复此算法默认值」；`Runtime.exceptionThrown=[]`。
  - 既有 cdp-verify 全链路回归通过。
- 截图：selection 浅/深截图重拍，HS 卡在压缩组第 13 位（第 23 张）。

## 8. 已知边界 / 后续

- 状态 store 没有 TTL/清理/大小上限，和 bookmark store 一样会随会话增长；重启后保留。`compression:hierarchy` phase 始终注册，但非 HS 算法直接返回空。
- HS digest 正文仍使用 SHS header（forge 同样复用 SHS digest）；树统计在 `meta.treeNodes/treeTopLevels`，没有专门 UI 树可视化。
- 模型 merge 质量未用真实模型评测；本轮用确定性 + mock model 验证调用/解析/回退。
- 剩余迁移：memory embedding/rerank/consolidate、Provider direct runtime/tools.deny、lighten 会话级工具管线与相关生命周期/注入边界。此轮未开始这些领域。
