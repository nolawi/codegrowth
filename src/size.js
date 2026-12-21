// Source sizes at HEAD, compared with the previous sampled point when available.
export function sourceSizes(snap, limit = 5) {
  const points = snap?.points || [];
  const current = points.at(-1)?.fileLines;
  const previous = points.at(-2)?.fileLines;
  if (!current) return { largest: [], doubled: [] };
  const files = [...current].filter(([, f]) => f.category === 'source').map(([path, f]) => {
    const before = previous?.get(path);
    const prior = before?.category === 'source' ? before.lines : null;
    return { path, lines: f.lines, previous: prior, doubled: prior > 0 && f.lines >= 2 * prior };
  }).sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
  return { largest: files.slice(0, limit), doubled: files.filter((f) => f.doubled).slice(0, limit) };
}
