# 0065 · M3c：统一检索接口与 context_search

- 日期：2026-12-28
- 状态：M3c 完成；M3 仍未完整
- 范围：Store 列表能力、`ContextPipeline.search`、`context_search` host tool。

## 1. Store 层

`ContextStorePort` 新增可选能力：

```ts
list?(query?: ContextStoreQuery): ContextItem[] | Promise<ContextItem[]>
```

查询字段：

```ts
{
  idPrefix?: string
  source?: string
  kind?: string
  scope?: string
  limit?: number
}
```

- `InMemoryContextStore` 直接过滤内存 items；
- `FileContextStore` 读取目录里的 JSON 文件，跳过损坏项；结果按 id 排序；
- `list` 是可选能力，旧自定义 store 只实现 `put/get` 仍可工作。

## 2. Pipeline 检索

`ContextPipeline.search(query)` 在 store list 基础上增加：

- `text`：不区分大小写的 content 子串匹配；
- `idPrefix / source / kind / scope / limit`；
- 默认 limit 20。

有 `text` 时不会先把 limit 下推给 store，避免“前 N 条不匹配、后面的匹配被截掉”。

## 3. `context_search` 工具

核心插件现在注册两个工具：

- `context_retrieve`：按 id 读取完整 item；
- `context_search`：按 text/source/kind/idPrefix 搜索，返回紧凑预览。

`context_search` 的安全边界：

1. 只搜索当前 session scope；
2. 额外搜索 `*` global scope；
3. 其他 session 的 item 不会返回；
4. 结果最多 10 条（可传 limit，最大 50）；
5. 返回 `contentPreview`（最多 240 字符），完整内容需要通过 `context_retrieve` 获取。

目前 `context_search` 不会返回其他 session 的 memory evidence；跨会话 claim 证据仍由 memory 内部 resolver 读取。

## 4. 验证

- context-store：4 pass，新增 list/idPrefix/limit 断言；
- context-core：23 pass，新增 pipeline search 和 `context_search` 测试；
- `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`：**198 pass / 0 fail**；
- `git diff --check`：通过；
- `context_retrieve` 既有工具测试仍通过。

## 5. 仍未完成

- `context_search` 没有在真实 headless 中由模型调用验证；
- 跨 history/tool/memory/RAG 的统一预算；
- 压缩/记忆算法迁入 core Strategy/Proposal pipeline；
- 检索 ranking/相关度评分（目前是子串 + 元数据过滤）；
- 跨 session 搜索结果与证据的显式权限模型。
