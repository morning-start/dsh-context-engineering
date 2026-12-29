# 0017 · 混合召回接入 importance 与链接传播

- 日期：2026-12-27
- 状态：已实现并通过单测/沙盒 UI 验证
- 触发：继续迁移 memory 领域剩余信号；承接 [0016](0016-hybrid-embedding-rerank.md) 明确留下的「Hybrid importance / 链接传播」。
- 关系：把 `hybrid-recall` 从 v2 升到 **v3**，补齐 forge HR 的 `claim.importance` 与 `_store.links` 多跳传播；默认 host 仍无 embedding/rerank 适配器，链接与重要度则不需要端口即可使用。

## 1. 范围

Forge HR 还支持：

- `claim.importance`（0..1）→ 基础分加 `importanceWeight * importance`；
- `_store.links` 中的 note links（字符串或 `{claimId}`）进行双向邻接传播，1..`maxHops` 跳；
- 每跳分数乘 `hopWeight`；靠传播进入的邻居再额外加 `linkWeight`（`propagated > base` 时）。

本轮把这两组信号与相关 settings 迁入 bundle HR；图锚定由独立 GAR 负责，不重复加入 HR。

## 2. Claim 契约扩展

`sdk/memory-sdk` `Claim` 增加可选字段（向后兼容）：

```ts
export type ClaimLink = string | { readonly claimId: string }
readonly importance?: number | null
readonly links?: readonly ClaimLink[]
readonly _store?: {
  readonly links?: readonly ClaimLink[]
  readonly importance?: number | null
}
```

- HR 同时读取干净字段（`claim.importance` / `claim.links`）和 forge 兼容旧字段（`_store.importance` / `_store.links`）；
- `importance` 必须有限且被 clamp 到 0..1，否则按没有 importance 处理；
- 本轮 store/extractor 未开始创建 links/importance；可由自定义 claim 数据/未来写侧流程提供。

## 3. HR v3 算法

新增 settings（HR 共 **10 number**）：

| key | 默认/范围 | 作用 |
|---|---|---|
| `importanceWeight` | 0.2 / 0–2 | claim importance 权重 |
| `linkWeight` | 0.15 / 0–2 | 通过链接传播进入候选的额外加分 |
| `hopWeight` | 0.1 / 0–1 | 每多一跳的分数衰减 |
| `maxHops` | 2 / 0–3 | 最多跳数；0 禁用传播 |

基础分（与 v2 一致，新增 importance）：

`lexicalNorm + embeddingWeight*embedding + evidenceWeight*evidence + recencyWeight*recency + importanceWeight*importance + entityWeight*entity`

链接传播（对齐 forge）：

1. 只为强候选（lexical>0 或 entity>0 或 embedding≥minEmbeddingSimilarity）建立 base score；
2. 遍历可见 claim 的 `links ?? _store.links`，接受字符串 id 或 `{claimId}`，连接双向邻接；
3. 从 base 集合做最多 `maxHops` 轮扩散：`next[neighbor] = max(next[neighbor], score * hopWeight)`，每轮记入 `propagated` 最大值；`hopWeight=0` 或 `maxHops=0` 不扩散；
4. 输出候选 = base>0 或 propagated>0 的 claim；`raw = max(base, propagated) + (propagated>base ? linkWeight : 0)`；
5. 只有传播进入的邻居（原本没有 strong 信号）也能进入结果；非强命中且 base=0 的分数只来自传播+linkWeight；
6. rerank（若端口可用）在链接融合之后进行，沿用 v2 的 +0.5 normalized 规则。

`meta` 追加：`importanceUsed`、`importanceScored`、`linksUsed`、`linkedCandidates`。`signals.importance` 现在为实际 clamp 后的重要度或 null；`anchored` 仍为 0（图锚定在 GAR）。

## 4. UI / 版本

- `hybrid-recall` version 2→3；描述更新为「词面、证据、新近、实体、重要度与链接传播 + 可选 embedding/rerank」；tags 改 `综合召回 / 链接传播 / 可选向量`（仍 3 个，总 tags 70 不变）。
- SETTING_ZH 新增：`importanceWeight='重要度权重'`、`linkWeight='链接传播权重'`、`hopWeight='每跳衰减'`、`maxHops='链接最多几跳'`。
- HR 详情 6 number→**10 number**；卡片/默认算法/总数/生命周期计数不变。

## 5. 修改文件

- `sdk/memory-sdk/src/index.ts`：ClaimLink、Claim.importance/links/_store。
- `packages/context-memory/src/algorithms.ts`：HR v3 schema/settings、importance 读取、邻接、多跳传播、融合与 meta。
- `packages/context-memory/test/memory.test.mjs`：链接 2 跳/legacy `_store.links`/maxHops0；importance 干净字段与 legacy `_store.importance` 排序、signals/meta。
- `packages/context-engineering/client.js`：HR 描述/tags + 4 个中文标签。
- 文档：本文件、README、migration-status、0016 后续边界。

## 6. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **135 tests / 0 fail**（133 + 2）；memory 包 **30 pass / 0 fail**（28 + 2）。
- Memory 单测：
  - 链接：claims a→b（干净 `links:[{claimId:'b'}]`）、b→c（legacy `_store.links:['c']`），query 只命中 a；`maxHops:2,hopWeight:.5,linkWeight:.2` 时结果 `[a,b,c]`，分数 a>b>c；`meta.linksUsed=true, linkedCandidates=2`；`maxHops:0` 只返回 a，linkedCandidates=0。
  - importance：同样文本的 low（importance .1）与 high（legacy `_store.importance=1`），high 排第一；signals.importance 分别 1 / .1；`meta.importanceUsed=true, importanceScored=2`。
- 沙盒 CDP（suite-check 3101）：23 卡 / lifecycle 不变 / tags70；HR 详情 **10 number**，labels 顺序包含「向量相似度权重 / 向量命中阈值 / 证据权重 / 新近权重 / 时间半衰期（天） / 实体权重 / 重要度权重 / 链接传播权重 / 每跳衰减 / 链接最多几跳」；`importanceWeight .2→.3` 保存回读 `{importanceWeight:.3}`、reset 回 .2 / overrides null；既有 cdp-verify（evidenceWeight .3→.35→reset .3）通过，`Runtime.exceptionThrown=[]`。
- 截图：选择面与卡片数量未变；已重新生成 23 卡浅/深截图，HR 新描述/tags 已反映。

## 7. 已知边界 / 后续

- 只读消费 importance/links：提取器、reconcile/consolidate、memory tools 尚未产生或维护这些字段；真正写侧闭环是后续切片。
- 默认 host 仍没有 embedding/rerank 适配器；链接/重要度是无端口确定性可用。
- 与 forge 一致：传播仅基于可见 scope 的 claims 建立邻接；非强命中的邻居可以仅靠链接进入候选；没有单独 `linkSignal` 输出字段，仅有 meta 计数。
- 后续：memory consolidate/reconcile、TVR 原文证据取回、Provider direct runtime/tools.deny、lighten 会话级工具管线。
