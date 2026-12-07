/**
 * 体检：找出"装了但不好用"的 skill。
 *
 * 判定都很保守 —— 只报能明确说清问题的，不猜意图。
 */

/** description 低于这个长度就认为写得太薄，别人（和模型）挑不出来。 */
export const MIN_DESCRIPTION_CHARS = 20
/** 正文低于这个长度基本等于空壳。 */
export const MIN_BODY_CHARS = 80

/**
 * 跑体检。
 * @param {Array<Record<string, unknown>>} skills discoverSkills 的结果。
 * @returns {Array<{ name: string, level: 'error' | 'warn', code: string, message: string, file: string }>} 问题清单。
 */
export function doctor(skills) {
  const issues = []
  for (const s of skills) {
    const file = String(s.file)
    const push = (level, code, message) => issues.push({ name: String(s.name), level, code, message, file })

    if (s.readError) {
      push('error', 'unreadable', 'SKILL.md 读不出来：' + String(s.readError))
      continue
    }
    if (!s.hasFrontmatter) {
      push('error', 'no-frontmatter', '文件开头没有 --- frontmatter，DSH 认不出它是 skill')
      continue
    }
    const desc = String(s.description ?? '')
    if (desc.trim().length === 0) {
      push('error', 'no-description', '缺 description —— 模型无法判断什么时候该用它')
    } else if (desc.trim().length < MIN_DESCRIPTION_CHARS) {
      push('warn', 'thin-description', 'description 只有 ' + desc.trim().length + ' 字，建议写清"做什么 + 什么时候用"')
    }
    if (String(s.whenToUse ?? '').trim().length === 0) {
      push('warn', 'no-when-to-use', '缺 whenToUse，触发边界只能靠 description 猜')
    }
    if (s.name !== s.dirName) {
      push('warn', 'name-dir-mismatch', 'name(' + String(s.name) + ') 与目录名(' + String(s.dirName) + ') 不一致')
    }
    if (Number(s.bodyChars) < MIN_BODY_CHARS) {
      push('warn', 'thin-body', '正文只有 ' + Number(s.bodyChars) + ' 字，像空壳')
    }
  }
  return issues.sort((a, b) => (a.level === b.level ? a.name.localeCompare(b.name) : a.level === 'error' ? -1 : 1))
}
