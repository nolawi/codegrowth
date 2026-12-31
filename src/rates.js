// Normalize net line changes to a fixed period using elapsed commit time.
export function growthRates(points, period) {
  const seconds = (period === 'week' ? 7 : 30) * 86400;
  return points.slice(1).map((point, i) => {
    const previous = points[i];
    const elapsed = point.time - previous.time;
    const delta = point.totals.total - previous.totals.total;
    return { from: previous.label, to: point.label, delta, rate: elapsed > 0 ? delta * seconds / elapsed : null };
  });
}
