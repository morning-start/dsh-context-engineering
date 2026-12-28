# 0064 · M3b：恢复链路的共享 Store fallback

- 日期：2026-12-28
- 状态：M3b 完成；M3 仍未完整
- 范围：compression bookmark 共享 Store 的 seq 定位、`restoreOriginal` fallback、`context_restore` 走新链路、memory phase 跨会话 TVR 测试。

## 1. 共享 Store id 改为 seq 定位

M3a 的 bookmark 镜像 id 是 `sessionId + bookmark`；但 `context_restore` 的调用参数只有 `seq`（或由 bookmark 解析出 seq），无法在 bookmark store 缺失时定位共享 Store item。

现在改为：

```text
compression:bookmark:<sessionId>:<seq>
```

bookmark 字符串仍保存在 item metadata 中，恢复时重新组装 `{ seq, role, bookmark, text, capturedAt }`。

## 2. 恢复链路

`CompressionService` 新增：

```ts
restoreOriginal(sessionId, seq): Promise<CompressionBookmarkRecord | null>
```

顺序：

1. 先读兼容的 bookmark store；
2. 未命中时读共享 Context Store；
3. 仍命中失败则返回 null。

`context_restore` 工具改为 `await service.restoreOriginal(...)`，因此旧的 bookmark 文件还在时行为不变；文件缺失或为空时仍可从共享 Store 恢复。

## 3. Memory phase 跨会话 TVR

补充 phase 级测试：

- claim support 指向 `s1` 的 seq 2；
- 当前会话是 `s2`，live snapshot 没有证据；
- `memory:recall` phase 的 resolver 按 support episode 去共享 Store 取 `memory:evidence:s1:2`；
- 注入结果包含 `原文证据 seq=2` 和原文内容。

## 4. 验证

- compression：40 pass，新增空 bookmark store + 共享 Store 恢复断言；
- memory：42 pass，新增 phase 级跨会话 TVR 测试；
- `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`：**196 pass / 0 fail**；
- `git diff --check`：通过；
- `context_restore` 既有工具测试仍通过。

## 5. 仍未完成

- 统一检索接口/工具；
- 跨 history/tool/memory/RAG 的统一预算；
- 压缩/记忆算法迁入 core Strategy/Proposal pipeline；
- 真实 headless 跨会话 phase 验证；
- 共享 Store 的列表/分页/过滤能力。
