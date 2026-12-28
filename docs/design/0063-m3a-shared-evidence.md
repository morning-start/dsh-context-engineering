# 0063 · M3a：共享证据进入 Context Store

- 日期：2026-12-28
- 状态：M3 第一段完成；M3 其余部分未完成
- 范围：统一 `put` 入口、记忆消息证据镜像、TVR 的 Store fallback、压缩 bookmark 原文镜像。

## 1. 为什么先做这一段

M3 的目标是“共享检索与记忆证据”。在实现统一检索和统一预算之前，先要让证据真正进入共享 Store；否则后面的检索只能继续从 live session 或独立 bookmark 文件取数据。

本段只做数据入口和读取 fallback，不改变压缩/记忆算法的主路径：

- 压缩仍然先写旧的 `bookmarks.json`；
- 记忆仍然使用自己的 claim store 和 live session snapshot；
- 共享 Store 是新增的附加证据层。

## 2. Core：统一 `put`

`ContextPipeline` 新增：

```ts
put(item: ContextItem): Promise<void>
```

它和 `retrieve` 使用同一个 `ContextStorePort`，因此不同模块不再各自持有独立存储实现。

## 3. 记忆消息证据

`context-memory` 在 `extract()` 时把输入消息镜像为：

```text
id: memory:evidence:<sessionId>:<seq>
source: memory
kind: message
scope: <sessionId>
metadata: { sessionId, seq, role }
```

`recallInjection` 增加可选 resolver：

```ts
evidenceResolver(episode, seq): string | Promise<string | undefined>
```

当前会话优先读 live `snapshotEvents`；没有时，resolver 按 claim support 的 `episode` / `seq` 从共享 Store 取。这样 TVR 的原文证据不再只能依赖当前会话。

## 4. 压缩 bookmark 原文

压缩成功并写入 bookmark store 后，额外镜像：

```text
id: compression:bookmark:<sessionId>:<bookmark>
source: compression
kind: bookmark
scope: <sessionId>
```

镜像失败被隔离，不影响已有的 bookmark 兼容路径。当前 `context_restore` 仍优先读 `bookmarks.json`。

## 5. 验证

- core：22 pass；
- compression：40 pass，新增共享 Store 断言；
- memory：41 pass，新增跨会话 TVR 从 Store 取证据测试；
- `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`：**195 pass / 0 fail**；
- `git diff --check`：通过。

## 6. 仍未完成

- 统一检索接口/检索工具（目前只有 `retrieve`）；
- 跨 history/tool/memory/RAG 的统一预算；
- 压缩/记忆算法迁入 core 的 Strategy/Proposal pipeline；
- 真实 headless 的跨会话记忆证据验证；
- `context_restore` 从共享 Store fallback 已在 [0064](0064-m3b-restore-fallback.md) 完成；
- 统一检索的列表/分页/过滤语义。
