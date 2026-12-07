/**
 * 发现本机所有已装 skill。
 *
 * 两个来源：
 *   1. 用户级：`$DSH_HOME/skills/<name>/SKILL.md`
 *   2. 插件自带：`<profile>/node_modules/<pkg>/.dsh/skills/<name>/SKILL.md`
 *      （含 @scope/pkg 这种两级目录）
 *
 * 只读，不执行任何 skill 里的东西。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { parseFrontmatter } from './frontmatter.js'

/** 一个 skill 的规范化描述。 */
export const SKILL_FILE = 'SKILL.md'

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
 * 列出一个目录下的子目录名（不存在就返回空数组）。
 * @param {string} dir 目录。
 * @returns {string[]} 子目录名。
 */
function subdirs(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
  } catch {
    return []
  }
}

/**
 * 在 node_modules 里找所有包目录（处理 @scope/pkg）。
 * @param {string} nodeModules node_modules 路径。
 * @returns {string[]} 包目录绝对路径。
 */
export function listPackageDirs(nodeModules) {
  const out = []
  for (const name of subdirs(nodeModules)) {
    if (name.startsWith('.')) continue
    const full = path.join(nodeModules, name)
    if (name.startsWith('@')) {
      for (const inner of subdirs(full)) out.push(path.join(full, inner))
    } else {
      out.push(full)
    }
  }
  return out
}

/**
 * 扫描一个 skills 根目录，读出其中每个 skill。
 * @param {string} skillsRoot skills 根目录。
 * @param {string} origin 来源标记（user / 插件名）。
 * @param {string[]} problems 收集问题（例如有目录但没有 SKILL.md）。
 * @returns {Array<Record<string, unknown>>} skill 记录。
 */
function scanSkillsRoot(skillsRoot, origin, problems) {
  const found = []
  for (const name of subdirs(skillsRoot)) {
    const dir = path.join(skillsRoot, name)
    const file = path.join(dir, SKILL_FILE)
    if (!fs.existsSync(file)) {
      problems.push({ kind: 'missing-skill-md', dir, name, origin })
      continue
    }
    found.push(readSkill(dir, file, name, origin))
  }
  return found
}

/**
 * 读一个 SKILL.md 并规范化。
 * @param {string} dir skill 目录。
 * @param {string} file SKILL.md 路径。
 * @param {string} dirName 目录名。
 * @param {string} origin 来源。
 * @returns {Record<string, unknown>} 记录。
 */
function readSkill(dir, file, dirName, origin) {
  let text = ''
  let stat = null
  let readError = null
  try {
    text = fs.readFileSync(file, 'utf8')
    stat = fs.statSync(file)
  } catch (error) {
    readError = error instanceof Error ? error.message : String(error)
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
    extra: Object.keys(data).filter((k) => !['name', 'description', 'whenToUse'].includes(k)),
  }
}

/**
 * 发现全部 skill。
 * @param {{ env?: Record<string, string | undefined>, homedir?: () => string }} [input] 环境覆盖（测试用）。
 * @returns {{ skills: Array<Record<string, unknown>>, problems: Array<Record<string, unknown>>, roots: Array<Record<string, string>> }}
 */
export function discoverSkills(input = {}) {
  const env = input.env ?? process.env
  const homedir = input.homedir ?? os.homedir
  const home = resolveDshHome(env, homedir)
  const profileDir = resolveProfileDir(env, home)

  /** @type {Array<Record<string, unknown>>} */
  const skills = []
  /** @type {Array<Record<string, unknown>>} */
  const problems = []
  /** @type {Array<Record<string, string>>} */
  const roots = []

  const userRoot = home ? path.join(home, 'skills') : ''
  if (userRoot && fs.existsSync(userRoot)) {
    roots.push({ kind: 'user', path: userRoot })
    skills.push(...scanSkillsRoot(userRoot, 'user', problems))
  }

  const nodeModules = profileDir ? path.join(profileDir, 'node_modules') : ''
  if (nodeModules && fs.existsSync(nodeModules)) {
    roots.push({ kind: 'plugins', path: nodeModules })
    for (const pkgDir of listPackageDirs(nodeModules)) {
      const skillsRoot = path.join(pkgDir, '.dsh', 'skills')
      if (!fs.existsSync(skillsRoot)) continue
      const pkgName = readPackageName(pkgDir) ?? path.basename(pkgDir)
      skills.push(...scanSkillsRoot(skillsRoot, pkgName, problems))
    }
  }

  skills.sort((a, b) => String(a.name).localeCompare(String(b.name)))
  return { skills, problems, roots }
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
