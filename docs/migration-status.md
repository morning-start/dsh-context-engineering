# 迁移进度：样例切片

目标：不一次搬完某个旧工程，而是每个领域先迁移一小块，验证「契约 → 算法/驱动 → 宿主接线 → 测试」整条链路都成立。

| 领域 | 之前已迁移 | 本轮新增（样例） | 验证 | 仍未迁移 |
|---|---|---|---|---|
| 压缩 | `window-digest` 确定性折叠 | `user-constraint-first`（forge UCF 的 SDK 适配）；`failure-first-extractive`（forge FFE 的消息级适配）；`tool-output-compact`（forge TOC 的消息级适配）；`observation-masking`（forge OM 的消息级适配）；`goal-and-recent-decisions`（forge GRD）；`goal-failure-constraint`（forge GFC 的消息级适配）；`model-summary`（forge structured/hierarchical model-summary 族的简化模型摘要 + 确定性回退） | 压缩包测试 21 项；UCF 预算/角色过滤；FFE/GFC 错误行优先/最近用户消息/样板行过滤；TOC 长工具输出关键行；OM 旧工具输出掩码/锚点；GRD 初始目标/最近助手决定；模型端口成功/缺失/失败回退；`compression:auto` 经 `contextCore.applyPreStep` 触发并追加 replace digest | self-governing-context、structured-handoff、hierarchical tree、recoverable-cascade 等 |
| 记忆 | `ruled-extractor`、`lexical-recall` | `user-constraint-extractive`（forge UCE）；`user-model-evidence-extraction`（forge MEE）；`rule-recency-recall`（forge RPR 的 claim 时间戳适配）；`evidence-consensus-recall`（forge ECR）；`hybrid-recall`（forge HR 的可用信号子集）；`intent-aware-recall`（forge IAR）；`tiered-verified-recall`（forge TVR 的验证标记）；`graph-anchored-recall`（forge GAR）；Host model port 与 service ports 接线；MEE 自动提取输入加入 assistant 与 tool call/result | 记忆包测试 24 项；问句/引用过滤；quote 必须来自引用消息；模型输出校验；RPR 排除 antipattern、新近优先；ECR 多出处/语义状态加权；HR 路径实体召回；IAR 意图重排；TVR 缺失实体/candidate 标记；GAR 图锚定与无图回退；`RecallHit.signals/intentSignals/verification` 与 `RecallRequest.graph` 契约；MEE turn-stopping 事件输入测试；自动召回按配置 scope/limit/priority 注入 | Hybrid 的 embedding/rerank/链接传播信号；TVR 的宿主原文证据取回；reconcile/consolidate 等写侧流程 |
| Provider | MCP 驱动、内置清单、空闲回收；上一轮的 skills 驱动（SKILL.md / 已存在技能名） | 启动时机修正：激活与 `agent/created` 不再挂载 MCP，仅在 `agent/pre-step` 的 enter 决策懒启动；被拒绝步骤不启动；定时 `idleSweep` 回收 | provider 测试 12 项；新增 boot 不挂载、拒绝步骤不挂载断言；沙盒 headless skills E2E 已通过 | 旧工程的 tools.deny / 会话级工具管线、bootstrap、direct runtime 等细节 |
| 工具输出 | Hook 截断、Context Mode 外置 | 新增 `tool-output-sdk`：单结果 interceptor 契约/校验/失败隔离包装；运行时管线改为复用 SDK 类型与运行包装 | tool-output-sdk 测试 4 项；tool-output 测试 11 项 | lighten context-mode 的会话级工具管线与其余 hook 行为 |
| SDK 边界 | compression / memory / provider 三个独立 SDK | 设计 `0003-sdk-boundaries.md`：按执行生命周期划分；不合并为一个大 SDK；`context-core`、suite UI 不单独发 SDK | 依赖方向与生命周期决策落地；新 SDK 构建/测试通过 | 未来若开放第三方 phase/context 注入，再评估 `runtime-sdk`；Provider 运行生命周期仍归引擎 |
| Suite / UI | 设置页、4 个开关写入、冲突禁用、README/检查门禁 | `/api/overview` 与 `/api/session` 统一读模型；设置页收口；左侧边栏只读总览；会话 `Context` View tab；会话 usage/最近召回提取/工具输出统计；Provider 会话归属；失败/加载态与开关可访问名称；统一卡片组件 + 点击详情、设置卡片内开关与详情内数值/算法/范围/提取器/截断模式/Context Mode 配置 `/api/config`；独立只读详情页 `/context-suite/detail` 与三处「在新页面打开」链接；保存成功「已保存」提示 | suite 测试 8 项、provider 测试 12 项；沙盒三处入口卡片/详情实测通过；记忆召回条数保存后读回 6 并恢复默认；压缩算法、记忆提取/召回算法、默认范围、工具输出截断模式、Provider 空闲回收可见；记忆提取器、工具截断模式、召回优先级、Context Mode 替换阈值/错误预览 UI 保存回读已验证；默认项保存禁用问题已修复；保存成功提示出现并自动消失、失败不提示成功、保存反馈截图已查看；真实 Enter/Space 卡片、返回、开关、刷新已验证；设置/面板/tab 1280px 截图与 tab 390px 截图已查看；设置 390px 首页/详情截图已查看，详情配置标签逐字竖排问题已修复；设置 390px 卡片宽 345 且页面无溢出；独立页 overview/session 截图与缺参错误态已验证；渲染失败/重试恢复通过 | 移动端 UI 降优先级；更多配置项 |

## 本轮适配判断

- **压缩**：算法层不需要改 SDK 契约即可接入；`model-summary` 走已有 `CompressionPorts.model`，服务层新增 ports 透传，插件层用 Host model port。旧算法直接读事件对象的部分（如 `source.kind`、provider state、restore slot）需要宿主适配，不能原样复制。
- **记忆**：`ExtractionRequest` 只带 seq/role/text，UCE/MEE 的说法与校验可完整保留；MEE 的自动触发现已通过 `conversationMessagesFromEvents` 纳入真实用户、助手消息与工具调用/结果，并跳过注入 user 与 digest；默认 ruled extractor 仍只从用户消息提取。
- **模型调用**：本轮用 Host `llm.stream` + `agentDefaultModel` 的端口适配器，并用伪模型端口做单测；没有声称已在真实模型下跑过压缩/提取质量评测。
- **Provider/工具输出**：本轮不硬搬旧工程的大块管线；它们需要先确定宿主级能力边界，再按同样的小切片迁移。

## 桌面端功能验收（2026-12-26）

- 沙盒 1280px：`/context-suite/api/overview` 返回 `ok: true`、5/5 服务就绪、4/4 功能启用且可用、0 冲突、0 missing，四类能力 detail 均有数据。
- `/context-suite/api/session` 返回 usage、compression、memory、provider、toolOutput 五段；测试会话无用量记录（`usage: null`），记忆 `claimCount: 3`、`algorithmCount: 10`，压缩 `window-digest`、`runs: 0`，工具输出 `hookEnabled: true`、`stats` 为 0。
- 桌面 1280px 设置详情、侧边栏四卡、会话 tab 五卡与独立详情页均可加载；配置写入/恢复：`compression.triggerRatio 0.35→0.36→0.35`、`memory.recallPriority 20→21→20`、`provider.idleMs 300000→300001→300000`、`toolOutput.truncateMode head-tail→tail→head-tail`。
- 移动端 UI 专项按用户要求后置；未做移动端新增适配。
