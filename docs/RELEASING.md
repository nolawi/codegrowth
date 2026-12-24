# Releasing codegrowth

The checklist for every release. Each step is here because it went wrong in an earlier release. Copy it into the release PR description and tick the boxes as you go. The issue after each step tracks making that step automatic or safer.

**Ask first.** The owner (nolawi) says yes before anyone tags a release, publishes to npm, or submits or publishes anything in the Claude plugin directory.

## 1. Gate

- [ ] Every directory Validate finding for `directory-plugin/` is fixed on `main`, **warnings included**. Moving a file outside the submitted folder doesn't count as a fix when a real fix is possible. ([#242](https://github.com/nolawi/codegrowth/issues/242))
- [ ] Don't re-run Validate in the directory portal unless the owner asks. Use the latest scan on the manage page and the local check in step 5.

## 2. Lost lines

GitHub's "Update branch" and merge-main commits have dropped imports, a README sentence and whole fixes (PR 226 duplicated a function, PR 232 undid PR 230).

- [ ] For each merge commit since the last tag, check that the lines its branch added still exist on `main`:

  ```sh
  git fetch --unshallow origin 2>/dev/null; git fetch --tags origin
  for m in $(git rev-list --merges vX.Y.Z..origin/main); do
    b=$(git merge-base $m^1 $m^2)
    for f in $(git diff --name-only --diff-filter=AM $b $m^2 -- . ':!.codegrowth' ':!docs/index.html' ':!CHANGELOG.md'); do
      git diff $b $m^2 -- "$f" | grep '^+[^+]' | cut -c2- | grep -v '^[[:space:]]*$' | sort -u > /tmp/added
      git show origin/main:"$f" 2>/dev/null | grep -vxFf - /tmp/added | sed "s|^|${m:0:7} $f: |"
    done
  done
  ```

  Each line printed was either changed on purpose later, or lost: restore the lost ones. ([#243](https://github.com/nolawi/codegrowth/issues/243))

## 3. Version everywhere

- [ ] Run `npm run bump -- x.y.z`. One command sets the same `x.y.z` in `package.json` and `.claude-plugin/plugin.json`, updates the pinned Action version in `docs/usage.md` (`nolawi/codegrowth@vx.y.z`), renames `## [Unreleased]` in `CHANGELOG.md` to `## [x.y.z] - <today>` with a new empty Unreleased above it, and rebuilds `docs/index.html` (`npm run demo`). `.claude-plugin/marketplace.json` has no version field today; if one is added, the command bumps it too. ([#245](https://github.com/nolawi/codegrowth/issues/245))
- [ ] `directory-plugin/.claude-plugin/plugin.json` is left out on purpose (frozen until v0.4.0: the owner approves this change, see step 11). With that OK, run `npm run bump -- x.y.z --directory` instead.

`scripts/release-notes.js` checks all of these during the Release run — both manifests, `directory-plugin/`, `docs/index.html` and the `docs/usage.md` pin — and needs the `## [x.y.z]` section in `CHANGELOG.md` for the release notes.

## 4. Full CI matrix

The `main` ruleset only requires `npm package` and `test (ubuntu-latest, node 24)`, because macOS runners often never start.

- [ ] On the release PR branch, run **Actions > CI > Run workflow** and get every job green: ubuntu and macOS on Node 22 and 24, Windows on Node 24, `npm package`, `validate plugin`. A macOS job cancelled after ~15 minutes is a runner that never started, not a test failure: re-run it. ([#246](https://github.com/nolawi/codegrowth/issues/246))

## 5. Directory plugin checks

- [ ] `claude plugin validate . --strict` passes.
- [ ] `claude plugin validate directory-plugin --profile directory --strict` passes. ([#247](https://github.com/nolawi/codegrowth/issues/247))
- [ ] `node scripts/check-plugin-folder.js` passes.

## 6. Words the directory policy refused

`test/directory-plugin.test.js` guards these. Re-read the folder for them anyway, because the checker's verdict has drifted on identical files ([#248](https://github.com/nolawi/codegrowth/issues/248)):

- [ ] No install or setup wording ("install", "set it up", "how to get it", Node versions, `codegrowth init`).
- [ ] No npm or other package managers, no web addresses.
- [ ] plugin.json has no `homepage`, `privacyPolicyUrl` or `author.url`.
- [ ] No README in `directory-plugin/`.
- [ ] Skills don't run other tools or packages, they only name them ("run a little-known package", #240).

## 7. Evals (before a directory submission)

- [ ] `claude plugin eval` passes on the owner's machine, on the commit being submitted. It needs a signed-in Claude Code and costs model calls, so it can't run in CI. ([#249](https://github.com/nolawi/codegrowth/issues/249))

## 8. Release (owner's OK)

- [ ] Merge the release PR to `main`.
- [ ] Run **Actions > Release > Run workflow** from `main`. It tags `v` + the package.json version, publishes the GitHub release from the CHANGELOG section, moves `stable`, then publishes to npm. Re-running it is safe: it skips a tag, release or npm version that already exists.
- [ ] Don't create the GitHub release by hand first. If one exists, the run leaves it alone and still moves `stable`.
- [ ] Check: the tag exists, the release exists, and `stable` points at the tag's commit (`git ls-remote --tags origin vx.y.z stable`). ([#250](https://github.com/nolawi/codegrowth/issues/250))

## 9. npm

- [ ] `npm view codegrowth version` shows `x.y.z`. ([#251](https://github.com/nolawi/codegrowth/issues/251))
- [ ] If not, run **Actions > Publish to npm** with "Use workflow from" set to **Tags > vx.y.z** (it fails from `main`).

## 10. Plugin directory (owner)

The portal tracks `main` with plugin path `directory-plugin`, not `stable`, because it pins a tag to one commit. It rescans `main` about every 6 hours.

- [ ] Check the scan of the release commit on the manage page.
- [ ] Only the owner requests publishing or files an appeal (one appeal allowed). ([#252](https://github.com/nolawi/codegrowth/issues/252))

## 11. After the release

- [ ] `directory-plugin/` stays frozen until v0.4.0. Changes there, version bumps included, need the owner's approval and a PR with auto-merge off. ([#253](https://github.com/nolawi/codegrowth/issues/253))
