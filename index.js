/**
 * dsh-skilldex —— 宿主半边。
 *
 * 现在只做一件事：把图鉴数据以 JSON 暴露给页面（GET /dsh-skilldex/atlas.json），
 * 供后续的设置页卡片读取。CLI（bin/skilldex.mjs）不依赖这里，可以单独用。
 *
 * 约束与 dsh-liftoff 一致：不 import 任何 DSH 包，webServer 用 ctx.inject 迟到接入，
 * 任何失败都只 warn —— 图鉴挂了不能连累 DSH 起来。
 */
import { discoverSkills } from './lib/discover.js'
import { doctor } from './lib/doctor.js'
import { findDuplicates, invocationPrompt } from './lib/duplicates.js'

/** Cordis 诊断用的插件名。 */
export const name = 'skilldex'

/** 没有必需服务。 */
export const inject = []

/** 路由：图鉴 JSON。 */
export const ATLAS_ROUTE = '/dsh-skilldex/atlas.json'

/**
 * 组装图鉴数据。
 * @param {{ env?: Record<string, string | undefined>, homedir?: () => string }} [opts] 环境覆盖。
 * @returns {Record<string, unknown>} 数据。
 */
export function buildAtlas(opts = {}) {
  const { skills, problems, roots } = discoverSkills(opts)
  const issues = doctor(skills)
  const { sameName, similar } = findDuplicates(skills)
  return {
    generatedAt: new Date().toISOString(),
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

  ctx.inject(['webServer'], (child) => {
    child.effect(() => {
      const dispose = child.webServer.register({
        kind: 'exact',
        path: ATLAS_ROUTE,
        handler: (req, res) => {
          let payload
          try {
            payload = JSON.stringify(buildAtlas())
          } catch (error) {
            payload = JSON.stringify({ error: error instanceof Error ? error.message : String(error) })
          }
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(payload),
            'Cache-Control': 'no-store',
          })
          res.end(payload)
        },
      })
      return () => {
        try {
          dispose?.()
        } catch (error) {
          warn('注销路由失败：' + (error instanceof Error ? error.message : String(error)))
        }
      }
    })
  })
}
