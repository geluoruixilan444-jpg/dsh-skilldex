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
 */
window.__ModuleLoader__.load({
  id: 'dsh-skilldex',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')
    var h = React.createElement

    window.__DSH_SKILLDEX_CLIENT__ = 'v1'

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
      desc: { opacity: 0.78, margin: '6px 0 10px' },
      warn: { color: '#d97706' },
      err: { color: '#dc2626' },
      empty: { opacity: 0.6, padding: '16px 0' },
    }

    /** 读 JSON；任何失败都返回 { error }，绝不 throw。 */
    function readJson(url) {
      return fetch(url, { cache: 'no-store' }).then(
        function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status)
          return res.json()
        },
        function (error) {
          return { error: String((error && error.message) || error) }
        },
      )
    }

    /** 复制到剪贴板；失败时退回选中提示，不抛错。 */
    function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text)
          return true
        }
      } catch (error) {
        /* 忽略 */
      }
      return false
    }

    /** 一行摘要：问题 / 重复。 */
    function summary(atlas) {
      if (!atlas) return null
      var issues = Array.isArray(atlas.issues) ? atlas.issues.length : 0
      var dups = atlas.duplicates && Array.isArray(atlas.duplicates.sameName) ? atlas.duplicates.sameName.length : 0
      if (issues === 0 && dups === 0) return h('span', { style: { opacity: 0.6 } }, '体检无问题')
      return h(
        'span',
        { style: S.warn },
        [issues > 0 ? issues + ' 个问题' : null, dups > 0 ? dups + ' 组重复' : null].filter(Boolean).join(' · '),
      )
    }

    /** 一张 skill 卡片。 */
    function SkillCard(props) {
      var s = props.skill
      var origin = s.origin === 'user' ? '用户级' : '插件 ' + s.origin
      var copied = React.useState(false)
      var isCopied = copied[0]
      var setCopied = copied[1]
      return h(
        'div',
        { style: S.card },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h('span', { style: S.name }, s.name),
          h('span', { style: S.badge }, origin),
          Number(s.bodyChars) > 0 ? h('span', { style: { opacity: 0.45, fontSize: '11px' } }, String(s.bodyChars) + ' 字') : null,
        ),
        h('div', { style: S.desc }, s.description || '(没有 description)'),
        h(
          'div',
          { style: { display: 'flex', gap: '8px' } },
          h(
            'button',
            {
              style: S.btn,
              onClick: function () {
                var ok = copyText(s.invocation || '用 ' + s.name + ' skill ')
                setCopied(ok)
                setTimeout(function () { setCopied(false) }, 1500)
              },
            },
            isCopied ? '已复制口令' : '复制唤起口令',
          ),
          h(
            'button',
            {
              style: S.btn,
              onClick: function () { copyText(String(s.file || '')) },
            },
            '复制路径',
          ),
        ),
      )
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

      var load = React.useCallback(function () {
        setLoading('loading')
        readJson(ATLAS_URL).then(function (data) {
          setAtlas(data)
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
            return (String(s.name) + ' ' + String(s.description || '')).toLowerCase().indexOf(kw) >= 0
          })
        : skills

      return h(
        'div',
        { style: S.wrap },
        h(
          'div',
          { style: S.head },
          h('span', { style: S.title }, 'Skill 图鉴'),
          h('span', { style: { opacity: 0.5 } }, skills.length + ' 个'),
        ),
        h('div', { style: S.hint }, '本机已装的 skill（用户级 + 插件自带），一键复制唤起口令。'),
        h(
          'div',
          { style: S.row },
          h('input', {
            style: S.input,
            placeholder: '搜索名字或描述…',
            value: query,
            onChange: function (e) { setQuery(e.target.value) },
          }),
          h('button', { style: S.btn, onClick: load }, loading === 'loading' ? '刷新中' : '刷新'),
        ),
        atlas && atlas.error ? h('div', { style: S.err }, '读取失败：' + atlas.error) : null,
        atlas && !atlas.error ? h('div', { style: { marginBottom: '12px' } }, summary(atlas)) : null,
        shown.length === 0
          ? h('div', { style: S.empty }, skills.length === 0 ? '这台机器上还没装任何 skill' : '没有匹配的 skill')
          : shown.map(function (s) { return h(SkillCard, { key: s.name + '|' + s.file, skill: s }) }),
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
