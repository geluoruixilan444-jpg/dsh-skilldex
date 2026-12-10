/**
 * 发现本机所有已装 skill。
 *
 * 两个入口：
 *   1. 宿主在跑的时候，图鉴优先用 `ctx.skills.list()` 的结果 —— 那是唯一权威来源，
 *      因为插件自带的 skill 由各自的 provider 注册，落在哪个目录没有统一约定。
 *   2. 没有宿主（CLI、冷装、宿主服务缺失）时退回扫盘，按真机上出现过的四种布局扫：
 *      `<包>/skills/<名字>/`、`<包>/.dsh/skills/<名字>/`、`<包>/dsh/skills/<名字>/`、
 *      `<包>/payload/SKILL.md`（单文件包）。
 *
 * 只读，不执行任何 skill 里的东西。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { parseFrontmatter } from './frontmatter.js'

/** 一个 skill 的规范文件名。 */
export const SKILL_FILE = 'SKILL.md'

/** 单文件最多读这么多字节；再大只读前面一段，避免 15MB 的"SKILL.md"拖死扫描。 */
export const MAX_SKILL_BYTES = 256 * 1024

/** 插件包里 SKILL.md 的四种真实布局（前三种是目录，最后一种是单文件）。 */
export const PLUGIN_SKILL_LAYOUTS = ['skills', '.dsh/skills', 'dsh/skills', 'payload']

/**
 * 解析 DSH_HOME：环境变量优先，其次 ~/.dsh。
 * @param {Record<string, string | undefined>} env 环境。
 * @param {() => string} homedir 取主目录的函数。
 * @returns {string} 路径。
 */
export function resolveDshHome(env, homedir) {
  const fromEnv = env && typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : ''
  if (fromEnv.length > 0) return fromEnv
  try {
    return path.join(homedir(), '.dsh')
  } catch {
    return ''
  }
}

/**
 * 解析 profile 目录：环境变量优先，其次 $DSH_HOME/profiles/<profile>。
 * @param {Record<string, string | undefined>} env 环境。
 * @param {string} home DSH_HOME。
 * @returns {string} 路径；拿不到时为空串。
 */
export function resolveProfileDir(env, home) {
  const fromEnv = env && typeof env.DSH_PROFILE_DIR === 'string' ? env.DSH_PROFILE_DIR.trim() : ''
  if (fromEnv.length > 0) return fromEnv
  const profile = env && typeof env.DSH_PROFILE === 'string' ? env.DSH_PROFILE.trim() : 'desktop'
  if (!home) return ''
  return path.join(home, 'profiles', profile)
}

/**
 * 列出一个目录下真正的子目录（跟随软链接/junction；悬空链接记成问题）。
 * @param {string} dir 目录。
 * @param {Array<Record<string, unknown>>} [problems] 问题收集器。
 * @returns {Array<{ name: string, path: string }>} 子目录。
 */
export function listSkillDirs(dir, problems) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const out = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push({ name: entry.name, path: full })
      continue
    }
    if (entry.isSymbolicLink()) {
      let stat = null
      try {
        stat = fs.statSync(full)
      } catch {
        problems?.push({ kind: 'broken-link', dir: full, name: entry.name, origin: '' })
        continue
      }
      if (stat.isDirectory()) out.push({ name: entry.name, path: full })
    }
  }
  return out
}

/**
 * 在 node_modules 里找所有包目录（处理 @scope/pkg）。
 * @param {string} nodeModules node_modules 路径。
 * @returns {string[]} 包目录绝对路径。
 */
export function listPackageDirs(nodeModules) {
  const out = []
  for (const entry of listSkillDirs(nodeModules)) {
    if (entry.name.startsWith('@')) {
      for (const inner of listSkillDirs(entry.path)) out.push(inner.path)
    } else {
      out.push(entry.path)
    }
  }
  return out
}

/**
 * 读一个 SKILL.md 并规范化。
 * @param {string} dir skill 目录。
 * @param {string} file SKILL.md 路径。
 * @param {string} dirName 目录名。
 * @param {string} origin 来源。
 * @returns {Record<string, unknown>} 记录。
 */
function readSkill(dir, file, dirName, origin, root) {
  let text = ''
  let stat = null
  let readError = null
  let truncated = false
  try {
    stat = fs.statSync(file)
  } catch (error) {
    readError = error instanceof Error ? error.message : String(error)
  }
  if (readError === null && root && escapesRoot(file, root)) {
    readError = 'SKILL.md 指向 skills 目录外，拒绝读取：' + file
  } else if (readError === null) {
    try {
      const fd = fs.openSync(file, 'r')
      try {
        const size = Math.min(stat.size, MAX_SKILL_BYTES)
        const buf = Buffer.alloc(size)
        const read = fs.readSync(fd, buf, 0, size, 0)
        text = buf.subarray(0, read).toString('utf8')
        truncated = stat.size > MAX_SKILL_BYTES
      } finally {
        fs.closeSync(fd)
      }
    } catch (error) {
      readError = error instanceof Error ? error.message : String(error)
    }
  }
  const { data, body, hasFrontmatter } = parseFrontmatter(text)
  const name = typeof data.name === 'string' && data.name.length > 0 ? data.name : dirName
  return {
    name,
    dirName,
    dir,
    file,
    origin,
    description: typeof data.description === 'string' ? data.description : '',
    whenToUse: typeof data.whenToUse === 'string' ? data.whenToUse : '',
    hasFrontmatter,
    bodyChars: body.length,
    fileBytes: stat ? stat.size : 0,
    modifiedAt: stat ? stat.mtime.toISOString() : null,
    readError,
    truncated,
    extra: Object.keys(data).filter((k) => !['name', 'description', 'whenToUse'].includes(k)),
  }
}

/**
 * 扫描一个 skills 根目录（一层）。
 * @param {string} root 根目录。
 * @param {string} origin 来源标记。
 * @param {{ problems: Array<Record<string, unknown>>, seen: Set<string> }} state 收集器。
 * @returns {Array<Record<string, unknown>>} skill 记录。
 */
function scanSkillsRoot(root, origin, state) {
  const found = []
  for (const entry of listSkillDirs(root, state.problems)) {
    const file = path.join(entry.path, SKILL_FILE)
    if (!fs.existsSync(file)) {
      state.problems.push({ kind: 'missing-skill-md', dir: entry.path, name: entry.name, origin })
      continue
    }
    const record = readSkill(entry.path, file, entry.name, origin, root)
    if (state.seen.has(record.file)) continue
    state.seen.add(record.file)
    found.push(record)
  }
  return found
}

/**
 * 判断一个文件是否经由链接跑到根目录外面去了。
 * @param {string} file 文件路径。
 * @param {string} root 允许的根目录。
 * @returns {boolean} 越界为 true。
 */
function escapesRoot(file, root) {
  try {
    const real = fs.realpathSync(file)
    const base = fs.realpathSync(root)
    const norm = (p) => p.replace(/[\\/]+$/, '').toLowerCase()
    const realNorm = norm(real)
    const baseNorm = norm(base)
    return !(realNorm === baseNorm || realNorm.startsWith(baseNorm + '\u005c') || realNorm.startsWith(baseNorm + '/'))
  } catch {
    return false
  }
}

/**
 * 读包名（读不到就用目录名）。
 * @param {string} pkgDir 包目录。
 * @returns {string | null} 包名。
 */
function readPackageName(pkgDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'))
    return typeof parsed.name === 'string' ? parsed.name : null
  } catch {
    return null
  }
}

/**
 * 扫盘发现全部 skill（宿主不在时的兜底，也是 CLI 的数据源）。
 * @param {{ env?: Record<string, string | undefined>, homedir?: () => string, cwd?: string }} [input] 环境覆盖（测试用）。
 * @returns {{ skills: Array<Record<string, unknown>>, problems: Array<Record<string, unknown>>, roots: Array<Record<string, string>> }}
 */
export function discoverSkills(input = {}) {
  const env = input.env ?? process.env
  const homedir = input.homedir ?? os.homedir
  const cwd = input.cwd ?? safeCwd()
  const home = resolveDshHome(env, homedir)
  const profileDir = resolveProfileDir(env, home)

  const skills = []
  const problems = []
  const roots = []
  const state = { problems, seen: new Set() }

  const userRoots = []
  if (home) userRoots.push({ kind: 'user', path: path.join(home, 'skills') })
  const agentsRoot = safeJoin(homedir())
  if (agentsRoot) userRoots.push({ kind: 'agents', path: path.join(agentsRoot, '.agents', 'skills') })
  if (cwd) {
    userRoots.push({ kind: 'project', path: path.join(cwd, '.dsh', 'skills') })
    userRoots.push({ kind: 'project', path: path.join(cwd, '.agents', 'skills') })
  }
  for (const root of userRoots) {
    if (!fs.existsSync(root.path)) continue
    roots.push(root)
    skills.push(...scanSkillsRoot(root.path, root.kind, state))
  }

  const nodeModules = profileDir ? path.join(profileDir, 'node_modules') : ''
  if (nodeModules && fs.existsSync(nodeModules)) {
    roots.push({ kind: 'plugins', path: nodeModules })
    for (const pkgDir of listPackageDirs(nodeModules)) {
      const pkgName = readPackageName(pkgDir) ?? path.basename(pkgDir)
      for (const layout of PLUGIN_SKILL_LAYOUTS) {
        const layoutPath = path.join(pkgDir, ...layout.split('/'))
        if (!fs.existsSync(layoutPath)) continue
        if (layout === 'payload') {
          const file = path.join(layoutPath, SKILL_FILE)
          if (!fs.existsSync(file)) continue
          const record = readSkill(layoutPath, file, pkgName, pkgName, layoutPath)
          record.dirName = record.name
          if (state.seen.has(record.file)) continue
          state.seen.add(record.file)
          skills.push(record)
          continue
        }
        skills.push(...scanSkillsRoot(layoutPath, pkgName, state))
      }
    }
  }

  skills.sort((a, b) => String(a.name).localeCompare(String(b.name)))
  return { skills, problems, roots }
}

/**
 * 把宿主 ctx.skills.list() 的结果和扫盘结果合并：宿主优先，扫盘补文件信息。
 * @param {{ skills: Array<Record<string, unknown>> }} scan 扫盘结果。
 * @param {Array<Record<string, unknown>>} hostList 宿主返回的 summary 列表。
 * @returns {Array<Record<string, unknown>>} 合并后的记录。
 */
export function mergeHostSkills(scan, hostList) {
  const byName = new Map()
  for (const record of scan.skills) byName.set(String(record.name), record)
  const merged = []
  const used = new Set()

  for (const summary of Array.isArray(hostList) ? hostList : []) {
    const name = String(summary?.name ?? '')
    if (name.length === 0) continue
    const local = byName.get(name)
    if (local) used.add(name)
    const provider = summary?.provider === undefined ? '' : String(summary.provider)
    const resource = summary?.resourceBase
    const resourceDir = resource && typeof resource === 'object' && typeof resource.path === 'string' ? resource.path : ''
    merged.push({
      name,
      dirName: local?.dirName ?? name,
      dir: local?.dir ?? resourceDir,
      file: typeof summary.path === 'string' ? summary.path : (local?.file ?? ''),
      origin: local?.origin ?? (provider === 'filesystem' ? 'user' : (provider.length > 0 ? provider : 'host')),
      description: typeof summary.description === 'string' ? summary.description : (local?.description ?? ''),
      whenToUse: typeof summary.whenToUse === 'string' ? summary.whenToUse : (local?.whenToUse ?? ''),
      hasFrontmatter: local ? local.hasFrontmatter : true,
      bodyChars: local ? local.bodyChars : null,
      fileBytes: local ? local.fileBytes : 0,
      modifiedAt: local ? local.modifiedAt : null,
      readError: null,
      extra: local ? local.extra : [],
      source: summary.source === undefined ? null : summary.source,
    })
  }

  for (const record of scan.skills) {
    if (used.has(String(record.name))) continue
    merged.push({ ...record, diskOnly: true })
  }

  merged.sort((a, b) => String(a.name).localeCompare(String(b.name)))
  return merged
}

/**
 * 取当前工作目录，失败返回空串。
 * @returns {string} 目录。
 */
function safeCwd() {
  try {
    return process.cwd()
  } catch {
    return ''
  }
}

/**
 * path.join 的空安全版本。
 * @param {string} value 目录。
 * @returns {string} 目录或空串。
 */
function safeJoin(value) {
  return typeof value === 'string' && value.length > 0 ? value : ''
}
