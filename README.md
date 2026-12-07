# dsh-skilldex

DeepSeek Harness 的 **Skill 图鉴**：把本机装过的 skill 列清楚，顺手告诉你哪些坏了、哪些装重了。

装了一堆 skill 转头就忘——这个工具解决的就是这件事。

> English: see [README.en.md](./README.en.md)

## 它做什么

扫描两个来源，合成一份清单：

1. **用户级**：`$DSH_HOME/skills/<名字>/SKILL.md`
2. **插件自带**：`<profile>/node_modules/<包>/.dsh/skills/<名字>/SKILL.md`（含 `@scope/pkg`）

然后提供五个动作：

| 命令 | 作用 |
| --- | --- |
| `skilldex list` | 列出全部 skill：名字、说明、来源、正文字数 |
| `skilldex search <关键词>` | 按名字或描述搜 |
| `skilldex doctor` | 体检：缺 description、没有 frontmatter、名字与目录不符、空壳 |
| `skilldex dup` | 重复检测：同名（用户级覆盖了插件自带）、描述相近（装了等于白装） |
| `skilldex show <名字>` | 详情 + **唤起口令**（复制给 DSH 就能用） |

## 装

    dsh plugin --profile desktop add github:geluoruixilan444-jpg/dsh-skilldex

或者只想要 CLI：

    npm i -g dsh-skilldex

## 用

    skilldex list
    skilldex doctor
    skilldex dup
    skilldex show printable-doc

真实的输出长这样：

    已装 skill 3 个（来源：user + plugins）

      douyin-video-watch
        用户丢来抖音链接（v.douyin.com 短链…）让你看视频内容、判断画面…
        用户级 · 2262 字 · SKILL.md
      dsh-meme-maintenance
        dsh-meme 表情包图库的维护手册：meme_list 查清单、meme_update 改元数据…
        插件 dsh-meme · 1279 字 · SKILL.md

给程序用的输出加 `--json`：

    skilldex list --json
    skilldex doctor --json
    skilldex dup --json

## 判定标准（都写在代码里，不藏）

| 检查 | 级别 | 依据 |
| --- | --- | --- |
| 没有 frontmatter | 错误 | DSH 认不出它是 skill |
| 没有 description | 错误 | 模型无法判断何时该用 |
| description < 20 字 | 警告 | 挑不出来 |
| 没有 whenToUse | 警告 | 触发边界只能猜 |
| name 与目录名不符 | 警告 | 唤起时对不上 |
| 正文 < 80 字 | 警告 | 空壳 |

重复检测：名字归一化后相同（`_` 与 `-` 视为等价）算同名；描述词袋 Jaccard ≥ 0.45 算同义。
中文按字切、英文按词切，不依赖任何模型。

## 插件形态

装进 DSH 后（v0.2.0 起），**设置页左侧会多一个「Skill 图鉴」入口**：

- 列出全部已装 skill，标出来源（用户级 / 哪个插件带的）和正文字数
- 顶部搜索框，按名字或描述过滤
- 每条两个按钮：**复制唤起口令**、**复制路径**
- 头部一行体检摘要（几个问题 / 几组重复）
- 「刷新」重新扫描，不用重启

卡片的数据来自宿主已有的只读接口，不新增任何写入通道：

    GET /dsh-skilldex/atlas.json

返回 `{ count, skills, missing, issues, duplicates }`。

## 已知限制

- **没有"用过几次"统计**。DSH 目前不记录 skill 调用；会话存档是 zstd 压缩的 JSONL，
  但里面只有会话头，没有调用明细。要做得等埋点。
- 只认 `<目录>/SKILL.md` 这种结构；散放的 `.md` 不会被当成 skill。
- 插件自带的 skill 只能扫到**当前 profile 下已安装的包**，没装的看不到。

## 开发

    node bin/skilldex.mjs list     # 直接跑
    node --test test               # 单测

    index.js        宿主插件：atlas.json 路由
    bin/skilldex.mjs  CLI 入口
    lib/discover.js 扫描两个来源
    lib/frontmatter.js  YAML frontmatter 解析（零依赖）
    lib/doctor.js   体检规则
    lib/duplicates.js  重复检测与唤起口令

## License

MIT
