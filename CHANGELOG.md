# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]\n\n- Validate the directory plugin with its profile (#247).
## [Unreleased]\n\n- Verify release tag and stable after publishing (#250).
## [Unreleased]\n\n- Confirm the published npm version (#251).

- Remove duplicate brand images (#290).
- Share per-file growth calculations (#292).

### Added

- Chart accessibility: the growth chart SVG has a short title and a headline `<desc>`, the README image alt text carries that headline, the block points to the table below as the chart's text alternative, and the light-theme series colors are stepped darker so every line clears 3:1 contrast (text clears 4.5:1 in both themes) (#60).
- `prune` finds Rust files nothing loads: `.rs` files under a crate's `src/` that no `mod name;` in the repo declares. Crate roots, `src/bin/` binaries, tests, benches and examples are never flagged, and a repo using `#[path = "..."]` or `include!()` is skipped entirely (#34).

- Show net growth per week or 30-day month with `snapshot --rate` (#73).
- `npm run bump -- x.y.z` sets the version in package.json, the plugin manifest and the docs/usage.md Action pin, renames the CHANGELOG Unreleased section and rebuilds docs/index.html; `directory-plugin/` is only bumped with `--directory`. The Release check now also verifies docs/index.html and the usage pin (#245).

- Guard every directory-policy refusal from docs/RELEASING.md step 6 in tests: no README at any depth in `directory-plugin/`, no `homepage`/`privacyPolicyUrl`/`author.url` in its plugin.json, and no skill or agent instructing Claude to run another tool or package (#248).
- Document settings and their overrides in one reference (#91).
- Show dependency history and changes separately (#76).
- Show source line mix by extension (#81).

### Changed

- Removed repeated settings keys and the duplicate GitHub Action workflow from the documentation (#291).
- Internal: remove duplicate brand images (#290).
- Internal: share a helper for Git commands that may fail (#293).
- Internal: share per-file growth calculations (#292).
- The directory plugin's skills ask the user before they run the `codegrowth` command at all (#240).
- The directory plugin's snapshot skill no longer saves a setting when the user turns down the README chart and no longer points to the GitHub Action. Both directory skills say that they only use a `codegrowth` command already on the machine, add nothing, and that the commands stay local (#240).

## [0.4.0] - 2026-12-19

### Added

- Cover session setting limits and disabled repository paths in unit tests (#222).
- Respect Linguist generated, vendored and documentation attributes in snapshots, diffs and prune (#206).
- Document all CLI exit codes in one place, with a CI example (#194).
- A [JSON Schema](schema/codegrowth.schema.json) for `.codegrowth.json`. `codegrowth init` now includes `$schema` for editor autocomplete and typo checks (#54).
- `session.minRepoLines`: no session warnings in repos with fewer counted lines than that at session start, such as a fresh project or a scratch folder. Off at 0 (#95).
- `codegrowth help <command>` and `codegrowth <command> --help` now show that command’s usage and options (#149).
- A CLI reference, [docs/cli.md](docs/cli.md), with an example for every command and option; a test keeps it in step with `--help` (#58).
- `prune` finds Go files nothing imports: packages under `internal/` that no file in the repo imports, matched against each `go.mod`'s module path. Packages outside `internal/`, `package main`, `cmd/`, `testdata/`, test helper packages and build-tagged files are never flagged. Rust is not covered yet (#34).
- Dependency counts for Maven projects (`pom.xml`): each `<dependency>` counts once; those inside `<dependencyManagement>` (which only pins versions) or a `<plugin>`, and commented-out ones, don't (#190).
- Dependency counts for Gradle projects (`build.gradle` and `build.gradle.kts`), excluding buildscript dependencies and platform version pins (#191).
- More test file names are counted as tests: Kotlin `*Tests.kt` and `*Spec.kt`, Scala `*Spec.scala`, `*Test.scala` and `*Suite.scala`, C# `*Test.cs`, Swift `*Test.swift` and Spock `*Spec.groovy` (#192).
- README Contributors section with contributor avatars, and an optional line about starring the repo in the README and CONTRIBUTING.
- Six SVG fixtures make README chart changes visible in review. CI also checks for overlapping labels in Chrome (#44).
- `prune` finds unused Go modules and Rust crates: direct `go.mod` requires no `.go` file imports, and `[dependencies]` crates no `.rs` file uses (dev/build dependencies skipped) (#207).

### Changed

- `prune --limit` now requires a whole number from 1 to 100 and `diff --threshold` a whole number greater than 0. The GitHub Action still accepts `threshold: 0` to always comment (#189).
- codegrowth now needs Node 22 or newer (was 20). Node 20 is past its end of life and CI no longer tests it; on Node 20 the CLI and skills say to update, and the session hooks stay silent.
- The contributor guide explains where to extend language support for classification, dependency counting, and prune checks (#195).
- The directory plugin's prune skill no longer runs other analyzers (knip, depcheck, ts-prune, vulture); it only names them for the user (#240).
- The directory plugin no longer ships a README. The Claude plugin directory kept refusing it for install steps it didn't contain, and the listing uses plugin.json's description.
- The directory plugin's plugin.json drops `homepage`, and neither its README nor plugin.json names the README any more, after the Claude plugin directory refused both files again.
- The directory plugin's README now only describes the two skills and the agent, and its plugin.json drops the `icon` path and the closing sentence about the command-line tool, after the Claude plugin directory still refused both files.
- **Release** now publishes to npm in the same run, so a release is one click. It skips the publish when npm already has that version, and **Publish to npm** stays for retries from a release tag (#174).
- The directory plugin no longer describes setting up the command-line tool: when it's missing, the skills only say it's needed and stop. Its plugin.json drops `privacyPolicyUrl` and `author.url`, which the Claude plugin directory refused as web addresses; the privacy link is set on the directory listing instead.
- More file extensions count as source instead of config: Fortran (`.f`, `.for`, `.f90`, `.f95`, `.f03`), Lisp family (`.lisp`, `.el`, `.scm`, `.rkt`, `.fnl`), Pascal, Ada and COBOL (`.pas`, `.pp`, `.adb`, `.ads`, `.cob`, `.cbl`), Gleam, Odin, Mojo, ReScript (`.res`), PureScript (`.purs`), Nix, QML, Vala, Tcl and AWK. `prune`'s duplicate check reads them too (#193).

### Fixed

- Count all dependencies in pyproject.toml lists that contain package extras such as `requests[socks]` (#216).
- Hand-written files that mention "generated by" in prose or comments near the top are no longer skipped; generated-header detection now checks only comment lines in the first 5 lines for explicit markers (#221).
- Numbers from 999,500 to 999,999 now show as `1M` instead of `1000k` in tables and the README (#188).
- Reject `readme.file`, `readme.svgDir`, and `readme --file` paths that are empty, absolute, or escape the repository root, and require `categories.*` entries to be strings (#220).
- `codegrowth readme --decline` now names the config file when `.codegrowth.json` (or `-c <file>`) cannot be read or parsed, matching `loadConfig`, and leaves the file untouched (#217).

## [0.3.0] - 2026-12-10

### Added

- Added a README troubleshooting guide for history, ignore rules, hooks, stale charts, and prune findings (#57).
- `readme.chart: "area"` and `codegrowth readme --chart area`: a stacked area chart, so the top edge is the total and each band shows the mix of source, tests and docs + config. Bands are separated by a 2 px gap in the page color and labelled at their right end, with a legend only when a band is too thin to label. The line chart stays the default (#68).
- Unusual points: any point whose growth or drop is more than `alerts.unusualFactor` (default 3) times the repo's median pace, and at least `alerts.minLines`, gets a ▲ or ▼ with its factor on the README chart, and `check` reports it as `unusual-growth` with a one-line reason, for example "+3k lines from w2 to w3, 15x the usual pace". Releases, weeks and months are compared per interval, relative points per day. The latest point is left out when `above-baseline` already reports it (#79).
- `codegrowth ai`: how much of the last week's growth came from Claude Code sessions and from commits with a `Co-Authored-By: Claude` trailer, for example "Claude Code sessions added +2.1k lines this week, 60% of the +3.5k net growth". Session tracking is opt-in with `"ai": { "track": true }`: the session hooks then keep each session's line totals (no file names or content) for 90 days in `.git/codegrowth/sessions.json`, and `snapshot` adds the same line. `ai.days` and `--days` set the window. Tracking works with session warnings turned off (#78).
- `"compareTo": "last-release"`: the README headline and chart, `check` and the PR comment report growth since the newest release tag ("+1.2k lines (+8%) since v1.4.0") instead of since the first point. `check --json` and `diff --json` add `sinceRelease`. Version-looking tags count as releases, so a moving tag like `stable` is skipped (#100).
- Dependency counts for .NET projects (`*.csproj`): each `<PackageReference Include="...">` counts once; `Update` references and commented-out ones don't (#33).

### Changed

- The directory plugin's README, skills and agent no longer name a package manager, give setup steps or include web addresses, which the Claude plugin directory refuses. When the command-line tool is missing, Claude now points to the plugin's homepage. A test keeps those words out (#163).
- The directory plugin's plugin.json no longer names npm or has a `repository` address, which the Claude plugin directory refuses, and its `privacyPolicyUrl` now points to a new privacy policy page on the codegrowth site (#164).
- Added dependency-count tests for Dart pubspecs, Pipfiles, Gemfiles, and Composer manifests (#39).
- This repo's README refresh now opens a pull request that merges itself once CI passes, instead of pushing to `main`, because `main` requires CI to pass. The published action's `commit: true` is unchanged.
- Added CLI tests for invalid arguments, missing Git history and configuration files, and hook diagnostics (#38).

### Fixed

- Report unknown top-level keys (with typo hints) and validate `session.enabled`, `session.maxLines`, `readme.rows`, `readme.sparkline`, `readme.alerts`, `maxFileBytes`, and `ignore` string entries in `.codegrowth.json` (#162).
- Reject `--points` values outside the whole-number range of 2 to 52 (#147).
- Built-in skip rules now also exclude `.angular/`, `.turbo/`, `.parcel-cache/`, `.output/`, `.vercel/`, `.expo/`, `.docusaurus/`, and `.cache/` build caches.

## [0.2.2] - 2026-12-09

### Changed

- The plugin directory submission tracks `main` instead of the `stable` tag, because the portal pins a tag to the commit it first saw (#140).
- `plugin.json` no longer has the `network` field. Claude Code only lists it during validation and doesn't enforce it, and the plugin directory flags it as unknown. The plugin makes no network requests either way, and it no longer needs Claude Code 2.1.328 or newer (#137).
- The session hooks are written as `command` + `args` (`node` with the script path and event as separate arguments) instead of one line of shell text, so no shell is involved and paths with spaces or quotes are safe (#131).
- Two tests no longer name the repo's image files: the demo test checks whatever icons and preview images the page links to, and a file-rules test uses a made-up GIF path (#135).

### Added

- `directory-plugin/`: a skills-only version of the plugin for the Claude plugin directory, which accepts hooks and scripts only from Verified organizations. Same `/codegrowth:snapshot` and `/codegrowth:prune` skills and prune-checker agent, using a `codegrowth` command installed from npm; no session warning. A test keeps it within the directory's file and tool rules and on the release version (#130).

### Fixed

- Cleared the plugin directory's "may use a credential" findings, which were false positives: the snapshot skills no longer use the word "pass" near a link, and the demo page's theme setting constant is renamed so it doesn't read as a key (#136).
- `docs/demo.gif` is re-encoded (same frames and timing, 15% smaller), and `CHANGELOG.md` and `CONTRIBUTING.md` no longer spell out commands that the plugin directory's scanner reads as download-and-run (#138).
- Quote the prune skill description so the plugin directory reads it as a single value (#139).
- On a Node older than 20, the session hooks now stay silent, and the skills and CLI say "codegrowth needs Node 20 or newer" with a link to nodejs.org (#32).

## [0.2.1] - 2026-12-09

### Added

- After `/codegrowth:snapshot`, Claude offers once to add the chart to your README when it has none. On "no", `codegrowth readme --decline` saves `"readme": { "offer": false }` so it doesn't ask again (#123).
- `codegrowth snapshot` prints a one-line tip about `codegrowth readme` on a terminal when the README has no block (not with `--json`, in CI or when `readme.offer` is false) (#126).
- `snapshot --json` reports `readme` (whether the block is present) and `shallow`. `snapshot` and `readme` warn on a shallow clone (#123, #125).
- Docs: turning the plugin on for a repo with `.claude/settings.json`, and using it in Claude Code on the web (#125).
- A usage guide, `docs/usage.md`, for the plugin, npx, devDependency and the GitHub Action, with examples for Angular, a Node/TypeScript library, Python or Go, and a monorepo. The README's CLI section now uses `npx codegrowth` (#121).
- The demo site has a light/dark toggle (follows the system setting until you pick one, then remembers it), the logo in a header, a favicon, search and social meta tags (canonical, Open Graph, Twitter card, JSON-LD), `robots.txt`, `sitemap.xml`, and accessibility fixes (skip link, landmarks, focus outlines, link contrast).
- `plugin.json` declares `network.hosts` as an empty list (the plugin makes no network requests) and a `privacyPolicyUrl` pointing at "What runs on your machine" in the README.

### Changed

- The README, usage guide, demo page and listing text now lead with the README chart (#124).
- The codegrowth block now shows its chart with Markdown images and GitHub's `#gh-light-mode-only` / `#gh-dark-mode-only` fragments instead of an HTML picture tag.
- The plugin now needs Claude Code 2.1.328 or newer, because `plugin.json` uses the `network` field.

## [0.2.0] - 2026-12-08

### Changed

- The README chart is now a 720 x 220 line chart of source, tests and docs + config, with a legend, axis, end labels and the total, instead of a 32 px sparkline of the total.

### Added

- Release tests cover mismatched manifest versions and missing changelog sections (#40).
- The Release workflow moves a `stable` tag to each release, for the plugin directory to track.
- The skills say plainly when there's no shell or git repo to measure (for example in a chat with no folder), and the README lists where codegrowth works.
- CI checks the repo against the Claude plugin directory's file rules, and warns when a PR changes shipped files without a CHANGELOG.md line.
- `npm run pack:check` and a CI job check what the npm package ships and that the packed CLI runs. A manual workflow publishes to npm from a release tag.
- README section "What runs on your machine": the hooks, git commands, files written, and no network or credentials.
- A logo and icon: a line that climbs, then drops after pruning. The README header, plugin icon, Pages favicon and social preview use it.
- `session.maxPct`: warn when a session grows the code by more than a percentage of the codebase, so small and large repos get a fitting limit.
- On an interactive terminal, the CLI shows a short "measuring 8 points..." line while it works, then erases it.
- Turn the session hooks off without a committed file: the **Repos to skip** plugin option, or `CODEGROWTH_DISABLE=1`.
- `alerts.disable` in `.codegrowth.json` turns off individual alerts by id.
- `snapshot` prints a one-line sparkline of the total (for example `▁▃▅▆▇█`) before the summary.
- Plugin options `session_max_lines` and `session_warnings` (set them in `/plugin configure` or `/config`).
- `prune-checker` agent that verifies prune candidates in its own context.
- Skill-triggering eval cases in `evals/` (how to run them is in `evals/README.md`), and strict plugin validation in CI.
- Clearer README, CONTRIBUTING and issue templates (bug reports ask where it happened and which version; false positives ask which check).

### Fixed

- Commit-mode labels no longer end in a commit SHA. Commits close together get finer labels like "4 h 50 min ago".

From trial runs on flask, commander.js, glow and fastify:

- Release points skip prereleases (`v6.0.0-alpha.3`) when there are at least 4 stable releases.
- `go.mod` dependency counts leave out `// indirect` (transitive) requires.
- Prune no longer flags `examples/`, `benchmarks/`, `tools/`, `.prettierrc.js`-style config files or `*.test-d.ts` type tests as unreferenced.
- Prune double-checks unused npm dependencies with `git grep`, so imports from build scripts and generated files count, and treats ESLint/Prettier/Stylelint plugins and configs as tooling.
- Duplicate-file detection ignores dotfiles such as copied `.gitignore`s.

## [0.1.0] - 2026-12-08

First release.

### Added

- `codegrowth snapshot`: code size over git history ("now, 1 week ago, 1 month ago", commit days, tags, weeks, months or evenly spaced commits), split into source, tests, docs and config/data, plus dependency counts. Reads git objects directly; no checkout.
- Skip rules for vendored code, build output, lock files, minified bundles, binaries and generated files; `.codegrowth.json` for ignores, category overrides and thresholds.
- `codegrowth readme`: a compact block between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->` with a light/dark SVG chart of source, tests and docs + config over time; `--check` for CI.
- `codegrowth check`: growth alerts (spikes, above-baseline growth, tests outpacing source, concentrated growth, dependency bursts).
- `codegrowth prune`: duplicate files and blocks, unreferenced files, unused dependencies, biggest additions, and pointers to knip, depcheck, ts-prune, vulture, deadcode and jscpd. Suggests only.
- `codegrowth diff`: growth between two commits, as a table, PR-comment markdown or JSON.
- Claude Code plugin: `/codegrowth:snapshot` and `/codegrowth:prune` skills, and a session hook that warns when a session adds more than N lines.
- GitHub Action: scheduled README refresh, PR growth comments and alert checks.
- CI on macOS, Linux and Windows with Node 20, 22 and 24.

[Unreleased]: https://github.com/nolawi/codegrowth/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/nolawi/codegrowth/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/nolawi/codegrowth/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/nolawi/codegrowth/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/nolawi/codegrowth/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/nolawi/codegrowth/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/nolawi/codegrowth/releases/tag/v0.1.0
