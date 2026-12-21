// Rank net growth between two measurements, with stable path ordering.
export function growthLeaders(before, after, limit = 5) {
  const rank = (a, b) => Object.entries(b || {}).map(([path, n]) => ({
    path, delta: n - (a?.[path] || 0),
  })).filter((v) => v.delta > 0)
    .sort((x, y) => y.delta - x.delta || x.path.localeCompare(y.path)).slice(0, limit);
  const files = (p) => Object.fromEntries(Array.from(p?.fileLines || [], ([path, f]) => [path, f.lines]));
  return { folders: rank(before?.dirs, after?.dirs), files: rank(files(before), files(after)) };
}
