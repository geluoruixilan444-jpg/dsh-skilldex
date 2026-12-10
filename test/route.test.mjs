/**
 * 宿主半边的接线测试：apply 到底有没有注册路由、路由怎么答。
 * 用最小的假 ctx / 假 req / 假 res —— 这不是复刻宿主契约，只是防止接线被改断。
 */
import assert from 'node:assert/strict'
import test from 'node:test'

import { apply, ATLAS_ROUTE, buildAtlasFromHost } from '../index.js'

/** 装一个假 ctx，返回注册到的路由。 */
function mount() {
  const routes = []
  const cleanups = []
  const ctx = {
    logger: { warn() {} },
    inject(_services, fn) {
      const child = {
        skills: { list: async () => [] },
        webServer: { register: (route) => { routes.push(route); return () => {} } },
        effect(fn) { cleanups.push(fn()) },
      }
      fn(child)
    },
  }
  apply(ctx)
  return { routes, cleanups }
}

/** 发一次假请求。 */
function call(route, req) {
  return new Promise((resolve) => {
    const res = {
      status: 0,
      writeHead(status) { this.status = status },
      end(payload) { resolve({ status: this.status, body: payload ?? '' }) },
    }
    route.handler(req, res)
  })
}

test('apply 注册图鉴路由（exact）', () => {
  const { routes } = mount()
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, ATLAS_ROUTE)
  assert.equal(routes[0].kind, 'exact')
})

test('loopback 同源 GET → 200 且带 count/skills', async () => {
  const { routes } = mount()
  const res = await call(routes[0], { socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:56820' }, method: 'GET' })
  assert.equal(res.status, 200)
  const atlas = JSON.parse(res.body)
  assert.equal(typeof atlas.count, 'number')
  assert.ok(Array.isArray(atlas.skills))
})

test('陌生 Host / 局域网对端 / POST 全被挡', async () => {
  const { routes } = mount()
  const evil = await call(routes[0], { socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'evil.example' }, method: 'GET' })
  const lan = await call(routes[0], { socket: { remoteAddress: '10.0.0.7' }, headers: { host: '127.0.0.1:56820' }, method: 'GET' })
  const post = await call(routes[0], { socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'localhost:56820' }, method: 'POST' })
  assert.equal(evil.status, 403)
  assert.equal(lan.status, 403)
  assert.equal(post.status, 405)
})

test('宿主 skills 服务坏了也不影响出数据（退回扫盘）', async () => {
  const broken = { list: async () => { throw new Error('boom') } }
  const atlas = await buildAtlasFromHost(broken)
  assert.equal(atlas.source, 'scan')
  assert.ok(Array.isArray(atlas.skills))
})
