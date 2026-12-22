---
description: "Show how this repository's code size grew over git history (source, tests, docs, config, dependencies), flag growth that outpaces its baseline, and add a code growth chart to the README. Use when the user asks about codebase growth, bloat, code size trends, whether AI coding is growing the repo too fast, or wants a growth chart or the codegrowth README block added or refreshed."
argument-hint: "[readme] [--by ago|day|tag|week|month|commit] [--points N] [--file README.md]"
allowed-tools: Read, Grep, Glob, LS
---

# codegrowth snapshot

This skill uses the `codegrowth` command-line tool, run from the repository root, and only after the user agrees (see "Before you start").

## Before you start

This needs a shell, a local git repository, and the `codegrowth` command. That means Claude Code, or Cowork with a folder connected. If there is no shell or no repository here (for example, a chat with no folder), don't try to work around it: tell the user in one line that codegrowth measures a local git repo, and that they can use it in Claude Code inside their project. If the tool says `not a git repository`, ask which folder holds their repo.

**Ask first.** Before you run any `codegrowth` command, including the version check below, ask the user once in this conversation: "This uses the `codegrowth` command-line tool on this machine. It reads this repository and its git history locally. OK to run it?" Run nothing until they say yes. If they say no, stop and run nothing. A user who typed this skill's slash command has still not answered this question, so ask anyway.

After they say yes, check that the tool is there with `codegrowth --version`. Only use a `codegrowth` command that is already on this machine. If the command isn't found, stop and tell the user in one line that this plugin needs the `codegrowth` command-line tool, which isn't available here. Don't try other ways to run it, and don't add it or any other package, tool or plugin yourself. If the tool prints an error about its runtime version, pass that message on and stop.

The `codegrowth` commands this skill runs read the local repository and git history only. They send nothing over the network and change nothing outside the repository.

## Steps

1. Run `codegrowth snapshot --json` with any `--by` / `--points` options the user gave. It reads git history only (no checkout) and returns lines per category at up to 8 points. Its `readme` field says whether the README already has a codegrowth block (`block: "present" | "missing"`), and whether to offer one (`offer`).
2. Run `codegrowth check --json` with the same options to get growth alerts.
   If the JSON has `"shallow": true`, the clone's history is cut off (common in cloud sessions and CI). Say so in one line: the numbers only cover the history this clone has.
3. Report back briefly:
   - one line with the current size and the change over the window
   - which category grew fastest (for example, tests growing much faster than source)
   - each alert in plain words, naming the directory or files involved
   - if there are alerts, suggest `/codegrowth:prune` to look for what to cut
4. **Offer the README chart.** If `readme.block` is `missing`, `readme.offer` is true, and the user didn't already ask for `readme`, end your report with one question: "Add this chart to your README? It writes a short block to <file> and two small SVGs in `.codegrowth/`." Ask it once, and do nothing until they answer.
   - On yes, do step 5.
   - On no, change nothing and don't ask again in this conversation. Don't write any file or setting to remember the answer.
5. If the arguments include `readme`, the user asked for the README block, or they said yes in step 4, run `codegrowth readme` (add `--file <path>` if they named a markdown file, `--no-svg` if they don't want images). It writes a short block between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->`, and a light/dark growth chart (SVG) in `.codegrowth/`. These are the only files this skill ever writes, and only after the user asked for them. Show the user the block and list the files it changed. Do not commit unless the user asks.

## Notes

- Thresholds, ignored paths and category overrides live in `.codegrowth.json`. Run `codegrowth config` to print the effective settings, and edit `.codegrowth.json` only if the user asks.
- Vendored code, build output, lock files, minified bundles, binaries and generated files are skipped automatically.
- If the command fails because the directory is not a git repository or has no commits, say so plainly; don't retry.
