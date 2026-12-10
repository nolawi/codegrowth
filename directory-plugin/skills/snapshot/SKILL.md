---
description: "Show how this repository's code size grew over git history (source, tests, docs, config, dependencies), flag growth that outpaces its baseline, and add a code growth chart to the README. Use when the user asks about codebase growth, bloat, code size trends, whether AI coding is growing the repo too fast, or wants a growth chart or the codegrowth README block added or refreshed."
argument-hint: "[readme] [--by ago|day|tag|week|month|commit] [--points N] [--file README.md]"
allowed-tools: Read, Grep, Glob, LS
---

# codegrowth snapshot

This skill uses the `codegrowth` command-line tool. Run it from the repository root as `codegrowth <command> [options]`.

## Before you start

This needs a shell, a local git repository, and the `codegrowth` command. That means Claude Code, or Cowork with a folder connected. If there is no shell or no repository here (for example, a chat with no folder), don't try to work around it: tell the user in one line that codegrowth measures a local git repo, and that they can use it in Claude Code inside their project. If the tool says `not a git repository`, ask which folder holds their repo.

Check that the tool is there with `codegrowth --version`. If the command isn't found, stop and tell the user in two lines:

- codegrowth needs its command-line tool, which isn't on this machine yet. The plugin's homepage explains how to get it, and it needs Node 20 or newer.
- Once the tool is set up, they can ask again.

Don't set it up yourself and don't try other ways to run it. If it prints `codegrowth needs Node 20 or newer`, tell the user that and stop.

## Steps

1. Run `codegrowth snapshot --json` with any `--by` / `--points` options the user gave. It reads git history only (no checkout) and returns lines per category at up to 8 points. Its `readme` field says whether the README already has a codegrowth block (`block: "present" | "missing"`), and whether to offer one (`offer`).
2. Run `codegrowth check --json` with the same options to get growth alerts.
   If the JSON has `"shallow": true`, the clone's history is cut off (common in cloud sessions and CI). Say so in one line, and offer to fetch the full git history before reporting numbers.
3. Report back briefly:
   - one line with the current size and the change over the window
   - which category grew fastest (for example, tests growing much faster than source)
   - each alert in plain words, naming the directory or files involved
   - if there are alerts, suggest `/codegrowth:prune` to look for what to cut
4. **Offer the README chart.** If `readme.block` is `missing`, `readme.offer` is true, and the user didn't already ask for `readme`, end your report with one question: "Add this chart to your README? It writes a short block to <file> and two small SVGs in `.codegrowth/`." Ask it once, and do nothing until they answer.
   - On yes, do step 5.
   - On no, run `codegrowth readme --decline`. It writes no block and saves `"readme": { "offer": false }` to `.codegrowth.json`, so you won't ask again in this repo. Tell the user in one line that it saved that setting.
5. If the arguments include `readme`, the user asked for the README block, or they said yes in step 4, run `codegrowth readme` (add `--file <path>` if they named a markdown file, `--no-svg` if they don't want images). It writes a short block between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->`, and a light/dark growth chart (SVG) in `.codegrowth/`. Show the user the block and list the files it changed. Do not commit unless the user asks. Then mention once that the GitHub Action can keep the chart fresh (see "GitHub Action" in the codegrowth docs), but don't add a workflow unless they ask.

## Notes

- Thresholds, ignored paths and category overrides live in `.codegrowth.json`. Run `codegrowth init` to create one if the user wants to tune them, and `codegrowth config` to print the effective settings.
- Vendored code, build output, lock files, minified bundles, binaries and generated files are skipped automatically.
- If the command fails because the directory is not a git repository or has no commits, say so plainly; don't retry.
