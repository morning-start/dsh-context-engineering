# 旧仓迁移补齐验证（2026-12-30）

对应设计记录 0082–0089。此次只在隔离 worktree 中修改并合并到集成工作树；没有改当前用户 profile，没有发布 npm，也没有迁移旧数据目录。

## 覆盖范围

| 切片 | 结果 | 设计记录 |
| --- | --- | --- |
| 记忆工作区隔离 | 从会话 cwd 推导规范 `w:` scope；自动提取、召回、管理与 mark 全部检查可见性；兼容 `u:`、`w:` 祖先与显式 `*` | [0082](../design/0082-memory-workspace-scope.md) |
| Provider MCP 启动上下文 | manifest 经 driver 传递 cwd、env、启动/工具调用/关闭超时等宿主支持字段；project/session 实际拿到项目 cwd 与 Context Mode 会话 env | [0083](../design/0083-provider-mcp-launch-context.md) |
| 内置技能包 | 迁入 8 家 Provider、21 个技能、纯技能 Provider 与许可证；支持 skillPrefix/skillNote、`{{server}}`/`{{tool:name}}`；tarball 可离线加载 | [0084](../design/0084-provider-builtin-skills.md) |
| 生命周期与核心记忆 | 受控状态迁移、supersede/invalidate/adjudicate、有效期与 precondition；pinned 独立 `memory:core` 注入 | [0085](../design/0085-memory-lifecycle-and-core-memory.md) |
| 自动提取 | 10 轮 / 100 步 / 5 次压缩 OR 阈值、会话级持久游标、增量与分批、失败不前移 | [0086](../design/0086-memory-auto-extraction.md) |
| 模型角色 | 压缩与记忆分别 follow 默认或固定 provider/model，支持 maxTokens/temperature、读写模型与双语 UI | [0087](../design/0087-role-specific-model-config.md) |
| 记忆整合 | 同 scope/kind 聚类生成 candidate 结论，保留来源、support 与 derived_from；默认关闭的自动整合 | [0088](../design/0088-memory-consolidation.md) |
| 自动提取设置 | 阈值、会话结束/手动调用门、批量窗口的白名单读写、read model 与双语 UI | [0089](../design/0089-memory-auto-settings.md) |

## 静态与测试门禁

在集成 worktree 内使用仓库指定 Node/pnpm：

- `pnpm -r --if-present build`：通过
- `pnpm -r --if-present typecheck`：通过
- `pnpm -r --if-present test`：**315 pass / 0 fail**
- `pnpm -r --if-present check`：通过
- `node --check packages/context-engineering/client.js`：通过
- `git diff --check`：通过
- `dsh_project_check packages/context-engineering`：12 pass / 0 warn / 0 fail
- `dsh_plugin_check packages/context-engineering`：20 pass / 0 fail / 2 既有 warning（Host-level row、network capability）

## 隔离宿主验证

使用隔离沙盒 `migration-check-bundle`（profile `sb-migration-check-bundle`，端口 3104，插件以 `link:` 指向集成 worktree 的 `packages/context-engineering`），没有连接当前 GUI 或用户 profile。

已验证：

- 启动成功；`GET /context-engineering/api` 返回 200，`ok=true`、`missing=[]`、conflicts 为 0；core/compression/memory/provider/tool-output 服务均在。
- `GET /context-engineering/api/overview` 返回 200；自动提取 feature 受统一策略解析控制。
- 自动提取 read model 返回默认 `10/100/5/0`、`onSessionEnd/onAgentCall=true`、批次 `12/40`；`memoryAuto.afterTurns` 保存 12 后回读为 12，再恢复 10；非法 `batchLimit=0` 返回 400。
- 内置 Provider 目录实际报告 8 家，技能数为 `1/1/1/1/1/14/1/1`，合计 21。
- 模型角色设置实际可写：`model.compression.maxTokens` 从 1024 保存为 2048 后 overview 回读为 2048，再恢复为 1024；越界 `temperature=5` 返回 400，且错误信封明确。
- 最终 bundle `pnpm pack` 的 tarball 含 21 个 `SKILL.md`、40 个 provider 文件、LICENSE 与 THIRD_PARTY_NOTICES；构建产物可从包内资源根加载 catalog，不依赖旧 lighten 目录。

## context-moon 默认实现合并（0090）

旧分支 `context-moon-native`（3 个提交，基线 `734f97b`）没有直接 merge：设计文档编号与 master 的 0081（DSH 兼容范围）冲突，且改动落在已大改的 `builtins.ts`、`rows/provider.ts` 上。改为从当前 master 建分支、按当前结构移植，提交 `be73ba4`：

- 核心新增 `selectContextModeImplementation`；适配层新增 `context-mode-native.ts`（`CONTEXT_MOON_BIN` 或 PATH 探测）；provider pack、hook runner 与 bundle catalog 共用同一解析；实现保存接口写入显式值而不是删除 key。
- 设计记录改编号 [0090](../design/0090-context-moon-default.md)；0054/0055 的引用标签同步更新，AGENTS 索引补条目。
- 移植后全量测试仍为 **315 pass / 0 fail**（原“默认上游”断言按新默认语义替换，未删除覆盖）；`dsh_project_check` 12 pass；`dsh_plugin_check` 0 fail / 2 既有 warning。
- 隔离沙盒 `cm-default-check` 实测：未安装 context-moon 二进制时 overview 解析为上游（`implementation=context-mode`、`scope=session`、`hasMcp=true`、`version=2.2.24`）；显式保存 `context-moon` 后变为 `scope=global`、`hasMcp=false`、`version=0.1.0`；再切回 `context-mode` 恢复上游。
- 边界：本次机器上没有 context-moon 二进制，未重跑旧分支当轮的真实二进制 `ctx_index → ctx_search → ctx_stats` 探测；那部分证据仍属旧分支记录。

## 未验证与边界

- 没有启动真实模型，未评估压缩、提取、整合的摘要质量、tokenizer 精度或成本收益。
- 没有在真实 DSH Agent 会话里逐步点验工作区记忆隔离、pinned 注入、生命周期工具、自动提取游标或自动整合生命周期；这些由核心/驱动/宿主 fake 集成测试覆盖。
- 没有启动真实 Provider MCP 子进程，未验证 Serena/Sidegraph 的真实项目根与 Context Mode journal；已验证实际传给宿主 `mcpClientHost.mount()` 的最终配置。
- 没有做真实浏览器 1440/390、浅/深主题视觉验收；客户端改动经语法、API/read model/静态标签与隔离宿主加载验证。
- 产品取舍项仍未恢复：旧自动压缩默认值/准入与超时设置、原始会话日志无损搜索/任意 seq 恢复、`/enhance` 命令与持久化初始化 ledger、Provider 断线状态监听与自动重连。整体迁移继续为 `partial`，不因本次补齐而宣称全部旧能力已迁完。
