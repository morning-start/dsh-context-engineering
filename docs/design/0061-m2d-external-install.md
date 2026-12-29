# 0061 · M2d：外部安装验证与 npm 发布阻塞

- 日期：2026-12-28
- 状态：外部安装路径已验证；真实 npm publish 阻塞
- 范围：用真实 tarball 安装 `context-sdk`，在其上构建一个独立策略包并跑 loader/core；检查 npm 首次发布与 Trusted Publisher 条件。

> 后续决定（2026-12-29）：发布路线改为单包 `@morning-start/dsh-context-engineering`；`context-sdk` 不再单独发布，外部策略包从 bundle 的 `./sdk` 导入。本文的独立 SDK tarball 安装证据保留为历史，见 [0076-single-package-bundle.md](0076-single-package-bundle.md)。

## 1. 外部安装路径

打包：

```text
pnpm --filter @morning-start/dsh-context-sdk pack --pack-destination tmp
→ morning-start-dsh-context-sdk-0.1.0.tgz
```

tarball 包含 `dist/index.js`、`dist/index.d.ts`、`dist/index.js.map`、`package.json`、`README.md`、`src/index.ts`。

然后建了一个仓库外策略包：

```json
{
  "name": "community-context-redact",
  "type": "module",
  "dependencies": {
    "@morning-start/dsh-context-sdk": "file:../morning-start-dsh-context-sdk-0.1.0.tgz"
  }
}
```

安装并运行：

```text
npm install
→ added 1 package in 568ms

node verify.mjs
→ EXTERNAL_STRATEGY_OK ids=community-token-redaction content=token=***
```

这证明：策略包可以只依赖已安装的 `context-sdk`，不需要本仓库源码；`context-core` 通过 `strategyPackages` 加载它，`strategySettingsById` 的参数也生效。

## 2. 真实 npm 发布状态

检查：

```text
state @morning-start/dsh-context-sdk 0.1.0
→ state: absent
→ root: 404
→ version-endpoint: 404
```

发布条件检查：

```text
git remote -v        # 无输出
.github/workflows    # 不存在
```

当前仓库只有本地 git，没有 GitHub remote，也没有 release workflow。`npm-publish` 的首次发布流程要求“发包 + 配置 Trusted Publisher”两半都做完；没有仓库/ workflow，就无法配 Trusted Publisher。因此本轮**没有执行 npm publish，也没有创建 trust**。

## 3. 发布前仍需

1. 给仓库配置 GitHub remote，确认 `owner/repo`；
2. 添加 SDK 的 release workflow（例如 `.github/workflows/release.yml`），并在 `sdk/context-sdk/package.json` 补 `repository`；
3. 登录 npm（网页授权 / 2FA）；
4. 执行 `npm-publish` 的 `first-release`：本地发 0.1.0 + 配 Trusted Publisher；
5. 另做 `@morning-start/dsh-context-engineering` 的 bundle 发布策略：当前内部依赖仍是 `private` + `workspace:^`，不能直接把 bundle 发到 npm。

## 4. 结论

- 可发布 SDK 的外部安装路径已验证；
- 真实 registry 发布没有做，不是代码失败，而是缺少 GitHub remote/Trusted Publisher 目标；
- 后续先把仓库接到 GitHub，再继续 `first-release`。
