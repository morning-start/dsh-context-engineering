# 迁移验收收口记录

日期：2026-12-29。对应规格增量 `migration-closure`，正式数据见 [migration-closure.json](migration-closure.json)。

## 结论

`migration-closure` 的七条验收要求已完成：12 个迁移项均有稳定的实现/验收双状态，20 个必需场景全部在隔离宿主或确定性测试中真实执行并通过。**整体迁移仍为 partial**：本记录只证明当前已实现范围及其兼容职责，不把未选定的未来能力或暂停的发布工作标为完成。

本次没有修改用户当前 GUI，没有发布 npm，也没有把 mock 当作真实模型质量或成本评测。

## 运行身份

| 项 | 值 |
| --- | --- |
| runId | `closure-20261229-final` |
| 代码版本 | `f3bb27677328e6f74fe76ffe43e82d5e57986971` |
| DSH 宿主版本 | `0.3.0-rc.5` |
| 宿主 profile / 端口 | 隔离 `suite-check` / `sb-suite-check` / `3101` |
| 配置指纹 | `e44ba26876f62a86ffad7b5364f53b35aa7294c558b147d336caaeaa0caa7e08` |
| 模型模式 | `mock`（仅证明宿主集成，不代表真实模型质量、成本或真实 tokenizer） |
| 结果 | 12 项中 8 项验收通过；4 项为待决、未来扩展或发布阻塞；20/20 必需场景通过 |

原始证据目录为 `tmp/migration-closure/closure-20261229-final/`，不提交到仓库；正式 JSON 只保留脱敏摘要、相对路径、运行身份和 SHA-256 引用。该目录缺失时完整校验会失败，不会把正式摘要当作可重复运行证据。

## 逐项状态

| 迁移项 | 实现状态 | 验收状态 | 已证实证据 | 剩余边界 / 下一步 |
| --- | --- | --- | --- | --- |
| M3-EVIDENCE | 已实现 | 通过 | 工具指针/检索/scope、记忆跨会话 Store 证据、压缩 Store 恢复 | 共享 Store 为附加证据，不替代原域数据所有权 |
| M3-INJECTION | 已实现 | 通过 | 最终保留注入配额的确定性快照测试、会话隔离 | 仍需单独披露最终注入预算不等于完整请求预算 |
| M3-REQUEST | 待决 | 阻塞 | — | 完整 history/tool/memory/RAG 覆盖、真实 tokenizer/usage 口径与统一裁决规则需独立规格 |
| M4-COMPRESSION | 已实现 | 通过 | 真实摘要 stage、restore、session-id 续跑、旧状态/兼容测试 | surface replacement、bookmarks/state、净省门槛保留在 DSH adapter |
| M4-MEMORY | 已实现 | 通过 | 会话 A 提取、跨会话 Store TVR、缺失证据待核对、写入异常回滚 | claim store、reconcile、渲染与证据生命周期仍由域服务承担 |
| M4-TOOL | 已实现 | 通过 | opt-in contextStore 的 read→pointer→retrieve→search、scope 隔离、回退/非文本/不循环测试 | 旧截断与 Context Mode 是兼容职责；新内容 codec 尚未选定 |
| M4-WRITER | 部分实现 | 通过（现有覆盖） | ingest/compression attempt 的 claim/lease、busy/冲突/异常释放、失败多草稿回滚 | `remember` / `memory_mark` 等手动入口未纳管，语义变更待独立规格 |
| M5-EXISTING | 兼容保留 | 通过 | Context Mode 与 HTTP embedding/rerank adapter 回归 | 不误记为完全未实现，也不以它们的状态代替新 M5 能力 |
| M5-NEW | 未来扩展 | 未验证 | — | 对外 MCP server/CLI/proxy 与新增重量级后端尚无首期场景、scope、认证和生命周期决定 |
| M6-CARDS | 已实现 | 通过 | 真实浏览器会话切换、空态、全局 trace 标示、1440/390×浅/深四组截图与 DOM/API 对账 | 只验收现有 budget/pipeline 卡片，不自动引入 session trace API 或成本能力 |
| M6-FUTURE | 未来扩展 | 未验证 | — | 成本来源、比较基线、稳定前缀、评测/反馈消费者仍未定义；未知价格不得显示为零成本 |
| M2-PUBLISH | 待决 | 阻塞 | — | npm publish 仍暂停，等待 GitHub remote/Trusted Publisher 与私有依赖打包决策 |

## 确定性边界证据

最终运行执行了五个独立测试命令，均从 Node 测试输出解析 `tests / pass / fail` 后记录：

- `budget-final`：最终 quota 快照只统计保留项，槽位替换与配额丢弃不计入最终 used，预算按会话隔离。
- `writer-conflict-busy-release`：同 slot 并发、不同 owner 冲突、异常后的 lease 释放、预持有 claim 不被误释放；失败多草稿写入不留下本操作的部分 claim，更新已有 claim 后失败也会恢复其内容。
- `tool-fallback`：`contextStore` 关闭与策略失败仍走旧截断；非文本块保留；检索结果不会继续指针化。
- `legacy-data`：旧裸 claims、旧算法选择和旧 compression state/bookmarks 无需破坏性迁移可读，并保持 scope。
- `existing-adapters`：Context Mode 与 HTTP embedding/rerank adapter 的既有成功/失败回退路径保持可用。

修复记录：边界测试最初暴露 `context-memory` 的单次 ingest 在第二份草稿写入失败后会留下第一份草稿；已按单次操作快照回滚本操作触及的 id，保留此前成功操作，并补了更新已有 claim 的回归测试。

## 隔离宿主 headless 证据

- **工具输出**：真实模型请求拿到 `read/context_retrieve/context_search/context_retrieve` 工具列表；真实 `read` 大输出被替换为指针，尾部 marker 不在 preview/指针中；后续模型请求读取指针后调用 `context_retrieve` 取回原文尾部 marker；`context_search` 只返回当前 session scope；另一 scope 的条目不出现在搜索结果中，直接 `context_retrieve` 返回 `forbidden`。
- **记忆**：会话 A 通过真实 `agent/turn-stopping` 提取带 support 的 claim 并写入隔离持久化文件，同时把原始证据镜像到共享 Store；新进程会话 B 在同一允许 project scope 从 Store 取回证据，模型请求中出现 `原文证据 seq=...`；复制隔离 home 并仅移除副本证据后，召回明确显示「需要核对原文」，原证据未被删除。
- **压缩**：以受控 usage 9000/10000 在隔离宿主触发真实压缩，后续模型请求出现 digest/bookmark；随后通过 `context_restore` 取回原文 marker，并用 `--session-id` 续跑读取压缩后的上下文。复制 home 删除 bookmark 后可由共享 Store fallback 恢复；删除副本 bookmark 和 Store 证据后返回 `not-found` 且不泄漏 marker。所有缺失场景都在副本操作，原始沙盒数据保留。

## 预算口径

- `usedTokens / bySource / byCategory / quotas` 只统计最终保留的 pre-step 注入；同 slot 替换、配额/预算丢弃项不计入最终 used，原因留在 `dropped`，并由 `budget-final` 确定性测试核对。
- phase 内的增量账本是保守视角，不是最终快照；最终正式状态以 `core.lastBudget(sessionId)` 的最终快照为准。
- 工具输出 `maxInlineTokens` 与 pre-step `injectionBudgetTokens` 尚未构成完整请求级统一预算；跨步骤累计的 tool-output 统计不计入该请求预算。以上均为估算口径，不是真实模型 token usage。

## 真实浏览器证据

专用 headless Chrome 使用独立用户目录连接 `suite-check` 的 token URL，没有连接当前用户 GUI。

- 打开 B3 产生的记忆会话后，通过页面输入发送真实提示；宿主产生 pre-step 预算与 trace。API 读取预算 `161 / 4000`、剩余 `3839`，`bySource = memory:recall: 161`，`byCategory = memory: 161`。Context 卡的「注入预算」DOM 数值与 API 一致。
- 切换到一个尚未在 web 宿主执行过的会话，API `budget = null`，页面显示「暂无记录」，不编造零用量；pipeline 卡仍按实际 `global = true` 标示为「全局统计」，不伪装成会话 trace。
- 点击「新建会话」后没有 `.cs-ui-root` / 卡片，旧会话预算未被复用。
- 在沙盒设置 UI 中真实切换浅色/深色（`data-ds-theme-source` 与 `color-scheme` 均核对），分别以 1440×1000 和 390×900 截图并检查：四组 `docOverflow = 0`、`bodyOverflow = 0`，两张卡片都有正宽度，未捕获异常 0、控制台错误 0。

## 范围声明与未验证项

- 验收只覆盖 `migration-closure` 的七条要求；M5 新运行面/后端、M6 成本/稳定前缀/评测反馈、完整请求预算和手动 memory 写入语义均未实现，仍列待决或未来扩展。
- mock 证据只证明真实宿主中的注册、接线、数据流、错误回退和页面渲染，不证明真实模型质量、真实 tokenizer 精度或成本收益。
- npm 发布没有执行；仓库仍无 GitHub remote/Trusted Publisher 目标，发布打包策略未定。
- 旧截断、Context Mode、bookmarks/claims/state 和已有域 adapter 继续作为兼容路径保留，不因保留而要求重写。

## 复跑

在已安装 DSH 与本仓库构建产物、且 `suite-check` 沙盒索引指向当前 workspace 的环境中：

```bash
node --test scripts/migration/check.test.mjs
node scripts/migration/runtime.mjs --self-test
node scripts/migration/runtime.mjs --preflight --sandbox suite-check --run tmp/migration-closure/<run-id>
node scripts/migration/headless.mjs --sandbox suite-check --run tmp/migration-closure/<run-id>
node scripts/migration/ui.mjs --sandbox suite-check --run tmp/migration-closure/<run-id>
node scripts/migration/check.mjs --complete --run tmp/migration-closure/<run-id>
pnpm build && pnpm typecheck && pnpm -r --if-present test && git diff --check
```

`headless.mjs` 会真实启动/复用隔离 profile、本地 mock、临时 overlay 和复制 home，并记录 SHA-256 证据；`ui.mjs` 会先验证并停止本 run 启动记录的宿主，再以同端口、同沙盒启动带 mock overlay 的宿主进行页面验收。两者只停止经过监听归属核对的进程，不操作当前用户 GUI。

## 后续变更

- 2026-12-29：单包发布打包已落地，内部模块通过 bundle 子路径导出，见 [0076-single-package-bundle.md](../design/0076-single-package-bundle.md)。本记录中的 “npm 发布没有执行 / 发布打包策略未定” 是当时状态；`npm publish` 仍未执行。
- 2026-12-29：`@morning-start/dsh-context-engineering@0.1.0` 已作为初版发布到 npm，Trusted Publisher 已配置，仓库加入 `.github/workflows/release.yml`。本记录第 40 行的 M2-PUBLISH 阻塞状态与“npm 发布没有执行”是验收 run `closure-20261229-final` 当时的历史快照，不代表当前发布状态；后续 CI tag 发布尚未实跑。
