import { main } from '../src/cli.js';

// Runs the CLI in-process and captures its output. The optional third argument
// carries the extra io fields some tests need: `tty` sets stdout.isTTY, and
// `env`, `stateDir` and `stdinText` are passed through when provided.
export async function run(args, cwd = process.cwd(), { tty = false, env, stateDir, stdinText } = {}) {
  let stdout = '';
  let stderr = '';
  const io = {
    cwd,
    stdout: { isTTY: tty, write: (s) => { stdout += s; } },
    stderr: { write: (s) => { stderr += s; } },
  };
  if (env !== undefined) io.env = env;
  if (stateDir !== undefined) io.stateDir = stateDir;
  if (stdinText !== undefined) io.stdinText = stdinText;
  const code = await main(args, io);
  return { code, stdout, stderr };
}

// Runs one Claude Code hook event against a fixture repo, the way the plugin
// invokes it: the payload arrives on stdin and any reply is JSON on stdout.
export async function hook(event, repo, stateDir, sessionId = 's1') {
  const { code, stdout, stderr } = await run(['hook', event], repo.dir, {
    stateDir,
    stdinText: JSON.stringify({ session_id: sessionId, cwd: repo.dir, hook_event_name: event }),
  });
  return { code, stdout, stderr, json: stdout.trim() ? JSON.parse(stdout) : null };
}
