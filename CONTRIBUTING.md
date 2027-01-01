# Contributing to codegrowth

Thanks for taking a look. codegrowth is small on purpose, so most changes are a few lines plus a test, and you don't need to know the whole codebase to help.

Good places to start:

- Issues labelled [good first issue](https://github.com/nolawi/codegrowth/labels/good%20first%20issue). Each one says which file to change and how to test it.
- A `prune` suggestion that was wrong on your repo. These are the most useful reports we get.
- A repo where the numbers look off. Tell us what you expected.

If codegrowth helps you, a star on GitHub helps others find it. It's optional: issues, pull requests and help never depend on it.

## Reporting a problem

Open an [issue](https://github.com/nolawi/codegrowth/issues/new/choose) and include:

- the command you ran and its output (`--json` output is most useful)
- your OS, Node version (`node --version`) and git version (`git --version`)
- if you can, a public repo where it happens

For a false positive in `prune`, say which file or dependency was flagged and how it is actually used.

## Development

You need Node 22 or newer and git. There are no dependencies to install. Clone this repository, then from its folder:

```sh
npm test                                  # all tests
node --test test/prune.test.js            # one file
node cli/codegrowth.js snapshot           # run the CLI on this repo
```

To try the plugin in Claude Code from your checkout:

```sh
claude --plugin-dir .            # load this checkout for one session; /reload-plugins after edits
claude plugin validate . --strict   # what CI runs
node scripts/check-plugin-folder.js # the plugin directory's file rules
```

`evals/` holds a few cases that check Claude picks the right skill. They call the model with your own credentials, so CI doesn't run them. Run them before changing a skill's description; `evals/README.md` has the command.

### Where things live

| Path | What it does |
| --- | --- |
| `cli/codegrowth.js` | Entry point; hands off to `src/cli.js` |
| `src/snapshot.js` | Picks history points (`--by`) and measures each one |
| `src/classify.js`, `src/glob.js` | Sorts files into source, tests, docs and config |
| `src/deps.js` | Counts dependencies in package.json, go.mod, Cargo.toml and friends |
| `src/alerts.js` | Growth alerts (spikes, faster than usual, tests falling behind) |
| `src/prune.js` | Suggestions for what could be cut |
| `src/readme.js`, `src/sparkline.js` | The README block and its SVG chart |
| `src/session.js` | What the Claude Code hooks track per session |
| `src/diff.js` | Growth between two commits, used by the GitHub Action |
| `skills/`, `agents/`, `hooks/` | The Claude Code plugin |
| `directory-plugin/` | Skills-only copy for the Claude plugin directory (no hooks or scripts). Change it along with `skills/` and `agents/`; `test/directory-plugin.test.js` checks it |
| `action.yml` | The GitHub Action |
| `scripts/` | Demo page, demo repo and release notes builders |

Tests build throwaway git repos with dated commits (`test/fixture.js`), so you can script any history you need. Please add a test with every fix or feature.

### Adding a language

- **Source files:** add source extensions without the leading dot to
  `SOURCE_EXT` in [`src/classify.js`](src/classify.js).
- **Test files:** add common test directory or filename globs to
  `TEST_PATTERNS` in [`src/classify.js`](src/classify.js). Test patterns
  take precedence over source extensions.
- **Generated and vendored files:** put build output, vendored paths and
  lockfiles in `BUILTIN_SKIP` in [`src/classify.js`](src/classify.js)
  rather than counting them as project source.
- **Dependencies:** register the manifest path pattern and counter in
  `MANIFESTS` in [`src/deps.js`](src/deps.js). See `countGoMod` for a
  small, text-only example.
- **Unreferenced files:** language-specific import readers such as
  `jsSpecifiers`, `pyImports`, `goImports` and `rustMods` live in
  [`src/prune.js`](src/prune.js). Only suggest files when you can check
  how they are referenced; a false positive is worse than a missed suggestion.
- **Tests and docs:** add representative cases to
  [`test/classify.test.js`](test/classify.test.js) or
  [`test/prune.test.js`](test/prune.test.js) as appropriate. Update the
  [language examples](docs/examples/non-js.md) and
  [Unreleased changelog](CHANGELOG.md#unreleased), then run `npm test`.

## Guidelines

- Keep the CLI dependency-free and fast. It should finish in about a second on a medium-sized repo.
- `prune` suggests only. Never add anything that deletes or edits a user's files without an explicit command.
- Hooks must never block or break a Claude Code session. Swallow errors and exit 0.
- Keep pull requests small and focused. One fix or feature per PR is easiest to review. Add a line to `CHANGELOG.md` under Unreleased.
- Make sure CI passes on macOS, Linux and Windows. Watch out for paths (`/` vs `\`) and line endings.

By contributing, you agree that your contributions are licensed under the MIT License.

## Releasing

Follow the full checklist in [docs/RELEASING.md](docs/RELEASING.md). In short:

1. Run `npm run bump -- x.y.z`. It sets the version in `package.json` and `.claude-plugin/plugin.json`, updates the Action pin in `docs/usage.md`, moves the `## [Unreleased]` entries into a new `## [x.y.z] - YYYY-MM-DD` section in `CHANGELOG.md`, and rebuilds `docs/index.html`. `directory-plugin/` is frozen, so it is only bumped with `npm run bump -- x.y.z --directory` and the owner's OK. Merge that to `main`.
3. Run **Release** from the Actions tab on `main`, which releases and publishes to npm in one run (it tags the commit as `v` + the package.json version), or tag and push yourself: `git tag vx.y.z && git push origin vx.y.z`.

The Release workflow runs the tests, checks that the tag matches both manifests and has a changelog section, publishes the GitHub release and the npm package, and moves the `stable` tag. Running it again is safe: it skips an npm version that already exists.
