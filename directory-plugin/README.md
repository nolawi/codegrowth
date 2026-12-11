# codegrowth for the Claude plugin directory

This plugin holds only instructions for Claude: two skills and a read-only agent.

- `/codegrowth:snapshot` shows how the repository's code size grew over git history (source, tests, docs, config and dependencies), flags growth that outpaces its baseline, and can add a light/dark growth chart to your repository's front page.
- `/codegrowth:prune` lists what could be cut: duplicate files, copy-pasted blocks, files and dependencies nothing imports, and the biggest recent additions. It suggests only and never deletes anything.
- The `prune-checker` agent checks prune candidates against the rest of the repository and reports which are safe to remove. It only reads files.

Claude asks before running each command.

## License

MIT. See [LICENSE](LICENSE).
