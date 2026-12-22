---
description: "Find what could be cut from this codebase (tree shake): duplicate files and copy-pasted blocks, files nothing imports, dependencies nothing imports, and the biggest recent additions. Suggests only. Use when the user asks to prune, slim down, de-bloat or clean up the repo, find dead code or unused dependencies, or after codegrowth reports that code grew fast."
argument-hint: "[--limit N] [--by ago|day|tag|week|month|commit]"
allowed-tools: Read, Grep, Glob, LS
---

# codegrowth prune

This skill uses the `codegrowth` command-line tool, run from the repository root with any options the user gave, and only after the user agrees (see "Before you start").

**Never delete, move or edit files in this skill unless the user explicitly asks for a specific change.** The output is a list of candidates, and the heuristics have false positives.

## Before you start

This needs a shell, a local git repository, and the `codegrowth` command. That means Claude Code, or Cowork with a folder connected. If there is no shell or no repository here (for example, a chat with no folder), don't try to work around it: tell the user in one line that codegrowth measures a local git repo, and that they can use it in Claude Code inside their project. If the tool says `not a git repository`, ask which folder holds their repo.

**Ask first.** Before you run any `codegrowth` command, including the version check below, ask the user once in this conversation: "This uses the `codegrowth` command-line tool on this machine. It reads this repository and its git history locally. OK to run it?" Run nothing until they say yes. If they say no, stop and run nothing. A user who typed this skill's slash command has still not answered this question, so ask anyway.

After they say yes, check that the tool is there with `codegrowth --version`. Only use a `codegrowth` command that is already on this machine. If the command isn't found, stop and tell the user in one line that this plugin needs the `codegrowth` command-line tool, which isn't available here. Don't try other ways to run it, and don't add it or any other package, tool or plugin yourself. If the tool prints an error about its runtime version, pass that message on and stop.

The `codegrowth` commands this skill runs read the local repository and git history only. They send nothing over the network and change nothing outside the repository.

## Steps

1. Run `codegrowth prune --json`. It reads the working tree (uncommitted files included) and returns:
   - `biggestAdditions`: files that grew most over the snapshot window (`since` names the start)
   - `duplicateFiles`: identical files, with `wasted` lines
   - `duplicateBlocks`: copy-pasted runs of code with file and line ranges
   - `unreferencedFiles`: JS/TS/Python source files, and Go files in `internal/` packages, nothing seems to import
   - `unusedDependencies`: declared JavaScript or Python dependencies nothing seems to import
   - `tools`: other analyzers that fit this stack
2. Don't run anything from `tools`, even if it is present. At the end, name the ones that fit in one line so the user can choose to run them.
3. Before you call something dead, check it: search for the file name, export or package name (dynamic imports, config files, scripts, framework conventions such as routes or plugins). Drop anything you find a use for. When there are more than about five candidates, hand the list to the `codegrowth:prune-checker` agent instead, so the searching happens in its own context, and use its verdicts.
4. Report a short, prioritized list, biggest likely savings first. For each item give the path or package, about how many lines it would save, why it looks removable, and how confident you are. Group copy-pasted blocks that share a helper you could extract.
5. End by offering concrete next steps the user can pick from, such as "remove these 3 files", "extract the duplicated retry logic into one helper" or "drop these 2 dependencies". Wait for their choice before changing anything.
