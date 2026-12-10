/**
 * 回归测试：每一条对应一次真机上发生过的失效，修之前这些用例必须是红的。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { discoverSkills, mergeHostSkills } from '../lib/discover.js'
import { parseFrontmatter } from '../lib/frontmatter.js'
import { doctor } from '../lib/doctor.js'
import { findDuplicates, searchSkills } from '../lib/duplicates.js'
import { runCli } from '../lib/cli.js'
import { checkLocalRequest } from '../index.js'

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'))

/** 造一个临时 DSH 目录树。 */
function makeHome(build) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skilldex-reg-'))
  build(dir)
  return dir
}

/** 写一个 SKILL.md。 */
function writeSkill(dir, frontmatter) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), frontmatter, 'utf8')
}

test('list：有杂项目录时不崩（BT 未定义的老 bug）', () => {
  const home = makeHome((dir) => {
    writeSkill(path.join(dir, 'skills', 'ok'), '---\nname: ok\ndescription: 一个描述足够长的测试 skill 吧\n---\n' + 'x'.repeat(120))
    fs.mkdirSync(path.join(dir, 'skills', 'stray'), { recursive: true })
  })
  const { code, output } = runCli(['list'], { env: { DSH_HOME: home }, homedir: () => home, cwd: home })
  assert.equal(code, 0)
  assert.match(output, /有 1 个目录没有 SKILL.md 或链接已断/)
})

test('discover：插件 skill 的四种真实布局都能扫到', () => {
  const home = makeHome((dir) => {
    const nm = path.join(dir, 'profiles', 'desktop', 'node_modules')
    writeSkill(path.join(nm, 'p1', 'skills', 'a'), '---\nname: a\ndescription: alpha 描述足够长足够长足够长\n---\n' + 'y'.repeat(120))
    writeSkill(path.join(nm, 'p2', '.dsh', 'skills', 'b'), '---\nname: b\ndescription: beta 描述足够长足够长足够长\n---\n' + 'y'.repeat(120))
    writeSkill(path.join(nm, 'p3', 'dsh', 'skills', 'c'), '---\nname: c\ndescription: gamma 描述足够长足够长足够长\n---\n' + 'y'.repeat(120))
    fs.mkdirSync(path.join(nm, 'p4', 'payload'), { recursive: true })
    fs.writeFileSync(path.join(nm, 'p4', 'payload', 'SKILL.md'), '---\nname: d\ndescription: delta 描述足够长足够长足够长\n---\n' + 'y'.repeat(120))
  })
  const { skills } = discoverSkills({ env: { DSH_HOME: home }, homedir: () => home, cwd: home })
  assert.deepEqual(skills.map((s) => s.name).sort(), ['a', 'b', 'c', 'd'])
})

test('discover：软链接（junction）的 skill 目录不再被静默丢掉', () => {
  const home = makeHome((dir) => {
    const outside = path.join(dir, 'outside-skill')
    writeSkill(outside, '---\nname: linked\ndescription: 链接进来的 skill 描述足够长足够长\n---\n' + 'z'.repeat(120))
    fs.mkdirSync(path.join(dir, 'skills'), { recursive: true })
    fs.symlinkSync(outside, path.join(dir, 'skills', 'linked'), 'junction')
  })
  const { skills } = discoverSkills({ env: { DSH_HOME: home }, homedir: () => home, cwd: home })
  assert.deepEqual(skills.map((s) => s.name), ['linked'])
})

test('frontmatter：引号里的 # 是正文，块标量不带 | 标记，when-to-use 归一', () => {
  const quoted = parseFrontmatter('---\nname: q\ndescription: "看 C# 与 issue #1 怎么修"\n---\n正文')
  assert.equal(quoted.data.description, '看 C# 与 issue #1 怎么修')

  const block = parseFrontmatter('---\nname: b\ndescription: |\n  第一行\n  第二行\n---\n正文')
  assert.equal(block.data.description, '第一行\n第二行')

  const kebab = parseFrontmatter('---\nname: k\nwhen-to-use: 用户要审查代码时\n---\n正文')
  assert.equal(kebab.data.whenToUse, '用户要审查代码时')

  const flow = parseFrontmatter('---\nname: f\napps: [a, b]\n---\n正文')
  assert.deepEqual(flow.data.apps, ['a', 'b'])
})

test('doctor + cli：坏目录计入问题并让退出码变 1', () => {
  const home = makeHome((dir) => {
    fs.mkdirSync(path.join(dir, 'skills', 'orphan'), { recursive: true })
  })
  const opts = { env: { DSH_HOME: home }, homedir: () => home, cwd: home }
  const { code, output } = runCli(['doctor'], opts)
  assert.equal(code, 1)
  assert.match(output, /问题 1 个/)
  assert.match(output, /orphan/)
})

test('duplicates：共用套话不报假重复，逐字相同才报', () => {
  const template = 'Create, edit, inspect, and review %s through the Univer Units and the structured tools of the DSH host.'
  const skills = [
    { name: 'office-docx', description: template.replace('%s', 'Word documents (.docx)') },
    { name: 'office-pptx', description: template.replace('%s', 'PowerPoint presentations (.pptx)') },
    { name: 'office-xlsx', description: template.replace('%s', 'Excel workbooks (.xlsx)') },
    { name: 'univer-doc', description: template.replace('%s', 'Doc Units') },
    { name: 'univer-slide', description: template.replace('%s', 'Slide Units') },
    { name: 'dup-a', description: '把文章排成可直接打印的 A4 Word，一页纸结构、固定行距、版心预算。' },
    { name: 'dup-b', description: '把文章排成可直接打印的 A4 Word，一页纸结构、固定行距、版心预算。' },
  ]
  const { similar } = findDuplicates(skills)
  const names = similar.map((p) => [p.a.name, p.b.name].sort().join('|'))
  assert.ok(names.includes('dup-a|dup-b'), '逐字相同的两条必须报出来')
  assert.ok(!names.some((n) => n.includes('docx') && n.includes('pptx')), 'docx 与 pptx 不该被判重复')
})

test('search：中文查询能命中英文描述的 skill，且同名只出一条', () => {
  const skills = [
    { name: 'office-xlsx', description: 'Read, write and format Excel workbooks and sheets.' },
    { name: 'office-pptx', description: 'Build PowerPoint slides and presentations.' },
    { name: 'printable-doc', description: 'Print layout for Word documents.' },
    { name: 'printable-doc', description: 'Print layout for Word documents (copy from plugin).' },
  ]
  assert.equal(searchSkills(skills, '做表格')[0].name, 'office-xlsx')
  assert.equal(searchSkills(skills, '做个 PPT')[0].name, 'office-pptx')
  const printed = searchSkills(skills, '打印成 word')
  assert.equal(printed.filter((s) => s.name === 'printable-doc').length, 1)
})

test('atlas 路由：非 loopback / 陌生 Host / 写上方法 一律拒绝', () => {
  const ok = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:56820' }, method: 'GET' }
  assert.equal(checkLocalRequest(ok).ok, true)
  assert.equal(checkLocalRequest({ ...ok, socket: { remoteAddress: '192.168.1.9' } }).status, 403)
  assert.equal(checkLocalRequest({ ...ok, headers: { host: 'evil.example' } }).status, 403)
  assert.equal(checkLocalRequest({ ...ok, headers: { host: '127.0.0.1:56820', origin: 'http://evil.example' } }).status, 403)
  assert.equal(checkLocalRequest({ ...ok, method: 'POST' }).status, 405)
})

test('mergeHostSkills：宿主结果优先，扫盘独有的标成 diskOnly', () => {
  const scan = { skills: [{ name: 'a', origin: 'user', description: '磁盘上的旧描述', whenToUse: '', file: 'A', bodyChars: 10, extra: [] }] }
  const merged = mergeHostSkills(scan, [{ name: 'a', description: '宿主里的新描述' }, { name: 'b', description: '只有宿主知道它', provider: 'office' }])
  assert.equal(merged.find((s) => s.name === 'a').description, '宿主里的新描述')
  assert.equal(merged.find((s) => s.name === 'b').origin, 'office')
})

test('package.json：兼容区间写在宿主真读的 engines.dsh，测试也随包发布', () => {
  assert.ok(pkg.engines && typeof pkg.engines.dsh === 'string', '缺 engines.dsh，宿主会忽略兼容区间')
  assert.equal(pkg.dsh.compatibility, undefined, 'dsh.compatibility 是死字段，别写回去')
  assert.ok(pkg.files.includes('test'), 'files 少 test，装出来的包无法按自身声明验收')
  assert.match(pkg.scripts.test, /test\/\*\.test\.mjs/)
})
