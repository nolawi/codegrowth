// Shared measurement of committed trees.
import { readBlobs } from './git.js';
import { classify, countLines, CATEGORIES } from './classify.js';
import { attributeFor, treeAttributes } from './gitattributes.js';
import { isManifest, countDeps } from './deps.js';

export function measureTrees(root, trees, config) {
  const rules = treeAttributes(root, trees, config);
  const want = new Set();
  const manifests = new Set();
  const candidates = trees.map((entries, i) => {
    const files = new Map();
    for (const e of entries) {
      const category = classify(e.path, config, attributeFor(e.path, rules[i]));
      if (!category || e.size > config.maxFileBytes) continue;
      files.set(e.path, { sha: e.sha, category });
      want.add(e.sha);
      if (isManifest(e.path)) manifests.add(e.sha);
    }
    return files;
  });
  const blobs = new Map();
  readBlobs(root, [...want], (sha, buf) => {
    blobs.set(sha, { lines: countLines(buf), text: manifests.has(sha) ? buf.toString('utf8') : null });
  });
  return candidates.map((candidate, i) => {
    const files = new Map();
    for (const [path, f] of candidate) {
      const lines = blobs.get(f.sha)?.lines;
      if (lines == null) continue;
      files.set(path, { ...f, lines });
    }
    return { files, skipped: trees[i].length - files.size, blobs };
  });
}

export function treeTotals(tree) {
  const totals = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  let deps = 0;
  for (const [path, f] of tree.files) {
    totals[f.category] += f.lines;
    if (isManifest(path)) deps += countDeps(path, tree.blobs.get(f.sha).text);
  }
  totals.total = CATEGORIES.reduce((sum, c) => sum + totals[c], 0);
  return { totals, deps };
}
