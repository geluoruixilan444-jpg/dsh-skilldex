import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'))

test('dsh.client 指向 web 客户端模块', () => {
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.deepEqual(pkg.dsh.client.inject, ['@deepseek-ai/dsh-client-runtime'])
})

test('client.js 会被发布，且出现在 exports 里', () => {
  assert.ok(pkg.files.includes('client.js'), 'files 少 client.js')
  assert.equal(pkg.exports['./client'], './client.js')
})

test('client.js 语法可解析（按浏览器脚本）', () => {
  const src = fs.readFileSync(path.join(PACKAGE_ROOT, 'client.js'), 'utf8')
  assert.doesNotThrow(() => new vm.Script(src, { filename: 'client.js' }))
})

test('client.js 用 __ModuleLoader__ 懒加载且 id 与包名一致', () => {
  const src = fs.readFileSync(path.join(PACKAGE_ROOT, 'client.js'), 'utf8')
  assert.match(src, /window\.__ModuleLoader__\.load\(/)
  assert.match(src, new RegExp("id: '" + pkg.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'"))
})

test('client.js 只依赖 react，不 import 别的包', () => {
  const src = fs.readFileSync(path.join(PACKAGE_ROOT, 'client.js'), 'utf8')
  const requires = [...src.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1])
  assert.deepEqual(requires, ['react'])
})

test('client.js 注册 settings.section 并暴露 apply/inject', () => {
  const src = fs.readFileSync(path.join(PACKAGE_ROOT, 'client.js'), 'utf8')
  assert.match(src, /settings\.section/)
  assert.match(src, /exports\.apply = apply/)
  assert.match(src, /exports\.inject = \['slots'\]/)
})

test('client.js 读的是宿主已有路由，不新增接口', () => {
  const src = fs.readFileSync(path.join(PACKAGE_ROOT, 'client.js'), 'utf8')
  assert.match(src, /'\/dsh-skilldex\/atlas\.json'/)
})
