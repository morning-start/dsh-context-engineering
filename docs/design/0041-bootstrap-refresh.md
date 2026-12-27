# 0041 · Bootstrap TTL refresh（CodeGraph sync）

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0037](0037-provider-bootstrap-core.md) 后 bootstrap 的 TTL/refresh 与 CodeGraph sync。
- 关系：bootstrap service 记录 ready TTL；CodeGraph setup 根据 marker 在 init/sync 间选择；无 UI 变更。

## 1. TTL / refresh

`ProviderBootstrapOptions` 新增 `readyTtlMs`（默认 10 分钟；>=0 有效）。

`ensure(providerId, root)` 更新逻辑：

1. in-flight pending 复用；
2. existing record state=ready 且 `now()-updatedAt < readyTtlMs` → 直接返回旧 ready（不 probe/不重跑）；
3. 否则 probe marker：
   - markerReady 且 existing 不是 ready（首次或 failed 后已修复）→ 写 ready（updatedAt now）返回；
   - markerReady 且 existing 是 ready（TTL 过期）→ 继续跑 setup 作为刷新（下方 running 流程）；
   - marker 不存在 → 跑 setup（初始化）；
4. setup 结果写 record；失败/needs-install 与原来一致。
- 首轮 ensure 在 marker 已存在且没有旧 ready record 时直接返回 ready（不执行 setup）以保留旧行为。
- `now`/`readyTtlMs` 可注入，便于测试。

## 2. CodeGraph init / sync

CodeGraph setup：

- `hadIndex = exists(<root>/.codegraph)`；
- hadIndex → `codegraph sync <root>`（timeout 3 分钟）；
- 否则 → `codegraph init -y <root>`（timeout 5 分钟）；
- 命令缺失 → needs-install（同前）；
- sync 失败但 marker 仍存在 → ready + message「CodeGraph 同步失败，继续使用已有索引。」+ log；
- 其他失败/超时 → failed + log；
- 成功但 marker 缺失 → failed。
- 其他 definitions（Serena/CocoIndex/Sidegraph）未改 refresh 逻辑；它们的 setup 仍可在 TTL 过期后重跑（CocoIndex/Sidegraph gated）。

## 3. 修改文件

- `packages/context-provider/src/bootstrap.ts`：ProviderBootstrapOptions.readyTtlMs；ensure 的 TTL/probe/setup 分支；CodeGraph setup init/sync 选择与 sync 失败降级。
- `packages/context-provider/test/provider.test.mjs`：CodeGraph TTL refresh 测试（now 注入、ready 复用、TTL 过期 sync、sync 失败但 marker ready + warning）。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **159 tests / 0 fail**（158 + 1）；provider **22 pass**。
- 新测试：
  - now=1000/readyTtl=1000：首次 ensure init → ready；TTL 内再次 ensure 不执行新命令；now=2500 后 ensure → 调用 `['sync','c:/refresh-root']`（归一化 root），sync 失败但 marker 在 → ready + message 同步失败，仍不 failed。
- 既有 bootstrap/取消/实例/工具可见性测试保持通过。
- 无 UI 变更，未重启沙盒；上一轮 CDP 回归保持有效。

## 5. 边界 / 后续

- TTL 只在 ensure 被触发时检查；没有后台定时 refresh；ready 结果不在 TTL 内时直接返回旧 record，不 probe marker 是否被删。
- CodeGraph 仅 sync、不检查项目是否真正变化；其它 provider 的专门 refresh/降级未做；git root 仍为 cwd。
- 安装授权问答、Sidegraph/CocoIndex 的 git/root 标记检查、真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启仍未迁。
