# 0085 — 记忆生命周期、有效期与核心记忆

## 背景

0082 让自动提取、召回和记忆工具按当前工作区生成 `w:` scope，但旧 forge 已发布的 claim 管理能力仍有两类缺口：

1. claim 只能通过 `memory_mark` 无条件改 state；没有受控迁移、替代关系、裁决记录，也没有在召回前消费 `validFrom`/`validTo`、文件前置条件与 `validity`。
2. `pinned` 只是召回分数 +0.1，不命中 query 就不会注入；旧 forge 的常驻 `memory:core` 注入、独立预算和 pin 工具没有迁入。

本记录只覆盖生命周期/有效期/核心记忆。`memory_consolidate` 与自动提取阈值/游标属于其他切片，不在本次实现中。

## 契约

`@morning-start/dsh-context-memory-sdk` 的 `Claim` 增加兼容字段：

- `validFrom?: number`、`validTo?: number`：毫秒时间戳；缺失或非数字时该侧不设限，边界值本身有效。
- `preconditions?: ClaimPrecondition[]`：当前机械核验 `check: "file-exists"`，其它检查类型忽略。
- `validity?: ClaimValidity`：可选 `type/value/expect`；`type: "file"` 在没有同名 precondition 覆盖时做文件检查，其它类型可通过服务选项 `validityValidators` 注入检查器。
- 纯函数状态机 `lifecycle.ts`：`canTransitionClaimState`、`transitionClaimState`、`supersedeClaim`、`invalidateClaim`、`adjudicateClaims`。规则来自旧 forge 的 `claim-lifecycle.mjs`。

状态迁移：

```text
observed    -> candidate, semantic, disputed, invalidated, stale
candidate   -> observed, semantic, disputed, invalidated, stale
semantic    -> disputed, invalidated, stale
disputed    -> observed, semantic, invalidated, stale
invalidated -> observed
stale       -> observed, invalidated
```

同状态幂等。失效/替代写入 `validTo` 时标记 `_store.validToAuto`；从关闭状态恢复为 active 时只撤销自动收尾的 `validTo`，不删除手工有效期。旧 `_store.lifecycle`、`_store.stateReason`、`_store.supersededBy` 继续可读，同时维护干净的 `supersededBy`。

## 有效期核验

`packages/context-memory/src/validity.ts` 提供：

- `temporalValidity`：`now < validFrom`（尚未生效）或 `now > validTo`（已过期）时不召回；无有效数字边界时放行。
- `fileExistsPreconditionOk`：只处理 `file-exists`；`expect: "missing"` 在文件出现时失效，`expect: "exists"`（或默认）在文件消失时失效。旧记录没有 `expect` 时，若 `validity.value` 与 precondition 值相同按 `missing`，否则 `exists`。
- `checkClaimValidity`：先检查时间，再检查文件前置条件，再按 `validity.type` 调用注入 validator；没有 validator、路径为空、拿不到工作区根或检查器抛错均按“无法核验，放行”，避免误杀。
- `createValidityStoreView`：给召回算法一个只读视图，使 `store.list/get` 在读取阶段就过滤无效 claim；服务在召回后再做一次过滤，覆盖忽略 store 过滤器的自定义 recaller。

相对路径以当前 `w:` scope 的路径为 `baseDir`，绝对路径保持原样。管理和历史恢复列表不自动消费有效期，仍可看到过期条目。

## 生命周期写入

`MemoryService` 新增：

- `updateState`、`supersede`、`invalidate`、`adjudicate`、`pin`；
- `adjudications()`；
- 保留 `mark` 作为兼容入口，但改走 `updateState` 的受控状态机。

所有带 scope 的入口先做 `isClaimVisible`，不可见 id 返回 `not-found`，不暴露存在性也不写入。`supersede` 要求替代 claim 在当前 scope 可见；`adjudicate` 的所有参与 claim 都必须可见，并写入 `ClaimAdjudication` 记录。写入走 `InMemoryClaimStore.commit` 的批次提交，一次唤醒持久化回调。

Host 工具新增 `memory_pin`、`memory_supersede`、`memory_invalidate`、`memory_adjudicate`。`memory_search` 改为管理面搜索：默认包含 `invalidated/stale/disputed`，支持 `state`、`kind`、`includeInactive` 和空 `query`；这样失效记录可以被找回和恢复，而不是只看 active 召回。

## 核心记忆

服务配置增加 `pinnedEnabled`（默认 `true`）、`pinnedBudgetTokens`（默认 200）、`pinnedLimit`（默认 5）。`memory:recall` phase 先构建 pinned 注入，再在 query 召回前扣除其预算：

- slot `memory:core`、priority 20、placement `prepend`，不依赖 query，query 为空也执行；
- 只选择当前 scope 可见、active、仍有效、`pinned === true` 的 claim，按 `_store.pinnedAt` 倒序再按 id 稳定排序；
- 独立预算/条数，经 `makeInjection` 和 core 的 phase/budget/quota 管线，不绕过全局预算；
- pinned 的 claim id 传给 query recall 排除，避免同一条约束出现两次。

查询召回仍通过 `memory:recall`，配置 `recall.enabled=false` 不会关闭独立的 pinned 注入。

## 持久化

store 文件版本升为 2：

```json
{ "version": 2, "claims": [], "adjudications": [] }
```

`loadMemoryStoreFromFile` / `saveMemoryStoreToFile` 同时读写两类记录；旧的数组形式或 `{ version: 1, claims }` 仍可读，缺失 `adjudications` 视为空。`saveClaimsToFile` 保留兼容但只写 claims 与空裁决数组；memory row 使用快照回调，由同一文件和原子 rename 保存 claims 与 adjudications。旧数据不自动改写，旧 claim 的 `*` scope 仍按显式全局兼容。

## 验证与边界

测试覆盖：

- SDK 状态机合法/非法迁移、幂等、有效期末尾自动收尾/恢复；
- 相对/绝对文件前置条件、missing 方向、无根放行、validator 失败/抛错；
- 服务级 scope 拒绝跨工作区、替代/裁决记录、pinned 无 query 注入、预算/条数/有效期过滤；
- 存储 v2 持久化并重载 claims + adjudications；
- host 工具实际注册、`memory_search` 含失效项、pin/supersede/invalidate/adjudicate 的 scope 与核心注入。

未验证：没有启动真实 DSH 宿主做页面或真实 Agent E2E；本轮没有迁移旧 claims/adjudications 数据文件，也没有恢复 `memory_consolidate` 或自动提取阈值/游标。
