# codegrowth for the Claude plugin directory

This folder is the version of codegrowth listed in the Claude plugin directory. It holds only instructions for Claude: two skills and a read-only agent. It ships no scripts, hooks or other code.

- `/codegrowth:snapshot` shows how the repository's code size grew over git history (source, tests, docs, config and dependencies), flags growth that outpaces its baseline, and can add a light/dark growth chart to your README.
- `/codegrowth:prune` lists what could be cut: duplicate files, copy-pasted blocks, files and dependencies nothing imports, and the biggest recent additions. It suggests only and never deletes anything.

## What you need

The skills run the `codegrowth` command-line tool, which you set up yourself. The plugin's homepage, the codegrowth repository, explains how to get it. It needs Node 20 or newer and git. If the tool isn't on your machine, Claude tells you and stops. Claude asks before running each command.

## Compared with the full plugin

The full plugin, from the codegrowth repository, also bundles the command-line tool and adds a session warning when one Claude Code session grows the code by more than a set number of lines. Use one or the other, not both.

## What runs on your machine

Only the `codegrowth` command-line tool, when Claude runs it in your project with your permission. It reads your git history and files to count lines, makes no network requests, and collects no personal data. It writes files only when you ask for the README block (the block itself and two SVGs in `.codegrowth/`) or a `.codegrowth.json` setting. The "What runs on your machine" section of the codegrowth repository's README has the details.

## License

MIT. See [LICENSE](LICENSE).
