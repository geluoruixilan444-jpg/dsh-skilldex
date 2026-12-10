/**
 * dsh-skilldex —— 客户端那一半：往 DSH 设置页里加一张『Skill 图鉴』卡片。
 *
 * 为什么需要它：设置页左侧列表来自客户端 settings.section 插槽。宿主那半边是路由 + 注入，
 * 碰不到 React 渲染树，所以这里手写一个最小客户端模块。
 *
 * 格式：__ModuleLoader__ 懒 CJS（与 DSH 内置客户端插件产物一致），不需要构建步骤。
 * 数据全部来自宿主已有的只读接口：GET /dsh-skilldex/atlas.json
 *
 * 铁律：这个模块任何一步失败都只影响这张卡片，不能把设置页搞崩。
 * 而且失败必须**说出来** —— 读不到数据时显示"读取失败"，绝不显示"还没装任何 skill"。
 */
window.__ModuleLoader__.load({
  id: 'dsh-skilldex',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')
    var h = React.createElement

    window.__DSH_SKILLDEX_CLIENT__ = 'v2.0.1'

    var ATLAS_URL = '/dsh-skilldex/atlas.json'

    var S = {
      wrap: { padding: '20px 24px', fontSize: '13px', lineHeight: 1.6 },
      head: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' },
      title: { fontSize: '15px', fontWeight: 600 },
      hint: { opacity: 0.6, marginBottom: '14px' },
      row: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '14px' },
      input: {
        flex: 1,
        padding: '6px 10px',
        borderRadius: '8px',
        border: '1px solid rgba(128,128,128,0.35)',
        background: 'transparent',
        color: 'inherit',
        fontSize: '13px',
        outline: 'none',
      },
      btn: {
        padding: '6px 12px',
        borderRadius: '8px',
        border: '1px solid rgba(128,128,128,0.35)',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        fontSize: '12px',
      },
      list: { maxHeight: '60vh', overflowY: 'auto', paddingRight: '4px' },
      group: { fontSize: '12px', opacity: 0.55, margin: '4px 0 8px' },
      card: {
        border: '1px solid rgba(128,128,128,0.25)',
        borderRadius: '10px',
        padding: '12px 14px',
        marginBottom: '10px',
      },
      name: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '13px', fontWeight: 600 },
      badge: {
        fontSize: '11px',
        padding: '1px 7px',
        borderRadius: '999px',
        border: '1px solid rgba(128,128,128,0.35)',
        opacity: 0.85,
      },
      desc: { opacity: 0.78, margin: '6px 0 6px' },
      when: { opacity: 0.66, margin: '0 0 10px', fontSize: '12px' },
      warn: { color: '#d97706' },
      err: { color: '#dc2626' },
      empty: { opacity: 0.6, padding: '16px 0' },
    }

    /** 读 JSON；HTTP 非 2xx 和网络失败都变成 rejected promise（绝不悄悄吞掉）。 */
    function readJson(url) {
      return fetch(url, { cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status)
        return res.json()
      })
    }

    /** 复制到剪贴板；返回 Promise<boolean>，失败不抛错。 */
    function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          return navigator.clipboard.writeText(text).then(
            function () { return true },
            function () { return false },
          )
        }
      } catch (error) {
        /* 忽略：走下面的 fallback */
      }
      return Promise.resolve(false)
    }

    /** 一行摘要：问题 / 重复。 */
    function summary(atlas) {
      if (!atlas) return null
      var issues = Array.isArray(atlas.issues) ? atlas.issues.length : 0
      var missing = Array.isArray(atlas.missing) ? atlas.missing.length : 0
      var dups = atlas.duplicates && Array.isArray(atlas.duplicates.sameName) ? atlas.duplicates.sameName.length : 0
      if (issues === 0 && dups === 0 && missing === 0) return h('span', { style: { opacity: 0.6 } }, '体检无问题')
      return h(
        'span',
        { style: S.warn },
        [issues > 0 ? issues + ' 个问题' : null, missing > 0 ? missing + ' 个坏目录' : null, dups > 0 ? dups + ' 组重复' : null].filter(Boolean).join(' · '),
      )
    }

    /** 一张 skill 卡片。 */
    function SkillCard(props) {
      var s = props.skill
      var origin = s.origin === 'user' || s.origin === 'agents' ? '用户级' : (s.origin === 'project' ? '项目级' : '插件 ' + s.origin)
      var copied = React.useState('')
      var state = copied[0]
      var setState = copied[1]

      function flash(key, ok) {
        setState(ok ? key + ':ok' : key + ':fail')
        setTimeout(function () { setState('') }, 1600)
      }
      function label(key, idle, okText, failText) {
        if (state === key + ':ok') return okText
        if (state === key + ':fail') return failText
        return idle
      }

      return h(
        'div',
        { style: S.card },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h('span', { style: S.name }, s.name),
          h('span', { style: S.badge }, origin),
          s.bodyChars === null || s.bodyChars === undefined ? null : h('span', { style: { opacity: 0.45, fontSize: '11px' } }, String(s.bodyChars) + ' 字'),
        ),
        h('div', { style: S.desc }, s.description || '(没有 description)'),
        s.whenToUse ? h('div', { style: S.when }, '何时用：' + s.whenToUse) : null,
        h('div', { style: { marginBottom: '8px', opacity: 0.5, fontSize: '12px', fontFamily: 'ui-monospace, Consolas, monospace' } }, s.invocation || '用 ' + s.name + ' skill <要做的事>'),
        h(
          'div',
          { style: { display: 'flex', gap: '8px' } },
          h(
            'button',
            {
              style: S.btn,
              onClick: function () {
                copyText(s.invocation || '用 ' + s.name + ' skill ').then(function (ok) { flash('invoke', ok) })
              },
            },
            label('invoke', '复制唤起口令', '已复制口令', '复制失败'),
          ),
          h(
            'button',
            {
              style: S.btn,
              onClick: function () {
                copyText(String(s.file || '')).then(function (ok) { flash('path', ok) })
              },
            },
            label('path', '复制路径', '已复制路径', '复制失败'),
          ),
        ),
      )
    }

    /** 是不是用户自己的 skill（相对"插件自带"而言）。 */
    function isOwn(s) {
      return s.origin === 'user' || s.origin === 'agents' || s.origin === 'project'
    }

    /** 按来源分组渲染：先用户级，再插件自带。 */
    function renderGroups(list) {
      var own = []
      var plugin = []
      for (var i = 0; i < list.length; i++) (isOwn(list[i]) ? own : plugin).push(list[i])
      var out = []
      if (own.length > 0) out.push(h('div', { key: 'head-own', style: S.group }, '用户级（' + own.length + '）'))
      for (var a = 0; a < own.length; a++) out.push(h(SkillCard, { key: 'o|' + own[a].name + '|' + own[a].file, skill: own[a] }))
      if (plugin.length > 0) out.push(h('div', { key: 'head-plugin', style: S.group }, '插件自带（' + plugin.length + '）'))
      for (var b = 0; b < plugin.length; b++) out.push(h(SkillCard, { key: 'p|' + plugin[b].name + '|' + plugin[b].file, skill: plugin[b] }))
      return out
    }

    /** 设置页主体。 */
    function SettingsPage() {
      var st = React.useState(null)
      var atlas = st[0]
      var setAtlas = st[1]
      var qs = React.useState('')
      var query = qs[0]
      var setQuery = qs[1]
      var ls = React.useState('')
      var loading = ls[0]
      var setLoading = ls[1]
      var es = React.useState('')
      var error = es[0]
      var setError = es[1]

      var load = React.useCallback(function () {
        setLoading('loading')
        return readJson(ATLAS_URL)
          .then(function (data) {
            if (data && data.error) throw new Error(String(data.error))
            setAtlas(data)
            setError('')
            setLoading('')
          })
          .catch(function (err) {
            setAtlas(null)
            setError(String((err && err.message) || err))
            setLoading('')
          })
      }, [])

      React.useEffect(function () {
        load()
      }, [])

      var skills = atlas && Array.isArray(atlas.skills) ? atlas.skills : []
      var kw = query.trim().toLowerCase()
      var shown = kw
        ? skills.filter(function (s) {
            return (String(s.name) + ' ' + String(s.description || '') + ' ' + String(s.whenToUse || '')).toLowerCase().indexOf(kw) >= 0
          })
        : skills

      return h(
        'div',
        { style: S.wrap },
        h(
          'div',
          { style: S.head },
          h('span', { style: S.title }, 'Skill 图鉴'),
          h('span', { style: { opacity: 0.5 } }, atlas ? skills.length + ' 个' : '—'),
        ),
        h('div', { style: S.hint }, '本机已装的 skill（用户级 + 插件自带），一键复制唤起口令。'),
        h(
          'div',
          { style: S.row },
          h('input', {
            style: S.input,
            placeholder: '搜索名字、描述或「何时用」…',
            value: query,
            onChange: function (e) { setQuery(e.target.value) },
          }),
          h('button', { style: S.btn, onClick: load }, loading === 'loading' ? '刷新中' : '刷新'),
        ),
        error ? h('div', { style: S.err }, '读取失败：' + error + '（图鉴接口没起来，别去重装 skill）') : null,
        atlas && !error ? h('div', { style: { marginBottom: '12px' } }, summary(atlas)) : null,
        error
          ? null
          : (shown.length === 0
              ? h('div', { style: S.empty }, kw ? '没有匹配的 skill' : (skills.length === 0 ? '这台机器上还没有可用的 skill' : ''))
              : h('div', { style: S.list }, renderGroups(shown))),
      )
    }

    /** 注册设置页入口。 */
    function apply(ctx) {
      window.__DSH_SKILLDEX_APPLY__ = true
      ctx.slots.inject('settings.section', function () {
        window.__DSH_SKILLDEX_SLOT__ = true
        try {
          return ctx.slots.register(
            {
              name: 'settings.section',
              id: 'skilldex',
              order: 26,
              label: function () {
                return 'Skill 图鉴'
              },
            },
            SettingsPage,
          )
        } catch (error) {
          window.__DSH_SKILLDEX_ERR__ = String((error && error.message) || error)
          throw error
        }
      })
    }

    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
})
