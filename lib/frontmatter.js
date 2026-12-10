/**
 * SKILL.md 的 YAML frontmatter 解析。
 *
 * 不引依赖，但必须覆盖真实文件用到的写法（这些写法在真机上全都出现过）：
 *   - `key: value` 单行、单/双引号包裹
 *   - 引号内的 # 是正文，不是注释；引号外的 ` #` 才是注释
 *   - 块标量 `| / |- / > / >-`（长 description 常用）
 *   - 行内数组 `key: [a, b]`、缩进列表 `- a`
 *   - 缩进子映射（metadata:）
 *   - `when-to-use` / `when_to_use` 归一成 whenToUse（宿主只读 camelCase，这里做了兼容别名）
 *
 * 已知边界：不支持锚点/标签/多文档；遇到就按字符串原样留下，不猜结构。
 */

/** frontmatter 里允许的别名 → 宿主真正读的字段名。 */
const KEY_ALIASES = new Map([
  ['when-to-use', 'whenToUse'],
  ['when_to_use', 'whenToUse'],
])

/**
 * 拆出 frontmatter 与正文。
 * @param {string} text 文件全文。
 * @returns {{ data: Record<string, unknown>, body: string, hasFrontmatter: boolean }}
 */
export function parseFrontmatter(text) {
  const src = stripBom(String(text ?? ''))
  const lines = src.split(/\r?\n/)
  if (lines.length === 0 || lines[0].trim() !== '---') return { data: {}, body: src, hasFrontmatter: false }
  let end = -1
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      end = i
      break
    }
  }
  if (end < 0) return { data: {}, body: src, hasFrontmatter: false }
  const head = lines.slice(1, end)
  const body = lines.slice(end + 1).join('\n')
  return { data: parseBlock(head), body, hasFrontmatter: true }
}

/**
 * 去掉 UTF-8 BOM（Windows 记事本会带）。
 * @param {string} text 输入。
 * @returns {string} 去掉 BOM 的文本。
 */
function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

/**
 * 解析 frontmatter 的键值块。
 * @param {string[]} lines 行数组（不含 ---）。
 * @returns {Record<string, unknown>} 键值对。
 */
function parseBlock(lines) {
  /** @type {Record<string, unknown>} */
  const out = {}
  let i = 0
  while (i < lines.length) {
    const raw = lines[i]
    if (raw.trim().length === 0 || /^\s*#/.test(raw)) {
      i++
      continue
    }
    if (/^\s*- /.test(raw)) {
      // 顶层列表项：挂到最近的 key 上
      const lastKey = lastKeyOf(out)
      if (lastKey) {
        const list = Array.isArray(out[lastKey]) ? out[lastKey] : []
        list.push(scalar(raw.replace(/^\s*- /, '')))
        out[lastKey] = list
      }
      i++
      continue
    }
    const match = /^([^:\s][^:]*?)\s*:\s?(.*)$/.exec(raw)
    if (!match) {
      i++
      continue
    }
    const key = normalizeKey(match[1])
    const rest = match[2] ?? ''
    const block = /^([|>])([+-]?)\s*(?:#.*)?$/.exec(rest)
    if (block) {
      const { value, next } = readBlockScalar(lines, i + 1, block[1] === '|', block[2])
      out[key] = value
      i = next
      continue
    }
    if (rest.trim().length === 0) {
      const { value, next } = readNested(lines, i + 1)
      out[key] = value
      i = next
      continue
    }
    out[key] = scalar(rest)
    i++
  }
  return out
}

/**
 * 记录最后一个 key（用于把缩进列表挂到正确的父级）。
 * @param {Record<string, unknown>} out 已解析结果。
 * @returns {string} key 或空串。
 */
function lastKeyOf(out) {
  const keys = Object.keys(out)
  return keys.length > 0 ? keys[keys.length - 1] : ''
}

/**
 * 字段名归一化（含别名映射）。
 * @param {string} key 原始 key。
 * @returns {string} 归一化 key。
 */
function normalizeKey(key) {
  const trimmed = String(key).trim()
  const alias = KEY_ALIASES.get(trimmed.toLowerCase())
  return alias ?? trimmed
}

/**
 * 读块标量（| 保留换行，> 折叠成空格）。
 * @param {string[]} lines 全部行。
 * @param {number} start 起始下标（块标量第一行）。
 * @param {boolean} literal 是否 | 风格。
 * @param {string} chomp 收尾控制（- 去掉尾换行，+ 保留，空按单换行）。
 * @returns {{ value: string, next: number }} 值与下一行下标。
 */
function readBlockScalar(lines, start, literal, chomp) {
  const collected = []
  let i = start
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim().length !== 0 && !/^\s/.test(line)) break
    collected.push(line)
    i++
  }
  const indents = collected.filter((l) => l.trim().length > 0).map((l) => (/^\s*/.exec(l) ?? [''])[0].length)
  const base = indents.length > 0 ? Math.min(...indents) : 0
  const body = collected.map((l) => l.slice(Math.min(base, (/^\s*/.exec(l) ?? [''])[0].length)))
  let text
  if (literal) {
    text = body.join('\n')
  } else {
    text = body
      .map((l) => l.trim())
      .join('\n')
      .replace(/([^\n])\n(?=[^\n])/g, '$1 ')
  }
  if (chomp === '-') text = text.replace(/\n+$/, '')
  else if (chomp === '+') text = text.replace(/\n*$/, '\n')
  else text = text.replace(/\n+$/, '')
  return { value: text.trim(), next: i }
}

/**
 * 读缩进子块：列表当数组，否则当子映射。
 * @param {string[]} lines 全部行。
 * @param {number} start 起始下标。
 * @returns {{ value: unknown, next: number }} 值与下一行下标。
 */
function readNested(lines, start) {
  const collected = []
  let i = start
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim().length !== 0 && !/^\s/.test(line)) break
    collected.push(line)
    i++
  }
  const meaningful = collected.filter((l) => l.trim().length > 0)
  if (meaningful.length === 0) return { value: '', next: i }
  if (/^\s*- /.test(meaningful[0])) {
    return { value: meaningful.map((l) => scalar(l.replace(/^\s*- /, ''))), next: i }
  }
  const indents = meaningful.map((l) => (/^\s*/.exec(l) ?? [''])[0].length)
  const base = Math.min(...indents)
  const child = parseBlock(meaningful.map((l) => l.slice(base)))
  return { value: child, next: i }
}

/**
 * 解析一个标量：引号 / 行内数组 / 普通值（剥注释）。
 * @param {string} raw 原始值。
 * @returns {unknown} 解析结果。
 */
function scalar(raw) {
  let value = String(raw).trim()
  if (value.length === 0) return ''
  if (value.startsWith('[') && value.endsWith(']')) {
    return splitFlow(value.slice(1, -1)).map((item) => String(scalar(item)))
  }
  if (value[0] === '"' || value[0] === "'") {
    const quote = value[0]
    let out = ''
    for (let i = 1; i < value.length; i++) {
      const ch = value[i]
      if (ch === '\\' && quote === '"' && i + 1 < value.length) {
        const next = value[++i]
        out += next === 'n' ? '\n' : next === 't' ? '\t' : next
        continue
      }
      if (ch === quote) return out
      out += ch
    }
    return out
  }
  // 行外注释：只有「空白 + #」才是注释
  const comment = value.search(/\s#/)
  if (comment >= 0) value = value.slice(0, comment).trim()
  return value
}

/**
 * 切分行内数组（逗号分隔，引号内的逗号不算）。
 * @param {string} text 括号内文本。
 * @returns {string[]} 元素。
 */
function splitFlow(text) {
  const out = []
  let buf = ''
  let quote = ''
  for (const ch of text) {
    if (quote) {
      buf += ch
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      buf += ch
      continue
    }
    if (ch === ',') {
      out.push(buf.trim())
      buf = ''
      continue
    }
    buf += ch
  }
  if (buf.trim().length > 0) out.push(buf.trim())
  return out
}
