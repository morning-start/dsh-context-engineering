# 0010 · 逐算法设置接入：schema 透出、按 id 落库、详情页表单

- 日期：2026-12-27
- 状态：已实现并在沙盒验证
- 触发：用户在我们标注「逐算法 SDK 参数尚未接入」后回复「继续」。本轮补齐该边界：让压缩 / 记忆召回 / 记忆提取算法在详情页编辑**只对该算法生效**的参数，并确实进入运行时。
- 关系：接续 [0009](0009-card-select-detail.md) 的卡片分区与详情页；不改自动保存选择（[0008](0008-auto-save-selection.md)）、生命周期（[0007](0007-algorithm-lifecycle.md)）、Provider 多选卡和设置页职责。后端新增配置映射与一条写接口；不引入新依赖。

## 1. 数据与写入

### 1.1 SDK schema 透出

- `CompressionAlgorithmRegistry.summaries()` 的 `AlgorithmSummary` 增加 `settings?: SettingsSchema`；`MemoryAlgorithmRegistry.summaries()` 的 extractor / recaller summary 同样增加 `settings`。summary 里带 `fields`（每字段 `type` / `default` / `min` / `max` / `enum` / `description`）。
- 现有内置算法本来就声明了 `settings`，现在 `/api/overview` 的 `details.compression.algorithms` 与 `details.memory.algorithms.{extractors,recallers}` 可直接读到；前端详情页按 schema 生成表单，不再写死字段清单。
- 未改 SDK 契约类型：已有 `SettingsSchema` / `Profile` 定义即用。

### 1.2 配置存储

按算法 id 分组，字段级覆盖，只保存非默认值：

| 位置 | 新配置键 |
|---|---|
| `dsh-context-compression` row | `algorithmSettingsById: { [algorithmId]: { [field]: value } }` |
| `dsh-context-memory` row | `recallerSettingsById: { [recallerId]: { [field]: value } }` |
| `dsh-context-memory` row | `extractorSettingsById: { [extractorId]: { [field]: value } }` |

- `readCompressionServiceConfig` 增加 `algorithmSettingsById`（sanitize 成 id → 纯对象）；`CompressionServiceConfig` 保留旧的扁平 `algorithmSettings` 作为向后兼容 fallback。
- `readMemoryServiceConfig` 增加 `extractorSettingsById` / `recallerSettingsById`（同样的 sanitize）。
- 运行时：
  - `session-compression.ts`：若当前选中算法在 `algorithmSettingsById` 有 entry，则用该 entry；否则用旧的扁平 `algorithmSettings`。因此按算法配置不会泄漏到其它算法，也不会破坏旧配置。
  - `context-memory/src/service.ts`：`extract` 合并 `extractorSettingsById[extractor.id]` 与其显式 `input.settings`；`recall` 合并 `recallerSettingsById[recaller.id]` 与 `input.settings`；显式调用 settings 仍优先。这样 `ingest`、`turn-stopping` 自动提取、`recallInjection`、工具召回都自动吃到配置。

### 1.3 写接口

```http
POST /context-engineering/api/algorithm-setting?kind=compression&id=<id>&field=<field>&value=<value>
POST /context-engineering/api/algorithm-setting?kind=compression&id=<id>&reset=true
```

- `kind`: `compression` | `recaller` | `extractor`。
- 校验顺序：kind 合法 → id 非空/≤80 → 在 `details` 的 summary 中找到 id → 写入时该 field 在算法 `settings.fields` 内 → 按 `type` 校验（number 有限且在 min/max 内；boolean 只能是 true/false；string 可检查 enum）→ 找到 row → `configEditor.editRow`。
- 值等于 `field.default` 时**删除该字段**；因此「只存 override」且 UI 恢复默认按钮可按 override 数是否为零决定 disabled。`reset=true` 删除该算法整个 entry。
- 错误信封沿用 bundle：`engineering/unknown-algorithm-kind` / `engineering/missing-algorithm-id` / `engineering/unknown-algorithm` / `engineering/unknown-algorithm-field` / `engineering/invalid-value` / `engineering/missing-algorithm-value`（400/404）。
- `POST` allowlist 加 `/algorithm-setting`（漏加时会 405 GET only，沙盒已抓到并修正）。
- 响应：`{ ok:true, kind, id, field, value, rowId }` 或 `{ ok:true, kind, id, reset:true, rowId }`。

## 2. 详情页 UI

- `AlgorithmDetailView` 新增 **「这个算法的设置」** 卡片（`data-engineering-algorithm-settings=true`），排在「相关配置（全局）」之前：
  - 读取 `algorithm.settings.fields`；每个字段渲染 number → `NumberSetting`、boolean → `SettingRow`（`ToggleSwitch`）、string → `TextSetting`；number 用 schema 的 min/max/step（整数默认值 step 1，非整数 0.05）。
  - 字段标签走 `SETTING_ZH` 中文映射（keepRecent / maxQuoteChars / budgetTokens / evidenceWeight / maxClaims … 约 34 个已知键）；未知键回退原始 key；英文 locale 直接用 key。
  - 当前值取 `overrides[id][field] ?? field.default`。字段保存按钮 `POST .../algorithm-setting?...&field=<key>&value=<value>`；成功后 `load()`、提示「已保存」；失败显示原 `actionFailed` 错误。
  - 底部「恢复此算法默认值」(`data-engineering-algorithm-settings-reset`) → `...&reset=true`；无 override 时 disabled；成功后提示「已恢复此算法默认值」并回读 field 默认值。
  - 消息框按 section 分开：`messageScope` 为 `algorithm` / `global`，不再把算法级保存结果显示到下面的全局配置区。
  - 保存期间 `busyKey` 全局禁字段和 reset；`busyKey` 用 `algorithm:<field>` 区分。
- 形式是**逐字段保存**（复用已有 `NumberSetting` / `SettingRow` / `TextSetting` 的按钮与校验），不是 forge 的整个 draft 一次提交；reset 是整算法。选中的算法仍然只有自动保存的选择。
- 全局配置卡保留不变（名称「相关配置（全局）」明确不与该算法的设置混淆），Provider 详情仍只有全局 idleMs。

## 3. 修改文件

- `packages/context-engineering/client.js`: `SETTING_ZH`、per-alg schema 渲染、reset、`messageScope`、新 i18n（`algorithmSettings*`）、CSS `.cs-detail-actions`；`asRecord` 空值用 `|| {}` 修正（否则 `Object.keys(null)` 让详情 slot 崩掉，CDP console 已抓到）。
- `packages/context-engineering/src/index.ts`: `ALGORITHM_SETTING_TARGETS`、`algorithmDescriptorOf`、`algorithmFieldSchemaOf`、`parseAlgorithmSettingValue`、`/algorithm-setting` 路由、POST allowlist。
- `packages/context-compression/src/{registry,service,session-compression}.ts`: summary `settings`、config `algorithmSettingsById`、runtime 选择。
- `packages/context-memory/src/{registry,service}.ts`: summary `settings`、两张 settings map、extract/recall 合并。
- 测试：compression 新增 summary/config 读取与运行时 override 测试；memory 新增运行时 extractor/recaller override 测试与 summary 断言；bundle 在既有 settings 写入测试里新增 save/reset/非法 field/非法 range/未知算法断言（fake algorithms 增加 settings）。
- 文档：本文件、caption `docs/caption/per-algorithm-settings.md`、根 README / package README / migration-status / 0009 注释。

## 4. 验证

- `node --check packages/context-engineering/client.js` 通过；`pnpm build`、`pnpm typecheck` 通过；`pnpm -r --if-present test` **115 pass / 0 fail**（112 → 115）。
- `dsh_plugin_check packages/context-engineering`：0 fail / 2 既有 warn；`dsh_project_check packages/context-engineering`：11 pass。
- 沙盒 3101（`suite-check`，1440×1100）CDP：
  - GFC 详情：`这个算法的设置` 3 个 number 字段（每处引用最多字符数 20–2000 / 额外保留的最近用户消息数 0–10 / Token 预算 40–40000），下方全局配置 3 个字段，总 6 个 number。
  - 用真实 input 事件把 GFC `maxQuoteChars` 改成 180 → 保存 → UI 值 180、消息「已保存」、reset button 由 disabled 变 enabled、overview `algorithmSettingsById['goal-failure-constraint'] = { maxQuoteChars: 180 }`；点恢复 → UI 200、消息「已恢复此算法默认值」、override entry 消失、reset 再 disabled。
  - Hybrid recall 详情：per-alg 4 个字段（证据权重 / 新近权重 / 时间半衰期（天）/ 实体权重），改 `evidenceWeight` 0.3→0.35 → overview `recallerSettingsById['hybrid-recall'] = { evidenceWeight: 0.35 }`；恢复 → 0.3 / null。
  - UCE 详情：per-alg 2 个字段（最多提取条数 / 每处引用最多字符数），证明 extractor 分支也能从 schema 渲染。
  - 直打 API：recaller、extractor save/reset 200 并回读 maps；`maxQuoteChars=-1` → 400 `engineering/invalid-value`；未知 field → 400 `engineering/unknown-algorithm-field`；未知 kind → 400 `engineering/unknown-algorithm-kind`。
  - 回归：选择自动保存仍 `detailOpened:false`、失败回滚/alert、返回列表 18 卡、Provider checkbox 启停、设置页 switch、滚动、自动保存、生命周期与 `Runtime.exceptionThrown=[]` 全通过；浅/深截图重拍（GFC 详情图现在显示 6 个 number，含算法设置卡）。
- 运行时单测：compression override `recentUserMessages:0` 后 digest 不再含 `[seq 2 · user]` 且 `kept 1 item`（默认含）；memory extractor override `maxClaims:1` 从 2 条降到 1 条，recaller `lexical-recall.minScore=0.99` 使命中 1→0。

## 5. 已知边界 / 后续

- 逐字段保存（每次点击保存一个值）并非 forge 的多字段 draft 一次提交；reset 是整算法。若后续要 `已自定义 N 项` 列表角标、draft dirty 提示或整表单保存，可在现有 schema/map 上继续叠。
- string 字段走 `TextSetting`（非空、无空格、≤2000）；当前内置字段没有 string/enum，enum 的 UI 只在写接口按 schema 校验。未来有 enum 时建议换成 select。
- Provider 仍无 per-provider 参数 schema；详情只有全局 `idleMs` 与 manifest/状态信息。要实现「单个工具专属配置」需先在 provider 插件侧定义 per-provider override 契约。
- legacy `compression.algorithmSettings` 仍在该算法没有按 id entry 时回退使用；有按 id entry 时以新 map 为准。本轮未做列表角标 `已自定义 N 项`。
