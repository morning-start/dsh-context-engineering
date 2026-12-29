# 0021 · Provider `tools.deny` 执行与生命周期绑定

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：继续迁移 Provider 的 `tools.deny`（承接 [0020](0020-provider-direct-runtime.md) 只声明未执行的部分）。
- 关系：Provider service 现在把 manifest `tools.deny` 转成 host `tools.restrict({deny})` 的约束，随 provider start/stop/sweep/unregister 更新；仍不做 per-session/per-project 工具隔离。

## 1. 行为

### 1.1 新选项

`CreateProviderServiceOptions.tools?: ProviderToolsApiLike`：

```ts
export interface ProviderToolsApiLike {
  restrict?(constraint: { readonly deny: readonly string[] }): (() => void) | undefined
}
```

Provider plugin index 通过 `getService(ctx, 'tools')` 取 host tools 服务并传入；无 tools/restrict 时 provider 仍照常启动，只是不应用限制。

### 1.2 约束合成

`refreshRestrictions()`：

- 从 `lifecycle.snapshot()` 取当前 state=`ready` 的 provider id；
- 对每个 ready pack，读取 `manifest.tools.deny`，转成 `mcp__<providerId>__<toolName>`（与 lighten 命名一致）；
- 去重后按字典序排序，形成一个合并 deny 列表，用单个 `tools.restrict({deny})` 应用；
- 保存 disposer；deny key 未变时不重复调用；
- key 变时先 dispose 旧约束，再应用新约束，再更新 key；
- deny 为空时只 dispose，不调用 restrict；
- restrict 不可用/抛错不会让 provider 启动失败（和 lighten 的 warn-and-continue 语义一致，service 无 logger 因此静默）。

### 1.3 绑定时机

- `startProvider`：`ensureStarted` 完成后 refresh（provider 失败/未 ready 不加入 deny）。
- `stopProvider`：stop 后 refresh。
- `stopAll`：全部 stop 后 refresh。
- `idleSweep`：清理后 refresh。
- `unregisterProvider`：移除后 refresh（去掉已不在 registry 的约束）。
- 服务没有额外 dispose；插件 effect 的 `stopAll` 会清空约束。

### 1.4 内置 context-mode

`builtins.ts` 在 [0020](0020-provider-direct-runtime.md) 已声明 `tools: { deny: ['ctx_upgrade','ctx_doctor'] }`；本轮起当 context-mode ready 时，会给 host 传入：

```
mcp__context-mode__ctx_doctor
mcp__context-mode__ctx_upgrade
```

## 2. 修改文件

- `packages/context-provider/src/service.ts`：ProviderToolsApiLike、options.tools、disposeRestriction/deniedKey、refreshRestrictions，接入所有生命周期变更入口。
- `packages/context-provider/src/index.ts`：getService('tools')，传入 createProviderService。
- `packages/context-provider/test/provider.test.mjs`：新增工具限制合并/停止释放测试。
- 文档：本文件、README、migration-status。

## 3. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **143 tests / 0 fail**（142 + 1）；provider 包 **14 pass / 0 fail**。
- 新测试：
  - alpha（deny t1,t2）ready → 应用 `['mcp__alpha__t1','mcp__alpha__t2']`；
  - beta（deny t3）ready → 合并 `['mcp__alpha__t1','mcp__alpha__t2','mcp__beta__t3']`，旧 disposer 调用 1 次；
  - stop alpha → 仅剩 `['mcp__beta__t3']`，旧 disposer 累计 2；
  - stop beta → 空，dispose 累计 3，不再调用 restrict。
- 既有 provider 13 项测试（含 direct runtime/启动时机/skills）保持通过。
- 本轮无 UI 变化，未重启沙盒；上一轮 23 卡 CDP 保持有效。

## 4. 已知边界 / 后续

- 只在 host 根 `tools` 服务上应用合并 deny；**没有 per-session/per-project 隔离**。当前 bundle 的 provider lifecycle 也仍是 provider id 单实例，不是每 session 独立实例。
- 不隐藏已停止/未启用 provider 的工具，也不做项目可见工具的 allow-list（lighten 的 session/project `refreshRestrictions` 还有 own/all-instance/prefix 过滤）。
- restrict 失败静默；没有把限制状态显示到 Provider UI/status。
- 仍未迁：direct runtime Settings/HTTP 控件与 probe 保存、bootstrap、session/project 多实例策略、Context Mode 工具管线/hook、默认 host embedding/rerank 适配器与写侧 importance。
