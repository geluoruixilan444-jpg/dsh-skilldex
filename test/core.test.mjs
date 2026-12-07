import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { parseFrontmatter } from '../lib/frontmatter.js'
import { discoverSkills, listPackageDirs } from '../lib/discover.js'
import { doctor } from '../lib/doctor.js'
import { findDuplicates, normalizeName, similarity, tokenize } from '../lib/duplicates.js'

/** 造一个临时目录树。 */
function makeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skilldex-'))
  const home = path.join(root, 'home')
  const profile = path.join(home, 'profiles', 'desktop')
  const write = (rel, text) => {
    const p = path.join(root, rel)
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, text)
  }
  return { root, home, profile, write }
}

const GOOD = (name, desc, when) =>
  '---\nname: ' + name + '\ndescription: ' + desc + '\nwhenToUse: ' + when + '\n---\n\n' + 'x'.repeat(200) + '\n'

test('frontmatter：基本解析', () => {
  const { data, body, hasFrontmatter } = parseFrontmatter('---\nname: foo\ndescription: 做点事\n---\n\n正文')
  assert.equal(hasFrontmatter, true)
  assert.equal(data.name, 'foo')
  assert.equal(data.description, '做点事')
  assert.equal(body.trim(), '正文')
})

test('frontmatter：引号与行尾注释', () => {
  const { data } = parseFrontmatter('---\nname: "bar"\ndescription: 一句话 # 这是注释\n---\n')
  assert.equal(data.name, 'bar')
  assert.equal(data.description, '一句话')
})

test('frontmatter：没有 frontmatter 时不瞎猜', () => {
  const { data, hasFrontmatter, body } = parseFrontmatter('# 标题\n正文')
  assert.equal(hasFrontmatter, false)
  assert.deepEqual(data, {})
  assert.match(body, /标题/)
})

test('frontmatter：BOM 也能读', () => {
  const { data } = parseFrontmatter('\ufeff---\nname: bom\n---\n')
  assert.equal(data.name, 'bom')
})

test('discover：用户级 + 插件自带 + @scope 包', () => {
  const t = makeTree()
  t.write('home/skills/alpha/SKILL.md', GOOD('alpha', '做 alpha 相关的工作，处理写作与排版', '需要 alpha 时'))
  t.write('home/skills/broken/README.md', '没有 SKILL.md')
  t.write('home/profiles/desktop/node_modules/plain-pkg/package.json', '{"name":"plain-pkg"}')
  t.write('home/profiles/desktop/node_modules/plain-pkg/.dsh/skills/beta/SKILL.md', GOOD('beta', '做 beta 相关的工作，处理视频与字幕', '需要 beta 时'))
  t.write('home/profiles/desktop/node_modules/@scope/scoped/package.json', '{"name":"@scope/scoped"}')
  t.write('home/profiles/desktop/node_modules/@scope/scoped/.dsh/skills/gamma/SKILL.md', GOOD('gamma', '做 gamma 相关的工作，处理表格与计算', '需要 gamma 时'))

  const { skills, problems, roots } = discoverSkills({ env: { DSH_HOME: t.home, DSH_PROFILE_DIR: t.profile }, homedir: () => t.home })
  assert.deepEqual(skills.map((s) => s.name).sort(), ['alpha', 'beta', 'gamma'])
  assert.equal(skills.find((s) => s.name === 'alpha').origin, 'user')
  assert.equal(skills.find((s) => s.name === 'beta').origin, 'plain-pkg')
  assert.equal(skills.find((s) => s.name === 'gamma').origin, '@scope/scoped')
  assert.equal(problems.length, 1)
  assert.equal(problems[0].name, 'broken')
  assert.ok(roots.length >= 2)
})

test('discover：listPackageDirs 处理 @scope', () => {
  const t = makeTree()
  t.write('home/nm/@s/p/package.json', '{}')
  t.write('home/nm/z/package.json', '{}')
  const dirs = listPackageDirs(path.join(t.home, 'nm')).map((d) => path.basename(d)).sort()
  assert.deepEqual(dirs, ['p', 'z'])
})

test('doctor：缺 description / 缺 frontmatter / 名字不符', () => {
  const skills = [
    { name: 'a', dirName: 'a', file: 'A', description: '', whenToUse: '', hasFrontmatter: true, bodyChars: 200, readError: null },
    { name: 'b', dirName: 'b', file: 'B', description: '太短', whenToUse: '', hasFrontmatter: true, bodyChars: 200, readError: null },
    { name: 'c', dirName: 'c-dir', file: 'C', description: '一句话说清楚用途，包含触发边界与做法的描述', whenToUse: '用时', hasFrontmatter: true, bodyChars: 200, readError: null },
    { name: 'd', dirName: 'd', file: 'D', description: '', whenToUse: '', hasFrontmatter: false, bodyChars: 10, readError: null },
  ]
  const issues = doctor(skills)
  const codes = issues.map((i) => i.code)
  assert.ok(codes.includes('no-description'))
  assert.ok(codes.includes('thin-description'))
  assert.ok(codes.includes('name-dir-mismatch'))
  assert.ok(codes.includes('no-frontmatter'))
  assert.equal(issues.filter((i) => i.level === 'error').length >= 2, true)
})

test('duplicates：同名与同义分开报', () => {
  const a = { name: 'write-helper', description: '写作与文案的排版辅助，处理长文与结构', origin: 'user', file: 'A' }
  const b = { name: 'write_helper', description: '写作与文案的排版辅助，处理长文与结构', origin: 'pkg', file: 'B' }
  const { sameName } = findDuplicates([a, b])
  assert.equal(sameName.length, 1, '下划线与横线应视为同名')
  assert.equal(normalizeName('a_b-c'), 'a-b-c')

  const c = { name: 'doc-writer', description: '写作与文案的排版辅助，处理长文与结构', origin: 'user', file: 'C' }
  const d = { name: 'video-maker', description: '视频剪辑与字幕生成，输出成片', origin: 'user', file: 'D' }
  const r2 = findDuplicates([c, d])
  assert.equal(r2.similar.length, 0, '完全不同的描述不该误报')

  const e = { name: 'doc-writer-2', description: '写作与文案的排版辅助，处理长文与结构', origin: 'user', file: 'E' }
  assert.ok(similarity(tokenize(c.description), tokenize(e.description)) > 0.9)
  assert.equal(findDuplicates([c, e]).similar.length, 1)
})
