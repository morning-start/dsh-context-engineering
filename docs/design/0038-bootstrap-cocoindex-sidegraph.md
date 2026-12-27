# 0038 · Bootstrap 定义补齐：CocoIndex Code 与 Sidegraph

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补齐 [0037](0037-provider-bootstrap-core.md) 后 bootstrap 剩余的两个内置定义。
- 关系：bootstrap core/gated 机制沿用 0037；无 UI 变更。

## 1. CocoIndex Code（gated）

定义 id `cocoindex-code`：

- probe：`.cocoindex_code/settings.yml` 与 `.cocoindex_code/target_sqlite.db` 都存在。
- setup：
  1. 若 settings 不存在：`uvx --from cocoindex-code[full]==0.2.45 ccc init`，cwd root，env `COCOINDEX_DISABLE_USAGE_TRACKING=1`，timeout 10 分钟；缺 uvx → needs-install（安装 uv/uvx 提示）；失败/无 settings → failed。
  2. 追加项目 `.gitignore` `.cocoindex_code/`（已有则不写）。
  3. `uvx ... ccc index`，timeout 15 分钟；缺 uvx → needs-install；失败但 target_sqlite.db 已存在 → ready +「刷新失败，继续使用已有索引」警告；否则 failed。
  4. 验证 target_sqlite.db；成功 ready。
- 内置 cocoindex-code manifest 增 `bootstrap:'cocoindex-code'`；gated=true → provider MCP 在 bootstrap ready 前不启动（0037 pre-step 逻辑自动适用）。

## 2. Sidegraph（gated）

定义 id `sidegraph`：

- probe：`.sidegraph` 与 `graphify-out/graph.json` 都存在。
- setup：
  1. `graphify update .`，cwd root，env `GRAPHIFY_NO_AUTO_REFRESH=1`，timeout 10 分钟；缺 graphify → needs-install command `uv tool install "graphifyy==0.9.90"`；失败但 graph.json 已存在 → 继续并加 warning；否则 failed。
  2. 追加 `.gitignore` `graphify-out/`。
  3. 若 `.sidegraph` 不存在：`uvx --from sidegraph==0.41.0 --python 3.13 sidegraph-init --no-hooks --no-settings`，timeout 5 分钟；缺 uvx → needs-install；失败 → failed。
  4. 验证 `.sidegraph` 与 graph.json 都存在；成功 ready（可带 update warning）。
- 内置 sidegraph manifest 增 `bootstrap:'sidegraph'`；gated=true。
- 未做 git 仓库检查（lighten 要求 git），仅固定命令与 marker 验证。

## 3. Gitignore 助手

bootstrap.ts 新增 `ensureGitignoreEntry(root, entry)`：

- 读取 root/.gitignore，检查等价行 `entry` 或 `/entry`；
- 不存在时在保留原内容/结尾无换行处理前提下追加一行；
- 写失败静默（后续 marker 验证仍决定 ready/failed）。

## 4. 修改文件

- `packages/context-provider/src/bootstrap.ts`：ensureGitignoreEntry；cocoindex-code、sidegraph definitions。
- `packages/context-provider/src/builtins.ts`：cocoindex-code / sidegraph manifest bootstrap 字段。
- `packages/context-provider/test/provider.test.mjs`：CocoIndex/Sidegraph bootstrap 测试（fake exec 创建 markers、env、gitignore、calls）。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **157 tests / 0 fail**（156 + 1）；provider **20 pass / 0 fail**。
- 新测试：
  - CocoIndex temp root fake exec：init 创建 settings、index 创建 target；两次调用（init/index）且 env `COCOINDEX_DISABLE_USAGE_TRACKING=1`；`.gitignore` 追加 `.cocoindex_code/`；isGated=true；
  - Sidegraph temp root fake exec：graphify 创建 graph.json、uvx 创建 .sidegraph；调用顺序 `['graphify','uvx']`；`.gitignore` 追加 `graphify-out/`；ready。
- 既有 bootstrap/生命周期测试保持通过。
- 无 UI 变更，未重启沙盒。

## 6. 边界 / 后续

- 未做 bootstrap UI/状态/重试/cancel、安装授权问答、TTL refresh。
- CodeGraph/ Sidegraph 未按最近 `.git` 根解析；CocoIndex/Sidegraph 未检查 git/root 标记（只跑固定命令与 marker）。
- 仍待真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启。
