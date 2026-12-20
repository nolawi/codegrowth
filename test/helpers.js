import { main } from '../src/cli.js';

// Runs the CLI in-process and captures its output.
export async function run(args, cwd = process.cwd(), { tty, env, stateDir, stdinText } = {}) {
  let stdout = '';
  let stderr = '';
  const io = {
    cwd,
    stdout: { write: (s) => { stdout += s; } },
    stderr: { write: (s) => { stderr += s; } },
  };
  if (tty !== undefined) io.stdout.isTTY = tty;
  if (env !== undefined) io.env = env;
  if (stateDir !== undefined) io.stateDir = stateDir;
  if (stdinText !== undefined) io.stdinText = stdinText;
  const code = await main(args, io);
  return { code, stdout, stderr };
}

// Runs a Claude Code hook event in-process with a hook payload on stdin.
export async function hook(event, repo, stateDir, sessionId = 's1') {
  const stdinText = JSON.stringify({ session_id: sessionId, cwd: repo.dir, hook_event_name: event });
  const { code, stdout, stderr } = await run(['hook', event], repo.dir, { stateDir, stdinText });
  return { code, stdout, stderr, json: stdout.trim() ? JSON.parse(stdout) : null };
}
