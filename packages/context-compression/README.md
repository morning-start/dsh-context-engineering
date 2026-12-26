# @morning-start/dsh-context-compression

Context Suite 的 row 2，提供 `contextCompression` 服务：

- `CompressionAlgorithmRegistry`：校验 + 去重 + 选择（优先指定 id，否则第一个注册的）
- `CompressionPolicy`：`enabled` / `triggerRatio`（默认 0.35）/ `cooldownMs`（默认 60000）/ `targetRatio`（默认 0.5）
- `evaluateCompressionPolicy`：undefined usage → 不压缩（不猜）；低于阈值 → below-trigger；冷却 → cooldown
- 内置算法 `window-digest` v1：确定性、不调模型；把最老的若干条折成 bullet digest，保留最近 `keepRecent` 条原文
- `CompressionEngine`：`compress()` 走算法并校验结果（空 digest、未知 seq 均判失败）；`plan()` 是自动路径的完整决策
- single-writer：`claimWriter()` / `releaseWriter()` 通过 `contextCore.writers` 占用压缩 writer

## 当前未接线

**尚未**注册 `agent/pre-step` phase、**尚未**调用 `session.append(..., { surfaceOp: { op: 'replace', ... } })` 做真实历史替换，也**尚未**注册工具。这部分要等从 `dsh-context-forge` 迁移 `plugin/pre-step.mjs` + 会话状态存储后再接上；在接上之前本包不会自动改动任何会话。

配置：`{ policy?: Partial<CompressionPolicy>, algorithmId?: string }`。
