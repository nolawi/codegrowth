# CLI reference

Run `codegrowth` from a Git repository. If it is not installed locally, use
`npx codegrowth` in the same examples.

| Command | Example | What it does |
| --- | --- | --- |
| `snapshot` | `codegrowth snapshot --by week --points 12 --json` | Reports code size by category over Git history. |
| `readme` | `codegrowth readme --chart area --file docs/STATS.md` | Writes the statistics block and chart files. |
| `check` | `codegrowth check --fail --json` | Reports growth alerts and optionally fails CI when they fire. |
| `prune` | `codegrowth prune --limit 5 --json` | Suggests cleanup candidates without editing files. |
| `diff <base> [<head>]` | `codegrowth diff main HEAD --threshold 200 --fail` | Measures growth between two revisions. The second revision defaults to `HEAD`. |
| `ai` | `codegrowth ai --days 14 --json` | Reports recent growth from Claude Code sessions and co-authored commits. Session tracking needs `"ai": { "track": true }` in `.codegrowth.json`. |
| `hook <event>` | `codegrowth hook session-start < event.json` | Reads a Claude Code event as JSON on stdin. The plugin calls this with `session-start`, `stop`, or `session-end`. |
| `init` | `codegrowth init` | Writes a starter `.codegrowth.json`. |
| `config` | `codegrowth config --config team.json` | Prints the resolved configuration. |
| `help` | `codegrowth help` | Prints usage. Top-level `--help` and `-h` also work. |
| `version` | `codegrowth version` | Prints the installed version. Top-level `--version` and `-v` also work. |

## Repository and output options

| Option | Where it applies | Example |
| --- | --- | --- |
| `--cwd <dir>`, `-C <dir>` | Repository commands. Work from another directory. | `codegrowth snapshot -C ../example` |
| `--config <file>`, `-c <file>` | Commands that read settings. Load a different configuration file. | `codegrowth check -c team.json` |
| `--by <mode>` | `snapshot`, `readme`, `check`, `prune`. Choose `auto`, `ago`, `day`, `tag`, `week`, `month`, or `commit`. | `codegrowth snapshot --by tag` |
| `--points <n>` | The same history commands. Limit the number of history points to a whole number from 2 to 52. The default is 8. | `codegrowth snapshot --points 12` |
| `--since <window>` | The same history commands. Override the `window` setting with `1w`, `1mo`, `3mo`, `6mo`, `1y`, or `all`. The current HEAD is always included. | `codegrowth snapshot --since 3mo` |
| `--churn` | `snapshot` only. Show added and removed lines across first-parent commits in each interval; binary and skipped paths are excluded. Renames count as deletion and addition. | `codegrowth snapshot --churn` |
| `--json` | `snapshot`, `check`, `prune`, `diff`, `ai`. Emit machine-readable output. | `codegrowth diff main --json` |

## Command options

| Option | What it does | Example |
| --- | --- | --- |
| `readme --file <path>` | Writes the block to a file other than `README.md`. | `codegrowth readme --file docs/STATS.md` |
| `readme --no-svg` | Skips the chart images. | `codegrowth readme --no-svg` |
| `readme --chart line\|area` | Selects line or stacked area charts. The default is line. | `codegrowth readme --chart area` |
| `readme --check` | Exits 1 if the generated files are out of date, without writing them. | `codegrowth readme --check` |
| `readme --decline` | Stops future offers to add the chart by saving `readme.offer: false`. | `codegrowth readme --decline` |
| `check --fail` | Exits 1 when any growth alert fires. | `codegrowth check --fail` |
| `prune --limit <n>` | Limits suggestions per section to a whole number from 1 to 100. The default is 10. | `codegrowth prune --limit 5` |
| `diff --markdown` | Formats the diff for a pull request comment. | `codegrowth diff main --markdown` |
| `diff --threshold <lines>` | Flags total growth at or above the given number of lines. Use a whole number greater than 0. Add `--fail` to exit 1 when it is reached. | `codegrowth diff main --threshold 200 --fail` |
| `ai --days <n>` | Sets the reporting window to 1–365 days. The default is 7. | `codegrowth ai --days 14` |
| `init --force` | Replaces an existing `.codegrowth.json`. | `codegrowth init --force` |

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success. Growth alerts are informational unless `check --fail` is used. `diff` also exits successfully on threshold breaches unless `--fail` is set. Recognized hooks exit 0 if they encounter an internal error or run on Node older than 20. |
| 1 | `check --fail` found a growth alert; `diff --fail --threshold <lines>` reached or exceeded the threshold; `readme --check` found generated files out of date; `init` found an existing config and was not given `--force`; or a non-hook command ran on Node older than 20. |
| 2 | Usage or runtime error, such as an unknown command or option, an invalid option value, running a repository command outside Git, or an unrecognized hook event on supported Node. |

For example, a CI step can distinguish a growth alert from a broken command
while still failing the step for either:

```sh
codegrowth check --fail || {
  status=$?
  if [ "$status" -eq 1 ]; then
    echo "Check flagged growth, or Node is older than 20." >&2
  fi
  exit "$status"
}
```
