import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { runCli, parseArgs } from '../lib/cli.js'
import { buildAtlas } from '../index.js'

/** 一棵含两个 skill 的临时树。 */
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skilldex-cli-'))
  const home = path.join(root, 'home')
  const profile = path.join(root, 'profile')
  const write = (rel, text) => {
    const p = path.join(root, rel)
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, text)
  }
  write('home/skills/writer/SKILL.md', '---\nname: writer\ndescription: 写作与文案辅助，负责结构化排版、措辞建议与长文组织\nwhenToUse: 需要写作时\n---\n\n' + 'x'.repeat(200))
  write('profile/node_modules/pkg/package.json', '{"name":"pkg"}')
  write('profile/node_modules/pkg/.dsh/skills/cutter/SKILL.md', '---\nname: cutter\ndescription: 视频剪辑与字幕处理，按平台规格输出可直接发布的成片\nwhenToUse: 需要剪视频时\n---\n\n' + 'y'.repeat(200))
  const env = { DSH_HOME: home, DSH_PROFILE_DIR: profile }
  return { opts: { env, homedir: () => home }, root }
}

test('parseArgs：flag 与位置参数', () => {
  assert.deepEqual(parseArgs(['list', '--json', '--limit', '5']), { positional: ['list'], json: true, limit: 5 })
  assert.deepEqual(parseArgs(['show', 'writer']), { positional: ['show', 'writer'], json: false, limit: null })
})

test('list：列出两个 skill 并标出来源', () => {
  const { opts } = fixture()
  const { code, output } = runCli(['list'], opts)
  assert.equal(code, 0)
  assert.match(output, /writer/)
  assert.match(output, /cutter/)
  assert.match(output, /用户级/)
  assert.match(output, /插件 pkg/)
})

test('list --json：结构可解析', () => {
  const { opts } = fixture()
  const { output } = runCli(['list', '--json'], opts)
  const data = JSON.parse(output)
  assert.equal(data.skills.length, 2)
  assert.ok(Array.isArray(data.roots))
})

test('search：命中与未命中', () => {
  const { opts } = fixture()
  assert.match(runCli(['search', '视频'], opts).output, /cutter/)
  assert.match(runCli(['search', 'zzzz'], opts).output, /没有匹配/)
})

test('show：给出唤起口令', () => {
  const { opts } = fixture()
  const { code, output } = runCli(['show', 'writer'], opts)
  assert.equal(code, 0)
  assert.match(output, /用 writer skill/)
})

test('doctor：全部健康时返回 0', () => {
  const { opts } = fixture()
  const { code, output } = runCli(['doctor'], opts)
  assert.equal(code, 0)
  assert.match(output, /体检通过/)
})

test('dup：没有重复时直说', () => {
  const { opts } = fixture()
  assert.match(runCli(['dup'], opts).output, /没有发现重复/)
})

test('未知命令返回 2', () => {
  const { opts } = fixture()
  assert.equal(runCli(['nope'], opts).code, 2)
})

test('buildAtlas：宿主路由用的结构齐全', () => {
  const { opts } = fixture()
  const atlas = buildAtlas(opts)
  assert.equal(atlas.count, 2)
  assert.equal(atlas.skills.length, 2)
  assert.ok(atlas.skills[0].invocation.includes('skill '))
  assert.ok(Array.isArray(atlas.issues))
  assert.ok(atlas.duplicates && Array.isArray(atlas.duplicates.sameName))
})
