# Caption: 自动压缩、记忆自动召回与 MCP 懒启动核对

- Task: 核对自动压缩与记忆自动召回是否按配置在宿主管线中生效；修正 MCP Provider 在启动时即挂载的问题，改为仅在 `agent/pre-step` 的 enter 决策后懒启动。
- Criteria:
  - `compression:auto` 经 `contextCore.applyPreStep` 能触发策略并通过 `session.append(surfaceOp: replace)` 追加 digest；
  - `memory:recall` 经同一个 pre-step 注入，且读取配置的 scope/limit/priority，禁用开关时不注入；
  - Provider 激活与 `agent/created` 不挂载 MCP，只有 enter pre-step 才调用 `mcpClientHost.mount`；被拒绝步骤不启动；
  - 增加对应测试，全量门禁通过，文档回填，工作区干净。
- Gate: compression 21 项、memory 24 项、provider 12 项测试；`pnpm build`、`pnpm typecheck`、`pnpm -r --if-present test`。
- Flow: code change
- Approved: 2026-12-26，用户连续询问自动压缩/记忆自动调用/MCP 懒加载，并明确继续完成整体功能。

## Plan

1. [ ] 自动压缩与记忆自动召回核对 | gate: core.applyPreStep 集成测试
2. [ ] MCP Provider 懒启动修正 | gate: provider 测试断言 + 全量门禁
3. [ ] 文档与提交 | gate: 文档更新 + 工作区干净

## Entries

## 1. 自动压缩与记忆自动召回

- Saw: `compression:auto` 注册在 core order 10，`memory:recall` 在 order 20；memory 自动召回已有 core.applyPreStep 测试；compression 此前只有直接调用 `autoCompressSession` 的测试，没有经过 core 的整链测试。
- Decided: 增加 compression 的 pre-step 集成测试，使用真实 `createContextCore({readUsage})` 与 fake session；增加 memory 的配置 scope/limit/priority 断言，不新增生产路径。
- Did: 扩展 `packages/context-compression/test/compression.test.mjs` 与 `packages/context-memory/test/memory.test.mjs`；用临时 `tmp/verify-auto.mjs` 跑了完整链。
- Evidence: 临时脚本输出 `appends[0].options.surfaceOp = {op:'replace',startSeq:0,endSeq:3}`，digest kind `dsh-context-compression`、form `digest`，运行记录 `reason:'compressed'`；recall 注入带 `scope=*`、claimId，`lastRecall.hits=1`。新增测试后 compression 21/21、memory 24/24 通过；`recallInjection` 配置测试验证 scope `project:x`、limit 1、priority 7。
- Outcome: done

## 2. MCP Provider 懒启动修正

- Saw: 虽然 `ProviderLifecycleManager` 本身按 `registered → ensureStarted → ready` 懒启动，但 `apply` 默认 `autoStart=true` 时在激活阶段直接启动所有 MCP，并注册 `agent/created` 启动；pre-step 也对所有决策启动。与旧设定「打开/恢复会话、切换开关不启动，首个模型回合才启动」不一致。
- Decided: 移除激活时自动启动与 `agent/created` 启动；仅在 `agent/pre-step` 且 decision.kind === 'enter' 时调用 `startProvider`；保留 `idleSweep` 与 `autoStart=false` 行为。
- Did: 修改 `packages/context-provider/src/index.ts`；扩展 provider 测试，断言激活与 exit 决策后 `mount` 仍为 0，enter 后才 ready。
- Evidence: provider 测试 12/12 通过，包含 `boot must not mount the MCP server`、`a rejected step must not start the MCP server` 与 enter 后 `mount`/`validate`；`idleSweep` 既有测试仍通过。
- Outcome: done

## 3. 文档与提交

- Saw: README/架构/迁移状态仍写「自动启动」；测试总数更新为 106。
- Decided: 只更新与本次行为相关的行与说明。
- Did: 更新 `README.md`、`docs/design/0001-architecture.md`、`docs/migration-status.md`；提交代码/文档 `a60cb78`；提交本 ledger。
- Evidence: `pnpm build`、`pnpm typecheck`、`pnpm -r --if-present test` 全部通过，共 106 项测试；工作区干净。
- Outcome: done

## Close

- Criteria: 全部满足——自动压缩经 pre-step 追加 replace digest；记忆自动召回按配置注入且禁用生效；MCP 仅在 enter pre-step 懒启动；测试与门禁通过。
- Gate: 通过（见条目 1–3）。
- Unverified: 当前沙盒会话 `usage: null`，未观察到真实模型回合的自动压缩运行记录；本次以 core pre-step 集成测试与临时链验证代替。MCP 懒启动未在配置了真实 MCP 的桌面会话中裸跑，仅以 provider 测试验证挂载时机。
- Plan: 无 open item；代码/文档 `a60cb78`，本 ledger 随后提交。
