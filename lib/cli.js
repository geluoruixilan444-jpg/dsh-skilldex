import { discoverSkills } from './discover.js'
import { doctor } from './doctor.js'
import { findDuplicates, invocationPrompt, searchSkills } from './duplicates.js'

const HELP = [
  'skilldex —— DSH skill 图鉴',
  '',
  '用法:',
  '  skilldex list [--json] [--limit N]      列出本机所有 skill',
  '  skilldex search <关键词...> [--json]     按名字/描述/whenToUse 搜索（有排序）',
  '  skilldex doctor [--json]                体检：装坏了哪些（有问题时退出码 1）',
  '  skilldex dup [--json]                   重复检测：同名/同义',
  '  skilldex show <名字>                    看详情与唤起口令',
  '',
  '选项: --json 输出 JSON / --limit N 只显示前 N 条',
].join('\n')

export function parseArgs(argv) {
  const positional = []
  let json = false
  let limit = null
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') json = true
    else if (a === '--limit') { const n = Number(argv[++i]); if (Number.isFinite(n) && n > 0) limit = Math.floor(n) }
    else if (a.startsWith('--limit=')) { const n = Number(a.slice(8)); if (Number.isFinite(n) && n > 0) limit = Math.floor(n) }
    else positional.push(a)
  }
  return { positional, json, limit }
}

export function runCli(argv, opts = {}) {
  const { positional, json, limit } = parseArgs(argv)
  const command = positional[0] ?? 'list'
  const { skills, problems, roots } = discoverSkills(opts)

  if (command === 'help' || command === '--help' || command === '-h') return { code: 0, output: HELP }

  if (command === 'list') {
    const shown = limit ? skills.slice(0, limit) : skills
    if (json) return { code: 0, output: JSON.stringify({ skills: shown, problems, roots }, null, 2) }
    const lines = []
    lines.push('已装 skill ' + skills.length + ' 个（来源：' + roots.map((r) => r.kind).join(' + ') + '）')
    lines.push('')
    for (const s of shown) {
      lines.push('  ' + clean(s.name))
      lines.push('    ' + shorten(String(s.description || '(无 description)'), 78))
      if (String(s.whenToUse ?? '').trim().length > 0) lines.push('    何时用: ' + shorten(String(s.whenToUse), 72))
      lines.push('    ' + shortOrigin(s) + ' · ' + (s.bodyChars === null || s.bodyChars === undefined ? '正文未读' : Number(s.bodyChars) + ' 字') + ' · ' + String(s.dirName ?? ''))
    }
    if (limit && skills.length > shown.length) lines.push('\n  ... 还有 ' + (skills.length - shown.length) + ' 个（--limit 已截断）')
    if (problems.length > 0) lines.push('\n有 ' + problems.length + ' 个目录没有 SKILL.md 或链接已断，跑 ' + BT + 'skilldex doctor' + BT + ' 看详情')
    return { code: 0, output: lines.join('\n') }
  }

  if (command === 'search') {
    const kw = positional.slice(1).join(' ').trim()
    if (!kw) return { code: 2, output: '用法: skilldex search <关键词>' }
    const hits = searchSkills(skills, kw)
    if (json) return { code: 0, output: JSON.stringify({ keyword: kw, skills: hits }, null, 2) }
    if (hits.length === 0) return { code: 0, output: '没有匹配 "' + kw + '" 的 skill' }
    return { code: 0, output: hits.map((s) => '  ' + clean(s.name) + '\n    ' + shorten(String(s.description || '(无 description)'), 78) + (String(s.whenToUse ?? '').trim().length > 0 ? '\n    何时用: ' + shorten(String(s.whenToUse), 72) : '')).join('\n') }
  }

  if (command === 'doctor') {
    const issues = doctor(skills)
    const errs = issues.filter((i) => i.level === 'error')
    const warns = issues.filter((i) => i.level === 'warn')
    if (json) return { code: errs.length + problems.length > 0 ? 1 : 0, output: JSON.stringify({ issues, problems, summary: { errors: errs.length + problems.length, warnings: warns.length } }, null, 2) }
    if (issues.length === 0 && problems.length === 0) return { code: 0, output: '体检通过：' + skills.length + ' 个 skill 没有发现问题' }
    const lines = []
    lines.push('问题 ' + (errs.length + problems.length) + ' 个 / 警告 ' + warns.length + ' 个')
    for (const i of errs) lines.push('  x ' + clean(i.name) + '  [' + i.code + '] ' + i.message)
    for (const p of problems) lines.push('  x ' + clean(p.name) + '  [' + p.kind + '] ' + problemText(p))
    for (const i of warns) lines.push('  ! ' + clean(i.name) + '  [' + i.code + '] ' + i.message)
    return { code: errs.length + problems.length > 0 ? 1 : 0, output: lines.join('\n') }
  }

  if (command === 'dup') {
    const { sameName, similar } = findDuplicates(skills)
    if (json) return { code: 0, output: JSON.stringify({ sameName: sameName.map((g) => ({ name: g.name, members: g.members.map((m) => ({ name: m.name, origin: m.origin, file: m.file })) })), similar: similar.map((p) => ({ score: Number(p.score.toFixed(3)), a: p.a.name, b: p.b.name })) }, null, 2) }
    if (sameName.length === 0 && similar.length === 0) return { code: 0, output: '没有发现重复' }
    const lines = []
    if (sameName.length > 0) {
      lines.push('同名 ' + sameName.length + ' 组：')
      for (const g of sameName) { lines.push('  ' + clean(g.name)); for (const m of g.members) lines.push('    <- ' + shortOrigin(m) + '  ' + clean(m.file)) }
    }
    if (similar.length > 0) {
      lines.push(''); lines.push('描述相近 ' + similar.length + ' 对：')
      for (const p of similar) lines.push('  ' + clean(p.a.name) + '  ≈  ' + clean(p.b.name) + '  (' + Math.round(p.score * 100) + '%)')
    }
    return { code: 0, output: lines.join('\n') }
  }

  if (command === 'show') {
    const target = positional[1]
    if (!target) return { code: 2, output: '用法: skilldex show <名字>' }
    const hit = skills.find((s) => String(s.name) === target) ?? skills.find((s) => String(s.name).toLowerCase() === target.toLowerCase())
    if (!hit) return { code: 1, output: '没有这个 skill: ' + target }
    if (json) return { code: 0, output: JSON.stringify({ ...hit, invocation: invocationPrompt(String(hit.name)) }, null, 2) }
    const lines = [clean(hit.name), '', '  来源    ' + shortOrigin(hit), '  文件    ' + clean(hit.file || '(未知)') + (hit.truncated ? '（文件过大，只读了前 256KB）' : ''), '  正文    ' + (hit.bodyChars === null || hit.bodyChars === undefined ? '未读（数据来自宿主）' : Number(hit.bodyChars) + ' 字'), '  修改    ' + String(hit.modifiedAt ?? '未知'), '', '  说明    ' + String(hit.description || '(无)'), '  何时用  ' + String(hit.whenToUse || '(未写)'), '', '  唤起口令：', '    ' + invocationPrompt(String(hit.name))]
    return { code: 0, output: lines.join('\n') }
  }

  return { code: 2, output: '未知命令: ' + command + '\n\n' + HELP }
}

/** 终端里给命令名加反引号（Windows 终端不认 ANSI 时也能看）。 */
const BT = '`'

function problemText(p) {
  if (p.kind === 'broken-link') return '目录是一个断掉的链接'
  return '目录里没有 SKILL.md'
}
function baseName(p) { const parts = String(p).split(/[\\/]/); return parts[parts.length - 1] ?? String(p) }
function shortOrigin(s) { return s.origin === 'user' ? '用户级' : (s.origin === 'agents' ? '用户级(.agents)' : (s.origin === 'project' ? '项目级' : '插件 ' + String(s.origin))) }
function shorten(text, max) { const t = clean(text).replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max) + '…' : t }

/**
 * 去掉终端控制序列：ESC 序列、C0 控制字符（保留换行/制表）。
 * skill 文件是不可信输入，列表里不该出现能清屏、伪造报错、改剪贴板的东西。
 * @param {unknown} text 原始文本。
 * @returns {string} 清洗后的文本。
 */
function clean(text) {
  return String(text ?? '')
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?/g, '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
}
