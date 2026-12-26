# @morning-start/dsh-context-compression-sdk

压缩算法作者面向的契约 SDK：

- `CompressionAlgorithm` / `defineCompressionAlgorithm` / `validateCompressionAlgorithm`
- `SettingsSchema` 与 `normalizeSettings` / `validateSettings`
- `runCompressionAlgorithm`：把算法调用收敛成 `{ ok: true, result } | { ok: false, reason, message }`，不向外抛错
- `CompressionPorts`：算法唯一可以依赖的模型端口 `model.complete(prompt)`

边界：不 import 宿主、不 import 引擎、不含内置算法。

## 示例

```ts
import { defineCompressionAlgorithm } from '@morning-start/dsh-context-compression-sdk'

export const keepRecent = defineCompressionAlgorithm({
  id: 'keep-recent',
  version: 1,
  title: 'Keep recent messages',
  deterministic: true,
  usesModel: false,
  settings: { fields: { keepRecent: { type: 'number', default: 4, min: 0, max: 100 } } },
  run({ messages, settings }) {
    const keep = Number(settings?.keepRecent ?? 4)
    const drop = messages.slice(0, Math.max(0, messages.length - keep))
    return {
      digest: drop.map((m) => `- #${m.seq} ${m.text.slice(0, 120)}`).join('\n'),
      replacedSeqs: drop.map((m) => m.seq),
      keptSeqs: messages.slice(drop.length).map((m) => m.seq),
    }
  },
})
```
