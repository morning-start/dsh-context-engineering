# 迁移进度：样例切片

目标：不一次搬完某个旧工程，而是每个领域先迁移一小块，验证「契约 → 算法/驱动 → 宿主接线 → 测试」整条链路都成立。

| 领域 | 之前已迁移 | 本轮新增（样例） | 验证 | 仍未迁移 |
|---|---|---|---|---|
| 压缩 | `window-digest` 确定性折叠 | `user-constraint-first`（forge UCF 的 SDK 适配）；`failure-first-extractive`（forge FFE 的消息级适配）；`tool-output-compact`（forge TOC 的消息级适配）；`observation-masking`（forge OM 的消息级适配）；`goal-and-recent-decisions`（forge GRD）；`goal-failure-constraint`（forge GFC 的消息级适配）；`model-summary`（forge structured/hierarchical model-summary 族的简化模型摘要 + 确定性回退）；`structured-handoff`（SHS 的消息级迁移，逐字锚点 + 可选模型项 + fallback；见 0011）；`recoverable-cascade`（RC 的消息级迁移 + bookmark 持久化 + `context_restore`；见 0012）；`self-governing-context`（SGC 规则 planner 的消息级迁移；见 0013）；`self-governing-context-model`（SGCM 模型 planner + 规则回退；见 0014）；`hierarchical-summary`（HS 摘要树 + 重注入；见 0015） | 压缩包测试 40 项（含 SHS 3 项、RC/restore 5 项、SGC 3 项、SGCM 2 项、HS + state 3 项）；UCF 预算/角色过滤；FFE/GFC 错误行优先/最近用户消息/样板行过滤；TOC 长工具输出关键行；OM 旧工具输出掩码/锚点；GRD 初始目标/最近助手决定；模型端口成功/缺失/失败回退；`compression:auto` 经 `contextCore.applyPreStep` 触发并追加 replace digest | 无（forge 压缩算法已全部迁移；其余领域见后续章节） |
| 记忆 | `ruled-extractor`、`lexical-recall` | `user-constraint-extractive`（forge UCE）；`user-model-evidence-extraction`（forge MEE）；`rule-recency-recall`（forge RPR 的 claim 时间戳适配）；`evidence-consensus-recall`（forge ECR）；`hybrid-recall`（forge HR 的可用信号子集）；`intent-aware-recall`（forge IAR）；`tiered-verified-recall`（forge TVR 的验证标记）；`graph-anchored-recall`（forge GAR）；Host model port 与 service ports 接线；MEE 自动提取输入加入 assistant 与 tool call/result；`hybrid-recall` v3 消费可选 embedding / rerank 端口（无端口/失败回退），并融合 claim.importance 与 links/legacy `_store.links` 多跳传播；TVR 召回注入按 cite seq 从 live session snapshotEvents 取原文证据（缺失标需要核对原文）；提取写入 ingest/ingestUnique 走 reconcileClaims 并支持 remember/extractor/MEE 写侧 importance 与 UPDATE 继承；默认 host 新增可配置 HTTP embedding/rerank adapter（config/env → HR v3 ports，OpenAI-style embeddings / rerank 归一化，timeout，fail-open；设置页 UI 可填 URL/model/apiKeyEnv 并清空回退 env） | 记忆包测试 40 项；问句/引用过滤；quote 必须来自引用消息；模型输出校验；RPR 排除 antipattern、新近优先；ECR 多出处/语义状态加权；HR 路径实体召回；IAR 意图重排；TVR 缺失实体/candidate 标记；GAR 图锚定与无图回退；`RecallHit.signals/intentSignals/verification` 与 `RecallRequest.graph` 契约；MEE turn-stopping 事件输入测试；自动召回按配置 scope/limit/priority 注入；HTTP embedding/rerank adapter；reconcile 阈值三项 config/UI 保存回读 | 无（memory 领域本轮已清） |
| Provider | MCP 驱动、内置清单、空闲回收；上一轮的 skills 驱动（SKILL.md / 已存在技能名） | 启动时机修正：激活与 `agent/created` 不再挂载 MCP，仅在 `agent/pre-step` 的 enter 决策懒启动；被拒绝步骤不启动；定时 `idleSweep` 回收；direct runtime 核心（validate/override/node entry/python launch/probe、driver command/args override、内置 4 个 stdio provider direct 描述）；tools.deny 对 ready provider 合并应用 tools.restrict 并随生命周期释放；本轮新增 Provider 详情页直连运行时设置 UI + POST /api/providers/direct（保存前 probe；overview/catalog direct/directOverride；auto 删除 override）；session-scoped provider 现按 session 独立实例 + 唯一 serverName + stopSession/agent-disposed 释放；本轮新增 per-agent tools.restrict（@deepseek-ai/dsh-scope createScope + computeAgentToolDeny，隐藏其他 session MCP 工具并应用自身 manifest deny）；project-scoped provider 按 projectRoot 独立实例/唯一 serverName；本轮新增 per-agent project 工具可见性（按 agent cwd 隐藏其他 project MCP 工具/own tools.deny）；bootstrap 核心（CodeGraph/Serena/CocoIndex/Sidegraph 固定命令单飞、needs-install、gated 启动）；bootstrap 状态 UI/重试 API 已接（Provider 详情）；bootstrap cancel（AbortController/API/running 按钮）已接；bootstrap ready TTL + CodeGraph sync 刷新已接；bootstrap 根解析到最近 .git / Serena project.yml；session provider cwd 变化时旧实例 stop 后用新 root 重建；bootstrap needs-install 固定命令一键安装（codegraph/graphify/uv），安装后 PATH 刷新；installConsent 持久化「总是自动安装」并在 pre-step 自动安装；cancel 覆盖 install 阶段；session provider 使用 agent-scoped skills registry；direct 保存前后 stop active provider，下次 pre-step 重启；project/global shared provider 按 agent scoped skills 注册/释放 | provider 测试 28 项；新增 boot 不挂载、拒绝步骤不挂载断言；沙盒 headless skills E2E 已通过；direct fake node package validate/resolve/probe/driver mount override 通过；tools.deny 合并/释放断言通过；CDP direct 控件/invalid probe 错误/auto reset 通过 | 尚未做真实 Agent 的 scope restrict/scoped skills E2E、bootstrap userQuestions 多选项/非-CodeGraph refresh、direct valid 保存在线重启 E2E |
| 工具输出 | Hook 截断、Context Mode 外置 | 新增 `tool-output-sdk`：单结果 interceptor 契约/校验/失败隔离包装；运行时管线改为复用 SDK 类型与运行包装；Context Mode `tools/pre-execute` 整文件大读取拦截（readDenyBytes 默认 16 KiB）+ bundle 设置项；Context Mode 会话 hooks（prompt journal、SessionStart notice、compaction/ctx_resume）；本轮新增 `tools/result` observer（results/errorResults 统计）；context-mode-hooks runner | tool-output-sdk 测试 4 项；tool-output 测试 15 项（runner 解析、session manager/fallback、plugin listener/phase、result observer 断言）；沙盒 CDP readDenyBytes 16384→32768→16384 保存回读、既有回归通过 | Context Mode 其余诊断；Provider session/project 工具隔离与多实例生命周期 |
| SDK 边界 | compression / memory / provider 三个独立 SDK | 设计 `0003-sdk-boundaries.md`：按执行生命周期划分；不合并为一个大 SDK；`context-core`、bundle UI 不单独发 SDK | 依赖方向与生命周期决策落地；新 SDK 构建/测试通过 | 未来若开放第三方 phase/context 注入，再评估 `runtime-sdk`；Provider 运行生命周期仍归引擎 |
| Engineering / UI | 设置页、4 个开关写入、冲突禁用、README/检查门禁 | `/api/overview` 与 `/api/session` 统一读模型；设置页收口；左侧边栏只读总览；会话 `Context` View tab；会话 usage/最近召回提取/工具输出统计；Provider 会话归属；失败/加载态与开关可访问名称；统一卡片组件 + 点击详情、设置卡片内开关与详情内数值/算法/范围/提取器/截断模式/Context Mode 配置 `/api/config`；独立只读详情页 `/context-engineering/detail` 与三处「在新页面打开」链接；保存成功「已保存」提示 | bundle 测试 8 项、provider 测试 12 项；沙盒三处入口卡片/详情实测通过；记忆召回条数保存后读回 6 并恢复默认；压缩算法、记忆提取/召回算法、默认范围、工具输出截断模式、Provider 空闲回收可见；记忆提取器、工具截断模式、召回优先级、Context Mode 替换阈值/错误预览 UI 保存回读已验证；默认项保存禁用问题已修复；保存成功提示出现并自动消失、失败不提示成功、保存反馈截图已查看；真实 Enter/Space 卡片、返回、开关、刷新已验证；设置/面板/tab 1280px 截图与 tab 390px 截图已查看；设置 390px 首页/详情截图已查看，详情配置标签逐字竖排问题已修复；设置 390px 卡片宽 345 且页面无溢出；独立页 overview/session 截图与缺参错误态已验证；渲染失败/重试恢复通过 | 移动端 UI 降优先级；更多配置项 |

## 本轮适配判断

- **压缩**：算法层不需要改 SDK 契约即可接入；`model-summary` 走已有 `CompressionPorts.model`，服务层新增 ports 透传，插件层用 Host model port。旧算法直接读事件对象的部分（如 `source.kind`、provider state、restore slot）需要宿主适配，不能原样复制。
- **记忆**：`ExtractionRequest` 只带 seq/role/text，UCE/MEE 的说法与校验可完整保留；MEE 的自动触发现已通过 `conversationMessagesFromEvents` 纳入真实用户、助手消息与工具调用/结果，并跳过注入 user 与 digest；ruled extractor 仍只从用户消息提取。未指定时默认提取先后为 ruled-extractor（早期）→ user-constraint-extractive（0007 推荐档）。
- **模型调用**：本轮用 Host `llm.stream` + `agentDefaultModel` 的端口适配器，并用伪模型端口做单测；没有声称已在真实模型下跑过压缩/提取质量评测。
- **Provider/工具输出**：本轮不硬搬旧工程的大块管线；它们需要先确定宿主级能力边界，再按同样的小切片迁移。

## 桌面端功能验收（2026-12-26）

- 沙盒 1280px：`/context-engineering/api/overview` 返回 `ok: true`、5/5 服务就绪、4/4 功能启用且可用、0 冲突、0 missing，四类能力 detail 均有数据。
- `/context-engineering/api/session` 返回 usage、compression、memory、provider、toolOutput 五段；测试会话无用量记录（`usage: null`），记忆 `claimCount: 3`、`algorithmCount: 10`，压缩 `window-digest`、`runs: 0`，工具输出 `hookEnabled: true`、`stats` 为 0。
- 桌面 1280px 设置详情、侧边栏四卡、会话 tab 五卡与独立详情页均可加载；配置写入/恢复：`compression.triggerRatio 0.35→0.36→0.35`、`memory.recallPriority 20→21→20`、`provider.idleMs 300000→300001→300000`、`toolOutput.truncateMode head-tail→tail→head-tail`。
- 移动端 UI 专项按用户要求后置；未做移动端新增适配。

## UI 职责拆分与视觉完成度（2026-12-26 晚）

- [0005](design/0005-ui-ia-role-split.md)：左侧 `Context Engineering` 改为选择面（18 张算法单选卡 + 7 个内置 Provider 开关），设置页只留配置，会话 `Context` tab 继续只读本会话运行详情；`/api/overview` 增加 `provider.catalog`，新增 `/api/providers/toggle` 白名单写接口。
- [0006](design/0006-ui-visual-finish.md)：按 `dsh-context-forge` 的算法卡补中文标题/简介/标签、等宽 id、`默认` / `✓ 当前使用` 徽标、蓝边选中与分区层级；Provider 与设置布尔项统一为 `role=switch` + `aria-checked`；保存/错误提示贴按钮；选择面自带 `height:100%; overflow-y:auto` 滚动层，修复左侧栏滚轮无法滑动。接口与职责边界不变。
- 验证：全量 build / typecheck / 108 项测试通过；`dsh_plugin_check` 0 fail（2 既有 warn）；`dsh_project_check packages/context-engineering` 11 pass；沙盒 3101 CDP 真实点击 `.cs-cards` 18 卡、7 Provider、保存/恢复默认、`context7` 启停、设置开关 `true→false→true`，`Runtime.exceptionThrown` 为空；浅色/深色截图人工查看通过。

## 算法生命周期与推荐默认（2026-12-26 深夜）

- [0007](design/0007-algorithm-lifecycle.md)：按用户设计补回 `recommended / stable / experimental / deprecated / retired` 五态；两个 SDK 增可选 `lifecycle: { stage, since, replacedBy?, removeAfter?, note? }` 及校验，18 个内置算法写入档位（推荐 3 / 稳定 7 / 实验 2 / 弃用 6），summary 透传。
- 默认规则改为 `recommended → stable → experimental → 其他可用 → 首个`；未指定或恢复默认 = 压缩 GFC / 记忆 HR / 提取 UCE，显式保存的旧 id 仍优先。客户端选择面显示生命周期徽标、按档排序，弃用进 `details` 兼容组并在当前选中时展开；页脚列出真实默认。
- 验证：build / typecheck / 112 项测试通过；`dsh_plugin_check` 0 fail（2 既有 warn）；`dsh_project_check` 11 pass；重启 3101 沙盒后 CDP：18 个 lifecycle badge、两个「弃用（兼容）3 个」、默认/恢复默认 GFC+HR+UCE、选 lexical 保存并恢复、wheel scrollTop 500、Provider/setting 开关回读一致、`Runtime.exceptionThrown` 为空。

## 选择自动保存与页头恢复默认（2026-12-26 晚）

- [0008](design/0008-auto-save-selection.md)：左侧选择面取消「保存选择」按钮与草稿/未保存状态；点击算法卡片即 POST 单个配置项并重读 overview，页头下方显示「保存中…」/「已保存 · <算法名>」；失败回滚并显示 `操作失败`；写入期间算法 radio、恢复默认按钮、Provider 开关统一禁用，避免并发 reload 竞态。
- 「恢复默认设置」按钮移到页头右上、刷新左侧，保持推荐档批量写回与页头提示；副标题/页脚改为「切换即自动保存」。
- 验证：build / typecheck / 112 项测试通过；plugin check 0 fail（2 既有 warn）、project check 11 pass；沙盒 CDP `saveButtons:0`、右上恢复按钮、点 lexical 自动保存并回读 `recallerId=lexical-recall`、恢复默认 GFC+HR+UCE、注入保存失败后回滚与 alert、恢复后 Provider/setting/wheel 正常、`Runtime.exceptionThrown` 为空；浅深截图重拍。

## 卡片分区与详情页（2026-12-26 晚）

- [0009](design/0009-card-select-detail.md)：按 forge 的 `AlgorithmCard` 重做左侧卡片——算法卡与 Provider 卡统一「上半区选择 / 下半区简介 + 点开查看详情 ›」。算法上半为 radio 单选（保留生命周期、标签、弃用提示与自动保存），Provider 上半改为 checkbox 多选（`MCP 工具` 等标签 + scope），原 Provider switch 从卡片移除（设置页 switch 保留）。
- 详情在当前左侧面板进入/返回：算法详情展示标题/id/生命周期/tags/简介/版本 + 已可写的相关全局配置（压缩策略、召回策略、提取开关与默认范围）；Provider 详情展示 scope/version/runtime/状态/lastError + 全局 `idleMs`。配置走既有接口并回读；逐算法专属参数仍未接入（明确标注）。
- 验证：build/typecheck/112 tests 通过；plugin check 0 fail（2 既有 warn）；project check 11 pass；沙盒 CDP：18 个算法选择区 + 18 个详情入口、7 个 Provider checkbox + 7 个详情入口；点选择区自动保存不打开详情，点详情进入/保存/返回正常；Provider 顶部 checkbox `false→true→false`、状态回读正常；自动保存失败回滚、滚轮 `scrollTop 500`、设置页 4 switch 回读一致、`Runtime.exceptionThrown` 为空。

## 逐算法设置接入（2026-12-27）

- [0010](design/0010-per-algorithm-settings.md)：补上 0009 标注的逐算法 SDK 参数边界。compression/memory 的算法 summary 透出 `settings` schema；新增按 id 存储的 `algorithmSettingsById`（compression）、`recallerSettingsById` / `extractorSettingsById`（memory），运行时使用对应算法的 override（memory 与显式 settings 合并，显式优先）。
- 新接口 `POST /context-engineering/api/algorithm-setting?kind=…&id=…&field=…&value=…`，按 summary schema 校验 number/boolean/string：值等于 default 即删除 override，`reset=true` 清空该算法 entry；非法 kind/id/field/range 走 400/404。
- 算法详情新增「这个算法的设置」：按 schema 生成 number / boolean / string 字段（中文字段映射），逐字段保存，底部「恢复此算法默认值」在无 override 时 disabled；保存消息与下方「相关配置（全局）」分区显示。全局配置与 Provider 详情 idleMs 保留。
- 验证：build/typecheck/115 tests 通过；plugin check 0 fail（2 既有 warn）；project check 11 pass；沙盒 CDP：GFC `maxQuoteChars` 200→180 保存回读、恢复 200 entry 清空；HR `evidenceWeight` .3→.35→.3；UCE per-alg 2 个字段；API save/reset 200、非法值/未知 field/kind 400；既有自动保存/失败回滚/Provider 多选/设置页/滚动/生命周期回归，`Runtime.exceptionThrown=[]`。

## 迁移 structured-handoff（2026-12-27）

- [0011](design/0011-structured-handoff.md)：从 forge 迁入 SHS 的 message-level 版本（`structured-handoff`，experimental）。无需 session state/bookmark restore，复用现有 `CompressionPorts.model`：确定性 goal / constraint / failure / decision / user 逐字锚点 + 可选模型 JSON 概括句（quote 必须为原消息子串才保留 true）；模型不可用/非 JSON/异常/modelItems=false 退回纯锚点；按 role rank + token 预算裁剪。
- 新 schema（5 项）自动进入 0010 详情表单；中文 UI 元数据补充。默认仍为 GFC/HR/UCE；压缩内置算法 8→9、总算法 18→19，实验组 2→3。
- 验证：build / typecheck / **118 tests** 通过；plugin/project checks 通过；沙盒 CDP：`cards=19`、实验组 3，SHS 卡/详情正常，per-alg 4 number + 1 boolean，`modelItems true→false` 保存回读 `algorithmSettingsById.structured-handoff.modelItems=false`，reset 回 true；既有 GFC/HR/UCE、自动保存、失败回滚、Provider 多选、设置页与滚轮回归，`Runtime.exceptionThrown=[]`。
- 仍未迁移：HS（session state 摘要树/重注入）、memory embedding/rerank/consolidate、Provider direct runtime/tools.deny、lighten 会话级工具管线等。

## 迁移 self-governing-context（2026-12-27）

- [0013](design/0013-self-governing-context.md)：从 forge 迁入 SGC 规则 planner 的 message-level 版本（`self-governing-context`，experimental，deterministic）。turn 由 user message 起始；tool 由 `isToolMessage` 识别；按最近窗口 fold / mask / prune，重复归一化工具文本剪掉旧对象；goal/constraint/failure/user/decision 锚点 + bookmarks；`keepSkillObjects` 保留 schema 兼容，但当前 message 契约没有 skill event。
- 新 schema 10 项（7 number + 3 boolean）自动进入详情；中文 UI 元数据补齐。默认仍 GFC/HR/UCE；压缩内置算法 10→11、总算法 20→21，实验组 4→5，tags 61→64。
- 验证：build / typecheck / **126 tests** 通过；plugin/project checks；compression 35 pass（SGC 默认动作/重复剪枝/bookmarks、三开关、SGC session + 共享 restore）；沙盒 CDP：21 卡、实验 5、21 select/detail zones，SGC 详情 7 number + 3 switch，`keepRecentTurns 2→1` 与 `foldOldTurns true→false` 保存回读、reset 恢复，`Runtime.exceptionThrown=[]`。
- 仍未迁移：HS（session state 摘要树/重注入）、memory embedding/rerank/consolidate、Provider direct runtime/tools.deny、lighten 会话级工具管线等。

## 迁移 recoverable-cascade + context_restore（2026-12-27）

- [0012](design/0012-recoverable-cascade.md)：从 forge 迁入 RC 的 message-level 版本（`recoverable-cascade`，experimental，deterministic）。旧工具 / 最近工具关键行 / 更早助手按 Stage 0/1/2 处理；goal/constraint/failure/user/decision 锚点 + `[bookmarks] p<seq>.<kind>=<seq>`；7 项 settings（含 `budgetTokens`），无模型调用。
- 新增 `FileCompressionBookmarkStore`（`<DSH_HOME>/context-engineering/compression/bookmarks.json`）与 service `restoreBookmark(sessionId, seq)`；仅在 surface 替换成功后持久化被 bookmark 的完整原文，失败 / 净节省不足不落盘；原文不进 digest。
- 新增 `context_restore` 工具（seq 或 bookmark id；只读/幂等），返回 `{ok,seq,role,bookmark,text}`；失败 envelope 含 missing-seq / invalid-seq / invalid-bookmark / bookmark-seq-mismatch / no-session / not-found。
- 验证：build / typecheck / **123 tests** 通过；plugin/project checks；沙盒 CDP：20 张算法卡（压缩 10 / 实验 4），RC 详情 7 个 number，`keepRecentToolEvents 2→1→reset 2` 保存回读；headless mock 真实触发 RC 自动压缩，模型调用 `context_restore {"seq":16}`，tool message 返回 2200 字符原文（200 次 `mock reply `），bookmark 文件已落盘；既有回归 `Runtime.exceptionThrown=[]`。
- 仍未迁移：HS（session state 摘要树/重注入）、memory embedding/rerank/consolidate、Provider direct runtime/tools.deny、lighten 会话级工具管线等。

## 迁移 self-governing-context-model（2026-12-27）

- [0014](design/0014-self-governing-context-model.md)：从 forge 迁入 SGCM 模型 planner（`self-governing-context-model`，experimental，usesModel=true）。复用 SGC 的对象快照/渲染/bookmark；先规则 planner 为 fallback，再把最近 `maxPlanObjects` 个 turn/tool 对象发给模型，接受合法的 keep/fold/mask/prune；最新 turn/tool 与各类至少一个 keep 受保护；无模型/异常/非 JSON/无有效动作回退规则版。
- 设置 = SGC 的 10 项 + `useModelPlanner`（bool, default true）+ `maxPlanObjects`（1–80, default 24）；UI 中文卡与两个标签补充，详情自动 8 number + 4 boolean。默认仍 GFC/HR/UCE；压缩算法 11→12、总算法 21→22、实验组 5→6、tags 64→67。
- 验证：build / typecheck / **128 tests** 通过；compression 37 pass（SGCM 接受合法动作/安全阀保护最新 tool、5 种回退路径）；沙盒 CDP：22 卡、实验 6、22 select/detail zones，SGCM 详情 8 number + 4 switch，`maxPlanObjects 24→12`、`useModelPlanner true→false` 保存回读、reset 恢复，`Runtime.exceptionThrown=[]`。
- 仍未迁移：HS（session state 摘要树/重注入）、memory embedding/rerank/consolidate、Provider direct runtime/tools.deny、lighten 会话级工具管线等。

## 迁移 hierarchical-summary（2026-12-27）

- [0015](design/0015-hierarchical-summary.md)：从 forge 迁入 HS 摘要树与重注入（`hierarchical-summary`，stable，usesModel=true）。digest 复用 SHS；每次压缩在 per-session state 追加 level1 节点；同层 3 个合并成 parent（模型合并，失败确定性截断拼接），最多 4 层；`meta.treeNodes/treeTopLevels` 可核对。
- 新增 SDK 可选 `CompressionStatePort`、`FileCompressionStateStore`（`<DSH_HOME>/context-engineering/compression/state.json`）与 service `stateStore` option；新增 `compression:hierarchy` phase（order 30）把 level≥2 的前 2 个节点经通用 injection 管线重注入；`hierarchyInjections` 仅在当前算法为 HS 时返回，否则空。
- SHS 生命周期改为 deprecated，`replacedBy:'hierarchical-summary'`；压缩 12→13、总算法 22→23、稳定 7→8、实验 6→5、弃用 6→7、tags 67→70。默认仍 GFC/HR/UCE。
- 验证：build / typecheck / **131 tests** 通过；compression 40 pass（FileState round-trip；HS 连续 4 次 tree 1→2→1→2 / parent covers 10-31；模型 merge；injection phase 与 runPhases、非 HS 为空）；沙盒 CDP：23 卡、23 badges/zones，HS 详情 5 number + 1 switch，`summaryChars 500→400→reset 500`，`Runtime.exceptionThrown=[]`。
- 仍未迁移：memory embedding/rerank/consolidate、Provider direct runtime/tools.deny、lighten 会话级工具管线等（forge 压缩算法全集已迁）。

## 迁移 hybrid-recall embedding / rerank 端口（2026-12-27）

- [0016](design/0016-hybrid-embedding-rerank.md)：为 memory SDK 增可选 `EmbeddingPort` / `RerankPort`；`hybrid-recall` v2 消费这两个端口：embedding cosine 加权 + `minEmbeddingSimilarity` 门槛、rerank 归一化 +0.5 重排；缺端口/非法形状/调用失败时确定性回退；`meta` 增 `embeddingUsed/embeddingScored/reranked`。
- 新设置 `embeddingWeight`（默认 1）、`minEmbeddingSimilarity`（默认 0.2）与中文标签；HR 详情 4→6 number、描述/tags 更新（总 tags 不变）。默认 host 尚未提供 embedding/rerank 适配器，`createMemoryService` 自定义 ports 可用。
- 验证：build / typecheck / **133 tests** 通过；memory 28 pass（embedding 权重/阈值/失败回退；rerank 重排/失败保留顺序）；沙盒 CDP：HR 6 number，evidenceWeight 0.3→0.35 保存回读、reset 回 0.3，23 卡与既有回归通过，`Runtime.exceptionThrown=[]`。
- 仍未迁移：Hybrid 链接传播 / importance、默认 host embedding/rerank 适配器、TVR 原文证据取回、reconcile/consolidate 写侧、Provider/lighten 管线等。

## 迁移 hybrid-recall importance / 链接传播（2026-12-27）

- [0017](design/0017-hybrid-importance-links.md)：`hybrid-recall` v2→v3；SDK Claim 增可选 `importance`、`links`、legacy `_store.{importance,links}`；HR 融合 `importanceWeight*importance`，并沿 links 做最多 `maxHops` 跳双向传播（每跳乘 `hopWeight`，传播进入额外加 `linkWeight`），之后仍可 rerank；meta 增 `importanceUsed/importanceScored/linksUsed/linkedCandidates`。
- 新设置 `importanceWeight`（.2）、`linkWeight`（.15）、`hopWeight`（.1）、`maxHops`（2, 0–3）与中文标签；HR 详情 6→10 number、tags 更新（仍 3 个，总 tags 不变）。importance/links 由 claim 数据提供，写侧 extractor/consolidate 尚未维护它们。
- 验证：build / typecheck / **135 tests** 通过；memory 30 pass（2 跳链接含 `_store.links`、maxHops0、importance 双字段排序）；沙盒 CDP：HR 10 number，importanceWeight .2→.3 保存回读、reset 回 .2，evidenceWeight 既有回归通过，`Runtime.exceptionThrown=[]`。
- 仍未迁移：默认 host embedding/rerank 适配器、memory 写侧 importance/links 维护、TVR 原文证据取回、reconcile/consolidate 写侧、Provider/lighten 管线等。

## 迁移 TVR 原文证据注入（2026-12-27）

- [0018](design/0018-tvr-evidence-injection.md)：memory `recallInjection` 增可选 `evidenceBySeq`；`memory:recall` phase 从当前 payload 的 `agent.session.snapshotEvents()` 经 `conversationMessagesFromEvents` 建 seq→原文 map；当选中 TVR 且 hit `verification.needsEscalation` 时按 cite 的 support seq 取原文，附 `原文证据 seq=…·episode=…` + verifyMaxChars 截断前缀；取不到则附「需要核对原文」，并记录 `message.source.evidenceSeqs`；verifyLimit 与预算生效。
- 无 UI/schema/默认改动（TVR 的 verifyEnabled/verifyLimit/verifyMaxChars 已存在）；本轮只改 service + tests + docs。
- 验证：build / typecheck / **137 tests** 通过；memory 32 pass（直接 recallInjection 找到原文、空 map 缺失标记；`core.applyPreStep` 真实 phase 从 fake snapshotEvents 取原文并附 evidenceSeqs）。
- 边界：只读当前 live session snapshotEvents；已压缩/驱逐的原文不在 snapshot 时只能标「需要核对原文」。仍未迁移：默认 host embedding/rerank 适配器、写侧 importance/links 与 reconcile/consolidate、Provider/lighten 管线。

## 迁移 memory 写侧对账 reconcile（2026-12-27）

- [0019](design/0019-claim-reconcile.md)：新增 `reconcile.ts` 的 `textSimilarity` + `reconcileClaims`；exact NOOP 合并 support 保留 recordedBy；同 scope/kind 相似≥0.6 UPDATE 使旧 claim invalidated/supersededBy/validTo 并给新 claim 合并 support + supersedes link；相似低于阈值 ADD 写 related links；支持纯函数显式 op/targetClaimId；SDK Claim 增 validTo、links 元数据、_store.reconcile/validToAuto。
- `MemoryService.ingest` 与 `ingestUnique` 共用 writeExtractedClaims：分配 id → reconcileClaims → store.put(toWrite)；IngestOutcome 增 operations/summary；ingestUnique 删除旧的仅 text 精确去重。写侧 now 产生 related/supersedes links，HR v3 可消费。
- 验证：build / typecheck / **141 tests** 通过；memory 36 pass（4 个新测试：exact NOOP/support 合并、相似 UPDATE、related ADD、service 三轮 ingestUnique exact→update）；无 UI 改动，上一轮 CDP 保持有效。
- 仍未迁移：默认 host embedding/rerank 适配器、写侧 importance 生产、reconcile 阈值设置 UI（可选）、Provider direct runtime/tools.deny、lighten 会话级工具管线等。

## 迁移 Provider direct runtime 核心（2026-12-27）

- [0020](design/0020-provider-direct-runtime.md)：SDK 增 ProviderDirectSpec/Override、tools.deny、upstreamVersion；新增 direct.ts（validate/normalize/read override、node entry 全局/npm cache 解析、python -I -c launch、probeDirectRuntime）；driver 增 directOf，在 host.validate 前用 buildDirectLaunch 的 command/args 覆盖 manifest mcp；service 读取 config.direct，index 接线 directOf；内置 codegraph/context-mode/serena/sidegraph 填入 direct 描述与 upstreamVersion，context-mode 声明 tools.deny。
- 验证：build / typecheck / **142 tests** 通过；provider 13 pass（新增 fake node package validate/resolve/probe 与真实 driver mount override）；无 UI/HTTP 控件变更，上一轮 CDP 保持有效。
- 仍未迁移：direct runtime 的 Settings/HTTP 保存与 probe 流程、tools.deny 执行/会话级隔离、provider bootstrap、lighten session/project 策略与 Context Mode 工具管线/hook、默认 host embedding/rerank 适配器与写侧 importance。

## 迁移 Provider tools.deny 执行（2026-12-27）

- [0021](design/0021-provider-tools-deny.md)：Provider service 增 `tools?: {restrict}` option；整合 ready providers 的 `manifest.tools.deny` → `mcp__<id>__<tool>` 去重排序合并，应用单条 `tools.restrict({deny})` 并保存 disposer；start/stop/stopAll/idleSweep/unregister 后 refresh；key 不变不重复；restrict 缺失/失败不影响 provider。plugin index 从 host `getService('tools')` 注入；context-mode 的 ctx_upgrade/ctx_doctor 现在会被隐藏。
- 验证：build / typecheck / **143 tests** 通过；provider 14 pass（新增 ready 合并 deny、stop 释放/缩窄断言）；无 UI 改动，上一轮 CDP 保持有效。
- 仍未迁移：tools.deny 的 per-session/project 隔离、direct runtime Settings/HTTP 与 probe 保存、provider bootstrap、lighten session/project 策略与 Context Mode 工具管线/hook、默认 host embedding/rerank 适配器与写侧 importance。

## 迁移 Context Mode pre-execute read deny（2026-12-27）

- [0022](design/0022-context-mode-read-deny.md)：tool-output 增 `createReadDenyHook` 并注册 `tools/pre-execute`；对 `read` 无 offset/limit 的整文件大读取（默认 16 KiB）返回 deny，附 ranged/ctx_execute 示例；支持对象或 JSON 字符串 arguments、cwd 回退链、仅 agent 调用、下游非 allow 原样返回；stat 失败/小文件放行。
- contextMode.readDenyBytes 配置（1024–1,048,576）+ bundle CONFIG_PATCHES `toolOutput.contextReadDenyBytes` + 中英 NumberSetting 标签；contextMode.enabled 时注册 pre-execute listener。
- 验证：build / typecheck / **144 tests** 通过；tool-output 12 pass（新增 read deny 边界单测 + 插件 listener 断言）；沙盒 CDP：readDenyBytes 默认 16384，16384→32768 保存回读、恢复 16384，`Runtime.exceptionThrown=[]`，既有 cdp-verify 全链路通过。
- 仍未迁移：prompt journal / SessionStart notice / compaction 后 ctx_resume 重注入 / tools/result observer；Provider per-session 工具隔离、direct runtime 设置控件、bootstrap、默认 host embedding/rerank 与写侧 importance。

## 迁移 memory 写侧 importance 生产（2026-12-27）

- [0023](design/0023-write-side-importance.md)：ExtractedClaimDraft/RememberInput 增 importance；service remember/writeExtractedClaims 写入；MEE prompt 增可选 importance 并 parse/clamp 0..1；reconcile UPDATE 在新候选未给 importance 时继承旧值。
- 验证：build / typecheck / **145 tests** 通过；memory 37 pass（MEE .8、remember .75 进 HR signals、custom extractor .6、reconcile 更新继承 .8）；无 UI 变更，上一轮 CDP 保持有效。
- 仍未迁移：默认 host embedding/rerank 适配器、reconcile 阈值设置 UI（可选）、Context Mode prompt journal / SessionStart / compaction resume / tools/result、Provider per-session 隔离、direct runtime 设置控件、bootstrap 等。

## 迁移 Context Mode 会话 hooks（2026-12-27）

- [0024](design/0024-context-mode-session-hooks.md)：新增 context-mode-hooks.ts（npx context-mode hook runner、additionalContext 解析、tool prefix rewrite）；session-hooks.ts（per-session prompts/compactions/resumed 状态，UserPromptSubmit fire-and-forget，SessionStart startup 一次，compaction/end 后 SessionStart compact → ctx_resume fallback）；tool-output index 注册 agent/inbox/claimed、session/event listeners 与 core phase `context-tool-output:context-mode-session`（order 40，slot context-mode:session，priority 15），callTool 经 tools.execute 调 mcp__server__ctx_resume。
- 验证：build / typecheck / **148 tests** 通过；tool-output 15 pass（新增 runner parse/rewrite、session manager journal/startup/compaction fallback、plugin listener/phase 注册）；无 UI 变更，上一轮 CDP 保持有效。
- 仍未迁移：tools/result observer；Provider per-session 工具隔离/生命周期、direct runtime 设置控件、bootstrap、默认 host embedding/rerank 适配器等。

## 迁移 Provider direct runtime 设置 UI/API（2026-12-27）

- [0025](design/0025-provider-direct-settings.md)：provider summary/status 暴露 direct spec/config.direct；bundle catalog 增 direct/directOverride；新增 POST `/context-engineering/api/providers/direct`（providerId/runtime/executable/entry）：normalize → 非 auto 时 probeDirectRuntime → configEditor 写 provider row config.direct（auto 删除）；未启用 builtin 可回退 BUILTIN_PROVIDER_PACKS。Provider 详情页新增直连运行时区块（runtime select、解释器、Node 入口、保存按钮、中英标签），保存前 probe 失败显示错误且不写 config。
- 验证：build / typecheck / **148 tests** 通过（无新增单测）；沙盒 CDP：codegraph 详情 direct 区块存在、初始 auto、options auto/node；不存在的解释器保存报「找不到解释器：…」且 direct=null；auto 保存后 notice 已保存、direct=null；既有 cdp-verify（23 卡/设置/Provider idle）通过，`Runtime.exceptionThrown=[]`。valid direct 保存的 CDP 脚本因页面 eval 组合语法错误未跑成（valid probe 由 provider 单测覆盖）。
- 仍未迁移：per-session/project Provider 隔离与生命周期、bootstrap、tools.deny per-session、tools/result observer、默认 host embedding/rerank 适配器、reconcile 阈值 UI（可选）。

## 迁移 Context Mode tools/result observer（2026-12-27）

- [0026](design/0026-context-mode-result-observer.md)：ToolOutputStats 增 results/errorResults；service.observeResult({isError,meta}) 更新全局与 per-session 计数；tool-output index 在 contextMode.enabled 时注册 tools/result listener（只观察，不改结果、不拦截）。
- 验证：build / typecheck / **148 tests** 通过（无新增 test 数量，新增断言）；tool-output 15 pass；plugin 测试断言 tools/result listener 存在并计数，服务测试断言 sessionStats results/errorResults；无 UI 变更，上一轮 CDP 保持有效。
- 仍未迁移：Provider per-session/project 多实例生命周期与工具可见性隔离、tools.deny per-session、bootstrap、默认 host embedding/rerank 适配器、reconcile 阈值 UI（可选）。

## 迁移默认 host HTTP embedding / rerank 适配器（2026-12-27）

- [0027](design/0027-host-http-embedding-rerank.md)：DSH 原生 llm 无 embedding/rerank API；新增 `createMemoryHttpPorts`（config.embedding/rerank 或 DSH_CONTEXT_* env）：HTTP POST embeddings（OpenAI-style data[].embedding / vectors / embeddings）、rerank（results relevance_score/score 归一化）、Authorization Bearer、自定义 headers、timeout、HTTP 错误 reject；memory plugin apply 自动注入 HR v3 ports，无 url 时不创建。
- 验证：build / typecheck / **150 tests** 通过；memory 39 pass（2 个新测试：payload/headers/auth/env fallback、503 reject）；无 UI 变更，上一轮 CDP 保持有效。
- 仍未迁移：Provider per-session/project 多实例生命周期与工具可见性隔离、tools.deny per-session、bootstrap、reconcile 阈值 UI（可选）。

## 迁移 reconcile 阈值设置（2026-12-27）

- [0028](design/0028-reconcile-settings.md)：MemoryServiceConfig 增 reconcile（updateSimilarity .6 / relatedSimilarity .25 / maxRelated 3），read config 校验；writeExtractedClaims 传 settings；bundle 新增 3 个 CONFIG_PATCHES（memory.reconcileUpdateSimilarity / RelatedSimilarity / MaxRelated）与设置页 NumberSetting + 中英标签；默认/范围与 [0019](design/0019-claim-reconcile.md) 一致。
- 验证：build / typecheck / **151 tests** 通过；memory 40 pass（配置阈值 .2 触发 alpha beta/alpha gamma update）；沙盒 CDP：3 项设置可见并默认 .6/.25/3，updateSimilarity .6→.55 保存回读、恢复 .6，notice 已保存，`Runtime.exceptionThrown=[]`，既有 cdp-verify 通过。
- 仍未迁移：Provider per-session/project 多实例生命周期与工具可见性隔离、tools.deny per-session、bootstrap；HTTP adapter 的 Web UI 配置未做。

## 迁移 Provider session-scoped 实例（2026-12-27）

- [0029](design/0029-session-provider-instances.md)：lifecycle 对 scope=session 且 sessionId 非空按 `<id>\0session:<sid>` 建独立实例，生成唯一 `<id>-<12hex>` serverName（总长≤32）；非 session 仍按 id 单实例；新增 instancesSnapshot、stopSession；stop/stopAll/idleSweep 遍历所有实例；driver mcpInputOf 可传 context.serverName；service tools.deny 用每个 ready 实例的 serverName 前缀；provider index pre-step 传 projectRoot，并监听 agent/disposed 调 stopSession。
- 验证：build / typecheck / **152 tests** 通过；provider 15 pass（新增两 session 独立 serverName/同 session 复用/stopSession s1 只停 s1/tools.deny unique prefix 断言）；无 UI 变更，上一轮 CDP 保持有效。
- 仍未迁移：per-agent 工具可见性隔离/allow-list、project scope 按 projectRoot 多实例、session skills/cwd 重建、bootstrap、HTTP adapter Web UI。

## 迁移 Provider per-agent 工具可见性（2026-12-27）

- [0030](design/0030-provider-agent-tool-visibility.md)：新增 computeAgentToolDeny 纯函数（own/non-own session 实例前缀、own tools.deny）；provider index 动态 import @deepseek-ai/dsh-scope createScope(ctx, agent) 建 agent binding，agent/created、pre-step、agent/disposed、idleSweep 时 refresh agent-scope tools.restrict；scope 失败 fail-open；package peer 增 dsh-scope + d.ts 类型声明；ProviderInstance 暴露 sessionId。
- 验证：build / typecheck / **153 tests** 通过；provider 16 pass（computeAgentToolDeny own/other/starting/non-MCP 测试）；沙盒重启 + cdp-verify 全链路通过，`Runtime.exceptionThrown=[]`；未用真实 Agent 单测 createScope/restrict E2E。
- 仍未迁移：真实 Agent E2E 验证、project scope 按 projectRoot 多实例、session skills/cwd 重建、bootstrap、HTTP adapter Web UI、direct valid 保存在线重启编排。

## 迁移 Provider project-scoped 实例（2026-12-27）

- [0031](design/0031-project-provider-instances.md)：lifecycle 对 scope=project 且 projectRoot 非空按 `<id>\0project:<root>` 独立实例与唯一 `<id>-<12hex>` serverName；同 root 复用，global/skills/无 projectRoot 保持 id 单实例；已有 stop/stopAll/idleSweep 自动覆盖多实例；无 stopProject 引用计数，agent disposed 只停 session。
- 验证：build / typecheck / **154 tests** 通过；provider 17 pass（project p1/p2 独立 serverName、同 root 复用、stopProvider 停两个）；无 UI 变更，上一轮 CDP 保持有效。
- 仍未迁移：project 实例间工具可见性隔离、真实 Agent scope restrict E2E、session skills/cwd 重建、bootstrap、HTTP adapter Web UI、direct valid 保存在线重启编排。

## 迁移 project 实例 per-agent 工具可见性（2026-12-27）

- [0032](design/0032-project-agent-tool-visibility.md)：ProviderInstance 暴露 projectRoot；computeAgentToolDeny 增 agentProjectRoot（按 cwd）：其他 project 实例 MCP 前缀 deny，own project 应用 tools.deny；refreshAgentBinding 传 cwdOfAgent(agent)。无 UI 变更。
- 验证：build / typecheck / **155 tests** 通过；provider 18 pass（project p1/p2 工具 deny/own retain/不传 root 不限制）；既有 session/global/direct 保持通过。
- 仍未迁移：真实 Agent scope restrict E2E、session skills/cwd 重建、bootstrap、HTTP adapter Web UI、direct valid 保存在线重启；project 路径未规范化。

## 迁移 HTTP embedding/rerank adapter 设置 UI（2026-12-27）

- [0033](design/0033-http-adapter-settings.md)：MemoryServiceConfig 暴露 sanitized embedding/rerank（url/model/apiKeyEnv/timeoutMs，不含 apiKey）；bundle STRING_PATCHES 增 memory.embeddingUrl/Model/ApiKeyEnv 与 memory.rerankUrl/Model/ApiKeyEnv + URL/model/env name 校验；设置页 memory 区新增 6 个 TextSetting + 标题/hint，TextSetting 支持 allowEmpty 以清空回退 env；中英 labels。
- 验证：build / typecheck / **155 tests** 通过（无新增单测）；沙盒 CDP：6 个文本字段出现，填 embedding URL 保存回显 + config 显示 sanitized embedding；清空后 url='' 回退 env/禁用；notice 已保存；`Runtime.exceptionThrown=[]`；既有 cdp-verify 通过。
- 仍未迁移：真实 Agent scope restrict E2E、session skills/cwd 重建、bootstrap、direct valid 保存在线重启；project 路径未规范化；HTTP adapter 无 Test connection/timeout UI。

## 迁移 project root 路径归一化（2026-12-27）

- [0034](design/0034-project-root-normalization.md)：normalizeProjectRoot（trim、反斜杠→斜杠、去尾斜杠、Windows 小写）；ensureStarted 的 project key/serverName/effectiveContext.projectRoot 使用归一化；computeAgentToolDeny 对 instance.projectRoot 与 agentProjectRoot 归一化比较。
- 验证：build / typecheck / **155 tests** 通过（无新增 test 数量，新增断言）；provider 18 pass；`C:/p1` 与 `c:\p1\` 复用同 project 实例，agent cwd 变体仍正确匹配 own project；无 UI 变更，上一轮 CDP 保持有效。
- 仍未迁移：真实 Agent scope restrict E2E、session skills/cwd 重建、bootstrap、direct 在线重启、HTTP adapter Test connection/timeout UI。

## 迁移 HTTP adapter timeout UI（2026-12-27）

- [0035](design/0035-http-adapter-timeouts.md)：bundle CONFIG_PATCHES 增 memory.embeddingTimeoutMs / memory.rerankTimeoutMs（1000–600000 integer）；设置页 HTTP adapter 分组新增两个超时 NumberSetting 及中英 labels，默认 20000 ms，保存重载后 createMemoryHttpPorts 使用新值。
- 验证：build / typecheck / **155 tests** 通过（无新增单测）；沙盒 CDP：timeout labels 出现，默认 20000；30000 保存回读 config.embedding.timeoutMs=30000，恢复 20000；`Runtime.exceptionThrown=[]`；既有 cdp-verify 通过。
- 仍未迁移：HTTP Test connection、真实 Agent scope restrict E2E、session skills/cwd 重建、bootstrap、direct 在线重启。

## 迁移 HTTP adapter Test connection（2026-12-27）

- [0036](design/0036-http-adapter-test-connection.md)：新增 POST `/context-engineering/api/memory-adapters/test?kind=embedding|rerank`，读取 memory row 原始 config → createMemoryHttpPorts → 真实最小请求；成功返回 Embedding/N dims 或 Rerank/N results，未配置 400、失败 502；设置页 HTTP adapter 分组新增两个测试按钮与 role=status 结果行（中英 labels/testing 状态）。
- 验证：build / typecheck / **155 tests** 通过（无新增单测）；沙盒 CDP + 本地 3199 test server：Embedding OK (1 vector, 2 dims)、Rerank OK (2 results)，清空 URL 成功，`Runtime.exceptionThrown=[]`，既有 cdp-verify 通过；临时 server 测试后停止。
- 仍未迁移：真实 Agent scope restrict E2E、session skills/cwd 重建、bootstrap、direct 在线重启。

## 迁移 Provider bootstrap 核心（2026-12-27）

- [0037](design/0037-provider-bootstrap-core.md)：新增 bootstrap.ts（固定 argv exec/which、CodeGraph init / Serena project index definitions、needs-install、单飞 pending 按 provider+归一化 root、status）；SDK manifest 增 bootstrap?，builtins codegraph/serena 标记；provider apply 创建 bootstrap，pre-step 对非 ready 触发 ensure，CodeGraph gated 等 ready 才 start，Serena 立即 start 后台索引。
- 验证：build / typecheck / **156 tests** 通过；provider 19 pass（CodeGraph 并发 ensure 只执行一次、归一化不同路径共用；缺 CLI needs-install；Serena 超时但 marker ready + warning）。
- 仍未迁移：bootstrap 状态 UI/重试/取消、安装授权问答、CocoIndex/Sidegraph definitions、refresh/TTL、CodeGraph git root；真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启。

## 补齐 CocoIndex Code / Sidegraph bootstrap（2026-12-27）

- [0038](design/0038-bootstrap-cocoindex-sidegraph.md)：新增 cocoindex-code（ccc init/index + settings/target markers + .gitignore、COCOINDEX_DISABLE_USAGE_TRACKING=1、gated）与 sidegraph（graphify update + gitignore + sidegraph-init --no-hooks --no-settings + markers、gated）definitions；ensureGitignoreEntry helper；builtins 加 bootstrap 字段。
- 验证：build / typecheck / **157 tests** 通过；provider 20 pass（CocoIndex fake exec init/index、env、markers、gitignore；Sidegraph graphify→uvx 顺序、markers、gitignore）。
- 仍未迁移：bootstrap 状态 UI/重试/取消、安装授权问答、refresh/TTL、git root/仓库检查；真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启。

## 迁移 bootstrap 状态 UI 与重试（2026-12-27）

- [0039](design/0039-bootstrap-status-retry.md)：ProviderBootstrap.retry（删 record 后 ensure，pending 复用）；ProviderService.retryBootstrap + options.bootstrap + status.bootstrap；POST /api/providers/bootstrap/retry?providerId&root；Provider 详情新增 bootstrap section（state/step/root/message/command/log，failed/needs-install/skipped 显示重试按钮，中英 labels）。
- 验证：build / typecheck / **157 tests** 通过（无新增单测）；沙盒 CDP：POST retry codegraph 空 temp root → 200 ready；详情 bootstrap section row ready、日志、无 retry 按钮；既有 cdp-verify 通过，`Runtime.exceptionThrown=[]`；temp root 清理。
- 仍未迁移：bootstrap cancel、安装授权问答、refresh/TTL、git root/仓库检查；真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启。

## 迁移 bootstrap cancel（2026-12-27）

- [0040](design/0040-bootstrap-cancel.md)：BootstrapExecSpec signal/aborted（createBootstrapExec abort 时 child.kill/cleanup）；definitions 传 signal；createProviderBootstrap controllers/cancel，aborted → skipped；ProviderService.cancelBootstrap；POST /api/providers/bootstrap/cancel；Provider 详情 running 行新增取消按钮/中英 label。
- 验证：build / typecheck / **158 tests** 通过（157 + 1）；provider 21 pass（fake exec 无限等待，cancel 后 skipped/初始化已取消，二次 cancel false）；沙盒重启 + cdp-verify 通过，`Runtime.exceptionThrown=[]`；running/cancel UI 未在 sandbox 实际触发（真实 codegraph 太快/耗时大），由单测/API 覆盖。
- 仍未迁移：bootstrap 安装授权问答、refresh/TTL、git root/仓库检查；真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启。

## 迁移 bootstrap refresh/TTL（2026-12-27）

- [0041](design/0041-bootstrap-refresh.md)：ProviderBootstrapOptions.readyTtlMs（默认 10m）；ensure 对 fresh ready 直接复用，TTL 过期后 probe 并重跑 setup（refresh）；CodeGraph setup 在 marker 存在时走 codegraph sync（3m）而非 init，sync 失败但 marker 存在 → ready + warning。
- 验证：build / typecheck / **159 tests** 通过；provider 22 pass（now=1000/ttl=1000，TTL 内不重跑，now=2500 后 sync 调用，失败仍 ready + message）。
- 仍未迁移：bootstrap 安装授权问答、Serena/CocoIndex/Sidegraph 专门 refresh/降级、git root/仓库检查；真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启。

## 迁移 bootstrap 项目根解析（2026-12-27）

- [0042](design/0042-bootstrap-project-roots.md)：新增 roots.ts（findGitRoot/findSerenaRoot/resolveBootstrapRoot）；pre-step 对 CodeGraph/Sidegraph/CocoIndex 解析最近 .git 根、Serena 解析 .serena/project.yml 或 .git 根，并把 providerRoot 同时传给 bootstrap ensure 和 startProvider context.projectRoot。
- 验证：build / typecheck / **160 tests** 通过；provider 23 pass（repos/nested + .git 四 provider 解析同 repo；plain/child + plain/.serena/project.yml serena 回退 plain；codegraph 无 git 回退 cwd）。
- 仍未迁移：bootstrap 安装授权问答、非 CodeGraph refresh/降级；真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启。

## 迁移 session provider cwd 变化重建（2026-12-27）

- [0043](design/0043-session-provider-cwd-rebuild.md)：session effectiveContext.projectRoot 归一化；ensureStarted 发现 ready session record 的 projectRoot 与新 context root 不同则先 stopRecord 旧实例再 start 新实例；无新 root 时复用旧实例；pending 任务不抢占。
- 验证：build / typecheck / **160 tests** 通过（无新增 test 数量，新增断言）；provider 23 pass（s1 C:/p1 → C:/p1-moved 时旧实例 stop 1 次、新 start 用 moved root，后续 stopSession s2 计数正确）。
- 仍未迁移：session skills 重建（cwd MCP 重建已做）；bootstrap 安装授权问答、非 CodeGraph refresh/降级；真实 Agent scope restrict E2E、direct 在线重启。

## Direct runtime valid 保存路径验证（2026-12-27）

- [0044](design/0044-direct-valid-save-verification.md)：无代码变更；修正 CDP 测试脚本 Windows 路径转义（正斜杠）后跑通 codegraph direct valid 保存：fake package + 真实 node probe 成功，notice 已保存、overview direct.codegraph 写入 runtime node/exe/entry；切 auto 保存后 direct null。`Runtime.exceptionThrown=[]`。
- 说明：该沙盒配置中 codegraph 未 enabled，只验证持久化/probe，未验证在线运行实例自动重启/重挂载 E2E。
- 仍未迁移：会话 Provider skills 重建、bootstrap 安装授权问答/非 CodeGraph refresh、真实 Agent scope restrict E2E、direct 在线重启。

## 迁移 bootstrap needs-install 一键安装（2026-12-27）

- [0045](design/0045-bootstrap-install.md)：SetupResult/BootstrapProgress 增 install {command,args}；codegraph 缺 CLI 提供 npm install -g @colbymchenry/codegraph@1.6.7，sidegraph 缺 graphify 提供 uv tool install graphifyy==0.9.90；ProviderBootstrap.install 用固定 argv 执行后 ensure；ProviderService.installBootstrap；POST /api/providers/bootstrap/install；Provider 详情 needs-install 行显示「安装依赖后重试」按钮（中英）。
- 验证：build / typecheck / **161 tests** 通过；provider 24 pass（codegraph needs-install 含 install，install() npm→codegraph init→ready）；沙盒重启 + cdp-verify 通过，`Runtime.exceptionThrown=[]`；UI install 按钮分支未在 sandbox 触发（本机 codegraph 已安装），由单测/API 覆盖。
- 仍未迁移：bootstrap userQuestions 多选项/总是允许持久化/uv 安装授权、非 CodeGraph refresh；session Provider skills 重建、真实 Agent scope restrict E2E、direct 在线重启。

## 迁移 session provider agent-scoped skills（2026-12-27）

- [0046](design/0046-session-provider-skills.md)：ProviderRuntimeContext.skills?；driver hasSkills 时 context.skills 优先于 root skills service；provider index pre-step 提前 ensureAgentBinding，对 session-scope pack 把 agentBinding.scope.ctx.skills 传入 startProvider；scope.ctx 类型/d.ts 增 skills。
- 验证：build / typecheck / **162 tests** 通过；provider 25 pass（temp skill，context.skills 注册 scoped-skill、root skills 未访问、stop dispose unregistered）；无 UI 变更，上一轮 CDP 保持有效。
- 仍未迁移：project/global skills 隔离、真实 Agent scope restrict E2E；bootstrap userQuestions 多选项/非-CodeGraph refresh；direct 在线重启。

## 迁移 bootstrap uv 缺失安装命令（2026-12-27）

- [0047](design/0047-bootstrap-uv-install.md)：uvInstallCommand（Windows powershell 官方 install.ps1 / 其他 sh install.sh）；Serena/CocoIndex/Sidegraph uvx 缺失 needs-install 返回 structured install；复用 0045 按钮/install() 执行。
- 验证：build / typecheck / **163 tests** 通过；provider 26 pass（uvx 缺失 serena ensure → needs-install，install 按平台 powershell/sh，command 含 astral.sh）。
- 仍未迁移：安装器后 PATH 刷新、userQuestions 多选项/总是允许、非-CodeGraph 专门 refresh、真实 Agent scope restrict E2E、direct 在线重启；project/global skills 隔离未做。

## 迁移 bootstrap 安装后 PATH 刷新（2026-12-27）

- [0048](design/0048-bootstrap-path-refresh.md)：prependPathDirs（平台分隔符、Windows 大小写去重、exists 过滤、保持顺序/幂等）；refreshInstallPath 在 install 成功后把存在的 ~/.local/bin、~/.cargo/bin 前插当前 process.env.PATH（Windows 同步 Path）；随后 ensure 可找到新装 uvx/graphify。
- 验证：build / typecheck / **164 tests** 通过；provider 27 pass（temp dirs 去重/不存在过滤/顺序/幂等）。无 UI 变更，未重启沙盒。
- 仍未迁移：userQuestions 多选项/总是允许、非-CodeGraph 专门 refresh、project/global skills 隔离、真实 Agent scope restrict E2E、direct 在线重启。

## 迁移 bootstrap installConsent「总是自动安装」（2026-12-27）

- [0049](design/0049-bootstrap-install-consent.md)：provider row config.installConsent；pre-step ensure needs-install 且 consent=true 自动 bootstrap.install；POST /api/providers/bootstrap/consent?providerId&value；Provider 详情 needs-install 行新增「总是自动安装」按钮：写 consent→立即 install→load；中英 label。
- 验证：build / typecheck / **164 tests** 通过（无新增单测）；provider 27 pass；沙盒重启 + cdp-verify 通过，`Runtime.exceptionThrown=[]`；consent 按钮/API 与 pre-step 自动安装分支未在 sandbox 实际触发（本机工具均已安装，难制造 needs-install），仅构建/类型验证。
- 仍未迁移：userQuestions 多选项交互、非-CodeGraph 专门 refresh、project/global skills 隔离、真实 Agent scope restrict E2E、direct 在线重启。

## 迁移 bootstrap install 阶段取消（2026-12-27）

- [0050](design/0050-bootstrap-install-cancel.md)：install() 创建 AbortController 并把 signal 传给固定安装 exec；abort 后记录 skipped/依赖安装已取消，不继续 ensure；cancel() 现覆盖 install 阶段（UI running 行 cancel 按钮直接复用）。
- 验证：build / typecheck / **165 tests** 通过；provider 28 pass（needs-install→install fake 等待 abort→cancel→skipped/依赖安装已取消）。
- 仍未迁移：进程树 kill、userQuestions 多选项、非-CodeGraph refresh、project/global skills 隔离、真实 Agent scope restrict E2E、direct 在线重启。

## 迁移 bootstrap timeout/cancel 杀进程树（2026-12-27）

- [0051](design/0051-bootstrap-process-tree-kill.md)：killBootstrapTree；Windows taskkill /pid /t /f，非 Windows SIGKILL；exec abort/timeout 三处 child.kill 替换。
- 验证：build / typecheck / **165 tests** 通过（无新增 test 数量）；provider 28 pass；无真实 grandchild 退出 E2E；无 UI 变更。
- 仍未迁移：userQuestions 多选项、非-CodeGraph refresh、project/global skills 隔离、真实 Agent scope restrict E2E、direct 在线重启。

## 迁移 direct runtime 保存时停止活动 provider（2026-12-27）

- [0052](design/0052-direct-runtime-restart.md)：handleProviderDirectRequest 在 editRow 前后调用 stopActiveProvider（contextProvider.stopProvider，best-effort），保存后活动实例停止，下一个 pre-step 按新 config 重启；无 UI 变更。
- 验证：build / typecheck / **165 tests** 通过（无新增单测）；provider 28 pass；无 UI 变更，未重启沙盒；在线实例 stop→下次 pre-step restart 的 E2E 仍未做（需启用 provider + 真实 agent）。
- 仍未迁移：userQuestions 多选项、非-CodeGraph refresh、project/global skills 隔离、真实 Agent scope restrict E2E、direct 在线重启 E2E。

## 迁移 project/global shared provider scoped skills（2026-12-27）

- [0053](design/0053-shared-provider-scoped-skills.md)：ProviderRuntimeContext.skipSkills；export registerDeclaredSkills；AgentBinding.scopedSkills map；pre-step 对 project/global 有 skills 的 pack 传 skipSkills，tasks 后按 ready 实例/root 在 agent scope.ctx.skills 注册，root 变化先 dispose 旧；releaseAgentBinding dispose scopedSkills。
- 验证：build / typecheck / **165 tests** 通过（无新增 test 数量，新增断言）；provider 28 pass（driver skipSkills 不注册、直接 registerDeclaredSkills 注册+dispose、root skills 未访问）；无 UI 变更，未重启沙盒。
- 仍未迁移：真实 Agent scope restrict/scoped skills E2E、bootstrap userQuestions 多选项/非-CodeGraph refresh、direct 在线重启 E2E。

## 迁移 context-mode Provider 到 context-moon（Windows x64，2026-12-27）

- [0054](design/0054-context-moon-provider.md)：context-core 新增 `contextModeDistribution(platform, arch)` 单一分发选择；Windows x64 使用 `context-moon@0.1.0`（入口 `bin/context-mode.js`，Node ≥18），其他平台保留上游 `context-mode@2.2.24`（入口 `cli.mjs`，Node ≥24.15）；context-mode provider 的 title/version/direct/MCP npx spec 与 context-tool-output 的 hook runner 共用该选择；provider id、serverName、工具前缀和 tools.deny 不变。
- 兼容性实测：直接运行 npm `context-moon@0.1.0` 的 CLI，`--version` 返回 `context-moon 0.1.0`；MCP `initialize` 的 `serverInfo.name=context-mode`、`version=0.1.0`，`tools/list` 含 9 个 `ctx_*` 工具，`ctx_index`→`ctx_search` 可检索；`hook --agent claude-code` 的 `SessionStart` 输出 `hookSpecificOutput.additionalContext`，`UserPromptSubmit` 退出 0。
- 验证：build / typecheck / **166 tests** 通过；core 13 pass（分发选择）、provider 28 pass（内置 context-mode manifest 与当前平台分发一致）、tool-output 15 pass（hook args 与分发一致）。
- 边界：context-moon 0.1.0 只发布 win32/x64；尚未改成其共享 daemon RPC provider，仍走每会话 stdio MCP 薄桥与 npx wrapper；未安装其 `hosts/dsh` 伴生插件（会与 provider 工具重复）；未做真实 DSH Agent 完整回合 E2E。

## Provider 直接工具与 context-mode 实现选择（2026-12-28）

- [0055](design/0055-direct-tool-provider.md)：Provider SDK 增加 `directTools`（global-only，数组或工厂）；driver 通过宿主 `tools.register()` 直接注册/注销，并与 skills/MCP 共用失败回滚。`context-mode` Provider 增加 `contextModeImplementation` 配置，**默认 `context-mode`（上游 MCP）**；Windows x64 / Linux x64 可切换 `context-moon`（`scope: "global"`，原生二进制，直接注册 9 个 `mcp__context-mode__ctx_*` 工具）。Provider 详情页提供实现方式选择，catalog 暴露当前实现与可选实现；`context-tool-output` hook runner 每次读取 Provider 当前选择。
- 核对 lighten：`dsh-context-lighten` 没有 direct model-tool provider；其 `providers` 只注册 MCP + skills，`toolPipeline` 是 pre/post/session 适配，`defineHostTool` 是机器依赖安装检查。直接注册 `ctx_*` 的现成实现是 context-moon 的 `hosts/dsh` 伴生插件。
- 验证：build / typecheck / **170 tests** 通过；provider 30 pass（direct tools 注册/注销、deny、实现选择配置）、bundle 11 pass（实现保存接口）、core 13 pass（默认上游/可选 moon 分发）、provider-sdk 5 pass（directTools 校验）。
- 边界：尚未做真实 DSH Agent 回合 E2E（Provider 注册后由模型调用）；macOS/arm64 不支持 context-moon 原生包；当前仍是 CLI 桥而非 daemon RPC。

## context-moon 成为可用平台默认实现（2026-12-29）

- [0090](design/0090-context-moon-default.md)：新增核心纯函数 `selectContextModeImplementation` 与适配层 `context-mode-native.ts`；Windows x64 / Linux x64 检测到 `CONTEXT_MOON_BIN` 或 PATH 中的 context-moon 二进制时默认使用 moon 的 global direct tools，否则回退上游 MCP；显式 `contextModeImplementation` 仍优先。Provider pack、hook runner 与 bundle catalog 共用该解析；实现保存接口改为写入显式值。
- 验证：build / typecheck 通过；旧分支当轮 **251 pass / 0 fail**；用隔离的 `context-moon.exe 0.1.0` 实测默认解析为 moon，`ctx_index` → `ctx_search` → `ctx_stats` 成功。
- 2026-12-30 移植合并：按当前 master（含 0082–0089）重新落地，文档改编号 0090；全量 **315 pass / 0 fail**，隔离宿主复核了「无二进制→上游 / 显式 moon→原生 direct tools」的切换。
- 边界：二进制不随 bundle 分发，也不自动安装；未做真实 DSH Agent 回合 E2E。
