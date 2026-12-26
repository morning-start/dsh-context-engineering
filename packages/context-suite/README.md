# @morning-start/dsh-context-suite

DeepSeek Harness 上下文工程套件的统一安装入口。

当前是最小 bundle 骨架：一个 Host row，`src/index.ts` 暂时不注册任何能力；后续会在这个 bundle 里挂载多个可独立启停的内部插件（压缩、记忆、Provider 等）。

## 开发

源码在 `src/`，编译产物在 `dist/`；宿主加载 `dist/index.js`。

```bash
pnpm install
pnpm --filter @morning-start/dsh-context-suite build
pnpm --filter @morning-start/dsh-context-suite typecheck
```

## 检查

```text
dsh_plugin_check <this directory>
dsh_project_check <this directory>
```

当前 `bundle:entry` 指向 `dist/index.js`；修改 bundle 结构后同步 `package.json` 和 `checks.json`。

## 范围

- 只做统一入口和编排，不在这里实现具体压缩/记忆算法；
- 内部插件后续按 `context-core`、`context-compression`、`context-memory`、`context-provider` 拆分；
- 第一阶段只使用 TypeScript。

## 安装

开发期只装沙盒；不要直接装进正在使用的宿主环境。
