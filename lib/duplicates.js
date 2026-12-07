/**
 * 重复检测。
 *
 * 两种重复都要报：
 *   1. **同名** —— 两个来源装了同一个 skill（用户级覆盖了插件自带的），这是最常见的坑。
 *   2. **同义** —— 名字不同但 description 讲的是一件事，装了等于白装。
 *
 * 相似度用词袋 Jaccard：中文按字、英文按词。够用且不需要向量模型。
 */

/** 相似度阈值：低于它不报（避免噪音）。 */
export const SIMILARITY_THRESHOLD = 0.45

/**
 * 归一化名字：小写、下划线转横线、去多余分隔符。
 * @param {string} name 名字。
 * @returns {string} 归一化结果。
 */
export function normalizeName(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
}

/**
 * 把描述切成词袋：英文按词，中文按字。
 * @param {string} text 文本。
 * @returns {Set<string>} 词集合。
 */
export function tokenize(text) {
  const out = new Set()
  const src = String(text ?? '').toLowerCase()
  for (const word of src.match(/[a-z0-9]{2,}/g) ?? []) out.add(word)
  for (const ch of src.match(/[\u4e00-\u9fff]/g) ?? []) out.add(ch)
  return out
}

/**
 * Jaccard 相似度。
 * @param {Set<string>} a 集合 A。
 * @param {Set<string>} b 集合 B。
 * @returns {number} 0..1。
 */
export function similarity(a, b) {
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return inter / (a.size + b.size - inter)
}

/**
 * 找重复。
 * @param {Array<Record<string, unknown>>} skills skill 列表。
 * @returns {{ sameName: Array<{ name: string, members: Array<Record<string, unknown>> }>, similar: Array<{ score: number, a: Record<string, unknown>, b: Record<string, unknown> }> }}
 */
export function findDuplicates(skills) {
  const byName = new Map()
  for (const s of skills) {
    const key = normalizeName(String(s.name))
    const list = byName.get(key) ?? []
    list.push(s)
    byName.set(key, list)
  }
  const sameName = [...byName.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([name, members]) => ({ name, members }))

  const similar = []
  const bags = skills.map((s) => tokenize(String(s.description ?? '')))
  for (let i = 0; i < skills.length; i++) {
    for (let j = i + 1; j < skills.length; j++) {
      if (normalizeName(String(skills[i].name)) === normalizeName(String(skills[j].name))) continue
      const score = similarity(bags[i], bags[j])
      if (score >= SIMILARITY_THRESHOLD) similar.push({ score, a: skills[i], b: skills[j] })
    }
  }
  similar.sort((x, y) => y.score - x.score)
  return { sameName, similar }
}

/**
 * 生成唤起口令：复制给 DSH 就能直接用这个 skill。
 * @param {string} name skill 名。
 * @param {string} [task] 要它做的事。
 * @returns {string} 口令文本。
 */
export function invocationPrompt(name, task) {
  const what = typeof task === 'string' && task.trim().length > 0 ? task.trim() : '<要做的事>'
  return '用 ' + name + ' skill ' + what
}
