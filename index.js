/**
 * dsh-skilldex —— 宿主半边。
 *
 * 做两件事：
 *   1. 把图鉴数据以 JSON 暴露给设置页卡片（GET /dsh-skilldex/atlas.json）。
 *   2. 数据是**并集**：宿主 `ctx.skills.list()` + 扫盘。实测宿主不带 scope 调用时只返回
 *      provider 注册的那部分（本机 16 个），文件系统来源的用户级 skill 它不返回；
 *      反过来 provider 动态注册的 skill 又不在任何约定目录里。两边都不能单用。
 *
 * 约束与 dsh-liftoff 一致：不 import 任何 DSH 包，webServer 用 ctx.inject 迟到接入，
 * 任何失败都只 warn —— 图鉴挂了不能连累 DSH 起来。
 */
import { discoverSkills, mergeHostSkills } from './lib/discover.js'
import { doctor } from './lib/doctor.js'
import { findDuplicates, invocationPrompt } from './lib/duplicates.js'

/** Cordis 诊断用的插件名。 */
export const name = 'skilldex'

/** 没有必需服务；skills 是可选的（见 apply 里的 ctx.inject）。 */
export const inject = []

/** 路由：图鉴 JSON。 */
export const ATLAS_ROUTE = '/dsh-skilldex/atlas.json'

/** 图鉴缓存时长（毫秒）：并发请求合并成一次扫描，别让一个网页把事件循环占满。 */
export const ATLAS_CACHE_MS = 1500

const atlasCache = { at: 0, value: null, inflight: null }

/**
 * 组装图鉴数据（扫盘版；测试与 CLI 直接用这个）。
 * @param {{ env?: Record<string, string | undefined>, homedir?: () => string, cwd?: string }} [opts] 环境覆盖。
 * @returns {Record<string, unknown>} 数据。
 */
export function buildAtlas(opts = {}) {
  const scan = discoverSkills(opts)
  return assemble(scan.skills, scan.problems, scan.roots, 'scan')
}

/**
 * 组装图鉴数据（宿主版：优先 ctx.skills.list()）。
 * @param {{ list?: (options?: Record<string, unknown>) => Promise<Array<Record<string, unknown>>> } | null} hostSkills 宿主 skills 服务。
 * @param {{ env?: Record<string, string | undefined>, homedir?: () => string, cwd?: string }} [opts] 环境覆盖。
 * @returns {Promise<Record<string, unknown>>} 数据。
 */
export async function buildAtlasFromHost(hostSkills, opts = {}) {
  const scan = discoverSkills(opts)
  if (!hostSkills || typeof hostSkills.list !== 'function') return assemble(scan.skills, scan.problems, scan.roots, 'scan')
  let list = null
  try {
    list = await hostSkills.list({})
  } catch {
    return assemble(scan.skills, scan.problems, scan.roots, 'scan')
  }
  if (!Array.isArray(list)) return assemble(scan.skills, scan.problems, scan.roots, 'scan')
  const merged = mergeHostSkills(scan, list)
  return assemble(merged, scan.problems, scan.roots, 'host')
}

/**
 * 把记录组装成对外的图鉴结构。
 * @param {Array<Record<string, unknown>>} skills skill 记录。
 * @param {Array<Record<string, unknown>>} problems 扫描问题。
 * @param {Array<Record<string, string>>} roots 扫描根。
 * @param {'scan' | 'host'} source 数据来源。
 * @returns {Record<string, unknown>} 图鉴。
 */
function assemble(skills, problems, roots, source) {
  const issues = doctor(skills)
  const { sameName, similar } = findDuplicates(skills)
  return {
    generatedAt: new Date().toISOString(),
    source,
    roots,
    count: skills.length,
    skills: skills.map((s) => ({ ...s, invocation: invocationPrompt(String(s.name)) })),
    missing: problems,
    issues,
    duplicates: {
      sameName: sameName.map((g) => ({ name: g.name, origins: g.members.map((m) => m.origin) })),
      similar: similar.map((p) => ({ score: Number(p.score.toFixed(3)), a: p.a.name, b: p.b.name })),
    },
  }
}

/**
 * 判断一个请求是不是本机同源请求。
 *
 * 宿主的 token 鉴权只挂在首页和 /api 前缀上，插件路由天然在它外面；这张图鉴里有本机
 * 绝对路径和 skill 清单，所以这里自己把关：只放行 loopback 对端，Host 必须是本机名，
 * Origin 带了就必须同源。
 * @param {{ socket?: { remoteAddress?: string }, headers?: Record<string, unknown>, method?: string }} req 请求。
 * @returns {{ ok: true } | { ok: false, status: number, message: string }} 判定结果。
 */
export function checkLocalRequest(req) {
  const remote = String(req?.socket?.remoteAddress ?? '')
  if (!isLoopbackAddress(remote)) return { ok: false, status: 403, message: 'only loopback peers may read the atlas' }

  const headers = req?.headers ?? {}
  const host = String(headers.host ?? '')
  if (!isLocalHostHeader(host)) return { ok: false, status: 403, message: 'unexpected Host header' }

  const origin = String(headers.origin ?? '')
  if (origin.length > 0) {
    let originHost = ''
    try {
      originHost = new URL(origin).host
    } catch {
      return { ok: false, status: 403, message: 'malformed Origin header' }
    }
    if (originHost !== host) return { ok: false, status: 403, message: 'cross-origin reads are not allowed' }
  }

  const method = String(req?.method ?? 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') return { ok: false, status: 405, message: 'method not allowed' }
  return { ok: true }
}

/**
 * 判断对端地址是不是 loopback。
 * @param {string} address 对端地址。
 * @returns {boolean} 是否本机。
 */
function isLoopbackAddress(address) {
  const value = address.toLowerCase()
  if (value === '127.0.0.1' || value === '::1' || value === '::ffff:127.0.0.1') return true
  return value.startsWith('127.')
}

/**
 * 判断 Host 头是不是本机名（带任意端口）。
 * @param {string} host Host 头。
 * @returns {boolean} 是否本机。
 */
function isLocalHostHeader(host) {
  const value = host.trim().toLowerCase()
  if (value.length === 0) return true
  const name = value.startsWith('[') ? value.slice(0, value.indexOf(']') + 1) : value.split(':')[0]
  return name === '127.0.0.1' || name === 'localhost' || name === '[::1]'
}

/**
 * 插件主体。
 * @param {import('@deepseek-ai/cordis').Context} ctx 上下文。
 */
export function apply(ctx) {
  const warn = (message) => {
    try {
      ctx.logger?.warn?.('[' + name + '] ' + message)
    } catch {
      /* 日志不能成为失败原因 */
    }
  }

  const state = { skills: null }

  // skills 是可选的：宿主没有这个服务时 inject 回调不会被调用，图鉴退回扫盘。
  try {
    ctx.inject(['skills'], (child) => {
      child.effect(() => {
        state.skills = child.skills
        return () => {
          state.skills = null
        }
      })
    })
  } catch (error) {
    warn('接入 skills 服务失败，图鉴退回扫盘：' + message(error))
  }

  ctx.inject(['webServer'], (child) => {
    child.effect(() => {
      const dispose = child.webServer.register({
        kind: 'exact',
        path: ATLAS_ROUTE,
        handler: (req, res) => {
          respond(req, res, state).catch((error) => warn('处理图鉴请求失败：' + message(error)))
        },
      })
      return () => {
        try {
          dispose?.()
        } catch (error) {
          warn('注销路由失败：' + message(error))
        }
      }
    })
  })
}

/**
 * 处理一次图鉴请求。
 * @param {Record<string, unknown>} req 请求。
 * @param {Record<string, unknown>} res 响应。
 * @param {{ skills: unknown }} state 宿主服务状态。
 * @returns {Promise<void>} 完成。
 */
async function respond(req, res, state) {
  const guard = checkLocalRequest(req)
  if (guard.ok !== true) {
    writeJson(res, guard.status, { error: guard.message })
    return
  }
  let payload
  try {
    payload = JSON.stringify(await atlasFor(state.skills))
  } catch (error) {
    writeJson(res, 500, { error: message(error) })
    return
  }
  writeJson(res, 200, payload, String(req.method).toUpperCase() === 'HEAD')
}

/** 清空图鉴缓存（测试用）。 */
export function resetAtlasCache() {
  atlasCache.at = 0
  atlasCache.value = null
  atlasCache.inflight = null
}

/**
 * 取图鉴：命中缓存就直接给，正在算就复用同一个 promise。
 * @param {unknown} hostSkills 宿主 skills 服务。
 * @returns {Promise<Record<string, unknown>>} 图鉴。
 */
async function atlasFor(hostSkills) {
  const now = Date.now()
  if (atlasCache.value !== null && now - atlasCache.at < ATLAS_CACHE_MS) return atlasCache.value
  if (atlasCache.inflight !== null) return atlasCache.inflight
  atlasCache.inflight = buildAtlasFromHost(hostSkills)
    .then((value) => {
      atlasCache.value = value
      atlasCache.at = Date.now()
      return value
    })
    .finally(() => {
      atlasCache.inflight = null
    })
  return atlasCache.inflight
}

/**
 * 发一个 JSON 响应。
 * @param {Record<string, unknown>} res 响应对象。
 * @param {number} status 状态码。
 * @param {unknown} body 响应体。
 * @param {boolean} [headOnly] 只发头不发体。
 */
function writeJson(res, status, body, headOnly = false) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body)
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  }
  res.writeHead(status, headers)
  res.end(headOnly ? undefined : payload)
}

/**
 * 取错误文本。
 * @param {unknown} error 错误。
 * @returns {string} 文本。
 */
function message(error) {
  return error instanceof Error ? error.message : String(error)
}
