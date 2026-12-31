# Using codegrowth

codegrowth measures how your code has grown over git history, warns when growth spikes, and suggests what you could cut. You can run it in four ways. All four use the same engine and the same `.codegrowth.json`, and all four write **the same README block**, so you can mix them. For example, you might use the plugin on your laptop and the Action in CI.

- [Add the chart to your README](#add-the-chart-to-your-readme)
- [Which one should I pick?](#which-one-should-i-pick)
- [Claude Code plugin](#claude-code-plugin)
- [npx](#npx)
- [devDependency](#devdependency)
- [GitHub Action](#github-action)
- [The README block](#the-readme-block)
- [Configuration recipes](#configuration-recipes)
- Examples: [Angular app](examples/angular.md), [Node/TypeScript library](examples/node-library.md), [Python or Go repo](examples/non-js.md), [Monorepo](examples/monorepo.md)

## Add the chart to your README

This is the main reason to use codegrowth: a chart of source, tests and docs over time, right in your README, that stays up to date. Pick the line that matches how you work:

| Way | Command |
|:--|:--|
| Claude Code plugin | `/codegrowth:snapshot readme` (or run `/codegrowth:snapshot` and say yes when Claude offers) |
| npx | `npx codegrowth readme` |
| devDependency | `npm run size:readme`, with `"size:readme": "codegrowth readme"` in `package.json` |
| GitHub Action | `mode: readme` with `commit: true`, which refreshes it on a schedule |

Commit the README change and the two SVGs in `.codegrowth/`. To stop being offered the chart in a repo, run `codegrowth readme --decline` or set `"readme": { "offer": false }`. [More on the block](#the-readme-block).

## Which one should I pick?

| Way | What it adds to your project | Good for |
|:--|:--|:--|
| [Claude Code plugin](#claude-code-plugin) | Nothing. No npm and no `package.json` change. You get only the README block and `.codegrowth/` chart files, and only if you ask for them. | Anyone using Claude Code |
| [npx](#npx) | Nothing installed | Trying it once, in a repo in any language |
| [devDependency](#devdependency) | `codegrowth` in `devDependencies`, plus scripts in `package.json` | JavaScript or TypeScript teams that want a pinned version, scripts and CI |
| [GitHub Action](#github-action) | One workflow file | Any repo on GitHub, in any language. Keeps the block fresh and comments on big PRs. |

- **You use Claude Code:** install the plugin. It also warns you during a session that adds too much code, which nothing else does.
- **You just want to look:** run `npx codegrowth snapshot`.
- **You want it in CI:** use the Action. If you're a JS team and want the same version on every machine, add the devDependency too.

Everything needs git and Node 22 or newer (from [nodejs.org](https://nodejs.org/)), but your project doesn't have to be a JavaScript project. Node is only checked when you use codegrowth: on an older Node the session hooks stay silent, and a skill or command tells you what to install.

## Claude Code plugin

```
/plugin marketplace add nolawi/codegrowth
/plugin install codegrowth@codegrowth
```

After installing:

| Use | How |
|:--|:--|
| Size over time and alerts | Ask "is this repo growing too fast?", or run `/codegrowth:snapshot` |
| Write the README chart | `/codegrowth:snapshot readme`. A plain `/codegrowth:snapshot` offers it once when your README has none. |
| What could be cut | `/codegrowth:prune` (it only suggests and never deletes anything) |
| Session warning | Automatic. Once a session has added more than 500 lines (by default), you get a one-line heads-up. |

You can change three options with `/plugin configure codegrowth@codegrowth` or in `/config`:

- **Session line limit:** the number of lines a session can add before the warning (default 500).
- **Session warnings:** turn the warning off and keep only the skills.
- **Repos to skip:** folders where the session hooks stay quiet, for example `~/scratch, ~/work/monorepo`.

The plugin adds nothing to your project. It runs the CLI that ships inside the plugin with `node`, and reads your repo through git. Setting `CODEGROWTH_DISABLE=1` in your environment turns the hooks off everywhere.

### Turn it on for everyone in a repo

Commit a `.claude/settings.json` that registers the marketplace and enables the plugin. Teammates get the marketplace once they trust the folder, and each of them still installs the plugin once per clone (`claude plugin install codegrowth@codegrowth --scope project`):

```json
{
  "extraKnownMarketplaces": {
    "codegrowth": { "source": { "source": "github", "repo": "nolawi/codegrowth" } }
  },
  "enabledPlugins": { "codegrowth@codegrowth": true }
}
```

### Claude Code on the web

Cloud sessions (claude.ai/code, the mobile app, `claude --cloud`) don't add the marketplaces a repo lists in `.claude/settings.json`, so the file above has no effect there. Instead:

1. Add the plugin to your claude.ai account at [claude.ai/customize/plugins](https://claude.ai/customize/plugins), using the marketplace `nolawi/codegrowth`.
2. Start a new cloud session on your repo, and run `/codegrowth:snapshot readme`.

Cloud environments already have Node and git. If the session's clone is shallow, the snapshot says so: run `git fetch --unshallow` (or ask Claude to) for the full history before writing the chart. The README change is a normal file edit, so ask Claude to commit it and open a pull request.

## npx

Run these from the root of any git repository. Nothing gets installed in the project:

```sh
npx codegrowth snapshot              # lines per category over history
npx codegrowth snapshot --by tag     # one row per release
npx codegrowth check                 # growth alerts
npx codegrowth prune                 # what could be cut (never deletes)
npx codegrowth diff main             # line growth of this branch against main
npx codegrowth readme                # write or refresh the README block
npx codegrowth init                  # write a starter .codegrowth.json
```

To run it against a repo somewhere else, add `-C <dir>`. To get JSON for your own scripts, add `--json` (it works with `snapshot`, `check`, `prune` and `diff`).

## devDependency

```sh
npm install --save-dev codegrowth
```

Then add scripts to `package.json`:

```json
{
  "scripts": {
    "size": "codegrowth snapshot",
    "size:readme": "codegrowth readme",
    "size:check": "codegrowth check --fail",
    "size:prune": "codegrowth prune"
  }
}
```

`npm run size` prints the history, and `npm run size:readme` refreshes the README block. `npm run size:check` exits with 1 when an alert fires, so you can use it as a CI step or a pre-push hook:

```sh
# .husky/pre-push
npm run size:check
```

To fail CI when the README block is out of date, run it with the check flag:

```sh
npx codegrowth readme --check
```

## GitHub Action

This workflow refreshes the README block every Monday and comments on pull requests that add 300 or more lines:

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

| Input | Default | What it does |
|:--|:--|:--|
| `mode` | `readme` | `readme` refreshes the block, `pr` comments on the pull request, and `check` reports growth alerts |
| `commit` | `false` | `readme` mode: commit and push the block when it changed |
| `commit-message` | `docs: refresh codegrowth block` | `readme` mode: the commit message |
| `file` | config | `readme` mode: the Markdown file to write |
| `threshold` | `300` | `pr` mode: comment once the PR adds at least this many lines (0 means always). An existing comment is always kept up to date. |
| `fail-on-threshold` | `false` | Fail the job when the PR is over the threshold (`pr`) or when any alert fires (`check`) |
| `github-token` | `github.token` | The token used to post the PR comment |

| Output | What it is |
|:--|:--|
| `changed` | `readme` mode: `true` when the block or the charts changed |
| `lines` | `pr` mode: the net lines the PR adds |

In `pr` mode the comment also names the dependencies the pull request adds and removes (for example `Dependencies: 41 → 47. Added: \`zod\`, \`date-fns\`. Removed: \`moment\`.`), reading the manifests on both sides; `codegrowth diff` shows the same line in its text output and as `depsAdded`/`depsRemoved` in `--json`.

`fetch-depth: 0` matters, because a shallow checkout has no history to measure. To pin a version, use `nolawi/codegrowth@v0.4.0` instead of `@main`.

## The README block

`codegrowth readme`, `/codegrowth:snapshot readme` and the Action in `readme` mode all write the same block. It sits between two markers:

```markdown
<!-- codegrowth:start -->
**Code size:** 5.5k lines (+712% since first commit) · source 2.9k · tests 1.3k

![Code size over time by category](.codegrowth/growth-light.svg#gh-light-mode-only)![Code size over time by category](.codegrowth/growth-dark.svg#gh-dark-mode-only)

| When | Source | Tests | Docs | Total |
|:--|--:|--:|--:|--:|
| 1 week ago | 2.1k | 900 | 350 | 3.4k |
| now | 2.9k | 1.3k | 1.3k | 5.5k (+64%) |
<!-- codegrowth:end -->
```

- **Where it goes.** When the markers are missing, the block is added at the end of the file. When they're there, only the text between them is replaced, so you can move the markers anywhere.
- **Another file.** To keep the README clean, use `codegrowth readme --file docs/STATS.md`, or `"readme": { "file": "docs/STATS.md" }` in the config. Chart paths are written relative to that file.
- **Charts.** A light and a dark SVG are written to `.codegrowth/`. Commit them along with the block. GitHub shows the one that matches the reader's theme. Use `--no-svg` or `"readme": { "sparkline": false }` for a table only.
- **Chart style.** The default is a line per category. For a stacked area chart, where the top edge is the total and each band shows how much is source, tests and docs + config, set `"readme": { "chart": "area" }` or run `codegrowth readme --chart area`. Each band is labelled at its right end; when a band is too thin for its label, a legend is shown instead.
- **Keeping it fresh.** Use `codegrowth readme --check` in CI (it exits 1 when the block is stale), or let the Action commit it for you.
- **It doesn't count itself.** The block and `.codegrowth/` are skipped when lines are counted, so refreshing the block doesn't change the numbers.

## Configuration recipes

`codegrowth init` writes a starter `.codegrowth.json`. Every key is optional. Here are some common changes.

**Stricter alerts.** This alerts when the code grows more than 15% since the previous point, or when more than 3 dependencies are added:

```json
{ "alerts": { "maxGrowthPct": 15, "maxNewDeps": 3 } }
```

**Turn one alert off.** The alert ids are `growth-spike`, `above-baseline`, `tests-outpace-source`, `concentrated-growth`, `deps-jump` and `unusual-growth`:

```json
{ "alerts": { "disable": ["tests-outpace-source"] } }
```

**Size per version (libraries).** Report growth since the last release tag in the README headline, `check` and the PR comment, for example "+1.2k lines (+8%) since v1.4.0":

```json
{ "compareTo": "last-release" }
```

**Mark fewer unusual points.** By default a point that grew (or shrank) more than 3 times the repo's usual pace gets a ▲ or ▼ on the chart and a line in `check`. Raise the factor to mark only the outliers, or set 0 to turn it off:

```json
{ "alerts": { "unusualFactor": 5 } }
```

**Don't count some paths.** This uses gitignore-style globs:

```json
{ "ignore": ["fixtures/", "*.snap", "src/generated/**"] }
```

**Count a folder as tests (or docs).** This is for paths the built-in rules don't recognize:

```json
{ "categories": { "tests": ["qa/**"], "docs": ["handbook/**"] } }
```

**One row per release, and more rows:**

```json
{ "by": "tag", "points": 12, "readme": { "rows": 8 } }
```

**A tighter session warning (plugin):** this warns at 300 lines, or at 2% of the codebase if that is lower:

```json
{ "session": { "maxLines": 300, "maxPct": 2 } }
```

**See how much growth comes from Claude Code sessions (plugin):** this records each session's line totals in `.git/codegrowth/` and makes `codegrowth ai` and `snapshot` report the share of the last 14 days' growth:

```json
{ "ai": { "track": true, "days": 14 } }
```

The full list of keys is in the [README's Configuration section](../README.md#configuration).
