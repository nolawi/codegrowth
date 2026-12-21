# Settings reference

Each row gives the built-in default and the ways to override it. A dash means
there is no equivalent setting. CLI flags apply only to commands that accept
them; see the [CLI reference](cli.md).

| Option | Default | .codegrowth.json key | Plugin option | CLI flag |
|:--|:--|:--|:--|:--|
| `points` | `8` | `points` | — | `--points` |
| `by` | `"auto"` | `by` | — | `--by` |
| `compareTo` | `"previous"` | `compareTo` | — | — |
| `ignore` | `[]` | `ignore` | — | — |
| `gitattributes` | `true` | `gitattributes` | — | — |
| `categories.source` | `[]` | `categories.source` | — | — |
| `categories.tests` | `[]` | `categories.tests` | — | — |
| `categories.docs` | `[]` | `categories.docs` | — | — |
| `categories.config` | `[]` | `categories.config` | — | — |
| `maxFileBytes` | `1000000` | `maxFileBytes` | — | — |
| `readme.file` | `"README.md"` | `readme.file` | — | `--file` |
| `readme.sparkline` | `true` | `readme.sparkline` | — | `--no-svg / --svg` |
| `readme.chart` | `"line"` | `readme.chart` | — | `--chart` |
| `readme.svgDir` | `".codegrowth"` | `readme.svgDir` | — | — |
| `readme.rows` | `5` | `readme.rows` | — | — |
| `readme.alerts` | `true` | `readme.alerts` | — | — |
| `readme.offer` | `true` | `readme.offer` | — | — |
| `alerts.maxGrowthPct` | `25` | `alerts.maxGrowthPct` | — | — |
| `alerts.baselineFactor` | `2` | `alerts.baselineFactor` | — | — |
| `alerts.maxTestRatioDrop` | `0.1` | Absolute drop in tests per source line; 0 disables | — | — |
| `alerts.testsVsSourceFactor` | `1.5` | `alerts.testsVsSourceFactor` | — | — |
| `alerts.concentrationPct` | `60` | `alerts.concentrationPct` | — | — |
| `alerts.minLines` | `200` | `alerts.minLines` | — | — |
| `alerts.minPct` | `5` | `alerts.minPct` | — | — |
| `alerts.maxNewDeps` | `5` | `alerts.maxNewDeps` | — | — |
| `alerts.unusualFactor` | `3` | `alerts.unusualFactor` | — | — |
| `alerts.disable` | `[]` | `alerts.disable` | — | — |
| `session.enabled` | `true` | `session.enabled` | `session_warnings (can disable warnings)` | — |
| `session.maxLines` | `500` | `session.maxLines` | `session_max_lines` | — |
| `session.maxPct` | `0` | `session.maxPct` | — | — |
| `session.minRepoLines` | `0` | `session.minRepoLines` | — | — |
| `ai.track` | `false` | `ai.track` | — | — |
| `ai.days` | `7` | `ai.days` | — | `--days` |
| Repos to skip | unset | — | `disabled_repos` | — |

Command flags override the corresponding repo settings. For session line
limits, a configured plugin value overrides the repo value; the repo value
overrides the default. Plugin session warnings can be disabled independently
of the repo setting. The percentage limit can further reduce the line limit.
The plugin skip list applies to session hooks. `CODEGROWTH_DISABLE=1` disables
hooks globally. Other command-only options are listed in the CLI reference.
