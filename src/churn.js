import { git } from './git.js';
import { classify } from './classify.js';

// Count every first-parent change, including edits that leave file length unchanged.
export function churnByPeriod(root, points, config) {
  return points.slice(1).map((point, i) => {
    const previous = points[i];
    const raw = git(['log', '--first-parent', '--diff-merges=first-parent', '--format=',
      '--numstat', '-z', '--no-renames', previous.commit + '..' + point.commit], root);
    let added = 0;
    let removed = 0;
    for (const record of raw.split('\0')) {
      const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(record.replace(/^\n+/, ''));
      if (!match || match[1] === '-' || match[2] === '-' || !classify(match[3], config)) continue;
      added += Number(match[1]);
      removed += Number(match[2]);
    }
    return { from: previous.label, to: point.label, added, removed };
  });
}

export function churnBars(periods) {
  const max = Math.max(1, ...periods.flatMap((p) => [p.added, p.removed]));
  const bar = (n) => n ? '█'.repeat(Math.max(1, Math.round(n / max * 12))) : '';
  return periods.map((p) => `${p.to}: ${bar(p.removed)} -${p.removed} | +${p.added} ${bar(p.added)}`).join('\n');
}
