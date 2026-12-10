/**
 * 重复检测与搜索评分。
 *
 * 两种重复都要报：
 *   1. **同名** —— 两个来源装了同一个 skill（用户级覆盖了插件自带的），这是最常见的坑。
 *   2. **同义** —— 名字不同但 description 讲的是一件事，装了等于白装。
 *
 * 相似度的坑在于「共用套话」：univer 那 12 个 skill 的 description 有八成是同一句模板，
 * 照字面算相似度会把 docx 和 pptx 判成 58% 重复（假警报比漏报更伤，用户会直接不再看）。
 * 所以先算「文档频率」把出现在一大片 skill 里的词当废话剔掉，再算 Jaccard。
 */

/** 相似度阈值：低于它不报（避免噪音）。 */
export const SIMILARITY_THRESHOLD = 0.5

/** 一个词出现在超过这个比例的 skill 里，就当套话剔除。 */
export const BOILERPLATE_RATIO = 0.35

/** 套话判定至少要这么多 skill 才启用，样本太小会误杀。 */
export const BOILERPLATE_MIN_SKILLS = 4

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
 * 把文本切成词袋：英文按词（>=2 字符），中文按二元组（单字太泛，会互相命中）。
 * @param {string} text 文本。
 * @returns {Set<string>} 词集合。
 */
export function tokenize(text) {
  const out = new Set()
  const src = String(text ?? '').toLowerCase()
  for (const word of src.match(/[a-z0-9]{2,}/g) ?? []) out.add(word)
  const cjk = src.replace(/[^\u4e00-\u9fff]+/g, ' ').trim()
  for (const run of cjk.length > 0 ? cjk.split(/\s+/) : []) {
    if (run.length === 1) continue
    for (let i = 0; i + 1 < run.length; i++) out.add(run.slice(i, i + 2))
  }
  return out
}

/**
 * 词袋 Jaccard 相似度。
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
 * 去掉套话后的词袋。
 * @param {string[]} texts 全部描述。
 * @returns {Set<string>[]} 每个描述的词袋。
 */
export function distinctiveBags(texts) {
  const bags = texts.map((text) => tokenize(text))
  const total = bags.length
  /** @type {Map<string, number>} */
  const df = new Map()
  for (const bag of bags) for (const token of bag) df.set(token, (df.get(token) ?? 0) + 1)
  const boilerplate = new Set()
  if (total >= BOILERPLATE_MIN_SKILLS) {
    for (const [token, count] of df) {
      if (count >= 3 && count / total > BOILERPLATE_RATIO) boilerplate.add(token)
    }
  }
  return bags.map((bag) => {
    const kept = new Set()
    for (const token of bag) if (!boilerplate.has(token)) kept.add(token)
    return kept
  })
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

  const bags = distinctiveBags(skills.map((s) => String(s.description ?? '')))
  const similar = []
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
 * 中↔英的能力词表：插件自带的 skill 大多只有英文 description，用户只会说中文，
 * 不做这层桥接，`做表格\`` 这类查询永远命中不了 office-xlsx。
 */
const QUERY_HINTS = [
  [['表格', '电子表格', 'excel'], ['sheet', 'spreadsheet', 'xlsx', 'excel', 'workbook']],
  [['幻灯片', '演示', '演示稿', 'ppt'], ['slide', 'pptx', 'presentation', 'deck']],
  [['文档', 'word', '文字稿', '论文'], ['doc', 'docx', 'document', 'word']],
  [['画布', '白板'], ['board', 'canvas', 'shape']],
  [['公式'], ['formula']],
  [['数据库'], ['base', 'database', 'record']],
  [['表格化', '整理成表'], ['table']],
  [['打印', '排版', '一页纸'], ['print', 'printable', 'layout']],
  [['视频'], ['video']],
  [['图片', '配图'], ['image', 'picture']],
  [['表情', '表情包', '梗'], ['meme', 'sticker']],
  [['插件', '扩展'], ['plugin', 'bundle', 'cordis']],
  [['审查', '审计', '评审'], ['review', 'audit']],
  [['体检', '检查'], ['lint', 'doctor', 'inspect']],
  [['重复', '去重'], ['duplicate', 'dedupe']],
  [['技能', '能力'], ['skill']],
]

/**
 * 把中文查询扩展出对应的英文词（只用于加分，不改原查询）。
 * @param {string} query 用户输入（小写）。
 * @returns {string[]} 额外英文词。
 */
function expandQuery(query) {
  const extra = []
  for (const [zh, en] of QUERY_HINTS) {
    if (zh.some((word) => query.includes(word))) extra.push(...en)
  }
  return [...new Set(extra)]
}

/**
 * 按一句人话给 skill 打分排序（搜索用：名字命中重于 whenToUse，whenToUse 重于描述）。
 * @param {Array<Record<string, unknown>>} skills skill 列表。
 * @param {string} query 用户输入。
 * @returns {Array<Record<string, unknown>>} 命中的记录（已排序、同名只留一条）。
 */
export function searchSkills(skills, query) {
  const text = String(query ?? '').trim()
  if (text.length === 0) return []
  const literal = text.toLowerCase()
  const tokens = [...tokenize(text)]
  const hints = expandQuery(literal)
  const scored = []
  for (const skill of skills) {
    const name = String(skill.name ?? '').toLowerCase()
    const description = String(skill.description ?? '').toLowerCase()
    const whenToUse = String(skill.whenToUse ?? '').toLowerCase()
    let score = 0
    if (name === literal) score += 100
    else if (name.includes(literal)) score += 30
    if (whenToUse.includes(literal)) score += 12
    if (description.includes(literal)) score += 8
    for (const token of tokens) {
      if (name.includes(token)) score += 6
      else if (whenToUse.includes(token)) score += 3
      else if (description.includes(token)) score += 1
    }
    for (const hint of hints) {
      if (name.includes(hint)) score += 8
      else if (whenToUse.includes(hint)) score += 4
      else if (description.includes(hint)) score += 2
    }
    if (score > 0) scored.push({ skill, score })
  }
  scored.sort((a, b) => b.score - a.score || String(a.skill.name).localeCompare(String(b.skill.name)))
  const seen = new Set()
  const out = []
  for (const entry of scored) {
    const key = normalizeName(String(entry.skill.name))
    if (seen.has(key)) continue
    seen.add(key)
    out.push(entry.skill)
  }
  return out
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
