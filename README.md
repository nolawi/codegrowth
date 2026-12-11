# ![codegrowth](assets/brand/logo-light.svg#gh-light-mode-only)![codegrowth](assets/brand/logo-dark.svg#gh-dark-mode-only)

[![CI](https://github.com/nolawi/codegrowth/actions/workflows/ci.yml/badge.svg)](https://github.com/nolawi/codegrowth/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-d97757.svg)](#quick-start)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)

**Add a code growth chart to your README. See how fast your codebase is growing, and what you could cut.**

[![Line chart of source, tests and docs + config over 10 weeks: steady growth, a spike during two agent-heavy weeks, then a drop after pruning](docs/hero-light.svg#gh-light-mode-only)](https://nolawi.github.io/codegrowth/)[![Line chart of source, tests and docs + config over 10 weeks: steady growth, a spike during two agent-heavy weeks, then a drop after pruning](docs/hero-dark.svg#gh-dark-mode-only)](https://nolawi.github.io/codegrowth/)

<sub>Ten weeks of a small repo: steady growth, two agent-heavy weeks, then a cleanup. This is the chart codegrowth adds to your README. [Live demo →](https://nolawi.github.io/codegrowth/)</sub>

## Quick start

In Claude Code:

```
/plugin marketplace add nolawi/codegrowth
/plugin install codegrowth@codegrowth
```

Then add the chart to your README:

```
/codegrowth:snapshot readme
```

That writes a short block (the chart above, for your repo) and two small SVGs in `.codegrowth/`. Commit them, and add the [GitHub Action](#github-action) to keep the chart fresh. Run `/codegrowth:snapshot` without `readme` and Claude offers to add it once.

You can also ask Claude "is this repo growing too fast?", or run `/codegrowth:prune` to see what could be cut.

Without Claude Code, run `npx codegrowth readme` inside any git repository, in any language, to write the same chart (or `npx codegrowth snapshot` to just look). You need Node 20 or newer, and nothing else.

## Ways to use it

| Way | What it adds to your project |
|:--|:--|
| Claude Code plugin | Nothing. No npm and no `package.json` change. |
| `npx codegrowth` | Nothing installed |
| `npm i -D codegrowth` | A devDependency and `package.json` scripts, for a pinned version in CI |
| GitHub Action | One workflow file |

All four write the same README block and read the same `.codegrowth.json`. The [usage guide](docs/usage.md) covers each one, with examples for an [Angular app](docs/examples/angular.md), a [Node/TypeScript library](docs/examples/node-library.md), a [Python or Go repo](docs/examples/non-js.md) and a [monorepo](docs/examples/monorepo.md).

## Why

Coding agents make adding code cheap. That's the point, but it also makes it easy to miss how fast code piles up. One session adds a helper that nearly duplicates one you already have. Another adds a test file that covers the same path twice, a dependency for something the standard library does, or a module that nothing imports anymore. Each change looks fine in review. A few weeks later the repo is twice the size, and nobody decided that.

codegrowth shows you that growth while it's still easy to undo:

- **Where you already look.** In your README, on every pull request, and at the end of a Claude Code session.
- **What you actually maintain.** Source, tests, docs and config, counted separately. Lock files, vendored code and generated output are left out.
- **Suggestions, never deletions.** It tells you what looks removable and why. You decide.

## What you get

| | |
|:--|:--|
| **README chart** | A summary line, a light/dark chart and a short table between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->`. Re-running replaces it. |
| **Snapshot** | Lines of source, tests, docs and config, plus dependency count, at points in your git history: now, 1 week ago, 1 month ago and so on, or per release. Any language. Reads git objects directly, so nothing is checked out. |
| **Growth alerts** | A sudden jump, growth well above your usual pace, tests outgrowing source, one directory taking most of the new lines, or a burst of new dependencies. |
| **Prune suggestions** | Duplicate files, copy-pasted blocks, files nothing imports, dependencies nothing imports, and the biggest recent additions. It also tells you which dedicated tools (knip, depcheck, ts-prune, vulture, deadcode, jscpd) fit your stack. |
| **Session warning** | In Claude Code, a one-line heads-up when a session has added more than 500 lines (you can change the limit). |
| **GitHub Action** | Keeps the README block fresh and comments on pull requests that add a lot of code. |

## Example output

![codegrowth snapshot, check and prune on a repo after two agent-heavy weeks: alerts for a 60% jump, duplicate files, copy-pasted blocks and six unused dependencies](docs/demo.gif)

On [expressjs/express](https://github.com/expressjs/express) (216 files, 8 releases, about 0.2 s):

```
$ codegrowth snapshot
point          source  tests  docs  config  total  deps
-------------  ------  -----  ----  ------  -----  ----
v5.0.0-beta.3      5k    16k  4.9k     796    27k    49
v5.0.0             5k    16k  5.1k     776    27k    48
v5.0.1             5k    16k  5.1k     776    27k    48
v5.1.0             5k    16k  5.2k     859    27k    43
v5.2.0             5k    16k  4.3k     882    27k    44
v5.2.1             5k    16k  4.3k     882    27k    44
v5.3.0             5k    17k  4.3k     932    27k    44
HEAD               5k    17k  4.3k     932    27k    44

27k lines in 216 files, +1.7% since v5.0.0-beta.3 (by tag)

$ codegrowth check --by commit
! Tests grew +91% since 2014-08-07 while source grew -15%. Look for duplicated or oversized tests.

$ codegrowth prune
Duplicated blocks
     31 lines  test/express.json.js:515-545  ~  test/express.text.js:372-402
     31 lines  test/express.json.js:515-545  ~  test/express.urlencoded.js:618-648
     26 lines  test/express.json.js:376-401  ~  test/express.urlencoded.js:507-532
...
```

At the end of a Claude Code session that went over the limit:

> codegrowth: this session grew the code by +700 lines (source +700) across 1 file, over the 500-line limit. Biggest: lib/bloat.js (+700). Consider /codegrowth:prune before adding more.

This repo's own block is at the [bottom of this page](#this-repo).

## The Claude Code plugin

| Part | What it does |
|:--|:--|
| `/codegrowth:snapshot` | Size over time and alerts. Add `readme` to write the README block. |
| `/codegrowth:prune` | A prioritized list of what could be cut. Suggest-only. |
| `prune-checker` agent | Checks each prune candidate against the rest of the repo and marks it remove, keep or unsure. The prune skill hands it long lists so the searching stays out of your conversation. |
| Session hooks | `SessionStart` records a baseline, `Stop` warns once you pass the limit, `SessionEnd` sums up. They only read files and git, print nothing at startup, and never block a session. |
| Options | **Session line limit**, **Session warnings** and **Repos to skip** (folders where the hooks stay quiet). Set them with `/plugin configure codegrowth@codegrowth` or in `/config`. A repo can also set a limit in `.codegrowth.json`; the plugin option wins. `CODEGROWTH_DISABLE=1` in the environment turns the hooks off everywhere. |

### Where it works

| Where | Works? |
|:--|:--|
| Claude Code (macOS, Linux, Windows) | Yes: skills, agent and session hooks. Needs Node 20+ and git on your PATH. On an older Node the hooks stay silent, and the skills tell you to install Node 20+ from [nodejs.org](https://nodejs.org/). |
| Claude Code on the web (cloud sessions) | Yes, once you add the plugin to your claude.ai account. A repo's `.claude/settings.json` doesn't install it there. See [the usage guide](docs/usage.md#claude-code-on-the-web). |
| Cowork with a folder connected | The skills, when the folder is a git repo and Node is available. Session hooks are Claude Code only. |
| claude.ai chat with no folder | No. There's no repo to measure, so the skills say so and suggest Claude Code. |
| Anywhere else | The CLI and GitHub Action work without Claude. |

### What runs on your machine

- **Hooks.** On SessionStart, Stop and SessionEnd, Claude Code starts `node` directly (no shell) with the arguments `${CLAUDE_PLUGIN_ROOT}/cli/codegrowth.js hook <event>`. That is the same CLI that is in this repository, as readable source with no dependencies.
- **Git, read-only.** The CLI runs `git log`, `show`, `ls-tree`, `cat-file`, `diff`, `ls-files`, `grep`, `for-each-ref` and `rev-parse` in the repository you're working in. It never commits, pushes or changes git state.
- **Files it writes.** The hooks keep a small JSON baseline per session in the plugin data folder (`$CLAUDE_PLUGIN_DATA`), and remove it when the session ends. Only if you set `"ai": { "track": true }`, they also keep each session's line totals (a hashed session id, start and end time, lines added and removed per category, no file names or content) for 90 days in `.git/codegrowth/sessions.json`, which git never commits. Files in your repo change only when you ask: `readme` writes the README block and `.codegrowth/*.svg`, and `init` writes `.codegrowth.json`. `prune` only suggests and never deletes or edits anything.
- **Network.** None. The plugin makes no network requests, has no telemetry and sends nothing anywhere. `prune` checks whether tools like knip or vulture are on your PATH, but never runs or installs them.
- **Credentials.** None. It reads no tokens or keys. The GitHub Action is separate from the plugin, and uses only the token you pass it in your workflow.

See [SECURITY.md](SECURITY.md) for how to report a problem.

## CLI

See the [CLI reference](docs/cli.md) for every command and option.

Run these from the root of a git repository. Use `npx codegrowth`, or just `codegrowth` in `package.json` scripts once it's a devDependency:

```sh
npx codegrowth snapshot            # lines per category over history
npx codegrowth snapshot --json     # the same, as JSON
npx codegrowth check               # growth alerts (--fail exits 1 if any fire)
npx codegrowth prune               # what could be cut (never deletes anything)
npx codegrowth diff main           # line growth of this branch against main
npx codegrowth ai                  # how much of this week's growth came from Claude
npx codegrowth readme              # write or refresh the README block
npx codegrowth readme --check      # exit 1 if the block is out of date
npx codegrowth init                # write a starter .codegrowth.json
```

From a clone of this repo, `node cli/codegrowth.js <command>` does the same thing.

### Growth from Claude Code sessions

`codegrowth ai` shows how much of the code's recent growth came from AI coding, for example:

```
Code growth this week: +3.5k lines (HEAD vs 2026-12-02)

Claude Code sessions added +2.1k lines this week, 60% of the +3.5k net growth (14 sessions).
  by category: source +1.6k, tests +420, docs +80
Commits with a Co-Authored-By: Claude trailer: 18 of 31, +1.9k lines (54% of growth).
```

It uses two signals:

- **Sessions (opt-in).** Set `"ai": { "track": true }` in `.codegrowth.json`. The plugin's session hooks then save each session's net line change, counted the same way as the rest of codegrowth, to `.git/codegrowth/sessions.json` (never committed, kept 90 days). `snapshot` adds the same one-line summary.
- **Co-author trailers (always).** Commits from the last `--days` (default `ai.days`, 7) whose message has a `Co-Authored-By:` trailer naming Claude, with their line changes in counted files. It's a rough signal: not every tool adds the trailer, and people edit those commits too.

Session lines include work that isn't committed yet, and code can be cut back later, so the shares are a guide and can add up to more than 100%. `--json` prints the numbers.

### Choosing history points

By default codegrowth uses your releases if you have at least 4 tags. Otherwise it shows the code as it stood now, 1 day, 3 days, 1 week, 2 weeks, 1 month, 3 months, 6 months and 1 year ago, plus the first commit, up to `--points` rows (8 by default). If nothing changed between two of those moments, they share one row. A repo created today uses evenly spaced commits instead.

| `--by` | Points |
|:--|:--|
| `auto` | The default described above |
| `ago` | Now, 1 week ago, 1 month ago, ... |
| `day` | The last commit of each recent day that has commits |
| `tag` | Releases, in version order (prereleases are skipped when there are enough stable ones) |
| `week`, `month` | Calendar weeks or months |
| `commit` | Evenly spaced commits |

## Configuration

Put a `.codegrowth.json` in the repo root. Every key is optional:

```json
{
  "points": 8,
  "by": "auto",
  "compareTo": "previous",
  "ignore": ["fixtures/", "*.snap"],
  "categories": { "tests": ["qa/**"], "source": [], "docs": [], "config": [] },
  "readme": { "file": "README.md", "sparkline": true, "chart": "line", "rows": 5, "alerts": true, "offer": true },
  "alerts": {
    "maxGrowthPct": 25,
    "baselineFactor": 2,
    "testsVsSourceFactor": 1.5,
    "concentrationPct": 60,
    "minLines": 200,
    "minPct": 5,
    "maxNewDeps": 5,
    "unusualFactor": 3
  },
  "session": { "enabled": true, "maxLines": 500, "maxPct": 0 },
  "ai": { "track": false, "days": 7 }
}
```

`compareTo` set to `"last-release"` makes the README headline, the chart, `check` and the PR comment report growth since the newest release tag, for example "+1.2k lines (+8%) since v1.4.0", instead of since the first point. Version-looking tags count as releases (a moving tag like `stable` is skipped). The Action needs `fetch-depth: 0` so the tags are there. `readme.sparkline` turns the chart on or off. `readme.chart` picks its style: `"line"` (the default) draws one line per category, and `"area"` stacks source, tests and docs + config so the top edge is the total and each band shows the mix. `codegrowth readme --chart area` does the same for one run. `readme.offer` set to false stops the snapshot skill from offering the chart and the CLI from printing its tip (`codegrowth readme --decline` sets it for you). `session.maxPct` also warns when a session grows the code by more than that percentage of the codebase, if that is lower than `maxLines`. For example, 2 means 2%. It is off at 0. `ai.track` set to true makes the session hooks record how many lines each Claude Code session adds, so `codegrowth ai` and `snapshot` can say how much of the last `ai.days` days of growth came from sessions. It works with session warnings off too. See [Growth from Claude Code sessions](#growth-from-claude-code-sessions). To turn off one alert, list its id in `alerts.disable`, for example `"disable": ["tests-outpace-source"]`. The ids are `growth-spike`, `above-baseline`, `tests-outpace-source`, `concentrated-growth`, `deps-jump` and `unusual-growth`, and `check --json` prints them. `alerts.unusualFactor` marks any point whose growth or drop is more than that many times the repo's median pace (and at least `minLines`) with ▲ or ▼ on the chart and in `check`, with a one-line reason; 0 turns it off.

## GitHub Action

Refresh the README block every week, and comment on pull requests that add a lot of code:

```yaml
name: codegrowth
on:
  schedule: [{ cron: "0 6 * * 1" }]
  pull_request:
permissions:
  contents: write
  pull-requests: write
jobs:
  readme:
    if: github.event_name == 'schedule'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: nolawi/codegrowth@main
        with: { mode: readme, commit: true }
  pr:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: nolawi/codegrowth@main
        with: { mode: pr, threshold: 300 }
```

`fetch-depth: 0` matters. A shallow checkout has no history to measure. All the inputs and outputs are in the [usage guide](docs/usage.md#github-action).

## How lines are counted

codegrowth reads each file straight from git (`git ls-tree` and `git cat-file`), so it never checks anything out or touches your working tree. It skips binary files, files over 1 MB, files marked `@generated` or `DO NOT EDIT`, lock files, and common vendored and build directories. Its own README block isn't counted, so writing the block doesn't change the numbers.

## Troubleshooting

- **History starts too recently.** Run `git rev-parse --is-shallow-repository` to check the clone. If it prints `true`, run `git fetch --unshallow` locally. In GitHub Actions, set `fetch-depth: 0` on the checkout step as shown in the [workflow example](#github-action).
- **Project-specific generated files are counted.** Add their paths to `ignore` in [.codegrowth.json](#configuration), for example `"ignore": ["src/generated/"]`. This is useful for project-specific output that the built-in filters do not recognize.
- **Claude Code session hooks are quiet.** Check that `node --version` works in the terminal that starts Claude Code and reports Node 20 or newer. In Claude Code, use `/hooks` to check that the plugin's hooks are loaded, then check the session warning settings in [the plugin section](#the-claude-code-plugin).
- **`readme --check` reports stale files after a commit.** Relative history points can change as time passes, and a new commit can also change the snapshot. Run `npx codegrowth readme`, review the generated changes, and commit them. [Issue #31](https://github.com/nolawi/codegrowth/issues/31) tracks the relative-label behavior.
- **`prune` flags something that is used.** Keep it and [report a false positive](https://github.com/nolawi/codegrowth/issues/new?template=false_positive.yml) with the flagged path or dependency and how the project uses it.

## Contributing

Issues and pull requests are welcome, and reports of `prune` flagging something that is actually used are especially useful. Look for [good first issues](https://github.com/nolawi/codegrowth/labels/good%20first%20issue), and see [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and the [changelog](CHANGELOG.md).

## This repo

codegrowth measuring itself, refreshed by its own GitHub Action:

<!-- codegrowth:start -->` and `<!-- codegrowth:end -->

## License

MIT

<!-- codegrowth:start -->
**Code size:** 8.1k lines (+60% since v0.1.0) · source 3.7k · tests 2.2k
> ⚠️ Tests grew +81% since v0.1.0 while source grew +32%. Look for duplicated or oversized tests.

![Code size over time by category](.codegrowth/growth-light.svg#gh-light-mode-only)![Code size over time by category](.codegrowth/growth-dark.svg#gh-dark-mode-only)

| Release | Source | Tests | Docs | Total |
|:--|--:|--:|--:|--:|
| v0.2.0 | 2.9k | 1.3k | 618 | 5.4k (+7.8%) |
| v0.2.1 | 3.1k | 1.5k | 1.1k | 6.4k (+17%) |
| v0.2.2 | 3.2k | 1.6k | 1.3k | 6.7k (+5.7%) |
| v0.3.0 | 3.6k | 2.2k | 1.4k | 8k (+18%) |
| HEAD | 3.7k | 2.2k | 1.5k | 8.1k (+1.7%) |
<!-- codegrowth:end -->
