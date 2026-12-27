# Caption: 逐算法设置接入（schema → 按 id 存储 → 运行时 → 详情表单）

- Task: 在 0009 报备「逐算法 SDK 参数未接入」后，用户回复「继续」。补齐每个算法在详情页里的专属配置，并确保真正进入压缩/召回/提取运行时。
- Criteria:
  - summary 透出 settings schema；compression 与 memory（extractor/recaller）都可按 id 保存/重置字段；运行时只对对应算法生效；
  - 详情页「这个算法的设置」按 schema 生成字段（number/boolean/string），保存/重置可回读，全局配置与算法配置分区清晰；
  - 非法 kind/id/field/范围有 400/404；既有 0008/0009 行为回归；build/typecheck/tests/plugin checks/CDP/截图。
- Gate: `node --check packages/context-suite/client.js`、`pnpm build`、`pnpm typecheck`、`pnpm -r --if-present test`（115 项）、`dsh_plugin_check`（0 fail / 2 既有 warn）、`dsh_project_check`（11 pass）；沙盒 3101 CDP 全链路 + 浅深截图。
- Flow: code change
- Approved: 2026-12-27，用户「继续」（承 0009 明示的逐算法 SDK 参数边界）

## Plan

1. [x] 透出算法 settings schema；扩展 compression/memory 配置与运行时 override | gate: summary + config reader tests | done: 压缩/记忆单测
2. [x] 新增 `/algorithm-setting` 写接口、校验与 reset | gate: 200/400/404 + row 更新断言 | done: suite API tests
3. [x] 详情页「这个算法的设置」schema 表单、保存、reset、分区消息 | gate: 沙盒 CDP 保存/回读/恢复 | done: GFC/HR/UCE
4. [x] 回归、文档、截图 | gate: build/typecheck/115 tests/checks/CDP | done: 见下方

## Entries

## 1. schema 透出与存储

- Saw: `AlgorithmSummary` 只带 id/title/description/lifecycle；algorithm 定义有 settings 但汇总没带出；suite 无按算法存储和写接口。0009 详情只能放全局策略。
- Decided: summary 直接带 settings schema；压缩新增 `algorithmSettingsById`（按 id），记忆新增 `recallerSettingsById` / `extractorSettingsById`；值等于默认就不存储（保持只存 override）；压缩运行时取按 id entry，否则 legacy 扁平 fallback；记忆合并 config 与显式 settings（显式优先）。
- Did: compression registry/service/session-compression；memory registry/service；read configs sanitize。
- Evidence: `node tmp/list-algo-settings.mjs` 列出 8 compression + 7 recaller + 3 extractor 字段；compression tests assert summary `maxQuoteChars` and config map；memory runtime probe default/override.
- Outcome: done

## 2. 写接口

- Saw: `/config` 只支持扁平白名单/字符串，无法按算法 id 写 field；且 `handleSuiteStatus` 的 POST allowlist 初始漏了 `/algorithm-setting`，沙盒 fetch 得到 405 GET only。
- Decided: 单独 `POST /context-suite/api/algorithm-setting`，kind/id/field/value 或 reset=true；按 summary schema 校验类型/范围/enum；默认值删 override，reset 删 entry；错误码沿用 suite 命名；把 `/algorithm-setting` 加进 POST allowlist。
- Did: `ALGORITHM_SETTING_TARGETS` + helpers + route；fake algorithms 加 settings，suite test 增加 save/reset/invalid-range/unknown-field/unknown-algorithm 断言。
- Evidence: 沙盒 200 save/reset maps；`maxQuoteChars=-1` 400 `suite/invalid-value`，未知 field 400 `suite/unknown-algorithm-field`，未知 kind 400 `suite/unknown-algorithm-kind`；tests exit 0 pass 115.
- Outcome: done

## 3. 详情页算法配置

- Saw: 0009 详情页只有「相关配置（全局）」；新 schema 要在详情里对每个算法可编辑；初版因 `asRecord` 返回 null，`Object.keys` 崩溃让 slot blank（console 报错）。
- Decided: 新增「这个算法的设置」卡（先于全局卡）；按 schema 循环 number/boolean/string；localized `SETTING_ZH` labels；字段值 = override ?? default；逐字段保存 + 重置全部默认（无 override 时 disabled）；消息按 scope 分开，失败 display；所有 `asRecord(...)` 结果加 `|| {}`。
- Did: `AlgorithmDetailView` 新 states、builder、reset、messages；SETTING_ZH；CSS `.cs-detail-actions`；i18n `algorithmSettings*`。旧详情全局卡保留。
- Evidence:
  - GFC: per-alg 3 number + global 3 = 6；input 200→180 → save → notice 已保存 / reset enabled / overview map `{maxQuoteChars:180}` → reset → 200 / 已恢复此算法默认值 / map 空 / reset disabled.
  - HR: per-alg 4 fields；evidenceWeight .3→.35 save → map `{evidenceWeight:.35}` → reset → .3 / null.
  - UCE: per-alg 2 fields incl 最多提取条数.
  - `Runtime.exceptionThrown=[]`；截图 `tmp/ui/algorithm-detail-cdp.png`（现 6 number）。
- Outcome: done

## 4. 回归

- selection: 18 algorithms / 18 select zones / 18 detail zones / 7 provider checkboxes / 7 provider detail zones；`saveButtons:0`；生命周期计数 3/7/2/6；候选 lexical save auto no detail；mock fail rollback/alert；restore defaults；provider context7 checkbox off→on→off; settings 4 switch toggle；scroll 500；`exceptions=[]`.
- 截图重拍 light/dark (selection, legacy, tools, algorithm detail, provider detail, settings).
- Tests: 115 pass 0 fail (112 + 3 new tests). build/typecheck OK. `dsh_plugin_check` 0 fail / 2 existing warn；`dsh_project_check` 11 pass.
- Outcome: done

## Close

- Criteria: 已满足——schema 透出；按算法 id / field 存储与 reset；运行时 compression/memory 都生效；详情页 per-alg 表单保存/重置回读；错误路径与既有行为回归；文档/截图。
- Gate: 通过（最后一次 `pnpm -r --if-present test` exit 0 pass 115；CDP `exceptions=[]`）。全局配置保存的 notice 在 1600ms 等待时偶尔来不及捕获，CDP 脚本把全局保存后的 settle 等待改为 2400ms 后稳定看到「已保存」；per-alg save/reset/回读均通过。
- Unverified / boundaries: string/enum UI（当前内置没有）；provider per-provider 参数（无后端契约）；列表未做「已自定义 N 项」角标；逐字段保存非 draft 一次提交；未做 390px/逐键。
- Plan: 无 open item；详见 `docs/design/0010-per-algorithm-settings.md`。
