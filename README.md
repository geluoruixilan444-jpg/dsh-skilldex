# dsh-skilldex

DeepSeek Harness 的 **Skill 图鉴**：把本机已装的 skill 摊开给你看 —— 有哪些、谁带的、什么时候该用哪个、装重了没、写坏了没 —— 并且能一键复制唤起口令。

不是"再装一个 skill 管理器"，而是**回答"我这台机器上到底有什么能力"**。

## 它做什么

真机输出（21 个 skill，来自 4 个用户级 + 17 个插件自带）：

```text
$ skilldex list
已装 skill 21 个（来源：user + plugins）

  code-review-loop
    审查代码、审计插件、发布前验收时用的流程：先验失效链、对抗性评审要能复现、审计发布物而不是源码。
    何时用: 要做代码审查、代码审计、发布前验收，或者一轮改动之后判断「是不是真的好了」时。
    用户级 · 1289 字 · code-review-loop
```

五个命令：`list` / `search` / `doctor` / `dup` / `show`，加设置页里的一张「Skill 图鉴」卡片。

## 数据从哪来（2.0.0 重写）

**宿主 + 扫盘取并集**。两侧各有各的盲区，实测（本机 24 个 skill）：
- 宿主 `ctx.skills.list()` 不带 scope 调用时只返回 provider 注册的那部分（16 个：univer 12、treg、drawai 2、windows-acl），文件系统来源的用户级 skill 它返回不了；
- 扫盘只看得到磁盘上的文件（本机 8 个），provider 动态注册、文件又不在约定目录里的它就看不见。

所以两侧合并、按名字去重，扫盘独有的标成 `diskOnly`。

宿主不在时（CLI、冷装、服务缺失）只用扫盘，按真机上出现过的**四种布局**扫：

| 布局 | 实例 |
|---|---|
| `<包>/skills/<名字>/SKILL.md` | `dsh-univer-office` 的 12 个、`@liustack/modlens`、`@liustack/modsearch` |
| `<包>/.dsh/skills/<名字>/SKILL.md` | `dsh-meme` |
| `<包>/dsh/skills/<名字>/SKILL.md` | `treg-dsh` |
| `<包>/payload/SKILL.md`（单文件包） | `dsh-go-printable-doc` |

外加用户根 `$DSH_HOME/skills`、`~/.agents/skills`，以及当前项目的 `.dsh/skills`、`.agents/skills`。软链接（含 Windows junction）会跟随。

## 装

```bash
dsh plugin --profile <profile> add dsh-skilldex
```

装完重启一下宿主：设置页左侧会多一个「Skill 图鉴」。**只在网页端设置页**可见（`dsh.client.platform = web`），手机原生设置页看不到这张卡。

## 用

```bash
skilldex list [--json] [--limit N]
skilldex search 打印成 word          # 有排序：名字 > whenToUse > 描述
skilldex doctor                      # 有问题时退出码 1，能直接进 CI
skilldex dup                         # 同名 + 同义
skilldex show code-review-loop       # 详情 + 唤起口令
```

## 判定标准（都写在代码里，不藏）

**体检 `doctor`** 只报说得清的问题：

- 没有 frontmatter / 没有 description / description 太薄（<20 字）/ 正文太薄（<80 字）
- `name` 与目录名不一致
- 目录里没有 SKILL.md、或链接已断

**不报** `whenToUse` 缺失 —— 宿主自带的 office/univer 那些 skill 全都没写它，报它就是制造假警报。它只在卡片和 `list` 里被显示出来帮你挑。

**查重 `dup`**：

- 同名：归一化后名字相同（用户级覆盖插件自带，最常见的坑）
- 同义：先算「文档频率」，出现在一大片 skill 里的词按套话剔除，再算 Jaccard ≥ 0.5。不剔套话的话，univer 那 12 个 skill 的共用描述会把 docx 和 pptx 判成 58% 重复。

**搜索**：中文按二元组切词（单字太泛），并带一张中↔英词表桥接 —— 插件自带的 skill 大多是英文描述，用户只会说中文，不桥接的话「做表格」永远命中不了 `office-xlsx`。

## 安全

图鉴里有本机绝对路径和完整 skill 清单，所以 `/dsh-skilldex/atlas.json` 自己把关：**只放行 loopback 对端**，`Host` 必须是本机名，带了 `Origin` 就必须同源，除 GET/HEAD 一律 405。宿主自己的 token 鉴权只挂在首页和 `/api` 上，插件路由天然在它外面。

## 已知限制

- **没有"用过几次"统计**。DSH 目前不记录 skill 调用；会话存档是 zstd 压缩的 JSONL，硬解出来的数字不可信，所以这个插件不编。
- 只认 `<目录>/SKILL.md` 这种结构；散放的 `.md` 不会被当成 skill。
- 扫盘只覆盖当前 profile（`DSH_PROFILE` / `DSH_PROFILE_DIR` 可改）；别的 profile 里装的东西要换 profile 再跑。
- 宿主的 `ctx.skills` 不可用时，由 provider 动态注册、文件又不在上面四种布局里的 skill 扫不到。

## 开发

```bash
node --test test/*.test.mjs   # 34 条，含 12 条回归用例
node --check index.js && node --check client.js
```

兼容区间写在 `engines.dsh`（宿主只读这个字段；`dsh.compatibility` 是被忽略的死字段）。`files` 里带上了 `test`，所以装出来的包能按自身声明验收。

## 2.0.0 / 2.0.1 修了什么

数据源从"扫目录猜"改成"问宿主 + 四布局兜底"（21 个 skill 曾被报成 5 个）；`list` 遇到杂项目录不再崩；搜索从字面子串改成有排序 + 中英桥接；图鉴接口加上 loopback/同源/方法校验；`frontmatter` 支持块标量与引号内 `#`；2.0.1 又收了剩下的 P2：终端输出清洗控制字符、SKILL.md 经链接指向目录外时拒绝读取、单文件 256KB 上限（超了只读前段并告警）、图鉴 1.5 秒缓存把并发请求合并成一次扫描、卡片按「用户级 / 插件自带」分组；查重剔套话；软链接不再静默丢弃；卡片读不到数据时如实报错（以前显示"还没装任何 skill"并卡在"刷新中"）；兼容字段改到 `engines.dsh`；`test/` 进发布包。

## License

MIT
