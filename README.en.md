# dsh-skilldex

A **skill index** for DeepSeek Harness: lists every skill installed on this machine,
and tells you which ones are broken or duplicated.

## What it scans

1. **User skills**: `$DSH_HOME/skills/<name>/SKILL.md`
2. **Plugin skills**: `<profile>/node_modules/<pkg>/.dsh/skills/<name>/SKILL.md` (incl. `@scope/pkg`)

## Commands

    skilldex list [--json] [--limit N]   list installed skills
    skilldex search <keyword>            search name/description
    skilldex doctor                      lint: missing frontmatter/description, name mismatch, empty shells
    skilldex dup                         duplicates: same name, or near-identical description
    skilldex show <name>                 details + invocation prompt

## Install

    dsh plugin --profile desktop add github:geluoruixilan444-jpg/dsh-skilldex
    # or CLI only
    npm i -g dsh-skilldex

## Rules

| Check | Level | Why |
| --- | --- | --- |
| No frontmatter | error | DSH cannot recognize it |
| No description | error | the model cannot route to it |
| description < 20 chars | warn | not enough to pick it |
| No whenToUse | warn | trigger boundary is a guess |
| name != directory name | warn | invocation mismatch |
| body < 80 chars | warn | empty shell |

Duplicates: normalized name equality (`_` == `-`), or description bag-of-words Jaccard >= 0.45.

## Known limits

- **No usage counters**: DSH does not record skill invocations today.
- Only `<dir>/SKILL.md` is recognized.
- Plugin skills are found only for **installed** packages in the current profile.

## License

MIT
