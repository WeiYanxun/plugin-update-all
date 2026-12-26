/**
 * 一键更新：在插件页顶部「添加插件」下拉菜单中加入一项「一键更新全部插件」。
 *
 * 不再注册独立 tab，避免检查环节卡死导致页面停留在“检查中”。
 * 点击后复用插件管理器的 Remote（listBundles / listVersions / updateBundle），
 * 与页面自身的更新通道一致；每一步都带超时和错误隔离，单个插件失败不影响其余插件。
 */
window.__ModuleLoader__.load({
  id: '@weipc2026/plugin-update-all',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useSyncExternalStore } = React

    const NS = 'pluginUpdateAll'

    const dictionaries = {
      zh: {
        actionTitle: '一键更新全部插件',
        actionDesc: '一键更新来自镜像源且有新版本的插件',
        checking: '正在检查可更新插件…',
        updating: '正在依次更新插件…',
        finished: '批量更新已完成',
        none: '当前没有可更新的插件',
        errLoad: '读取插件列表失败',
        statusPending: '待更新',
        statusRunning: '更新中',
        statusDone: '成功',
        statusError: '失败',
        statusSkip: '无更新',
        fromLabel: '当前',
        toLabel: '更新到',
        close: '关闭',
      },
      en: {
        actionTitle: 'Update all plugins',
        actionDesc: 'Update registry plugins that have a newer version available',
        checking: 'Checking for updates…',
        updating: 'Updating plugins one by one…',
        finished: 'Batch update finished',
        none: 'No updatable plugins',
        errLoad: 'Failed to read the plugin list',
        statusPending: 'Pending',
        statusRunning: 'Updating',
        statusDone: 'Done',
        statusError: 'Failed',
        statusSkip: 'No update',
        fromLabel: 'Installed',
        toLabel: 'Update to',
        close: 'Close',
      },
    }

    // 共享更新状态：菜单项触发，进度浮层订阅。
    let state = { phase: 'idle', items: [], message: '' }
    const listeners = new Set()
    const getState = () => state
    const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
    const setState = (patch) => {
      state = { ...state, ...patch }
      for (const fn of listeners) fn()
    }

    let remote
    let t

    const CHECK_TIMEOUT = 10000
    const UPDATE_TIMEOUT = 120000

    function withTimeout(promise, ms, label) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms)
        Promise.resolve(promise).then(
          (value) => { clearTimeout(timer); resolve(value) },
          (error) => { clearTimeout(timer); reject(error) },
        )
      })
    }

    function findCandidate(list) {
      if (!list || list.status !== 'listed') return undefined
      return (list.versions || []).find(x =>
        x.bundle && x.incompatible === undefined && x.deprecated === undefined && !x.prerelease)
    }

    async function updateAll() {
      if (state.phase === 'running') return
      setState({ phase: 'running', items: [], message: t('checking') })
      try {
        const answer = await withTimeout(remote.listBundles({}), CHECK_TIMEOUT, 'listBundles')
        if (!answer || answer.ok !== true) {
          setState({ phase: 'done', message: t('errLoad') })
          return
        }
        const targets = (answer.value || []).filter(b => b.installed && b.update === 'registry')
        if (targets.length === 0) {
          setState({ phase: 'done', message: t('none') })
          return
        }

        const items = targets.map(b => ({ name: b.name, from: b.version || '', to: '', registry: undefined, status: 'pending' }))
        setState({ items: items.slice() })

        for (const item of items) {
          let candidate
          let registry
          try {
            const v = await withTimeout(remote.listVersions(item.name, {}), CHECK_TIMEOUT, 'listVersions')
            if (v && v.ok === true) {
              candidate = findCandidate(v.value)
              registry = v.value && v.value.registry
            }
          } catch (_error) { /* 单个插件检查超时，按“无更新”处理，不阻断后续 */ }

          if (candidate && candidate.version && candidate.version !== item.from) {
            item.to = candidate.version
            item.registry = registry
            item.status = 'pending'
          } else {
            item.status = 'skip'
          }
          setState({ items: items.slice() })
        }

        const pending = items.filter(i => i.status === 'pending')
        if (pending.length === 0) {
          setState({ phase: 'done', message: t('none') })
          return
        }
        setState({ message: t('updating') })

        for (const item of pending) {
          item.status = 'running'
          setState({ items: items.slice() })
          try {
            const result = await withTimeout(
              remote.updateBundle(item.name, item.to, item.registry ? { registry: item.registry } : undefined),
              UPDATE_TIMEOUT, 'updateBundle')
            // updateBundle 返回 { ok, value: PluginUpdateResult }，真正的application在 value.result.application。
            const payload = result && result.ok === true ? result.value : undefined
            const app = payload && payload.result ? payload.result.application : undefined
            item.status = app === 'applied' || app === 'restart-required' || app === 'overridden' ? 'done' : 'error'
            item.detail = app || (result && result.error ? result.error.message : '') || 'unknown'
          } catch (error) {
            item.status = 'error'
            item.detail = error && error.message ? error.message : 'timeout'
          }
          setState({ items: items.slice() })
        }
        setState({ phase: 'done', message: t('finished') })
      } catch (error) {
        setState({ phase: 'done', message: `${t('errLoad')}：${error && error.message ? error.message : ''}` })
      }
    }

    function statusText(status) {
      const key = 'status' + status.charAt(0).toUpperCase() + status.slice(1)
      return t(key)
    }

    // 顶部“添加插件”菜单里的一键更新项。
    function UpdateAllAction({ onDismiss }) {
      const busy = useSyncExternalStore(subscribe, getState, getState).phase === 'running'
      return h('button', {
        type: 'button',
        role: 'menuitem',
        disabled: busy,
        onClick: () => { onDismiss(); if (!busy) void updateAll() },
        style: {
          display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2,
          width: '100%', minHeight: 56, padding: '10px 12px', border: 'none',
          background: 'transparent', color: busy ? 'var(--dsw-alias-fg-disabled, #8c959f)' : 'inherit',
          textAlign: 'left', cursor: busy ? 'not-allowed' : 'pointer', font: 'inherit',
        },
      },
        h('span', { style: { fontSize: 13, fontWeight: 600 } }, t('actionTitle')),
        h('span', { style: { fontSize: 12, opacity: 0.7, lineHeight: 1.3 } }, t('actionDesc')),
      )
    }

    // 更新进度浮层：仅在批量更新开始后出现，结束后可关闭。
    function ProgressOverlay() {
      const snapshot = useSyncExternalStore(subscribe, getState, getState)
      if (snapshot.phase === 'idle') return null
      const visible = snapshot.phase === 'running' || snapshot.phase === 'done'
      if (!visible) return null
      return h('div', {
        style: {
          position: 'fixed', right: 24, bottom: 24, zIndex: 9999,
          width: 340, maxHeight: '60vh', overflow: 'auto',
          padding: 14, borderRadius: 10,
          border: '1px solid var(--dsw-alias-border, #d0d7de)',
          background: 'var(--dsw-alias-bg-elevated, #ffffff)',
          color: 'var(--dsw-alias-fg-default, #1f2328)',
          boxShadow: '0 8px 28px rgba(0,0,0,0.22)', font: 'inherit',
        },
      },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
          h('strong', { style: { fontSize: 13 } }, t('actionTitle')),
          snapshot.phase === 'done'
            ? h('button', {
                type: 'button', onClick: () => setState({ phase: 'idle', items: [], message: '' }),
                style: { border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', fontSize: 12 },
              }, t('close'))
            : null,
        ),
        h('p', { style: { fontSize: 12, margin: '0 0 8px', opacity: 0.8 } }, snapshot.message),
        snapshot.items.map(item => h('div', {
          key: item.name,
          style: {
            display: 'flex', justifyContent: 'space-between', gap: 8,
            padding: '5px 0', borderTop: '1px solid var(--dsw-alias-border, #eaeef2)', fontSize: 12,
          },
        },
          h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: item.name }, item.name),
          h('span', { style: { whiteSpace: 'nowrap' } },
            item.to ? `${t('fromLabel')} ${item.from} → ${t('toLabel')} ${item.to} · ` : '',
            statusText(item.status),
            item.status === 'error' && item.detail ? `（${item.detail}）` : ''),
        )),
      )
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.pluginManager'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'plugin-update-all: dictionaries')
        t = ctx.locale.bind(NS)
        remote = ctx.remote.pluginManager
        ctx.slots.inject('plugins.add.actions', () => ctx.slots.register({
          name: 'plugins.add.actions', id: 'plugin-update-all', order: 5, locale: NS,
        }, UpdateAllAction))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'plugin-update-all-progress', order: 10, locale: NS,
        }, ProgressOverlay))
      },
    }
  },
})
