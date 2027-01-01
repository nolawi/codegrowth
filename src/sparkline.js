// Dependency-free SVG chart of code size over time for the README block.
// Two files are written (light and dark) and switched with GitHub's
// #gh-light-mode-only / #gh-dark-mode-only image fragments.
import { fmtNum, fmtPct, pctChange } from './format.js';

// Series colors follow a validated categorical palette, stepped separately
// for light and dark backgrounds. Text uses neutral inks, never series colors.
export const THEMES = {
  // `surface` is the page behind the chart (GitHub's light and dark canvas): the
  // stacked area chart draws the gaps between its bands in it.
  // Light orange/green are stepped darker than the dark theme's so every
  // series line clears 3:1 against the white canvas (WCAG non-text contrast);
  // text and muted clear 4.5:1 in both themes. test/readme.test.js guards this.
  light: { band: ['#e05e1a', '#00997a'], bandOpacity: 0.1, series: ['#257de0', '#e05e1a', '#00997a'], text: '#1f2328', muted: '#59636e', grid: '#d8dee4', axis: '#afb8c1', surface: '#ffffff', areaOpacity: 0.85 },
  dark: { band: ['#e76624', '#00a888'], bandOpacity: 0.16, series: ['#338ced', '#e76624', '#00a888'], text: '#f0f6fc', muted: '#9198a1', grid: '#30363d', axis: '#484f58', surface: '#0d1117', areaOpacity: 0.85 },
};

const SERIES = [
  { label: 'Source', pick: (t) => t.source },
  { label: 'Tests', pick: (t) => t.tests },
  { label: 'Docs + config', pick: (t) => t.docs + t.config },
];

const FONT = 'font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif"';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const r1 = (v) => Math.round(v * 10) / 10;

// A tick step of 1, 2 or 5 x 10^k giving about `count` ticks up to `max`.
function niceStep(max, count = 4) {
  const raw = Math.max(max, 1) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
}

// Point labels without the commit suffix added to keep table rows unique.
const shortLabel = (l) => String(l).replace(/ [0-9a-f]{7}$/, '');

// Spreads label positions apart by at least `gap`, keeping their order.
function spread(ys, gap, lo, hi) {
  const order = ys.map((y, i) => [y, i]).sort((a, b) => a[0] - b[0]);
  const out = order.map(([y]) => y);
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + gap);
  const over = out.length ? out[out.length - 1] - hi : 0;
  if (over > 0) for (let i = out.length - 1; i >= 0; i--) out[i] = Math.max(lo, Math.min(out[i] - over, i < out.length - 1 ? out[i + 1] - gap : Infinity));
  const res = [];
  order.forEach(([, idx], k) => { res[idx] = out[k]; });
  return res;
}

export const CHART_KINDS = ['line', 'area'];

// One-sentence headline for screen readers: the SVG <desc> and the README
// image alt text. "Mostly X" names the largest category at the latest point.
// since: { label, pct } overrides the change since the first point, matching
// the headline drawn on the chart.
export function chartHeadline(points, since = null) {
  const first = points[0];
  const last = points[points.length - 1];
  const largest = SERIES.reduce((best, s) => (s.pick(last.totals) > best.pick(last.totals) ? s : best), SERIES[0]);
  const mostly = last.totals.total > 0 ? `, mostly ${largest.label.toLowerCase()}` : '';
  const pct = since ? since.pct : points.length > 1 ? pctChange(first.totals.total, last.totals.total) : null;
  const from = since ? since.label : shortLabel(first.label);
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return `Code size is ${fmtNum(last.totals.total)} lines${mostly}.`;
  }
  if (Math.round(pct * 10) === 0) return `Code size is unchanged since ${from} at ${fmtNum(last.totals.total)} lines${mostly}.`;
  const verb = pct > 0 ? 'grew' : 'shrank';
  return `Code size ${verb} ${fmtPct(Math.abs(pct)).replace(/^\+/, '')} since ${from} to ${fmtNum(last.totals.total)} lines${mostly}.`;
}

// Smallest band height, in px at the latest point, that gets a label inside
// the stacked area chart's right margin.
const MIN_LABEL_BAND = 14;

// points: snapshot points ({ label, totals }), oldest first.
// bands: optional shaded spans [{ from, to, label, tone: 'warn' | 'good' }] by point index.
// kind: "line" (one line per category) or "area" (stacked, so the top edge is the total).
// marks: unusual points to flag [{ index, factor, kind: 'growth' | 'drop' }], from unusualPoints().
// since: { label, pct } to show the change since a release instead of since the first point.
export function growthChartSvg(points, theme = 'light', { width = 720, height = 220, bands = [], kind = 'line', marks = [], since = null } = {}) {
  const t = THEMES[theme] || THEMES.light;
  const n = points.length;
  const area = kind === 'area';
  const L = 44; const R = 120; const T = 34; const B = 28;
  const values = SERIES.map((s) => points.map((p) => s.pick(p.totals)));
  // Stacked tops: source, source + tests, source + tests + docs + config.
  const stacked = values.map((_, i) => points.map((__, j) => values.slice(0, i + 1).reduce((sum, v) => sum + v[j], 0)));
  const max = Math.max(1, ...(area ? stacked[stacked.length - 1] : values.flat()));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const x = (i) => (n === 1 ? L + (width - L - R) / 2 : L + (i * (width - L - R)) / (n - 1));
  const y = (v) => T + (1 - v / top) * (height - T - B);
  const out = [];
  const first = points[0];
  const last = points[n - 1];
  const totals = points.map((p) => p.totals.total);
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" ${FONT}>`);
  // Short title plus a headline desc, instead of every point read out as one
  // run-on sentence; the README table under the chart holds the numbers.
  out.push('<title>Code size over time</title>');
  out.push(`<desc>${esc(chartHeadline(points, since))}</desc>`);

  // The area chart labels each band at its right end instead of a legend,
  // when every band with lines in it is tall enough to hold its label.
  const xEnd = (i) => (n === 1 ? x(0) + 20 : x(i));
  const bandHeights = values.map((v) => (v[n - 1] * (height - T - B)) / top);
  const labelled = area && values.every((v, i) => v[n - 1] === 0 || bandHeights[i] >= MIN_LABEL_BAND);

  // Legend, one row above the plot.
  if (!labelled) {
    let lx = L;
    SERIES.forEach((s, i) => {
      out.push(area
        ? `<rect x="${lx}" y="6" width="12" height="8" rx="1.5" fill="${t.series[i]}" fill-opacity="${t.areaOpacity}"/>`
        : `<rect x="${lx}" y="8" width="12" height="3" rx="1.5" fill="${t.series[i]}"/>`);
      out.push(`<text x="${lx + 17}" y="13" font-size="12" fill="${t.muted}">${s.label}</text>`);
      lx += 17 + s.label.length * 7 + 18;
    });
  }
  // Headline on the same row: total now and change over the window.
  const pct = since
    ? ` · ${fmtPct(since.pct)} since ${esc(since.label)}`
    : n > 1 && totals[0] ? ` · ${fmtPct(pctChange(totals[0], totals[n - 1]))} since ${esc(shortLabel(first.label))}` : '';
  out.push(`<text x="${width - 4}" y="13" font-size="12" fill="${t.muted}" text-anchor="end"><tspan fill="${t.text}" font-weight="600">${fmtNum(last.totals.total)} lines</tspan>${pct}</text>`);

  // Shaded spans, e.g. "agent-heavy weeks", drawn under the grid and lines.
  const half = n > 1 ? (x(1) - x(0)) / 2 : 0;
  for (const b of bands) {
    const xa = Math.max(L, x(b.from) - (b.from > 0 ? half : 0));
    const xb = Math.min(width - R, x(b.to) + (b.to < n - 1 ? half : 0));
    const c = t.band[b.tone === 'good' ? 1 : 0];
    out.push(`<rect x="${r1(xa)}" y="${T}" width="${r1(Math.max(xb - xa, 2))}" height="${height - T - B}" fill="${c}" fill-opacity="${t.bandOpacity}"/>`);
    out.push(`<text x="${r1(xa + 5)}" y="${T + 13}" font-size="11" fill="${t.muted}">${esc(b.label)}</text>`);
  }

  // Grid and y ticks.
  for (let v = 0; v <= top + 1e-9; v += step) {
    const yy = r1(y(v));
    out.push(`<line x1="${L}" y1="${yy}" x2="${width - R + 8}" y2="${yy}" stroke="${v === 0 ? t.axis : t.grid}" stroke-width="1"/>`);
    out.push(`<text x="${L - 8}" y="${r1(yy + 4)}" font-size="11" fill="${t.muted}" text-anchor="end">${fmtNum(v)}</text>`);
  }

  // X labels: first, last, and one in the middle when there is room.
  const xl = n > 4 ? [0, Math.floor((n - 1) / 2), n - 1] : [...Array(n).keys()];
  for (const i of [...new Set(xl)]) {
    const anchor = n > 1 && i === 0 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle';
    out.push(`<text x="${r1(x(i))}" y="${height - 8}" font-size="11" fill="${t.muted}" text-anchor="${anchor}">${esc(shortLabel(points[i].label))}</text>`);
  }

  // Unusual points: a dashed rule at the point and its pace above the plot,
  // drawn last so the lines and bands don't hide them.
  const drawMarks = () => {
    for (const m of marks) {
      if (!(m.index > 0 && m.index < n)) continue;
      const c = t.band[m.kind === 'drop' ? 1 : 0];
      const xx = r1(x(m.index));
      out.push(`<line x1="${xx}" y1="${T - 4}" x2="${xx}" y2="${height - B}" stroke="${c}" stroke-width="1.5" stroke-dasharray="3 3"/>`);
      const anchor = m.index === n - 1 ? 'end' : 'middle';
      out.push(`<text x="${xx}" y="${T - 8}" font-size="11" font-weight="600" fill="${c}" text-anchor="${anchor}">${m.kind === 'drop' ? '▼' : '▲'} ${m.factor}x</text>`);
    }
  };

  if (area) {
    // Stacked bands, bottom up, then a 2px surface-colored gap along each
    // inner edge so neighbouring bands stay apart.
    const xs = n === 1 ? [x(0) - 20, x(0) + 20] : points.map((_, j) => x(j));
    const at = (vals) => (n === 1 ? [vals[0], vals[0]] : vals);
    const path = (vals) => at(vals).map((v, j) => `${r1(xs[j])},${r1(y(v))}`);
    stacked.forEach((top, i) => {
      const base = i ? stacked[i - 1] : points.map(() => 0);
      const poly = [...path(top), ...path(base).reverse()];
      out.push(`<polygon points="${poly.join(' ')}" fill="${t.series[i]}" fill-opacity="${t.areaOpacity}"/>`);
    });
    stacked.slice(0, -1).forEach((top) => {
      out.push(`<polyline points="${path(top).join(' ')}" fill="none" stroke="${t.surface}" stroke-width="2" stroke-linejoin="round"/>`);
    });
    if (labelled) {
      const mids = stacked.map((top, i) => y(((i ? stacked[i - 1][n - 1] : 0) + top[n - 1]) / 2));
      values.forEach((v, i) => {
        if (v[n - 1] === 0) return;
        out.push(`<text x="${r1(xEnd(n - 1) + 10)}" y="${r1(mids[i] + 4)}" font-size="12" fill="${t.text}">${SERIES[i].label} <tspan fill="${t.muted}">${fmtNum(v[n - 1])}</tspan></text>`);
      });
    }
    drawMarks();
    out.push('</svg>', '');
    return out.join('\n');
  }

  // Lines (2px) with a dot on the latest point.
  values.forEach((vals, i) => {
    const pts = n === 1 ? [[x(0) - 20, y(vals[0])], [x(0) + 20, y(vals[0])]] : vals.map((v, j) => [x(j), y(v)]);
    out.push(`<polyline points="${pts.map(([a, b]) => `${r1(a)},${r1(b)}`).join(' ')}" fill="none" stroke="${t.series[i]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
    out.push(`<circle cx="${r1(x(n - 1))}" cy="${r1(y(vals[n - 1]))}" r="3.5" fill="${t.series[i]}"/>`);
  });

  // Direct labels at the line ends, nudged apart so they don't overlap.
  const ends = spread(values.map((v) => y(v[n - 1])), 15, T, height - B);
  values.forEach((v, i) => {
    out.push(`<text x="${r1(x(n - 1) + 10)}" y="${r1(ends[i] + 4)}" font-size="12" fill="${t.text}">${SERIES[i].label} <tspan fill="${t.muted}">${fmtNum(v[n - 1])}</tspan></text>`);
  });

  drawMarks();
  out.push('</svg>', '');
  return out.join('\n');
}

// Kept for callers that only have totals.
export function sparklineSvg(values, theme = 'light', opts = {}) {
  return growthChartSvg(values.map((v, i) => ({ label: String(i + 1), totals: { source: v, tests: 0, docs: 0, config: 0, total: v } })), theme, opts);
}
