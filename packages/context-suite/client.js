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
      details: '生效配置与运行状态',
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
      disablePlugin: '禁用该插件',
      disabling: '正在禁用…',
      actionFailed: '操作失败',
      none: '无',
      yes: '是',
      no: '否',
      raw: '原始状态',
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
      details: 'Effective configuration and runtime status',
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
      disablePlugin: 'Disable plugin',
      disabling: 'Disabling…',
      actionFailed: 'Action failed',
      none: 'none',
      yes: 'yes',
      no: 'no',
      raw: 'Raw status',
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
      details: { marginTop: '6px' },
      summary: { cursor: 'pointer', fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #777)' },
      providerRow: { padding: '5px 0', borderTop: '1px solid var(--dsw-alias-border-l2, #e2e2e2)' },
      settingRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', padding: '8px 0', borderTop: '1px solid var(--dsw-alias-border-l2, #e2e2e2)' },
      conflictRow: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' },
      smallButton: { padding: '3px 9px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: '11px', flexShrink: 0 },
      healthCard: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' },
      healthValues: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '12px' },
      subsystemGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' },
      subsystemCard: { border: '1px solid var(--dsw-alias-border-l2, #d5d5d5)', borderRadius: 'var(--dsw-radius-md, 10px)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '6px' },
      viewRoot: { display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '960px', margin: '0 auto', padding: '24px 20px 40px', color: 'var(--dsw-alias-label-primary, inherit)', fontSize: '13px', lineHeight: 1.5 },
      viewBanner: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' },
      mono: { fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)', fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #777)' },
      errorRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' },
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

    function DetailSection({ title, children, raw, t }) {
      return h('div', { style: { ...styles.card, padding: '12px 14px' } },
        h('div', { style: styles.sectionTitle }, title),
        children,
        raw !== undefined ? h('details', { style: styles.details },
          h('summary', { style: styles.summary }, t('raw')),
          h('pre', { style: styles.pre }, json(raw, null)),
        ) : null,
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

    function SubsystemCard({ title, available, t, children }) {
      return h('div', { style: styles.subsystemCard },
        h('div', { style: styles.row },
          h(Dot, { tone: available ? 'ok' : 'none' }),
          h('strong', null, title),
          available ? null : h('span', { style: styles.muted }, t('notAvailable')),
        ),
        children ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12px' } }, children) : null,
      )
    }

    function ErrorBanner({ error, t, onRetry }) {
      return h('div', { style: styles.errorRow },
        h('span', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
        h('button', { type: 'button', style: styles.smallButton, onClick: onRetry }, t('retry')),
      )
    }

    function SuiteSettings({ t }) {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const [at, setAt] = useState(null)
      const [busy, setBusy] = useState(null)
      const [actionError, setActionError] = useState(null)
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

      const mutate = useCallback(async (busyKey, path) => {
        setBusy(busyKey)
        setActionError(null)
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
      const writers = Array.isArray(data.writers) ? data.writers : []
      const details = data.details && typeof data.details === 'object' ? data.details : {}
      const phases = Array.isArray(details.phases) ? details.phases : []
      const compression = details.compression && typeof details.compression === 'object' ? details.compression : null
      const memory = details.memory && typeof details.memory === 'object' ? details.memory : null
      const provider = details.provider && typeof details.provider === 'object' ? details.provider : null
      const toolOutput = details.toolOutput && typeof details.toolOutput === 'object' ? details.toolOutput : null
      const activePlugins = Array.isArray(data.activePlugins) ? data.activePlugins : []
      const providerRows = provider && Array.isArray(provider.providers) ? provider.providers : []
      const interceptors = toolOutput && Array.isArray(toolOutput.interceptors) ? toolOutput.interceptors : []
      const stats = toolOutput && toolOutput.stats && typeof toolOutput.stats === 'object' ? toolOutput.stats : null
      const toolConfig = toolOutput && toolOutput.config && typeof toolOutput.config === 'object' ? toolOutput.config : null
      const memoryConfig = memory && memory.config && typeof memory.config === 'object' ? memory.config : null
      const compressionAuto = !!(compression && compression.policy && compression.policy.enabled === true)
      const memoryRecall = !!(memoryConfig && memoryConfig.recallEnabled === true)
      const memoryExtract = !!(memoryConfig && memoryConfig.extractOnTurnEnd === true)
      const hookEnabled = !!(toolConfig && toolConfig.hook && toolConfig.hook.enabled === true)
      const features = Array.isArray(data.features)
        ? data.features
        : [
            { id: 'compression.auto', enabled: compressionAuto, available: compression !== null },
            { id: 'memory.recall', enabled: memoryRecall, available: memory !== null },
            { id: 'memory.extract', enabled: memoryExtract, available: memory !== null },
            { id: 'toolOutput.hook', enabled: hookEnabled, available: toolOutput !== null },
          ]
      const featureEnabled = (id, fallback) => {
        const found = features.find((entry) => entry && entry.id === id)
        return found && typeof found.enabled === 'boolean' ? found.enabled : fallback
      }
      const compressionAutoOn = featureEnabled('compression.auto', compressionAuto)
      const memoryRecallOn = featureEnabled('memory.recall', memoryRecall)
      const memoryExtractOn = featureEnabled('memory.extract', memoryExtract)
      const hookEnabledOn = featureEnabled('toolOutput.hook', hookEnabled)
      const readyCount = services.filter((service) => service.present === true).length
      const enabledCount = features.filter((feature) => feature && feature.enabled === true).length
      const availableCount = features.filter((feature) => feature && feature.available === true).length
      const missingCount = Array.isArray(data.missing) ? data.missing.length : 0
      const needsAttention = conflicts.length > 0 || missingCount > 0
      const providerReadyCount = providerRows.filter((entry) => entry.state === 'ready').length
      const memoryAlgorithmCount = memory && memory.algorithms && typeof memory.algorithms === 'object'
        ? (Array.isArray(memory.algorithms)
            ? memory.algorithms.length
            : (Array.isArray(memory.algorithms.extractors) ? memory.algorithms.extractors.length : 0) +
              (Array.isArray(memory.algorithms.recallers) ? memory.algorithms.recallers.length : 0))
        : 0
      const compressionAlgorithm = compression
        ? (compression.algorithmId || (Array.isArray(compression.algorithms) && compression.algorithms.length > 0 ? compression.algorithms[0].id : null))
        : null

      const setSetting = (setting, current) => {
        const value = current ? 'false' : 'true'
        void mutate(`setting:${setting}`, `/context-suite/api/settings?setting=${encodeURIComponent(setting)}&value=${value}`)
      }

      return h('div', { style: styles.root },
        h('div', { style: styles.header },
          h('div', null,
            h('div', { style: styles.titleRow },
              h('h1', { style: styles.title }, t('title')),
              h('span', { style: styles.version }, `v${data.version ?? '?'}`),
            ),
            h('p', { style: styles.subtitle }, t('subtitle')),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 } },
            at !== null ? h('span', { style: styles.muted }, `${t('updated')} ${at.toLocaleTimeString()}`) : null,
            h('button', { type: 'button', style: styles.button, disabled: loading, onClick: () => { void load() } }, loading ? t('refreshing') : t('refresh')),
          ),
        ),

        error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
        actionError !== null ? h('div', { style: styles.warningLine }, `${t('actionFailed')}: ${actionError}`) : null,

        h('section', { style: { ...styles.card, ...styles.healthCard } },
          h('div', null,
            h('h2', { style: styles.sectionTitle }, t('health')),
            h('div', { style: needsAttention ? styles.warningLine : styles.muted }, needsAttention ? t('healthDegraded') : t('healthReady')),
          ),
          h('div', { style: styles.healthValues },
            h('span', null, `${t('healthSummary')}: ${readyCount}/${services.length}`),
            h('span', null, `${t('featuresSummary')}: ${enabledCount}/${availableCount}`),
            h('span', { style: needsAttention ? styles.warningLine : styles.ok }, `${t('conflicts')}: ${conflicts.length}`),
          ),
        ),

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

        h('section', { style: styles.card },
          h('h2', { style: styles.sectionTitle }, t('switches')),
          h('div', { style: styles.muted }, t('settingsHint')),
          h(SettingRow, {
            label: t('compressionAuto'),
            value: compressionAutoOn,
            busy: busy === 'setting:compression.auto',
            disabled: busy !== null || compression === null,
            onToggle: () => setSetting('compression.auto', compressionAutoOn),
            t,
          }),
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
          h(SettingRow, {
            label: t('toolOutputHook'),
            value: hookEnabledOn,
            busy: busy === 'setting:toolOutput.hook',
            disabled: busy !== null || toolOutput === null,
            onToggle: () => setSetting('toolOutput.hook', hookEnabledOn),
            t,
          }),
        ),

        h('section', { style: styles.card },
          h('h2', { style: styles.sectionTitle }, t('subsystems')),
          h('div', { style: styles.subsystemGrid },
            h(SubsystemCard, { title: t('compression'), available: compression !== null, t },
              compression === null ? null : h('div', null,
                h('div', null, `${t('algorithm')}: ${compressionAlgorithm ?? t('none')}`),
                h('div', null, `${t('runs')}: ${Array.isArray(compression.runs) ? compression.runs.length : 0}`),
              ),
            ),
            h(SubsystemCard, { title: t('memory'), available: memory !== null, t },
              memory === null ? null : h('div', null,
                h('div', null, `${t('claims')}: ${memory.claimCount ?? 0}`),
                h('div', null, `${t('algorithms')}: ${memoryAlgorithmCount}`),
              ),
            ),
            h(SubsystemCard, { title: t('provider'), available: provider !== null, t },
              provider === null ? null : h('div', null,
                h('div', null, `${t('providers')}: ${providerRows.length} ${t('configured')} / ${providerReadyCount} ${t('ready')}`),
                h('div', null, `${t('idle')}: ${Math.round((Number(provider.idleMs) || 0) / 1000)}s`),
              ),
            ),
            h(SubsystemCard, { title: t('toolOutput'), available: toolOutput !== null, t },
              toolOutput === null ? null : h('div', null,
                h('div', null, `${t('hookEnabled')}: ${hookEnabledOn ? t('yes') : t('no')}`),
                h('div', null, `${t('contextModeEnabled')}: ${toolConfig && toolConfig.contextMode && toolConfig.contextMode.enabled === true ? t('yes') : t('no')}`),
                h('div', null, `${t('interceptors')}: ${interceptors.length}`),
                h('div', null, `${t('stats')}: ${stats ? `processed ${stats.processed} · changed ${stats.changed} · saved ${stats.savedChars}` : t('none')}`),
              ),
            ),
          ),
        ),

        h('details', { style: { ...styles.card, display: 'block' } },
          h('summary', { style: { ...styles.summary, fontSize: '13px', fontWeight: 600 } }, t('advanced')),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' } },
            h('section', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
              h('h2', { style: styles.sectionTitle }, t('services')),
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
            ),
            h('section', { style: styles.card },
              h('h2', { style: styles.sectionTitle }, t('writers')),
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

        h('section', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
          h('h2', { style: { ...styles.sectionTitle, margin: '4px 0 0' } }, t('details')),

          details.compression === null ? null : h(DetailSection, { title: t('compression'), t, raw: compression },
            h('table', { style: styles.table }, h('tbody', null,
              h(KV, { label: t('algorithm') }, compressionAlgorithm ?? t('none')),
              h(KV, { label: t('runs') }, String(Array.isArray(compression.runs) ? compression.runs.length : 0)),
              h(KV, { label: t('policy') }, h('span', { style: styles.muted }, compression.policy ? 'JSON' : t('none'))),
            )),
            compression.policy ? h('pre', { style: styles.pre }, json(compression.policy, null)) : null,
          ),

          details.memory === null ? null : h(DetailSection, { title: t('memory'), t, raw: memory },
            h('table', { style: styles.table }, h('tbody', null,
              h(KV, { label: t('claims') }, String(memory.claimCount ?? 0)),
              h(KV, { label: t('algorithms') }, String(memoryAlgorithmCount)),
            )),
          ),

          details.provider === null ? null : h(DetailSection, { title: t('provider'), t, raw: provider },
            h('table', { style: styles.table }, h('tbody', null,
              h(KV, { label: t('idle') }, `${Math.round((Number(provider.idleMs) || 0) / 1000)}s`),
              h(KV, { label: t('providers') }, providerRows.length === 0 ? t('none') : `${providerRows.length}`),
            )),
            providerRows.length === 0
              ? h('div', { style: styles.muted }, t('noProviders'))
              : h('div', null, providerRows.map((entry) => h('div', { key: entry.id, style: styles.providerRow },
                  h('div', { style: styles.row },
                    h(Dot, { tone: entry.state === 'ready' ? 'ok' : entry.state === 'failed' ? 'bad' : 'none' }),
                    h('strong', null, entry.id),
                    h('span', { style: { ...styles.muted } }, `${entry.scope} · ${entry.state}`),
                  ),
                  entry.lastError ? h('div', { style: styles.warningLine }, entry.lastError) : null,
                ))),
          ),

          details.toolOutput === null ? null : h(DetailSection, { title: t('toolOutput'), t, raw: toolOutput },
            h('table', { style: styles.table }, h('tbody', null,
              h(KV, { label: t('interceptors') }, interceptors.length > 0 ? interceptors.map((entry) => `${entry.id}@${entry.order}`).join(', ') : t('none')),
              h(KV, { label: t('hookEnabled') }, toolConfig && toolConfig.hook && toolConfig.hook.enabled === true ? t('yes') : t('no')),
              h(KV, { label: t('contextModeEnabled') }, toolConfig && toolConfig.contextMode && toolConfig.contextMode.enabled === true ? t('yes') : t('no')),
              h(KV, { label: t('stats') }, stats ? `processed ${stats.processed} · changed ${stats.changed} · errors ${stats.errors} · saved ${stats.savedChars} chars` : t('none')),
            )),
          ),
        ),
          ),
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
      const toolStats = toolOutput && asRecord(toolOutput.stats)
      const features = Array.isArray(data.features) ? data.features : []
      const readyCount = services.filter((service) => service.present === true).length
      const enabledCount = features.filter((feature) => feature && feature.enabled === true).length
      const availableCount = features.filter((feature) => feature && feature.available === true).length
      const providerReadyCount = providerRows.filter((entry) => entry.state === 'ready').length
      return h('div', { style: styles.root },
        h('div', { style: styles.header },
          h('div', null,
            h('div', { style: styles.titleRow },
              h('h1', { style: styles.title }, t('title')),
              h('span', { style: styles.version }, `v${data.version ?? '?'}`),
            ),
            h('p', { style: styles.subtitle }, t('subtitle')),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 } },
            at !== null ? h('span', { style: styles.muted }, `${t('updated')} ${at.toLocaleTimeString()}`) : null,
            h('button', {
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
            h('button', { type: 'button', style: styles.button, disabled: loading, onClick: () => { void load() } }, loading ? t('refreshing') : t('refresh')),
          ),
        ),
        error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
        h('section', { style: { ...styles.card, ...styles.healthCard } },
          h('div', null,
            h('h2', { style: styles.sectionTitle }, t('health')),
            h('div', { style: conflicts.length > 0 ? styles.warningLine : styles.muted }, conflicts.length > 0 ? t('healthDegraded') : t('healthReady')),
          ),
          h('div', { style: styles.healthValues },
            h('span', null, `${t('healthSummary')}: ${readyCount}/${services.length}`),
            h('span', null, `${t('featuresSummary')}: ${enabledCount}/${availableCount}`),
            h('span', { style: conflicts.length > 0 ? styles.warningLine : styles.ok }, `${t('conflicts')}: ${conflicts.length}`),
          ),
        ),
        conflicts.length > 0
          ? h('div', { style: styles.warn },
              h('div', { style: { fontWeight: 600, color: styles.bad.color } }, t('conflicts')),
              h('div', { style: styles.muted }, t('conflictHint')),
              conflicts.map((hit, index) => h('div', { key: `${hit.active}-${index}`, style: styles.warningLine },
                h('strong', null, hit.active), ` → ${hit.known}`, hit.reason ? ` — ${hit.reason}` : '',
              )),
            )
          : null,
        h('section', { style: styles.card },
          h('h2', { style: styles.sectionTitle }, t('subsystems')),
          h('div', { style: styles.subsystemGrid },
            h(SubsystemCard, { title: t('compression'), available: compression !== null, t },
              compression === null ? null : h('div', null,
                h('div', null, `${t('algorithm')}: ${compressionAlgorithmOf(compression) ?? t('none')}`),
                h('div', null, `${t('runs')}: ${Array.isArray(compression.runs) ? compression.runs.length : 0}`),
              ),
            ),
            h(SubsystemCard, { title: t('memory'), available: memory !== null, t },
              memory === null ? null : h('div', null,
                h('div', null, `${t('claims')}: ${memory.claimCount ?? 0}`),
                h('div', null, `${t('algorithms')}: ${memoryAlgorithmCountOf(memory)}`),
              ),
            ),
            h(SubsystemCard, { title: t('provider'), available: provider !== null, t },
              provider === null ? null : h('div', null,
                h('div', null, `${t('providers')}: ${providerRows.length} ${t('configured')} / ${providerReadyCount} ${t('ready')}`),
                h('div', null, `${t('idle')}: ${Math.round((Number(provider.idleMs) || 0) / 1000)}s`),
              ),
            ),
            h(SubsystemCard, { title: t('toolOutput'), available: toolOutput !== null, t },
              toolOutput === null ? null : h('div', null,
                h('div', null, `${t('hookEnabled')}: ${toolConfig && asRecord(toolConfig.hook) && asRecord(toolConfig.hook).enabled === true ? t('yes') : t('no')}`),
                h('div', null, `${t('contextModeEnabled')}: ${toolConfig && asRecord(toolConfig.contextMode) && asRecord(toolConfig.contextMode).enabled === true ? t('yes') : t('no')}`),
                h('div', null, `${t('stats')}: ${toolStats ? `processed ${toolStats.processed} · changed ${toolStats.changed} · saved ${toolStats.savedChars}` : t('none')}`),
              ),
            ),
          ),
        ),
        h('div', { style: styles.muted }, t('panelHint')),
      )
    }

    function ContextTabView({ t, sessionId }) {
      const { data, error, loading, at, load } = useSessionData(sessionId)
      const [copyState, setCopyState] = useState(null)
      if (data === null && error !== null) {
        return h('div', { style: styles.viewRoot },
          h('div', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
          h('button', { type: 'button', style: styles.button, onClick: () => { void load() } }, t('retry')),
        )
      }
      if (data === null) {
        return h('div', { style: styles.viewRoot }, h('div', { style: styles.muted }, t('loading')))
      }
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
      const usageText = usage
        ? `${usage.promptTokens ?? '—'} / ${usage.windowTokens ?? '—'}`
        : t('usageUnavailable')
      const copy = async () => {
        try {
          await navigator.clipboard.writeText(JSON.stringify({ sessionId, data }, null, 2))
          setCopyState('copied')
        } catch {
          setCopyState('failed')
        }
      }
      return h('div', { style: styles.viewRoot },
        h('div', { style: styles.header },
          h('div', null,
            h('div', { style: styles.titleRow },
              h('h1', { style: styles.title }, t('tabLabel')),
            ),
            h('p', { style: styles.subtitle }, sessionId),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flexShrink: 0 } },
            at !== null ? h('span', { style: styles.muted }, `${t('updated')} ${at.toLocaleTimeString()}`) : null,
            h('button', { type: 'button', style: styles.button, onClick: () => { void copy() } },
              copyState === 'copied' ? t('copied') : copyState === 'failed' ? t('copyFailed') : t('copyDiagnostics')),
            h('button', { type: 'button', style: styles.button, disabled: loading, onClick: () => { void load() } }, loading ? t('refreshing') : t('refresh')),
          ),
        ),
        error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
        h('section', { style: { ...styles.card, ...styles.viewBanner } },
          h('div', null,
            h('strong', null, t('usage')),
            usage && typeof data.usageAt === 'number'
              ? h('div', { style: styles.mono }, `${t('updated')} ${clockOf(data.usageAt)}`)
              : null,
          ),
          h('span', { style: usage ? undefined : styles.muted }, usageText),
        ),
        h('section', { style: styles.card },
          h('h2', { style: styles.sectionTitle }, t('subsystems')),
          h('div', { style: styles.subsystemGrid },
            h(SubsystemCard, { title: t('compression'), available: compression.available === true, t },
              compression.available === true ? h('div', null,
                h('div', null, `${t('algorithm')}: ${compression.algorithmId ?? t('none')}`),
                runs.length === 0
                  ? h('div', { style: styles.muted }, t('noRuns'))
                  : runs.map((run, index) => h('div', { key: `${run.at}-${index}`, style: styles.mono },
                      `${clockOf(run.at)} · ${run.ok ? t('healthReady') : run.reason ?? 'failed'} · ${run.algorithm ?? '—'} · -${run.removedTokens ?? 0}/+${run.digestTokens ?? 0}`,
                    )),
              ) : null,
            ),
            h(SubsystemCard, { title: t('memory'), available: memory.available === true, t },
              memory.available === true ? h('div', null,
                h('div', null, `${t('scope')}: ${memory.scopeKey ?? '—'}`),
                h('div', null, `${t('claims')}: ${memory.claimCount ?? '—'}`),
                h('div', null, `${t('algorithms')}: ${memory.algorithmCount ?? memoryAlgorithmCountOf(memory)}`),
                h('div', { style: styles.mono },
                  lastRecall
                    ? `${t('lastRecall')}: ${clockOf(lastRecall.at)} · ${lastRecall.hits ?? 0} ${t('hits')}`
                    : `${t('lastRecall')}: ${t('noActivity')}`,
                ),
                h('div', { style: styles.mono },
                  lastExtract
                    ? `${t('lastExtract')}: ${lastExtract.ok ? `${lastExtract.claims ?? 0} ${t('extracted')}` : lastExtract.error ?? 'failed'}`
                    : `${t('lastExtract')}: ${t('noActivity')}`,
                ),
              ) : null,
            ),
            h(SubsystemCard, { title: t('provider'), available: provider.available === true, t },
              provider.available === true ? h('div', null,
                h('div', null, `${t('providers')}: ${providerRows.length} · ${provider.sessionScoped === false ? t('globalScope') : t('sessionScope')}`),
                providerRows.slice(0, 5).map((entry, index) => h('div', { key: `${entry.id}-${index}`, style: styles.mono },
                  `${entry.id} · ${entry.scope ?? '—'} · ${entry.state ?? '—'}`,
                )),
              ) : null,
            ),
            h(SubsystemCard, { title: t('toolOutput'), available: toolOutput.available === true, t },
              toolOutput.available === true ? h('div', null,
                h('div', null, `${t('hookEnabled')}: ${toolOutput.hookEnabled ? t('yes') : t('no')}`),
                h('div', null, `${t('contextModeEnabled')}: ${toolOutput.contextModeEnabled ? t('yes') : t('no')}`),
                h('div', null, `${t('stats')}: ${toolStats ? `saved ${toolStats.savedChars} chars` : t('none')} · ${toolOutput.sessionScoped === false ? t('globalScope') : t('sessionScope')}`),
              ) : null,
            ),
          ),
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
