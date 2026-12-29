# @morning-start/dsh-context-dsh-adapter

Private source module for the DSH host layer of the context engineering suite.

- `src/context.ts`: the structural DSH plugin context, service lookup/provide and tool registry types.
- `src/dsh-payload.ts`: DSH pre-step payload/decision decoding and session event readers.
- `src/model.ts`, `src/usage.ts`: DSH model and token-meter ports.
- `src/compression/*`: session range planning (token tail, host checkpoint boundary), native compaction handoff/epoch, digest replacement, bookmarks and the `contextCompression` service.
- `src/rows/*`: the DSH host row entries for core, compression, memory, provider and tool-output.
- `src/tools.ts`: DSH tool definitions for `context_retrieve` and `context_search`.

No core package imports this module. It is carried inside the single published package and exposed by `@morning-start/dsh-context-engineering/dsh`; the row entries are the same package's `./core`, `./compression`, `./memory`, `./provider` and `./tool-output` subpaths.
