# Settings reference

Each row gives the built-in default and the ways to override it. A dash means
there is no equivalent setting. CLI flags apply only to commands that accept
them; see the [CLI reference](cli.md). The option name is also its key in
`.codegrowth.json` (dot-separated names indicate nested keys), except for the
plugin-only skip list.

| Option | Default | Plugin option | CLI flag |
|:--|:--|:--|:--|
| `points` | `8` | — | `--points` |
| `by` | `"auto"` | — | `--by` |
| `compareTo` | `"previous"` | — | — |
| `ignore` | `[]` | — | — |
| `gitattributes` | `true` | — | — |
| `categories.source` | `[]` | — | — |
| `categories.tests` | `[]` | — | — |
| `categories.docs` | `[]` | — | — |
| `categories.config` | `[]` | — | — |
| `maxFileBytes` | `1000000` | — | — |
| `readme.file` | `"README.md"` | — | `--file` |
| `readme.sparkline` | `true` | — | `--no-svg / --svg` |
| `readme.chart` | `"line"` | — | `--chart` |
| `readme.svgDir` | `".codegrowth"` | — | — |
| `readme.rows` | `5` | — | — |
| `readme.alerts` | `true` | — | — |
| `readme.offer` | `true` | — | — |
| `alerts.maxGrowthPct` | `25` | — | — |
| `alerts.baselineFactor` | `2` | — | — |
| `alerts.testsVsSourceFactor` | `1.5` | — | — |
| `alerts.concentrationPct` | `60` | — | — |
| `alerts.minLines` | `200` | — | — |
| `alerts.minPct` | `5` | — | — |
| `alerts.maxNewDeps` | `5` | — | — |
| `alerts.unusualFactor` | `3` | — | — |
| `alerts.disable` | `[]` | — | — |
| `session.enabled` | `true` | `session_warnings (can disable warnings)` | — |
| `session.maxLines` | `500` | `session_max_lines` | — |
| `session.maxPct` | `0` | — | — |
| `session.minRepoLines` | `0` | — | — |
| `ai.track` | `false` | — | — |
| `ai.days` | `7` | — | `--days` |
| Repos to skip (plugin only) | unset | `disabled_repos` | — |

Command flags override the corresponding repo settings. For session line
limits, a configured plugin value overrides the repo value; the repo value
overrides the default. Plugin session warnings can be disabled independently
of the repo setting. The percentage limit can further reduce the line limit.
The plugin skip list applies to session hooks. `CODEGROWTH_DISABLE=1` disables
hooks globally. Other command-only options are listed in the CLI reference.
