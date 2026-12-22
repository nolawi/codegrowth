# Evals

Checks that Claude reaches for the right codegrowth skill, and leaves it alone otherwise. Run from the repo root:

```sh
claude plugin eval . --runs 3 --allow-tools Bash
```

`--allow-tools Bash` matters: without it Claude can't run `codegrowth` at all, so `readme-offer` passes without testing that the README is left alone. Run it in a throwaway clone, since the skills run real commands.

To check the plugin submitted to the Claude plugin directory, copy `evals/` into a scratch copy of `directory-plugin/` (the tool reads cases from inside the plugin folder) and run the same command there. Don't commit `evals/` into `directory-plugin/`.

These call the model with your Claude Code credentials, so they count toward your usage. The graders are free (`tool_used` only, no judge model). Results go to `evals/results/`, which is git-ignored.
