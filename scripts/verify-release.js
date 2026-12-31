import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function verifyRefs(tag, output) {
  const refs = new Map(output.trim().split('\n').filter(Boolean).map((line) => {
    const [sha, ref] = line.split(/\s+/);
    return [ref, sha];
  }));
  const commit = (ref) => refs.get(ref + '^{}') || refs.get(ref);
  const release = commit('refs/tags/' + tag);
  if (!release) throw new Error('Missing remote tag ' + tag);
  if (!commit('refs/tags/stable')) throw new Error('Missing stable tag');
  if (release !== commit('refs/tags/stable')) throw new Error('stable differs from ' + tag);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tag = process.argv[2];
  try {
    if (!/^v\d+\.\d+\.\d+$/.test(tag ?? '')) throw new Error('Invalid release tag');
    const refs = execFileSync('git', ['ls-remote', '--tags', 'origin',
      'refs/tags/' + tag, 'refs/tags/' + tag + '^{}', 'refs/tags/stable', 'refs/tags/stable^{}'], { encoding: 'utf8' });
    verifyRefs(tag, refs);
    execFileSync('gh', ['release', 'view', tag], { stdio: 'ignore' });
  } catch (error) {
    console.error(error.message + '. Re-run Release from main to repair the release.');
    process.exitCode = 1;
  }
}
