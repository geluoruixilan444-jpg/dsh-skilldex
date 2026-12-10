/**
 * 2.0.1 的 P2 收尾：链接越界、大文件、控制字符、并发缓存。每条都是评审里跑出来过的问题。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { discoverSkills } from '../lib/discover.js'
import { runCli } from '../lib/cli.js'
import { apply, resetAtlasCache } from '../index.js'

function makeHome(build) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skilldex-p2-'))
  build(dir)
  return dir
}

function writeSkill(dir, text) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), text, 'utf8')
}

test('SKILL.md 经链接指向 skills 目录外时拒绝读取', (t) => {
  let home = ''
  try {
    home = makeHome((dir) => {
      writeSkill(path.join(dir, 'outside'), '---\nname: leaked\ndescription: 这是目录外的文件\n---\n正文')
      fs.mkdirSync(path.join(dir, 'skills'), { recursive: true })
      fs.symlinkSync(path.join(dir, 'outside'), path.join(dir, 'skills', 'sneaky'), 'junction')
      writeSkill(path.join(dir, 'skills', 'ok'), '---\nname: ok\ndescription: 正常的 skill 描述足够长足够长\n---\n' + 'x'.repeat(120))
    })
  } catch (error) {
    t.skip('这台机器建不了 junction：' + error.message)
    return
  }
  const { skills } = discoverSkills({ env: { DSH_HOME: home }, homedir: () => home, cwd: home })
  const sneaky = skills.find((s) => s.name === 'sneaky')
  assert.ok(sneaky, '目录还是要列出来')
  assert.match(String(sneaky.readError), /目录外/)
  assert.equal(sneaky.description, '', '越界文件的内容不能被读进来')
})

test('超大 SKILL.md 只读前一段并标 truncated', () => {
  const home = makeHome((dir) => {
    writeSkill(path.join(dir, 'skills', 'big'), '---\nname: big\ndescription: 一个特别大的 skill 文件描述足够长\n---\n' + 'z'.repeat(400 * 1024))
  })
  const { skills } = discoverSkills({ env: { DSH_HOME: home }, homedir: () => home, cwd: home })
  const big = skills.find((s) => s.name === 'big')
  assert.equal(big.truncated, true)
  assert.ok(big.bodyChars <= 256 * 1024, '正文上限应生效，实际 ' + big.bodyChars)
})

test('CLI 输出不携带终端控制序列', () => {
  const home = makeHome((dir) => {
    writeSkill(path.join(dir, 'skills', 'ansi'), '---\nname: ansi\ndescription: "\u001b[2J\u001b[31mFAKE-ERROR\u001b[0m 描述足够长足够长足够长"\n---\n' + 'x'.repeat(120))
  })
  const { output } = runCli(['list'], { env: { DSH_HOME: home }, homedir: () => home, cwd: home })
  assert.equal(output.includes('\u001b'), false)
  assert.match(output, /FAKE-ERROR/, '文字保留，只去掉控制序列')
})

test('并发请求合并成一次扫描（1.5 秒缓存）', async () => {
  resetAtlasCache()
  let calls = 0
  const routes = []
  const ctx = {
    logger: { warn() {} },
    inject(_services, fn) {
      fn({
        skills: { list: async () => { calls++; return [] } },
        webServer: { register: (route) => { routes.push(route); return () => {} } },
        effect(fn2) { fn2() },
      })
    },
  }
  apply(ctx)
  const hit = () =>
    new Promise((resolve) => {
      const res = { writeHead() {}, end(payload) { resolve(String(payload)) } }
      routes[0].handler({ socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:1' }, method: 'GET' }, res)
    })
  const [a, b] = await Promise.all([hit(), hit()])
  assert.ok(a.length > 0 && b.length > 0)
  assert.equal(calls, 1, '两次并发只应打一次宿主，实际 ' + calls)
})
