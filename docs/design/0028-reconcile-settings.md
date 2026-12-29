# 0028 · Reconcile 阈值设置 UI / 配置

- 日期：2026-12-27
- 状态：已实现，单测与沙盒 CDP 验证通过
- 触发：补齐 [0019](0019-claim-reconcile.md) 留下的可选 reconcile 阈值设置（记忆写侧对账）。
- 关系：memory service 的 writeExtractedClaims 改为使用配置阈值；bundle 设置页新增三个数字项；无算法/卡片数量变化。

## 1. Memory 配置

`MemoryServiceConfig` 新增 `reconcile: { updateSimilarity, relatedSimilarity, maxRelated }`。

`readMemoryServiceConfig` 从 raw config 的 `reconcile` 段读取（默认 0.6 / 0.25 / 3）：

- `updateSimilarity`: 0..1，非法/缺失回退 0.6；
- `relatedSimilarity`: 0..1，回退 0.25；
- `maxRelated`: integer 0..20，回退 3。

`writeExtractedClaims` 调 `reconcileClaims({ ..., settings: config.reconcile })`；`ingest` / `ingestUnique` 共用，其它 reconcile 行为不变（exact NOOP support 合并、UPDATE invalidated/supersedes、related links）。

## 2. Engineering 配置：

CONFIG_PATCHES 新增（row dsh-context-memory，写 config.reconcile）：

- `memory.reconcileUpdateSimilarity`：0..1，默认 0.6；
- `memory.reconcileRelatedSimilarity`：0..1，默认 0.25；
- `memory.reconcileMaxRelated`：integer 0..20，默认 3。

设置页（global settings）在 memory 区新增三个 NumberSetting（中英标签）：

- 记忆对账：更新相似度阈值 / Memory reconcile: update similarity
- 记忆对账：关联相似度阈值 / Memory reconcile: related similarity
- 记忆对账：最多关联数 / Memory reconcile: max related links

使用 `saveConfig('memory.reconcile...')` → bundle `/api/config` → configEditor 写 memory row 并重载。算法详情页的 recaller fields 未增加这三项（它们是写侧全局配置，不是算法 schema）。

## 3. 修改文件

- `packages/context-memory/src/service.ts`：MemoryServiceConfig.reconcile、ratioOr、read 配置、writeExtractedClaims 传 settings。
- `packages/context-memory/test/memory.test.mjs`：新增配置阈值测试（update .2 → alpha beta / alpha gamma 相似 .333 触发 update 而非 add）。
- `packages/context-engineering/src/index.ts`：三个 CONFIG_PATCHES。
- `packages/context-engineering/client.js`：中英标签 + 三个 NumberSetting。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **151 tests / 0 fail**（150 + 1）；memory 40 pass。
- 单测：service config reconcile updateSimilarity .2；ingestUnique 两次 alpha beta / alpha gamma → summary.update=1/add=0，旧 claim invalidated。
- 沙盒 CDP（3101，1440×1100）：
  - 设置页 labels 包含「记忆对账：更新相似度阈值 / 关联相似度阈值 / 最多关联数」，默认值 0.6 / 0.25 / 3；
  - updateSimilarity .6→.55 保存 → 输入回 .55，overview `details.memory.config.reconcile.updateSimilarity=.55`，notice 已保存；
  - 恢复 .55→.6 → config .6；`Runtime.exceptionThrown=[]`；
  - 既有 cdp-verify 全链路通过（23 卡 / toggles / settings）。
- 本轮有 UI 改动并已重启沙盒验证。

## 5. 边界 / 后续

- 只放进 global settings 区，未加 memory algorithm detail fields；设置页面项目数因此增至 15（原 12 + reconcile 3），既有测试/巡检按 aria-label 定位不受影响。
- 阈值修改只影响后续提取写入；不会回溯重算已有 claims。
- 仍需迁移：Provider per-session/per-project 多实例生命周期与工具可见性隔离、tools.deny per-session、bootstrap；可选 HTTP adapter 的 Web UI 配置仍未做。
