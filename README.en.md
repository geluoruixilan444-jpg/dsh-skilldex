# dsh-skilldex

A **skill index** for DeepSeek Harness: everything installed on this machine — what it is, who ships it, when to use which one, what is duplicated, what is broken — plus a one-click invocation phrase.

It answers "what capabilities does this machine actually have".

## Data source (rewritten in 2.0.0)

Ask the host first: `ctx.skills.list()` is the only authoritative catalog, because plugin-provided skills are registered by their own providers and there is no single directory convention.

Without a host (CLI, cold install, service missing) it falls back to scanning the **four layouts** found in the wild:

| Layout | Example |
|---|---|
| `<pkg>/skills/<name>/SKILL.md` | `dsh-univer-office` (12), `@liustack/modlens`, `@liustack/modsearch` |
| `<pkg>/.dsh/skills/<name>/SKILL.md` | `dsh-meme` |
| `<pkg>/dsh/skills/<name>/SKILL.md` | `treg-dsh` |
| `<pkg>/payload/SKILL.md` (single-file package) | `dsh-go-printable-doc` |

Plus user roots `$DSH_HOME/skills`, `~/.agents/skills` and the current project's `.dsh/skills`, `.agents/skills`. Symlinks and Windows junctions are followed.

## Install

```bash
dsh plugin --profile <profile> add dsh-skilldex
```

Restart the host afterwards: a "Skill 图鉴" entry appears in the **web** settings page (`dsh.client.platform = web`); native mobile settings do not show it.

## Usage

```bash
skilldex list [--json] [--limit N]
skilldex search "打印成 word"     # ranked: name > whenToUse > description
skilldex doctor                   # exit code 1 when something is wrong
skilldex dup                      # same-name + same-meaning duplicates
skilldex show code-review-loop    # details + invocation phrase
```

## What it checks

`doctor` reports only provable problems: missing frontmatter, missing or thin description (<20 chars), thin body (<80 chars), `name` vs directory mismatch, directories without `SKILL.md`, broken links. It deliberately does **not** warn about a missing `whenToUse` — the host's own bundled skills omit it, so warning would be noise.

`dup` reports same-name collisions and same-meaning pairs. Similarity first removes boilerplate tokens by document frequency (otherwise the twelve `univer-*` skills, which share most of their description, make docx and pptx look 58% identical), then compares Jaccard ≥ 0.5.

`search` tokenizes Chinese into bigrams and bridges a small zh↔en vocabulary, because most plugin skills only have English descriptions while users type Chinese.

## Security

`/dsh-skilldex/atlas.json` carries absolute paths and the full skill inventory, so it gates itself: loopback peers only, `Host` must be a local name, a present `Origin` must match, and only GET/HEAD are allowed. The host's own token auth covers only the root page and `/api`; plugin routes sit outside it by design.

## Known limits

- No "how many times was this used" statistics. DSH does not record skill invocations; session archives are zstd-compressed JSONL, and any number scraped from them would be fiction.
- Only `<dir>/SKILL.md` counts as a skill; loose `.md` files are ignored.
- Directory scanning covers the current profile only (`DSH_PROFILE` / `DSH_PROFILE_DIR` change that).
- When `ctx.skills` is unavailable, provider-registered skills that live outside the four layouts cannot be seen.

## Development

```bash
node --test test/*.test.mjs   # 34 tests, 12 of them regressions
```

The compatibility range lives in `engines.dsh` (the only field the host reads; `dsh.compatibility` is ignored). `files` ships `test`, so an installed copy can be verified by its own declared command.

## License

MIT
