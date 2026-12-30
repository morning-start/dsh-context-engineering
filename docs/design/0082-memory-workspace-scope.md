# 0082 记忆工作区作用域

## 问题

旧 forge 的记忆按会话 cwd 推导 `w:<workspace>` scope，自动写入、召回和管理工具都按该 scope 过滤。迁移后的核心保留了 scope 字段与显式 `*` 全局语义，但 DSH 适配层没有把当前会话的工作区传进来：自动提取、`memory:recall` phase、`memory_search`、`memory_mark`、`memory_extract_now` 都会落回配置默认值 `*`，导致不同工作区的内存 claim 相互召回，且 `memory_mark` 可按 id 修改不可见条目。

## Scope 格式与规范化

- `*`：显式全局旧数据，对所有 scope 可见。
- `u:<name>`：用户级 scope，对 `u:` 自身以及任意 `w:` 工作区可见，但不反向暴露工作区数据。
- `w:<canonical path>`：工作区 scope，同一路径或其后代路径可见。
- 其它字符串（如 `project:fixed`）：保持精确匹配，不改变现有第三方配置语义。

`workspaceScopeKey()` 是纯 SDK helper：统一斜杠、去除首尾与重复分隔符、折叠 `.`/`..`，对 Windows 盘符与 UNC 路径统一小写，POSIX 路径保留大小写。适配层先对宿主 cwd 做 `resolve()`，存在时再 `realpathSync.native()`，因此 Windows 路径大小写、分隔符和符号链接最终落到同一个 `w:` key。

工作区祖先判断按路径段边界进行：`w:c:/work` 覆盖 `w:c:/work/project`，但不覆盖 `w:c:/workshop`，子目录 claim 也不会反向暴露给父目录查询。`isClaimVisible()` 统一实现上述规则，store 过滤、召回器与 `memory_mark` 使用同一判断。

## 宿主解析与优先级

适配层 `resolveWorkspaceScope()` 按以下顺序取得当前会话 cwd：

1. 宿主 `workingDirectory.ensure(agent, signal)`；
2. 宿主 `workingDirectory.get(session)`；
3. agent/session 的 `cwd`、`workingDirectory`，以及旧字段 `session.header.cwd`。

无法取得 cwd 时返回空，交由配置兜底。`resolveMemoryScopeKey()` 的最终选择规则：

1. 用户显式配置了非 `*` 的 `memory.scopeKey`：保留为兼容 override，自动写入、phase 召回与记忆工具统一使用该 scope；
2. 否则若当前会话能解析出 `w:`：自动写入、phase 召回与记忆工具使用工作区 scope；
3. 否则回退配置值；默认仍是 `*`。

这条链路分成三段，但只解析一次：

- `rows/core` 在 `agent/pre-step` 解析 cwd，经 `readDshPreStep({ scopeKey })` 放入 `PreStepInput`；core 只透传到 `PreStepRunContext.scopeKey`，不解码宿主 payload；
- `context-memory` 的 `memory:recall` phase 用上述优先级选择 scope，再调用 recaller；
- `rows/memory` 的 turn-stopping 自动提取，以及 `memory_search`、`memory_mark`、`memory_extract_now` 都在执行时解析同一 scope。

工具沿用现有参数，不要求模型自己填写 scope，避免模型误把其他工作区的 id 当成可操作对象。带 scope 的 `MemoryService.mark(id, state, scopeKey)` 对不可见 id 返回 `undefined`，工具报告 `not-found`，不泄漏该 id 是否存在；旧的未带 scope `mark(id, state)` 仍保留给纯核心/管理测试兼容。

## 旧数据与兼容边界

- 已存在的 `scopeKey: '*'` claim 仍是显式全局数据，继续对所有工作区可见；没有足够来源信息可安全推断它原本属于哪个工作区，因此不自动迁移或改写用户数据。
- 新建的自动提取在 cwd 可用时写 `w:`，不再因为配置默认值为 `*` 而写全局。
- 显式固定 scope（例如 `project:fixed`）仍可跨机器/路径使用；这也是临时无法解析 cwd 时唯一稳定的跨工作区方式。
- 如果宿主完全无法提供 cwd 且配置仍为 `*`，写入仍会落到 `*`；这是有文档的兜底，而不是静默默认。调用方要在集成层修复 cwd 来源才能获得隔离。
- 本次不引入生命周期工具、有效期/前置条件、pinned 核心记忆、consolidate 或自动提取阈值/游标；这些仍是后续切片。

## 验证

- `sdk/memory-sdk/test/contract.test.mjs`：Windows 路径规范化、POSIX 大小写、`*`/`u:`/`w:` 祖先与边界（`work` 不覆盖 `workshop`）。
- `packages/context-memory/test/memory.test.mjs`：store 可见性矩阵、显式配置 override、`memory:recall` phase 的 scope。
- `packages/context-dsh-adapter/test/memory.test.mjs`：两个真实临时 cwd 的完整“自动提取 → 工具搜索 → 手动提取 → phase 召回 → 跨工作区 mark 拒绝 → 本工作区 mark”集成断言，并验证 `workingDirectory` 服务优先于错误的 session header cwd。
- `packages/context-dsh-adapter/test/core-host.test.mjs`：真实 `rows/core` pre-step 监听器把宿主解析的 scope 透传到 phase context。

该验证只证明接线、过滤与回退；不证明真实模型提取质量，也不替代隔离宿主里的页面或持久化验证。
