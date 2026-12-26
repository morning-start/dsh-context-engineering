window.__ModuleLoader__.load({
  id: `@morning-start/dsh-context-suite`,
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'contextSuite'
    const inject = ['slots', 'locale']

    const zh = {
      title: 'Context Suite',
      subtitle: '压缩、记忆、Provider 与工具输出的统一状态与设置入口',
      refresh: '刷新',
      refreshing: '刷新中…',
      updated: '更新于',
      loading: '正在读取状态…',
      loadError: '读取状态失败',
      retry: '重试',
      conflicts: '检测到写入冲突',
      conflictHint: '以下插件与本套件争夺同一类写入器，建议只保留一侧启用。',
      noConflicts: '未检测到冲突插件。',
      services: '服务',
      present: '已就绪',
      missing: '缺失',
      required: '必需',
      phases: 'Phase 顺序',
      writers: 'Writer 占用',
      noWriters: '当前没有 writer 占用',
      compression: '压缩',
      algorithm: '算法',
      policy: '策略',
      runs: '最近压缩次数',
      memory: '记忆',
      claims: 'Claim 数量',
      algorithms: '算法数量',
      provider: 'Provider',
      idle: '空闲回收',
      providers: '已配置 Provider',
      noProviders: '未配置 Provider。可在插件配置的 providers 中启用内置清单。',
      toolOutput: '工具输出',
      interceptors: '拦截器',
      stats: '统计',
      hookEnabled: 'Hook 启用',
      contextModeEnabled: 'Context Mode 外置',
      activePlugins: '活动插件',
      configHint: '此页显示当前生效配置；开关会写入对应 Host row 的配置并触发重载，其他值请编辑 row 配置。',
      settings: '设置',
      settingsHint: '开关会写入对应 Host row 的配置；保存后该 row 会重载。',
      switches: '功能开关',
      health: '健康状态',
      healthReady: '就绪',
      healthDegraded: '需要处理',
      healthSummary: '服务就绪',
      featuresSummary: '功能启用',
      subsystems: '子系统状态',
      advanced: '高级：生效配置与运行状态',
      notAvailable: '未启用或服务缺失',
      lastRuns: '最近运行',
      configured: '已配置',
      ready: '就绪',
      panelHint: '本面板只读；全局开关与冲突处理请在「设置 → Context Suite」中修改。',
      openSettings: '打开设置',
      tabLabel: 'Context',
      usage: '上下文用量',
      usageUnavailable: '暂无会话用量数据',
      scope: '范围',
      lastRecall: '最近召回',
      lastExtract: '最近提取',
      hits: '命中',
      extracted: '抽取',
      noActivity: '暂无记录',
      lastRun: '最近一次',
      noRuns: '暂无运行记录',
      copyDiagnostics: '复制诊断',
      copied: '已复制',
      copyFailed: '复制失败',
      globalScope: '全局统计',
      sessionScope: '会话范围',
      compressionAuto: '自动压缩',
      memoryRecall: '记忆召回',
      memoryExtract: '回合结束提取记忆',
      toolOutputHook: '工具输出处理 Hook',
      enabled: '已启用',
      disabled: '已停用',
      saving: '保存中…',
      openInNewPage: '在新页面打开',
      saved: '已保存',
      disablePlugin: '禁用该插件',
      disabling: '正在禁用…',
      actionFailed: '操作失败',
      none: '无',
      yes: '是',
      no: '否',
      raw: '原始状态',
      status: '状态',
      viewDetails: '查看详情',
      back: '返回',
      runtimeDetails: '运行详情',
      system: '系统',
      introCompression: '折叠旧上下文，保留关键约束、失败线索与最近消息。',
      introMemory: '持久化规则、偏好与事实，在需要时按范围召回。',
      introProvider: '管理 MCP 与技能来源的启动、挂载和空闲回收。',
      introToolOutput: '拦截并压缩工具输出，支持大输出外置与文本替换。',
      introSystem: '查看服务、阶段、写入器和活动插件的全局诊断信息。',
      introUsage: '当前会话的上下文占用与最近一次计量。',
      providerConfigHint: 'Provider 清单在对应 Host row 的 providers 配置中维护。',
      configuration: '配置',
      save: '保存',
      triggerRatio: '触发阈值',
      targetRatio: '目标上下文比例',
      cooldownMs: '冷却时间 (ms)',
      recallLimit: '召回条数',
      recallBudgetTokens: '召回预算 (tokens)',
      truncateMaxChars: '截断字符上限',
      truncateMaxLines: '截断行数上限',
      idleMs: '空闲回收 (ms)',
      algorithmSetting: '默认压缩算法',
      scopeKey: '默认范围',
      memoryRecaller: '默认召回算法',
      defaultAlgorithm: '默认（不指定）',
      memoryExtractor: '默认提取算法',
      truncateMode: '截断模式',
      truncateHead: '保留头部',
      truncateTail: '保留尾部',
      truncateHeadTail: '保留头尾',
      recallPriority: '召回优先级',
      contextReplaceTriggerBytes: 'Context Mode 替换阈值 (bytes)',
      contextErrorPreviewChars: 'Context Mode 错误预览 (chars)',
    }
    const en = {
      title: 'Context Suite',
      subtitle: 'Unified status and settings entry for compression, memory, providers and tool output',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      updated: 'Updated',
      loading: 'Reading status…',
      loadError: 'Could not read status',
      retry: 'Retry',
      conflicts: 'Writer conflicts detected',
      conflictHint: 'These plugins compete with this suite for the same writer. Keep only one side enabled.',
      noConflicts: 'No conflicting plugins detected.',
      services: 'Services',
      present: 'ready',
      missing: 'missing',
      required: 'required',
      phases: 'Phase order',
      writers: 'Writer claims',
      noWriters: 'No writer claims',
      compression: 'Compression',
      algorithm: 'Algorithm',
      policy: 'Policy',
      runs: 'Recent runs',
      memory: 'Memory',
      claims: 'Claims',
      algorithms: 'Algorithms',
      provider: 'Provider',
      idle: 'Idle recycle',
      providers: 'Configured providers',
      noProviders: 'No providers configured. Add built-in ids to the row providers list.',
      toolOutput: 'Tool output',
      interceptors: 'Interceptors',
      stats: 'Stats',
      hookEnabled: 'Hook enabled',
      contextModeEnabled: 'Context Mode externalization',
      activePlugins: 'Active plugins',
      configHint: 'This page shows the effective values; switches write the Host row configuration and reload it, edit other values in the row config.',
      settings: 'Settings',
      settingsHint: 'Switches write the Host row configuration and reload that row.',
      switches: 'Feature switches',
      health: 'Health',
      healthReady: 'Ready',
      healthDegraded: 'Needs attention',
      healthSummary: 'Services ready',
      featuresSummary: 'Features enabled',
      subsystems: 'Subsystems',
      advanced: 'Advanced: effective configuration and runtime state',
      notAvailable: 'Not enabled or service missing',
      lastRuns: 'Recent runs',
      configured: 'configured',
      ready: 'ready',
      panelHint: 'This panel is read-only. Edit global switches and conflicts in Settings → Context Suite.',
      openSettings: 'Open settings',
      tabLabel: 'Context',
      usage: 'Context usage',
      usageUnavailable: 'No session usage data',
      scope: 'Scope',
      lastRecall: 'Last recall',
      lastExtract: 'Last extract',
      hits: 'hits',
      extracted: 'claims',
      noActivity: 'no activity',
      lastRun: 'Last run',
      noRuns: 'No runs yet',
      copyDiagnostics: 'Copy diagnostics',
      copied: 'Copied',
      copyFailed: 'Copy failed',
      globalScope: 'Global',
      sessionScope: 'Session',
      compressionAuto: 'Auto compression',
      memoryRecall: 'Memory recall',
      memoryExtract: 'Extract claims at turn end',
      toolOutputHook: 'Tool-output Hook',
      enabled: 'Enabled',
      disabled: 'Disabled',
      saving: 'Saving…',
      openInNewPage: 'Open in new page',
      saved: 'Saved',
      disablePlugin: 'Disable plugin',
      disabling: 'Disabling…',
      actionFailed: 'Action failed',
      none: 'none',
      yes: 'yes',
      no: 'no',
      raw: 'Raw status',
      status: 'Status',
      viewDetails: 'View details',
      back: 'Back',
      runtimeDetails: 'Runtime details',
      system: 'System',
      introCompression: 'Fold older context while keeping constraints, failure clues and recent messages.',
      introMemory: 'Persist rules, preferences and facts and recall them by scope when needed.',
      introProvider: 'Manage startup, mounting and idle recycling of MCP and skill sources.',
      introToolOutput: 'Intercept and compact tool output, with externalized large results and text replacement.',
      introSystem: 'Inspect services, phases, writers and active plugins for global diagnostics.',
      introUsage: 'Context occupancy and the latest measurement for this session.',
      providerConfigHint: 'Provider entries live in the providers config of the related Host row.',
      configuration: 'Configuration',
      save: 'Save',
      triggerRatio: 'Trigger ratio',
      targetRatio: 'Target ratio',
      cooldownMs: 'Cooldown (ms)',
      recallLimit: 'Recall limit',
      recallBudgetTokens: 'Recall budget (tokens)',
      truncateMaxChars: 'Max chars',
      truncateMaxLines: 'Max lines',
      idleMs: 'Idle recycle (ms)',
      algorithmSetting: 'Default compression algorithm',
      scopeKey: 'Default scope',
      memoryRecaller: 'Default recaller',
      defaultAlgorithm: 'Default (unset)',
      memoryExtractor: 'Default extractor',
      truncateMode: 'Truncate mode',
      truncateHead: 'Keep head',
      truncateTail: 'Keep tail',
      truncateHeadTail: 'Keep head and tail',
      recallPriority: 'Recall priority',
      contextReplaceTriggerBytes: 'Context Mode replace threshold (bytes)',
      contextErrorPreviewChars: 'Context Mode error preview (chars)',
    }

    const styles = {
      root: { display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '960px', padding: '4px 4px 28px', color: 'var(--dsw-alias-label-primary, inherit)', fontSize: '13px', lineHeight: 1.5 },
      header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px' },
      titleRow: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      title: { margin: 0, fontSize: '20px', fontWeight: 600 },
      version: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #777)', border: '1px solid var(--dsw-alias-border-l2, #ccc)', borderRadius: '999px', padding: '1px 8px' },
      subtitle: { margin: '3px 0 0', color: 'var(--dsw-alias-label-secondary, #777)', fontSize: '12px' },
      card: { border: '1px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, #d5d5d5))', background: 'var(--dsw-alias-settings-card-fill, transparent)', borderRadius: 'var(--dsw-radius-md, 10px)', padding: '14px 16px' },
      sectionTitle: { margin: '0 0 10px', fontSize: '13px', fontWeight: 600 },
      muted: { color: 'var(--dsw-alias-label-secondary, #777)', fontSize: '12px' },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' },
      service: { border: '1px solid var(--dsw-alias-border-l2, #d5d5d5)', borderRadius: 'var(--dsw-radius-sm, 8px)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '4px' },
      row: { display: 'flex', alignItems: 'center', gap: '8px' },
      dot: { width: '8px', height: '8px', borderRadius: '50%', flex: '0 0 auto' },
      ok: { color: 'var(--dsw-alias-state-success-primary, #1a7f37)' },
      bad: { color: 'var(--dsw-alias-state-error-primary, #c0392b)' },
      warn: { border: '1px solid var(--dsw-alias-state-error-primary, #c0392b)', background: 'color-mix(in srgb, var(--dsw-alias-state-error-primary, #c0392b) 8%, transparent)', borderRadius: 'var(--dsw-radius-md, 10px)', padding: '12px 14px' },
      warningLine: { color: 'var(--dsw-alias-state-error-primary, #c0392b)', fontSize: '12px', marginTop: '4px' },
      chip: { display: 'inline-block', padding: '2px 8px', margin: '0 6px 6px 0', borderRadius: '999px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', fontSize: '11px' },
      button: { padding: '5px 12px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: '12px' },
      table: { width: '100%', borderCollapse: 'collapse', fontSize: '12px' },
      td: { padding: '4px 8px 4px 0', verticalAlign: 'top' },
      tdValue: { padding: '4px 0', verticalAlign: 'top', wordBreak: 'break-word' },
      pre: { margin: '6px 0 0', padding: '10px', borderRadius: '8px', background: 'var(--dsw-alias-bg-layer-1, rgba(127,127,127,0.08))', fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)', fontSize: '11px', overflow: 'auto', maxHeight: '260px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
      summary: { cursor: 'pointer', fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #777)' },
      providerRow: { padding: '5px 0', borderTop: '1px solid var(--dsw-alias-border-l2, #e2e2e2)' },
      settingRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid var(--dsw-alias-border-l2, #e2e2e2)' },
      conflictRow: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' },
      smallButton: { padding: '3px 9px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: '11px', flexShrink: 0 },
      healthCard: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' },
      healthValues: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '12px' },
      viewRoot: { display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '960px', margin: '0 auto', padding: '24px 20px 40px', color: 'var(--dsw-alias-label-primary, inherit)', fontSize: '13px', lineHeight: 1.5 },
      mono: { fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)', fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #777)' },
      errorRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' },
      cardGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '12px', alignItems: 'stretch' },
      contextCard: { ...{ border: '1px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, #d5d5d5))', background: 'var(--dsw-alias-settings-card-fill, transparent)', borderRadius: 'var(--dsw-radius-md, 10px)' }, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' },
      cardButton: { border: 'none', background: 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', minWidth: 0 },
      cardHeader: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' },
      cardTitle: { fontSize: '14px', fontWeight: 600, lineHeight: 1.35 },
      cardIntro: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #777)', lineHeight: 1.5 },
      cardSummary: { display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12px', lineHeight: 1.45 },
      cardFooter: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '2px', fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #777)' },
      cardConfig: { borderTop: '1px solid var(--dsw-alias-border-l2, #e2e2e2)', padding: '2px 16px 10px', display: 'flex', flexDirection: 'column' },
      statusText: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #777)', whiteSpace: 'nowrap', flexShrink: 0 },
      detailView: { display: 'flex', flexDirection: 'column', gap: '12px' },
      detailNav: { display: 'flex', alignItems: 'center', gap: '8px' },
      detailIntro: { fontSize: '13px', color: 'var(--dsw-alias-label-secondary, #777)', lineHeight: 1.55, marginTop: '8px' },
      input: { width: '92px', padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', background: 'transparent', color: 'inherit', fontSize: '12px', fontFamily: 'inherit' },
    }

    function json(value, fallback) {
      try {
        return JSON.stringify(value ?? fallback, null, 2)
      } catch {
        return String(value)
      }
    }

    function errorText(error) {
      return error && typeof error.message === 'string' ? error.message : String(error)
    }

    function Dot({ tone }) {
      return h('span', { style: { ...styles.dot, background: tone === 'ok' ? styles.ok.color : tone === 'bad' ? styles.bad.color : 'var(--dsw-alias-label-tertiary, #999)' } })
    }

    function ServiceCard({ service, t }) {
      const present = service.present === true
      return h('div', { style: styles.service },
        h('div', { style: styles.row },
          h(Dot, { tone: present ? 'ok' : 'bad' }),
          h('strong', null, service.id),
          h('span', { style: { ...styles.muted, marginLeft: 'auto' } }, service.version ? `v${service.version}` : ''),
        ),
        h('div', { style: styles.muted }, present ? t('present') : t('missing')),
        service.required ? h('div', { style: styles.muted }, t('required')) : null,
      )
    }

    function KV({ label, children }) {
      return h('tr', null,
        h('td', { style: { ...styles.td, color: 'var(--dsw-alias-label-secondary, #777)', width: '150px' } }, label),
        h('td', { style: styles.tdValue }, children),
      )
    }

    function SettingRow({ label, value, busy, disabled, onToggle, t, hint }) {
      const style = value
        ? { ...styles.button, borderColor: 'var(--dsw-alias-state-success-primary, #1a7f37)', color: 'var(--dsw-alias-state-success-primary, #1a7f37)' }
        : styles.button
      return h('div', { style: styles.settingRow },
        h('div', null,
          h('div', null, label),
          hint ? h('div', { style: styles.muted }, hint) : null,
        ),
        h('button', {
          type: 'button',
          style,
          disabled: disabled || busy,
          onClick: onToggle,
          'aria-pressed': value,
          'aria-label': `${label}: ${busy ? t('saving') : value ? t('enabled') : t('disabled')}`,
        }, busy ? t('saving') : value ? t('enabled') : t('disabled')),
      )
    }

    function NumberSetting({ label, value, min, max, step, integer, busy, disabled, onSave, t }) {
      const [draft, setDraft] = useState(value === undefined || value === null ? '' : String(value))
      useEffect(() => {
        setDraft(value === undefined || value === null ? '' : String(value))
      }, [value])
      const parsed = Number(draft)
      const valid = draft.trim() !== '' &&
        Number.isFinite(parsed) &&
        parsed >= min &&
        parsed <= max &&
        (!integer || Number.isInteger(parsed))
      return h('div', { style: styles.settingRow },
        h('div', { style: { minWidth: 0 } },
          h('div', null, label),
          h('div', { style: styles.muted }, `${min}–${max}`),
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 } },
          h('input', {
            type: 'number',
            value: draft,
            min,
            max,
            step: step ?? 1,
            disabled: disabled || busy,
            style: styles.input,
            'aria-label': label,
            onChange: (event) => setDraft(event.target.value),
          }),
          h('button', {
            type: 'button',
            style: styles.smallButton,
            disabled: disabled || busy || !valid,
            onClick: () => onSave(parsed),
          }, busy ? t('saving') : t('save')),
        ),
      )
    }

    function SelectSetting({ label, value, options, busy, disabled, onSave, t }) {
      const [draft, setDraft] = useState(value ?? '')
      useEffect(() => {
        setDraft(value ?? '')
      }, [value])
      const allowEmpty = options.some((option) => option.value === '')
      return h('div', { style: styles.settingRow },
        h('div', { style: { minWidth: '96px', flex: '1 1 96px' } }, h('div', null, label)),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 } },
          h('select', {
            value: draft,
            disabled: disabled || busy,
            style: { ...styles.input, width: '240px', maxWidth: '60vw' },
            'aria-label': label,
            onChange: (event) => setDraft(event.target.value),
          }, options.map((option) => h('option', { key: option.value, value: option.value }, option.label))),
          h('button', {
            type: 'button',
            style: styles.smallButton,
            disabled: disabled || busy || (!allowEmpty && draft === ''),
            onClick: () => onSave(draft),
          }, busy ? t('saving') : t('save')),
        ),
      )
    }

    function TextSetting({ label, value, maxLength, busy, disabled, onSave, t }) {
      const [draft, setDraft] = useState(value ?? '')
      useEffect(() => {
        setDraft(value ?? '')
      }, [value])
      const trimmed = draft.trim()
      const valid = trimmed !== '' && !/\s/.test(trimmed) && trimmed.length <= maxLength
      return h('div', { style: styles.settingRow },
        h('div', { style: { minWidth: '96px', flex: '1 1 96px' } },
          h('div', null, label),
          h('div', { style: styles.muted }, `≤ ${maxLength}`),
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 } },
          h('input', {
            type: 'text',
            value: draft,
            maxLength,
            disabled: disabled || busy,
            style: { ...styles.input, width: '160px', maxWidth: '48vw' },
            'aria-label': label,
            onChange: (event) => setDraft(event.target.value),
          }),
          h('button', {
            type: 'button',
            style: styles.smallButton,
            disabled: disabled || busy || !valid,
            onClick: () => onSave(trimmed),
          }, busy ? t('saving') : t('save')),
        ),
      )
    }

    function ErrorBanner({ error, t, onRetry }) {
      return h('div', { style: styles.errorRow },
        h('span', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
        h('button', { type: 'button', style: styles.smallButton, onClick: onRetry }, t('retry')),
      )
    }

    function SurfaceHeader({ t, title, subtitle, version, at, loading, onRefresh, actions }) {
      return h('div', { style: styles.header },
        h('div', { style: { minWidth: '96px', flex: '1 1 96px' } },
          h('div', { style: styles.titleRow },
            h('h1', { style: styles.title }, title),
            version !== undefined && version !== null && version !== '' ? h('span', { style: styles.version }, `v${version}`) : null,
          ),
          subtitle ? h('p', { style: styles.subtitle }, subtitle) : null,
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flexShrink: 0 } },
          at !== null ? h('span', { style: styles.muted }, `${t('updated')} ${at.toLocaleTimeString()}`) : null,
          ...(actions ?? []),
          h('button', { type: 'button', style: styles.button, disabled: loading, onClick: () => { void onRefresh() } }, loading ? t('refreshing') : t('refresh')),
        ),
      )
    }

    function HealthCard({ t, services, features, conflicts, needsAttention }) {
      const readyCount = services.filter((service) => service.present === true).length
      const enabledCount = features.filter((feature) => feature && feature.enabled === true).length
      const availableCount = features.filter((feature) => feature && feature.available === true).length
      return h('section', { style: { ...styles.card, ...styles.healthCard } },
        h('div', null,
          h('h2', { style: styles.sectionTitle }, t('health')),
          h('div', { style: needsAttention ? styles.warningLine : styles.muted }, needsAttention ? t('healthDegraded') : t('healthReady')),
        ),
        h('div', { style: styles.healthValues },
          h('span', null, `${t('healthSummary')}: ${readyCount}/${services.length}`),
          h('span', null, `${t('featuresSummary')}: ${enabledCount}/${availableCount}`),
          h('span', { style: needsAttention ? styles.warningLine : styles.ok }, `${t('conflicts')}: ${conflicts.length}`),
        ),
      )
    }

    function ContextCard({ model, t, onOpen }) {
      const openLabel = t('viewDetails')
      return h('div', { style: styles.contextCard, 'data-suite-card': model.id },
        h('button', {
          type: 'button',
          style: styles.cardButton,
          'aria-label': `${model.title} — ${openLabel}`,
          onClick: onOpen,
        },
          h('div', { style: styles.cardHeader },
            h('div', { style: { ...styles.row, minWidth: 0 } },
              h(Dot, { tone: model.tone }),
              h('strong', { style: styles.cardTitle }, model.title),
            ),
            h('span', { style: styles.statusText }, model.status),
          ),
          h('div', { style: styles.cardIntro }, model.intro),
          model.summary && model.summary.length > 0
            ? h('div', { style: styles.cardSummary }, model.summary.map((line, index) => h('div', { key: index }, line)))
            : null,
          h('div', { style: styles.cardFooter },
            h('span', { style: styles.muted }, openLabel),
            h('span', { 'aria-hidden': 'true' }, '→'),
          ),
        ),
        model.config ? h('div', { style: styles.cardConfig }, model.config) : null,
      )
    }

    function CapabilityDetail({ model, t, onBack, detailHref }) {
      return h('div', { style: styles.detailView },
        h('div', { style: styles.detailNav },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('button', { type: 'button', style: styles.smallButton, onClick: onBack }, `← ${t('back')}`),
            detailHref
              ? h('a', {
                  href: detailHref,
                  target: '_blank',
                  rel: 'noreferrer',
                  style: { ...styles.smallButton, textDecoration: 'none', color: 'inherit', display: 'inline-flex', alignItems: 'center' },
                }, t('openInNewPage'))
              : null,
          ),
        ),
        h('section', { style: styles.card },
          h('div', { style: styles.cardHeader },
            h('div', { style: { ...styles.row, minWidth: 0 } },
              h(Dot, { tone: model.tone }),
              h('h2', { style: { ...styles.sectionTitle, margin: 0 } }, model.title),
            ),
            h('span', { style: styles.statusText }, model.status),
          ),
          h('div', { style: styles.detailIntro }, model.intro),
          model.summary && model.summary.length > 0
            ? h('div', { style: { ...styles.cardSummary, marginTop: '8px' } }, model.summary.map((line, index) => h('div', { key: index }, line)))
            : null,
        ),
        model.settings ? h('section', { style: styles.card },
          h('h2', { style: styles.sectionTitle }, t('configuration')),
          model.settings,
        ) : null,
        model.detail ? h('section', { style: styles.card },
          h('h2', { style: styles.sectionTitle }, t('runtimeDetails')),
          model.detail,
        ) : null,
        model.raw !== undefined ? h('details', { style: { ...styles.card, display: 'block' } },
          h('summary', { style: styles.summary }, t('raw')),
          h('pre', { style: styles.pre }, json(model.raw, null)),
        ) : null,
      )
    }

    function buildOverviewModels(data, t, options = {}) {
      const configs = options.configs && typeof options.configs === 'object' ? options.configs : {}
      const services = Array.isArray(data.services) ? data.services : []
      const conflicts = Array.isArray(data.conflicts) ? data.conflicts : []
      const writers = Array.isArray(data.writers) ? data.writers : []
      const details = asRecord(data.details) || {}
      const phases = Array.isArray(details.phases) ? details.phases : []
      const compression = asRecord(details.compression)
      const memory = asRecord(details.memory)
      const provider = asRecord(details.provider)
      const toolOutput = asRecord(details.toolOutput)
      const activePlugins = Array.isArray(data.activePlugins) ? data.activePlugins : []
      const providerRows = provider && Array.isArray(provider.providers) ? provider.providers : []
      const interceptors = toolOutput && Array.isArray(toolOutput.interceptors) ? toolOutput.interceptors : []
      const stats = toolOutput && asRecord(toolOutput.stats)
      const toolConfig = toolOutput && asRecord(toolOutput.config)
      const memoryConfig = memory && asRecord(memory.config)
      const features = Array.isArray(data.features)
        ? data.features
        : [
            { id: 'compression.auto', enabled: !!(compression && compression.policy && compression.policy.enabled === true), available: compression !== null },
            { id: 'memory.recall', enabled: !!(memoryConfig && memoryConfig.recallEnabled === true), available: memory !== null },
            { id: 'memory.extract', enabled: !!(memoryConfig && memoryConfig.extractOnTurnEnd === true), available: memory !== null },
            { id: 'toolOutput.hook', enabled: !!(toolConfig && toolConfig.hook && toolConfig.hook.enabled === true), available: toolOutput !== null },
          ]
      const featureEnabled = (id, fallback) => {
        const found = features.find((entry) => entry && entry.id === id)
        return found && typeof found.enabled === 'boolean' ? found.enabled : fallback
      }
      const compressionAuto = !!(compression && compression.policy && compression.policy.enabled === true)
      const memoryRecall = !!(memoryConfig && memoryConfig.recallEnabled === true)
      const memoryExtract = !!(memoryConfig && memoryConfig.extractOnTurnEnd === true)
      const hookEnabled = !!(toolConfig && toolConfig.hook && toolConfig.hook.enabled === true)
      const compressionAutoOn = featureEnabled('compression.auto', compressionAuto)
      const memoryRecallOn = featureEnabled('memory.recall', memoryRecall)
      const memoryExtractOn = featureEnabled('memory.extract', memoryExtract)
      const hookEnabledOn = featureEnabled('toolOutput.hook', hookEnabled)
      const providerReadyCount = providerRows.filter((entry) => entry.state === 'ready').length
      const memoryAlgorithmCount = memoryAlgorithmCountOf(memory)
      const compressionAlgorithm = compressionAlgorithmOf(compression)
      const models = []

      models.push({
        id: 'compression',
        title: t('compression'),
        intro: t('introCompression'),
        tone: compression === null ? 'bad' : compressionAutoOn ? 'ok' : 'none',
        status: compression === null ? t('notAvailable') : compressionAutoOn ? t('enabled') : t('disabled'),
        summary: compression === null
          ? []
          : [
              `${t('algorithm')}: ${compressionAlgorithm ?? t('none')}`,
              `${t('runs')}: ${Array.isArray(compression.runs) ? compression.runs.length : 0}`,
            ],
        detail: compression === null
          ? h('div', { style: styles.muted }, t('notAvailable'))
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
              h('table', { style: styles.table }, h('tbody', null,
                h(KV, { label: t('algorithm') }, compressionAlgorithm ?? t('none')),
                h(KV, { label: t('runs') }, String(Array.isArray(compression.runs) ? compression.runs.length : 0)),
              )),
              compression.policy ? h('pre', { style: styles.pre }, json(compression.policy, null)) : null,
            ),
        raw: compression ?? undefined,
        ...(configs.compression !== undefined ? { config: configs.compression } : {}),
      })

      models.push({
        id: 'memory',
        title: t('memory'),
        intro: t('introMemory'),
        tone: memory === null ? 'bad' : memoryRecallOn || memoryExtractOn ? 'ok' : 'none',
        status: memory === null ? t('notAvailable') : memoryRecallOn || memoryExtractOn ? t('enabled') : t('disabled'),
        summary: memory === null
          ? []
          : [
              `${t('claims')}: ${memory.claimCount ?? 0}`,
              `${t('algorithms')}: ${memoryAlgorithmCount}`,
            ],
        detail: memory === null
          ? h('div', { style: styles.muted }, t('notAvailable'))
          : h('table', { style: styles.table }, h('tbody', null,
              h(KV, { label: t('claims') }, String(memory.claimCount ?? 0)),
              h(KV, { label: t('algorithms') }, String(memoryAlgorithmCount)),
            )),
        raw: memory ?? undefined,
        ...(configs.memory !== undefined ? { config: configs.memory } : {}),
      })

      models.push({
        id: 'provider',
        title: t('provider'),
        intro: t('introProvider'),
        tone: provider === null ? 'bad' : 'ok',
        status: provider === null ? t('notAvailable') : `${providerReadyCount}/${providerRows.length} ${t('ready')}`,
        summary: provider === null
          ? []
          : [
              `${t('providers')}: ${providerRows.length} ${t('configured')}`,
              `${t('idle')}: ${Math.round((Number(provider.idleMs) || 0) / 1000)}s`,
            ],
        detail: provider === null
          ? h('div', { style: styles.muted }, t('notAvailable'))
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
              h('table', { style: styles.table }, h('tbody', null,
                h(KV, { label: t('idle') }, `${Math.round((Number(provider.idleMs) || 0) / 1000)}s`),
                h(KV, { label: t('providers') }, providerRows.length === 0 ? t('none') : String(providerRows.length)),
              )),
              providerRows.length === 0
                ? h('div', { style: styles.muted }, t('noProviders'))
                : h('div', null, providerRows.map((entry) => h('div', { key: entry.id, style: styles.providerRow },
                    h('div', { style: styles.row },
                      h(Dot, { tone: entry.state === 'ready' ? 'ok' : entry.state === 'failed' ? 'bad' : 'none' }),
                      h('strong', null, entry.id),
                      h('span', { style: styles.muted }, `${entry.scope} · ${entry.state}`),
                    ),
                    entry.lastError ? h('div', { style: styles.warningLine }, entry.lastError) : null,
                  ))),
            ),
        raw: provider ?? undefined,
        ...(configs.provider !== undefined ? { config: configs.provider } : {}),
      })

      models.push({
        id: 'toolOutput',
        title: t('toolOutput'),
        intro: t('introToolOutput'),
        tone: toolOutput === null ? 'bad' : hookEnabledOn ? 'ok' : 'none',
        status: toolOutput === null ? t('notAvailable') : hookEnabledOn ? t('enabled') : t('disabled'),
        summary: toolOutput === null
          ? []
          : [
              `${t('interceptors')}: ${interceptors.length}`,
              `${t('stats')}: ${stats ? `saved ${stats.savedChars} chars` : t('none')}`,
            ],
        detail: toolOutput === null
          ? h('div', { style: styles.muted }, t('notAvailable'))
          : h('table', { style: styles.table }, h('tbody', null,
              h(KV, { label: t('interceptors') }, interceptors.length > 0 ? interceptors.map((entry) => `${entry.id}@${entry.order}`).join(', ') : t('none')),
              h(KV, { label: t('hookEnabled') }, hookEnabledOn ? t('yes') : t('no')),
              h(KV, { label: t('contextModeEnabled') }, toolConfig && toolConfig.contextMode && toolConfig.contextMode.enabled === true ? t('yes') : t('no')),
              h(KV, { label: t('stats') }, stats ? `processed ${stats.processed} · changed ${stats.changed} · errors ${stats.errors} · saved ${stats.savedChars} chars` : t('none')),
            )),
        raw: toolOutput ?? undefined,
        ...(configs.toolOutput !== undefined ? { config: configs.toolOutput } : {}),
      })

      if (options.includeSystem) {
        const readyCount = services.filter((service) => service.present === true).length
        const missingCount = Array.isArray(data.missing) ? data.missing.length : 0
        const needsAttention = conflicts.length > 0 || missingCount > 0
        models.push({
          id: 'system',
          title: t('system'),
          intro: t('introSystem'),
          tone: needsAttention ? 'bad' : 'ok',
          status: needsAttention ? t('healthDegraded') : t('healthReady'),
          summary: [
            `${t('healthSummary')}: ${readyCount}/${services.length}`,
            `${t('phases')}: ${phases.length}`,
            `${t('conflicts')}: ${conflicts.length}`,
          ],
          detail: h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
            h('div', { style: styles.grid }, services.map((service) => h(ServiceCard, { key: service.id, service, t }))),
            h('div', { style: { marginTop: '2px' } },
              h('span', { style: styles.muted }, `${t('phases')}: `),
              phases.length > 0
                ? phases.map((phase) => h('span', { key: phase.id, style: styles.chip }, `${phase.id}@${phase.order}`))
                : h('span', { style: styles.muted }, t('none')),
            ),
            h('div', { style: { marginTop: '2px' } },
              h('span', { style: styles.muted }, `${t('activePlugins')}: ${activePlugins.length}`),
            ),
            h('section', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
              h('h3', { style: { ...styles.sectionTitle, margin: 0 } }, t('writers')),
              writers.length > 0
                ? h('table', { style: styles.table }, h('tbody', null,
                    writers.map((claim, index) => h('tr', { key: `${claim.kind}-${claim.sessionId}-${index}` },
                      h('td', { style: styles.td }, claim.kind),
                      h('td', { style: styles.td }, claim.owner),
                      h('td', { style: styles.tdValue }, claim.sessionId),
                    )),
                  ))
                : h('div', { style: styles.muted }, t('noWriters')),
            ),
          ),
        })
      }
      return { models, services, conflicts, features }
    }

    function buildSessionModels(data, t) {
      const compression = asRecord(data.compression) || {}
      const memory = asRecord(data.memory) || {}
      const provider = asRecord(data.provider) || {}
      const toolOutput = asRecord(data.toolOutput) || {}
      const runs = Array.isArray(compression.runs) ? compression.runs : []
      const providerRows = Array.isArray(provider.providers) ? provider.providers : []
      const toolStats = asRecord(toolOutput.stats)
      const usage = asRecord(data.usage)
      const lastRecall = asRecord(memory.lastRecall)
      const lastExtract = asRecord(memory.lastExtract)
      const usageText = usage ? `${usage.promptTokens ?? '—'} / ${usage.windowTokens ?? '—'}` : t('usageUnavailable')
      const models = [
        {
          id: 'usage',
          title: t('usage'),
          intro: t('introUsage'),
          tone: usage ? 'ok' : 'none',
          status: usage ? t('sessionScope') : t('usageUnavailable'),
          summary: [usageText, usage && typeof data.usageAt === 'number' ? `${t('updated')} ${clockOf(data.usageAt)}` : null].filter(Boolean),
          detail: h('table', { style: styles.table }, h('tbody', null,
            h(KV, { label: t('usage') }, usageText),
            h(KV, { label: t('updated') }, usage && typeof data.usageAt === 'number' ? clockOf(data.usageAt) : t('none')),
          )),
          raw: data.usage ?? undefined,
        },
        {
          id: 'compression',
          title: t('compression'),
          intro: t('introCompression'),
          tone: compression.available === true ? 'ok' : 'bad',
          status: compression.available === true ? t('ready') : t('notAvailable'),
          summary: compression.available === true
            ? [`${t('algorithm')}: ${compression.algorithmId ?? t('none')}`, `${t('runs')}: ${runs.length}`]
            : [],
          detail: compression.available === true
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h('table', { style: styles.table }, h('tbody', null,
                  h(KV, { label: t('algorithm') }, compression.algorithmId ?? t('none')),
                  h(KV, { label: t('runs') }, String(runs.length)),
                )),
                runs.length === 0
                  ? h('div', { style: styles.muted }, t('noRuns'))
                  : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px' } }, runs.map((run, index) => h('div', { key: `${run.at}-${index}`, style: styles.mono },
                      `${clockOf(run.at)} · ${run.ok ? t('healthReady') : run.reason ?? 'failed'} · ${run.algorithm ?? '—'} · -${run.removedTokens ?? 0}/+${run.digestTokens ?? 0}`,
                    ))),
              )
            : h('div', { style: styles.muted }, t('notAvailable')),
          raw: compression,
        },
        {
          id: 'memory',
          title: t('memory'),
          intro: t('introMemory'),
          tone: memory.available === true ? 'ok' : 'bad',
          status: memory.available === true ? t('ready') : t('notAvailable'),
          summary: memory.available === true
            ? [
                `${t('scope')}: ${memory.scopeKey ?? '—'}`,
                `${t('claims')}: ${memory.claimCount ?? '—'}`,
                lastRecall ? `${t('lastRecall')}: ${lastRecall.hits ?? 0} ${t('hits')}` : `${t('lastRecall')}: ${t('noActivity')}`,
              ]
            : [],
          detail: memory.available === true
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h('table', { style: styles.table }, h('tbody', null,
                  h(KV, { label: t('scope') }, memory.scopeKey ?? '—'),
                  h(KV, { label: t('claims') }, String(memory.claimCount ?? '—')),
                  h(KV, { label: t('algorithms') }, String(memory.algorithmCount ?? memoryAlgorithmCountOf(memory))),
                  h(KV, { label: t('lastRecall') }, lastRecall ? `${clockOf(lastRecall.at)} · ${lastRecall.hits ?? 0} ${t('hits')}` : t('noActivity')),
                  h(KV, { label: t('lastExtract') }, lastExtract ? (lastExtract.ok ? `${lastExtract.claims ?? 0} ${t('extracted')}` : lastExtract.error ?? 'failed') : t('noActivity')),
                )),
              )
            : h('div', { style: styles.muted }, t('notAvailable')),
          raw: memory,
        },
        {
          id: 'provider',
          title: t('provider'),
          intro: t('introProvider'),
          tone: provider.available === true ? 'ok' : 'bad',
          status: provider.available === true ? `${providerRows.length} · ${provider.sessionScoped === false ? t('globalScope') : t('sessionScope')}` : t('notAvailable'),
          summary: provider.available === true
            ? [`${t('providers')}: ${providerRows.length}`, ...providerRows.slice(0, 2).map((entry) => `${entry.id} · ${entry.state ?? '—'}`)]
            : [],
          detail: provider.available === true
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h('div', { style: styles.muted }, `${t('providers')}: ${providerRows.length} · ${provider.sessionScoped === false ? t('globalScope') : t('sessionScope')}`),
                providerRows.length === 0
                  ? h('div', { style: styles.muted }, t('noProviders'))
                  : h('div', null, providerRows.map((entry, index) => h('div', { key: `${entry.id}-${index}`, style: styles.mono },
                      `${entry.id} · ${entry.scope ?? '—'} · ${entry.state ?? '—'}`,
                    ))),
              )
            : h('div', { style: styles.muted }, t('notAvailable')),
          raw: provider,
        },
        {
          id: 'toolOutput',
          title: t('toolOutput'),
          intro: t('introToolOutput'),
          tone: toolOutput.available === true ? (toolOutput.hookEnabled ? 'ok' : 'none') : 'bad',
          status: toolOutput.available === true ? (toolOutput.hookEnabled ? t('enabled') : t('disabled')) : t('notAvailable'),
          summary: toolOutput.available === true
            ? [
                `${t('hookEnabled')}: ${toolOutput.hookEnabled ? t('yes') : t('no')}`,
                `${t('stats')}: ${toolStats ? `saved ${toolStats.savedChars} chars` : t('none')}`,
              ]
            : [],
          detail: toolOutput.available === true
            ? h('table', { style: styles.table }, h('tbody', null,
                h(KV, { label: t('hookEnabled') }, toolOutput.hookEnabled ? t('yes') : t('no')),
                h(KV, { label: t('contextModeEnabled') }, toolOutput.contextModeEnabled ? t('yes') : t('no')),
                h(KV, { label: t('stats') }, toolStats ? `saved ${toolStats.savedChars} chars` : t('none')),
                h(KV, { label: t('scope') }, toolOutput.sessionScoped === false ? t('globalScope') : t('sessionScope')),
              ))
            : h('div', { style: styles.muted }, t('notAvailable')),
          raw: toolOutput,
        },
      ]
      return models
    }

    function SuiteSettings({ t }) {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const [at, setAt] = useState(null)
      const [busy, setBusy] = useState(null)
      const [actionError, setActionError] = useState(null)
      const [savedNotice, setSavedNotice] = useState(false)
      const [selected, setSelected] = useState(null)
      const alive = useRef(true)

      const load = useCallback(async () => {
        setLoading(true)
        setSavedNotice(false)
        try {
          const response = await fetch('/context-suite/api/overview', {
            method: 'GET',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const jsonBody = await response.json()
          if (!alive.current) return
          setData(jsonBody)
          setError(null)
          setAt(new Date())
        } catch (failure) {
          if (!alive.current) return
          setError(errorText(failure))
        } finally {
          if (alive.current) setLoading(false)
        }
      }, [])

      useEffect(() => {
        alive.current = true
        void load()
        const onFocus = () => { void load() }
        window.addEventListener('focus', onFocus)
        return () => {
          alive.current = false
          window.removeEventListener('focus', onFocus)
        }
      }, [load])

      useEffect(() => {
        if (!savedNotice) return undefined
        const timer = setTimeout(() => {
          if (alive.current) setSavedNotice(false)
        }, 2600)
        return () => clearTimeout(timer)
      }, [savedNotice])

      const mutate = useCallback(async (busyKey, path) => {
        setBusy(busyKey)
        setActionError(null)
        setSavedNotice(false)
        try {
          const response = await fetch(path, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          let payload = null
          try {
            payload = await response.json()
          } catch {
            /* non-JSON error body */
          }
          if (!response.ok) {
            const detail = payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : `HTTP ${response.status}`
            throw new Error(detail)
          }
          await load()
          if (alive.current) setSavedNotice(true)
        } catch (failure) {
          if (alive.current) setActionError(errorText(failure))
        } finally {
          if (alive.current) setBusy(null)
        }
      }, [load])

      if (data === null && error !== null) {
        return h('div', { style: styles.root },
          h('div', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
          h('button', { type: 'button', style: styles.button, onClick: () => { void load() } }, t('retry')),
        )
      }
      if (data === null) {
        return h('div', { style: styles.root }, h('div', { style: styles.muted }, t('loading')))
      }

      const services = Array.isArray(data.services) ? data.services : []
      const conflicts = Array.isArray(data.conflicts) ? data.conflicts : []
      const details = asRecord(data.details) || {}
      const compression = asRecord(details.compression)
      const memory = asRecord(details.memory)
      const provider = asRecord(details.provider)
      const toolOutput = asRecord(details.toolOutput)
      const providerRows = provider && Array.isArray(provider.providers) ? provider.providers : []
      const toolConfig = toolOutput && asRecord(toolOutput.config)
      const memoryConfig = memory && asRecord(memory.config)
      const features = Array.isArray(data.features)
        ? data.features
        : [
            { id: 'compression.auto', enabled: !!(compression && compression.policy && compression.policy.enabled === true), available: compression !== null },
            { id: 'memory.recall', enabled: !!(memoryConfig && memoryConfig.recallEnabled === true), available: memory !== null },
            { id: 'memory.extract', enabled: !!(memoryConfig && memoryConfig.extractOnTurnEnd === true), available: memory !== null },
            { id: 'toolOutput.hook', enabled: !!(toolConfig && toolConfig.hook && toolConfig.hook.enabled === true), available: toolOutput !== null },
          ]
      const featureEnabled = (id, fallback) => {
        const found = features.find((entry) => entry && entry.id === id)
        return found && typeof found.enabled === 'boolean' ? found.enabled : fallback
      }
      const compressionAutoOn = featureEnabled('compression.auto', !!(compression && compression.policy && compression.policy.enabled === true))
      const memoryRecallOn = featureEnabled('memory.recall', !!(memoryConfig && memoryConfig.recallEnabled === true))
      const memoryExtractOn = featureEnabled('memory.extract', !!(memoryConfig && memoryConfig.extractOnTurnEnd === true))
      const hookEnabledOn = featureEnabled('toolOutput.hook', !!(toolConfig && toolConfig.hook && toolConfig.hook.enabled === true))
      const missingCount = Array.isArray(data.missing) ? data.missing.length : 0
      const needsAttention = conflicts.length > 0 || missingCount > 0

      const setSetting = (setting, current) => {
        const value = current ? 'false' : 'true'
        void mutate(`setting:${setting}`, `/context-suite/api/settings?setting=${encodeURIComponent(setting)}&value=${value}`)
      }

      const configs = {
        compression: h(SettingRow, {
          label: t('compressionAuto'),
          value: compressionAutoOn,
          busy: busy === 'setting:compression.auto',
          disabled: busy !== null || compression === null,
          onToggle: () => setSetting('compression.auto', compressionAutoOn),
          t,
        }),
        memory: h(React.Fragment, null,
          h(SettingRow, {
            label: t('memoryRecall'),
            value: memoryRecallOn,
            busy: busy === 'setting:memory.recall',
            disabled: busy !== null || memory === null,
            onToggle: () => setSetting('memory.recall', memoryRecallOn),
            t,
          }),
          h(SettingRow, {
            label: t('memoryExtract'),
            value: memoryExtractOn,
            busy: busy === 'setting:memory.extract',
            disabled: busy !== null || memory === null,
            onToggle: () => setSetting('memory.extract', memoryExtractOn),
            t,
          }),
        ),
        provider: h('div', { style: { ...styles.muted, paddingTop: '6px' } }, t('providerConfigHint')),
        toolOutput: h(SettingRow, {
          label: t('toolOutputHook'),
          value: hookEnabledOn,
          busy: busy === 'setting:toolOutput.hook',
          disabled: busy !== null || toolOutput === null,
          onToggle: () => setSetting('toolOutput.hook', hookEnabledOn),
          t,
        }),
      }
      const saveConfig = (setting, value) => {
        void mutate(`config:${setting}`, `/context-suite/api/config?setting=${encodeURIComponent(setting)}&value=${encodeURIComponent(String(value))}`)
      }
      const compressionPolicy = compression && asRecord(compression.policy)
      const toolTruncate = toolConfig && asRecord(toolConfig.truncate)
      const toolContextMode = toolConfig && asRecord(toolConfig.contextMode)
      const compressionAlgorithms = compression && Array.isArray(compression.algorithms)
        ? compression.algorithms.map((entry) => {
            const record = asRecord(entry)
            if (!record || typeof record.id !== 'string') return null
            return {
              value: record.id,
              label: typeof record.title === 'string' && record.title !== '' ? `${record.id} · ${record.title}` : record.id,
            }
          }).filter(Boolean)
        : []
      const memoryRecallers = memory && memory.algorithms && !Array.isArray(memory.algorithms) && Array.isArray(memory.algorithms.recallers)
        ? memory.algorithms.recallers.map((entry) => {
            const record = asRecord(entry)
            if (!record || typeof record.id !== 'string') return null
            return {
              value: record.id,
              label: typeof record.title === 'string' && record.title !== '' ? `${record.id} · ${record.title}` : record.id,
            }
          }).filter(Boolean)
        : []
      const memoryExtractors = memory && memory.algorithms && !Array.isArray(memory.algorithms) && Array.isArray(memory.algorithms.extractors)
        ? memory.algorithms.extractors.map((entry) => {
            const record = asRecord(entry)
            if (!record || typeof record.id !== 'string') return null
            return {
              value: record.id,
              label: typeof record.title === 'string' && record.title !== '' ? `${record.id} · ${record.title}` : record.id,
            }
          }).filter(Boolean)
        : []
      const detailSettings = {
        compression: compression === null
          ? null
          : h(React.Fragment, null,
              compressionAlgorithms.length > 0
                ? h(SelectSetting, {
                    label: t('algorithmSetting'),
                    value: compressionAlgorithmOf(compression) ?? '',
                    options: compressionAlgorithms,
                    busy: busy === 'config:compression.algorithmId',
                    disabled: busy !== null,
                    onSave: (value) => saveConfig('compression.algorithmId', value),
                    t,
                  })
                : null,
              h(NumberSetting, {
                label: t('triggerRatio'),
                value: Number(compressionPolicy && compressionPolicy.triggerRatio !== undefined ? compressionPolicy.triggerRatio : 0.35),
                min: 0.05,
                max: 0.95,
                step: 0.05,
                busy: busy === 'config:compression.triggerRatio',
                disabled: busy !== null,
                onSave: (value) => saveConfig('compression.triggerRatio', value),
                t,
              }),
              h(NumberSetting, {
                label: t('targetRatio'),
                value: Number(compressionPolicy && compressionPolicy.targetRatio !== undefined ? compressionPolicy.targetRatio : 0.5),
                min: 0.05,
                max: 0.95,
                step: 0.05,
                busy: busy === 'config:compression.targetRatio',
                disabled: busy !== null,
                onSave: (value) => saveConfig('compression.targetRatio', value),
                t,
              }),
              h(NumberSetting, {
                label: t('cooldownMs'),
                value: Number(compressionPolicy && compressionPolicy.cooldownMs !== undefined ? compressionPolicy.cooldownMs : 60000),
                min: 0,
                max: 86400000,
                step: 1000,
                integer: true,
                busy: busy === 'config:compression.cooldownMs',
                disabled: busy !== null,
                onSave: (value) => saveConfig('compression.cooldownMs', value),
                t,
              }),
            ),
        memory: memory === null
          ? null
          : h(React.Fragment, null,
              memoryExtractors.length > 0
                ? h(SelectSetting, {
                    label: t('memoryExtractor'),
                    value: memoryConfig && typeof memoryConfig.extractorId === 'string' ? memoryConfig.extractorId : '',
                    options: [{ value: '', label: t('defaultAlgorithm') }, ...memoryExtractors],
                    busy: busy === 'config:memory.extractorId',
                    disabled: busy !== null,
                    onSave: (value) => saveConfig('memory.extractorId', value),
                    t,
                  })
                : null,
              memoryRecallers.length > 0
                ? h(SelectSetting, {
                    label: t('memoryRecaller'),
                    value: memoryConfig && typeof memoryConfig.recallerId === 'string' ? memoryConfig.recallerId : '',
                    options: [{ value: '', label: t('defaultAlgorithm') }, ...memoryRecallers],
                    busy: busy === 'config:memory.recallerId',
                    disabled: busy !== null,
                    onSave: (value) => saveConfig('memory.recallerId', value),
                    t,
                  })
                : null,
              h(TextSetting, {
                label: t('scopeKey'),
                value: memoryConfig && typeof memoryConfig.defaultScopeKey === 'string' ? memoryConfig.defaultScopeKey : '*',
                maxLength: 160,
                busy: busy === 'config:memory.scopeKey',
                disabled: busy !== null,
                onSave: (value) => saveConfig('memory.scopeKey', value),
                t,
              }),
              h(NumberSetting, {
                label: t('recallLimit'),
                value: Number(memoryConfig && memoryConfig.recallLimit !== undefined ? memoryConfig.recallLimit : 5),
                min: 1,
                max: 50,
                step: 1,
                integer: true,
                busy: busy === 'config:memory.recallLimit',
                disabled: busy !== null,
                onSave: (value) => saveConfig('memory.recallLimit', value),
                t,
              }),
              h(NumberSetting, {
                label: t('recallPriority'),
                value: Number(memoryConfig && memoryConfig.recallPriority !== undefined ? memoryConfig.recallPriority : 20),
                min: -10000,
                max: 10000,
                step: 1,
                integer: true,
                busy: busy === 'config:memory.recallPriority',
                disabled: busy !== null,
                onSave: (value) => saveConfig('memory.recallPriority', value),
                t,
              }),
              h(NumberSetting, {
                label: t('recallBudgetTokens'),
                value: Number(memoryConfig && memoryConfig.recallBudgetTokens !== undefined ? memoryConfig.recallBudgetTokens : 800),
                min: 1,
                max: 100000,
                step: 100,
                integer: true,
                busy: busy === 'config:memory.recallBudgetTokens',
                disabled: busy !== null,
                onSave: (value) => saveConfig('memory.recallBudgetTokens', value),
                t,
              }),
            ),
        provider: provider === null
          ? null
          : h(NumberSetting, {
              label: t('idleMs'),
              value: Number(provider.idleMs !== undefined ? provider.idleMs : 300000),
              min: 0,
              max: 86400000,
              step: 1000,
              integer: true,
              busy: busy === 'config:provider.idleMs',
              disabled: busy !== null,
              onSave: (value) => saveConfig('provider.idleMs', value),
              t,
            }),
        toolOutput: toolOutput === null
          ? null
          : h(React.Fragment, null,
              h(SelectSetting, {
                label: t('truncateMode'),
                value: toolTruncate && typeof toolTruncate.mode === 'string' ? toolTruncate.mode : 'head-tail',
                options: [
                  { value: 'head', label: t('truncateHead') },
                  { value: 'tail', label: t('truncateTail') },
                  { value: 'head-tail', label: t('truncateHeadTail') },
                ],
                busy: busy === 'config:toolOutput.truncateMode',
                disabled: busy !== null,
                onSave: (value) => saveConfig('toolOutput.truncateMode', value),
                t,
              }),
              h(NumberSetting, {
                label: t('contextReplaceTriggerBytes'),
                value: Number(toolContextMode && toolContextMode.replaceTriggerBytes !== undefined ? toolContextMode.replaceTriggerBytes : 4096),
                min: 1,
                max: 10000000,
                step: 1024,
                integer: true,
                busy: busy === 'config:toolOutput.contextReplaceTriggerBytes',
                disabled: busy !== null,
                onSave: (value) => saveConfig('toolOutput.contextReplaceTriggerBytes', value),
                t,
              }),
              h(NumberSetting, {
                label: t('contextErrorPreviewChars'),
                value: Number(toolContextMode && toolContextMode.errorPreviewChars !== undefined ? toolContextMode.errorPreviewChars : 300),
                min: 0,
                max: 100000,
                step: 50,
                integer: true,
                busy: busy === 'config:toolOutput.contextErrorPreviewChars',
                disabled: busy !== null,
                onSave: (value) => saveConfig('toolOutput.contextErrorPreviewChars', value),
                t,
              }),
              h(NumberSetting, {
                label: t('truncateMaxChars'),
                value: Number(toolTruncate && toolTruncate.maxChars !== undefined ? toolTruncate.maxChars : 40000),
                min: 1,
                max: 1000000,
                step: 1000,
                integer: true,
                busy: busy === 'config:toolOutput.maxChars',
                disabled: busy !== null,
                onSave: (value) => saveConfig('toolOutput.maxChars', value),
                t,
              }),
              h(NumberSetting, {
                label: t('truncateMaxLines'),
                value: Number(toolTruncate && toolTruncate.maxLines !== undefined ? toolTruncate.maxLines : 2000),
                min: 1,
                max: 100000,
                step: 100,
                integer: true,
                busy: busy === 'config:toolOutput.maxLines',
                disabled: busy !== null,
                onSave: (value) => saveConfig('toolOutput.maxLines', value),
                t,
              }),
            ),
      }
      const { models: baseModels } = buildOverviewModels(data, t, { configs, includeSystem: true })
      const models = baseModels.map((model) => detailSettings[model.id] ? { ...model, settings: detailSettings[model.id] } : model)
      const selectedModel = selected !== null ? models.find((model) => model.id === selected) : null

      const header = h(SurfaceHeader, {
        t,
        title: t('title'),
        subtitle: t('subtitle'),
        version: data.version,
        at,
        loading,
        onRefresh: load,
      })

      if (selectedModel) {
        return h('div', { style: styles.root },
          header,
          error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
          actionError !== null ? h('div', { style: styles.warningLine }, `${t('actionFailed')}: ${actionError}`) : null,
          savedNotice ? h('div', { role: 'status', style: { ...styles.muted, ...styles.ok, fontSize: '12px', marginTop: '4px' } }, t('saved')) : null,
          h(CapabilityDetail, {
            model: selectedModel,
            t,
            onBack: () => setSelected(null),
            detailHref: selected !== null
              ? `/context-suite/detail?view=overview&capability=${encodeURIComponent(selected)}`
              : undefined,
          }),
        )
      }

      return h('div', { style: styles.root },
        header,
        error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
        actionError !== null ? h('div', { style: styles.warningLine }, `${t('actionFailed')}: ${actionError}`) : null,
        savedNotice ? h('div', { role: 'status', style: { ...styles.muted, ...styles.ok, fontSize: '12px', marginTop: '4px' } }, t('saved')) : null,
        h(HealthCard, { t, services, features, conflicts, needsAttention }),
        conflicts.length > 0
          ? h('div', { style: styles.warn },
              h('div', { style: { fontWeight: 600, color: styles.bad.color } }, t('conflicts')),
              h('div', { style: styles.muted }, t('conflictHint')),
              conflicts.map((hit, index) => {
                const busyKey = `conflict:${hit.active}`
                return h('div', { key: `${hit.active}-${index}`, style: styles.conflictRow },
                  h('div', { style: styles.warningLine },
                    h('strong', null, hit.active), ` → ${hit.known}`, hit.reason ? ` — ${hit.reason}` : '',
                  ),
                  h('button', {
                    type: 'button',
                    style: styles.smallButton,
                    disabled: busy !== null,
                    onClick: () => {
                      void mutate(busyKey, `/context-suite/api/conflicts/disable?plugin=${encodeURIComponent(hit.active)}`)
                    },
                  }, busy === busyKey ? t('disabling') : t('disablePlugin')),
                )
              }),
            )
          : h('div', { style: { ...styles.card, padding: '10px 14px' } }, h('span', { style: styles.ok }, `✓ ${t('noConflicts')}`)),
        h('div', { style: styles.cardGrid },
          models.map((model) => h(ContextCard, { key: model.id, model, t, onOpen: () => setSelected(model.id) })),
        ),
        h('div', { style: styles.muted }, t('configHint')),
      )
    }

    function asRecord(value) {
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null
    }

    function memoryAlgorithmCountOf(memory) {
      const algorithms = memory && memory.algorithms
      if (!algorithms) return 0
      if (Array.isArray(algorithms)) return algorithms.length
      return (Array.isArray(algorithms.extractors) ? algorithms.extractors.length : 0) +
        (Array.isArray(algorithms.recallers) ? algorithms.recallers.length : 0)
    }

    function compressionAlgorithmOf(compression) {
      if (!compression) return null
      if (typeof compression.algorithmId === 'string' && compression.algorithmId !== '') return compression.algorithmId
      return Array.isArray(compression.algorithms) && compression.algorithms.length > 0
        ? compression.algorithms[0].id
        : null
    }

    function clockOf(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      try {
        return new Date(value).toLocaleTimeString()
      } catch {
        return '—'
      }
    }

    function useOverviewData() {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const [at, setAt] = useState(null)
      const alive = useRef(true)
      const load = useCallback(async () => {
        setLoading(true)
        try {
          const response = await fetch('/context-suite/api/overview', {
            method: 'GET',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const body = await response.json()
          if (!alive.current) return
          setData(body)
          setError(null)
          setAt(new Date())
        } catch (failure) {
          if (!alive.current) return
          setError(errorText(failure))
        } finally {
          if (alive.current) setLoading(false)
        }
      }, [])
      useEffect(() => {
        alive.current = true
        void load()
        const onFocus = () => { void load() }
        window.addEventListener('focus', onFocus)
        return () => {
          alive.current = false
          window.removeEventListener('focus', onFocus)
        }
      }, [load])
      return { data, error, loading, at, load }
    }

    function useSessionData(sessionId) {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const [at, setAt] = useState(null)
      const alive = useRef(true)
      const load = useCallback(async () => {
        if (typeof sessionId !== 'string' || sessionId === '') return
        setLoading(true)
        try {
          const response = await fetch(`/context-suite/api/session?sessionId=${encodeURIComponent(sessionId)}`, {
            method: 'GET',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const body = await response.json()
          if (!alive.current) return
          setData(body)
          setError(null)
          setAt(new Date())
        } catch (failure) {
          if (!alive.current) return
          setError(errorText(failure))
        } finally {
          if (alive.current) setLoading(false)
        }
      }, [sessionId])
      useEffect(() => {
        alive.current = true
        setData(null)
        setError(null)
        void load()
        const onFocus = () => { void load() }
        window.addEventListener('focus', onFocus)
        return () => {
          alive.current = false
          window.removeEventListener('focus', onFocus)
        }
      }, [load])
      return { data, error, loading, at, load }
    }

    function SuitePanelIcon({ size }) {
      const dimension = typeof size === 'number' ? size : 16
      return h('svg', {
        width: dimension,
        height: dimension,
        viewBox: '0 0 16 16',
        fill: 'currentColor',
        'aria-hidden': 'true',
      },
        h('rect', { x: 2, y: 2, width: 5, height: 5, rx: 1 }),
        h('rect', { x: 9, y: 2, width: 5, height: 5, rx: 1 }),
        h('rect', { x: 2, y: 9, width: 5, height: 5, rx: 1 }),
        h('rect', { x: 9, y: 9, width: 5, height: 5, rx: 1 }),
      )
    }

    function ContextSuitePanel({ t }) {
      const { data, error, loading, at, load } = useOverviewData()
      const [selected, setSelected] = useState(null)
      if (data === null && error !== null) {
        return h('div', { style: styles.root },
          h('div', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
          h('button', { type: 'button', style: styles.button, onClick: () => { void load() } }, t('retry')),
        )
      }
      if (data === null) {
        return h('div', { style: styles.root }, h('div', { style: styles.muted }, t('loading')))
      }
      const { models, services, conflicts, features } = buildOverviewModels(data, t, {})
      const missingCount = Array.isArray(data.missing) ? data.missing.length : 0
      const needsAttention = conflicts.length > 0 || missingCount > 0
      const selectedModel = selected !== null ? models.find((model) => model.id === selected) : null
      const header = h(SurfaceHeader, {
        t,
        title: t('title'),
        subtitle: t('subtitle'),
        version: data.version,
        at,
        loading,
        onRefresh: load,
        actions: [
          h('button', {
            key: 'open-settings',
            type: 'button',
            style: styles.button,
            title: 'Ctrl+Alt+,',
            onClick: () => {
              try {
                window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: true, altKey: true, bubbles: true, cancelable: true }))
              } catch {
                /* the shortcut remains the documented fallback */
              }
            },
          }, t('openSettings')),
        ],
      })
      if (selectedModel) {
        return h('div', { style: styles.root },
          header,
          error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
          h(CapabilityDetail, {
            model: selectedModel,
            t,
            onBack: () => setSelected(null),
            detailHref: selected !== null
              ? `/context-suite/detail?view=overview&capability=${encodeURIComponent(selected)}`
              : undefined,
          }),
        )
      }
      return h('div', { style: styles.root },
        header,
        error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
        h(HealthCard, { t, services, features, conflicts, needsAttention }),
        conflicts.length > 0
          ? h('div', { style: styles.warn },
              h('div', { style: { fontWeight: 600, color: styles.bad.color } }, t('conflicts')),
              h('div', { style: styles.muted }, t('conflictHint')),
              conflicts.map((hit, index) => h('div', { key: `${hit.active}-${index}`, style: styles.warningLine },
                h('strong', null, hit.active), ` → ${hit.known}`, hit.reason ? ` — ${hit.reason}` : '',
              )),
            )
          : null,
        h('div', { style: styles.cardGrid },
          models.map((model) => h(ContextCard, { key: model.id, model, t, onOpen: () => setSelected(model.id) })),
        ),
        h('div', { style: styles.muted }, t('panelHint')),
      )
    }

    function ContextTabView({ t, sessionId }) {
      const { data, error, loading, at, load } = useSessionData(sessionId)
      const [copyState, setCopyState] = useState(null)
      const [selected, setSelected] = useState(null)
      useEffect(() => {
        setSelected(null)
      }, [sessionId])
      if (data === null && error !== null) {
        return h('div', { style: styles.viewRoot },
          h('div', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
          h('button', { type: 'button', style: styles.button, onClick: () => { void load() } }, t('retry')),
        )
      }
      if (data === null) {
        return h('div', { style: styles.viewRoot }, h('div', { style: styles.muted }, t('loading')))
      }
      const copy = async () => {
        try {
          await navigator.clipboard.writeText(JSON.stringify({ sessionId, data }, null, 2))
          setCopyState('copied')
        } catch {
          setCopyState('failed')
        }
      }
      const models = buildSessionModels(data, t)
      const selectedModel = selected !== null ? models.find((model) => model.id === selected) : null
      const header = h(SurfaceHeader, {
        t,
        title: t('tabLabel'),
        subtitle: sessionId,
        at,
        loading,
        onRefresh: load,
        actions: [
          h('button', { key: 'copy', type: 'button', style: styles.button, onClick: () => { void copy() } },
            copyState === 'copied' ? t('copied') : copyState === 'failed' ? t('copyFailed') : t('copyDiagnostics'),
          ),
        ],
      })
      return h('div', { style: styles.viewRoot },
        header,
        error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
        selectedModel
          ? h(CapabilityDetail, {
              model: selectedModel,
              t,
              onBack: () => setSelected(null),
              detailHref: selected !== null
                ? `/context-suite/detail?view=session&sessionId=${encodeURIComponent(sessionId)}&capability=${encodeURIComponent(selected)}`
                : undefined,
            })
          : h('div', { style: styles.cardGrid },
              models.map((model) => h(ContextCard, { key: model.id, model, t, onOpen: () => setSelected(model.id) })),
            ),
      )
    }

    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'context-suite: dictionaries')
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'context-suite',
        order: 40,
        label: () => t('title'),
        locale: NS,
      }, SuiteSettings))
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: 'context-suite',
        locale: NS,
        inject: () => ({ t }),
      }, ContextSuitePanel))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: 'context-suite',
        order: 80,
        label: () => t('title'),
        locale: NS,
      }, SuitePanelIcon))
      ctx.slots.inject('conversation.view', () => ctx.slots.register({
        name: 'conversation.view',
        id: 'context-suite',
        order: 20,
        label: () => t('tabLabel'),
        locale: NS,
        inject: (sessionId) => ({ sessionId, t }),
      }, ContextTabView))
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
