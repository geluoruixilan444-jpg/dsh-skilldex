/**
 * SKILL.md 的 YAML frontmatter 解析。
 *
 * 不引依赖：frontmatter 只需要支持 DSH skill 实际会用的子集
 * —— `key: value` 单行、引号包裹、行内 # 注释。多行块（| / >）很少见，
 * 遇到就按原样保留成字符串，不猜结构。
 */

/**
 * 拆出 frontmatter 与正文。
 * @param {string} text 文件全文。
 * @returns {{ data: Record<string, string>, body: string, hasFrontmatter: boolean }}
 */
export function parseFrontmatter(text) {
  const src = stripBom(String(text ?? ''))
  if (!src.startsWith('---')) return { data: {}, body: src, hasFrontmatter: false }
  const end = src.indexOf('\n---', 3)
  if (end < 0) return { data: {}, body: src, hasFrontmatter: false }
  const head = src.slice(3, end)
  const body = src.slice(end + 4).replace(/^\r?\n/, '')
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
 * 解析一段 key: value 文本。
 * @param {string} block frontmatter 正文。
 * @returns {Record<string, string>} 键值对。
 */
function parseBlock(block) {
  /** @type {Record<string, string>} */
  const out = {}
  let lastKey = ''
  for (const rawLine of block.split(/\r?\n/)) {
    if (rawLine.trim().length === 0) continue
    if (/^\s+#/.test(rawLine)) continue
    const indent = /^\s+/.test(rawLine)
    if (indent && lastKey) {
      // 多行值：按空格拼接，保持可读
      out[lastKey] = (out[lastKey] + ' ' + rawLine.trim()).trim()
      continue
    }
    const idx = rawLine.indexOf(':')
    if (idx <= 0) continue
    const key = rawLine.slice(0, idx).trim()
    let value = rawLine.slice(idx + 1).trim()
    value = unquote(value)
    // 行尾注释：只在引号外、且 # 前有空格时剥掉
    const hash = value.search(/\s#/)
    if (hash >= 0) value = value.slice(0, hash).trim()
    out[key] = value
    lastKey = key
  }
  return out
}

/**
 * 去掉一层引号。
 * @param {string} value 原始值。
 * @returns {string} 去引号后的值。
 */
function unquote(value) {
  if (value.length >= 2) {
    const first = value[0]
    const last = value[value.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1).replace(/\\n/g, '\n')
    }
  }
  return value
}
