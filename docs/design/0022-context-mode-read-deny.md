# 0022 · Context Mode pre-execute 整文件读取拦截（read deny）

- 日期：2026-12-27
- 状态：已实现、单测与沙盒 UI 验证通过
- 触发：继续迁移 lighten 会话级工具管线；本轮先迁 Context Mode `tools/pre-execute` 的整文件大读取拒绝，属于会话工具管线的一个切片。
- 关系：bundle 已有 Context Mode `tools/post-execute` 大输出索引拦截；本轮补 `tools/pre-execute` read deny 与设置项。lighten 的 prompt journal / SessionStart / compaction 重注入 / 工具管线的其余 session hooks 仍未迁。

## 1. 行为（对齐 lighten `preExecute`）

`createReadDenyHook(options)`：

- Hook 签名 `(exec, next) => Promise<decision>`，对应 DSH `tools/pre-execute` waterfall；
- 先 `const decision = await next()`；仅当 decision.kind === 'allow' 才考虑拦截，下游已 deny/ask/cancel 时原样返回；
- 仅处理 `exec.name === 'read'`，且 `exec.agent` 存在（与 lighten 一致，避免误拦内部/非 agent 调用）；
- arguments 可为对象或 JSON 字符串；
- 若显式带 `offset` 或 `limit`（有界读取）→ 不拦截；
- 取 `arguments.file_path` 非空 string；相对路径需要 cwd：依次从 `exec.cwd` → `exec.agent.cwd` → `agent.session.cwd` → `agent.session.workingDirectory` 取得；无 cwd 则跳过；
- stat 目标必须为普通文件；大小 ≤ `readDenyBytes` 放行；stat 失败/文件不存在放行；
- 超过阈值返回 `{kind:'deny', reason}`；reason 与 lighten 一致：
  - 指出 `"<path>" is <size> bytes; reading it whole would put all of it in the conversation.`
  - 建议 `ranged read (offset/limit)` 或调用 `mcp__<serverName>__ctx_execute`，并附示例 JSON（file/intent/code）。

默认 `readDenyBytes=16_384`（16 KiB，lighten 的 READ_DENY_BYTES）。

## 2. 配置与 UI

`ToolOutputConfig.contextMode` 增加 `readDenyBytes`（readToolOutputConfig 默认 16384；输入 int clamp 到 1024–1,048,576，低于 1024 用默认）。

- bundle `CONFIG_PATCHES` 新增 `toolOutput.contextReadDenyBytes`（row=dsh-context-tool-output；min 1024/max 1,048,576/integer；apply 到 `contextMode.readDenyBytes`）。
- client.js：中英 `contextReadDenyBytes` 标签；设置页 Context Mode 数字设置新增一项，默认显示 16384，保存后写 config。
- 只有 `contextMode.enabled === true` 才注册 `tools/pre-execute` listener；不依赖 `hook.enabled`（后者控制 post-execute/output hook）。
- 监听器通过既有 effect 注册/释放（与 post-execute 相同模式）。

## 3. 修改文件

- `packages/context-tool-output/src/hook.ts`：`createReadDenyHook` + `ToolReadDenyHookOptions` + cwd/reason helpers。
- `packages/context-tool-output/src/service.ts`：contextMode.readDenyBytes 默认/schema reading。
- `packages/context-tool-output/src/index.ts`：import/注册 `tools/pre-execute` hook。
- `packages/context-tool-output/test/tool-output.test.mjs`：read deny 单测（大/小文件、相对/绝对路径、ranged read、非 read、无 agent、字符串 args、下游已 deny、missing 文件）；插件注册测试断言 pre-execute listener。
- `packages/context-engineering/src/index.ts`：CONFIG_PATCHES contextReadDenyBytes。
- `packages/context-engineering/client.js`：中英标签 + NumberSetting。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **144 tests / 0 fail**（143 + 1）；tool-output 包 **12 pass / 0 fail**。
- 单测：
  - 20,000 字节 big.txt / 10,000 阈值，relative path + agent.session.cwd → deny；reason 含 `"big.txt" is 20000 bytes`、ranged read、`mcp__probe__ctx_execute`；
  - small.txt、offset/limit、非 read、无 agent、missing 文件 → 原 allow 返回；
  - JSON 字符串 arguments（绝对路径）→ deny；
  - 下游 decision 已是 deny → 原样返回；
  - contextMode enabled 插件注册同时存在 `tools/pre-execute` 与 `tools/post-execute`。
- 沙盒 CDP（3101，1440×1100）：
  - 设置页数字输入 aria-label `Context Mode 整文件读取拦截阈值 (bytes)` 默认 `16384`；
  - `16384→32768` 保存 → 输入 32768 / notice 已保存 / overview `contextMode.readDenyBytes=32768`；
  - 恢复 `32768→16384` → config `16384`；`Runtime.exceptionThrown=[]`；
  - 既有 cdp-verify 全链路回归通过（23 卡 / HR 10 number / settings toggle true→false→true）。

## 5. 已知边界 / 后续

- 本轮只迁 Context Mode pre-execute 的 **read deny**；未迁 lighten 的 prompt journal（UserPromptSubmit）、SessionStart notice、compaction 后 `ctx_resume` 重注入、ctx_resume 调用、结果 observer、`tools/result` 统计。
- cwd 取宿主 exec/agent 字段若均缺失则放行相对路径（与 lighten 的 instance.cwd 依赖一致）；没有执行远程/非本地文件系统的 read 拦截（stat 只能看到本地）。
- 无 read 自身缓存/热文件豁免；`read_image` 未拦截（lighten postExecute 亦跳过 read/read_image）。
- 未迁 Provider session/project 多实例工具可见性、bootstrap、direct runtime Settings 控件、默认 host embedding/rerank 适配器等。
