import { fileGrowth } from './alerts.js';
// "Tree shake" suggestions: places where the codebase could likely shrink.
// Suggests only; nothing here deletes or edits files.
//
// Built-in checks are dependency-free heuristics that work on the working
// tree (so uncommitted agent output is included):
//   - duplicate files (identical content)
//   - duplicated code blocks (normalized, line-window hashing)
//   - files nothing seems to import (JS/TS, Python, Go internal packages and Rust modules)
//   - declared dependencies nothing seems to import (npm, Python, Go and Rust)
//   - the biggest recent additions (from the snapshot)
// It also lists dedicated tools (knip, depcheck, vulture, ...) that fit the
// repo and whether they are installed.

import { readFileSync, existsSync, statSync, lstatSync } from 'node:fs';
import { join, posix } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tryGit } from './git.js';
import { classify, countLines, isCodeFile } from './classify.js';
import { attributeFor, isAttributesFile, parseAttributes, rulesByDir } from './gitattributes.js';
import { tomlSectionKeys } from './deps.js';

function lsFiles(root) {
  const r = tryGit(['ls-files', '-z', '--cached', '--others', '--exclude-standard'], root);
  if (!r.ok) throw new Error(`git ls-files failed: ${String(r.stderr).trim()}`);
  return [...new Set(r.stdout.toString('utf8').split('\0').filter(Boolean))];
}

// Reads the counted text files in the working tree: [{ path, category, text, lines }].
export function readWorkingTree(root, config) {
  const files = [];
  const paths = lsFiles(root);
  const attrs = [];
  if (config.gitattributes !== false) {
    for (const path of paths) {
      if (!isAttributesFile(path)) continue;
      const full = join(root, path);
      let stat;
      try { stat = lstatSync(full); } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
        throw error;
      }
      if (stat.isFile() && stat.size <= config.maxFileBytes) attrs.push([path, parseAttributes(readFileSync(full, 'utf8'))]);
    }
  }
  const rules = rulesByDir(attrs);
  for (const path of paths) {
    const category = classify(path, config, attributeFor(path, rules));
    if (!category) continue;
    const full = join(root, path);
    let st;
    try { st = statSync(full); } catch { continue; } // deleted but still in the index
    if (!st.isFile() || st.size > config.maxFileBytes) continue;
    const buf = readFileSync(full);
    const lines = countLines(buf);
    if (lines === null) continue;
    files.push({ path, category, text: buf.toString('utf8'), lines });
  }
  return files;
}

const ext = (p) => (p.match(/\.([^./]+)$/) || [])[1]?.toLowerCase() || '';
const JS_EXT = new Set(['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'vue', 'svelte', 'astro']);
const PY_EXT = new Set(['py', 'pyi']);

// ---------- duplicate files ----------

export function duplicateFiles(files, { minLines = 10 } = {}) {
  const byHash = new Map();
  for (const f of files) {
    if (f.lines < minLines || f.category === 'docs' || posix.basename(f.path).startsWith('.')) continue; // .gitignore copies etc.
    const h = createHash('sha1').update(f.text.replace(/\r\n/g, '\n')).digest('hex');
    if (!byHash.has(h)) byHash.set(h, []);
    byHash.get(h).push(f);
  }
  return [...byHash.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({ paths: g.map((f) => f.path).sort(), lines: g[0].lines, wasted: g[0].lines * (g.length - 1) }))
    .sort((a, b) => b.wasted - a.wasted || a.paths[0].localeCompare(b.paths[0]));
}

// ---------- duplicated blocks ----------

function normalizeLine(l) {
  return l.trim().replace(/\s+/g, ' ');
}

// A line carries signal if it is more than punctuation or a lone keyword.
function meaningful(n) {
  return n.length >= 4 && /[A-Za-z0-9]/.test(n) && !/^(\/\/|#|\*|\/\*|\*\/)/.test(n) && !/^(import|from|export \{|\}|\)|\]|end|else|return;?|break;?|pass)\b/.test(n);
}

// Finds blocks of >= window meaningful lines that appear in more than one
// place. Returns [{ lines, occurrences: [{ path, start, end }] }], largest first.
export function duplicateBlocks(files, { window = 8, maxFiles = 5000, wholeFileDupes = new Set() } = {}) {
  const seqs = [];
  for (const f of files.slice(0, maxFiles)) {
    if (f.category !== 'source' && f.category !== 'tests') continue;
    if (!isCodeFile(f.path) || wholeFileDupes.has(f.path)) continue;
    const raw = f.text.split(/\r?\n/);
    const seq = [];
    raw.forEach((l, i) => {
      const n = normalizeLine(l);
      if (meaningful(n)) seq.push({ n, line: i + 1 });
    });
    if (seq.length >= window) seqs.push({ path: f.path, seq });
  }

  const index = new Map(); // hash -> [{ file, pos }]
  seqs.forEach((s, fi) => {
    for (let i = 0; i + window <= s.seq.length; i++) {
      const key = s.seq.slice(i, i + window).map((x) => x.n).join('\n');
      const h = createHash('sha1').update(key).digest('base64');
      let arr = index.get(h);
      if (!arr) { arr = []; index.set(h, arr); }
      if (arr.length < 50) arr.push({ fi, pos: i });
    }
  });

  // Grow each pair of matching windows into the longest common run.
  const seen = new Set();
  const blocks = [];
  for (const occ of index.values()) {
    if (occ.length < 2) continue;
    const a = occ[0];
    for (const b of occ.slice(1)) {
      if (a.fi === b.fi && Math.abs(a.pos - b.pos) < window) continue;
      const key = `${a.fi}:${a.pos}:${b.fi}:${b.pos}`;
      if (seen.has(key)) continue;
      const sa = seqs[a.fi].seq;
      const sb = seqs[b.fi].seq;
      let len = window;
      while (a.pos + len < sa.length && b.pos + len < sb.length && sa[a.pos + len].n === sb[b.pos + len].n) {
        if (a.fi === b.fi && a.pos + len >= b.pos) break;
        len++;
      }
      // Mark every window inside this run as seen so it is reported once.
      for (let k = 0; k + window <= len; k++) seen.add(`${a.fi}:${a.pos + k}:${b.fi}:${b.pos + k}`);
      blocks.push({
        lines: sb[b.pos + len - 1].line - sb[b.pos].line + 1,
        occurrences: [
          { path: seqs[a.fi].path, start: sa[a.pos].line, end: sa[a.pos + len - 1].line },
          { path: seqs[b.fi].path, start: sb[b.pos].line, end: sb[b.pos + len - 1].line },
        ],
      });
    }
  }
  // Drop blocks contained in a bigger reported block for the same pair of files.
  blocks.sort((x, y) => y.lines - x.lines);
  const kept = [];
  for (const b of blocks) {
    const inside = kept.some((k) => k.occurrences.every((o, i) => o.path === b.occurrences[i].path
      && o.start <= b.occurrences[i].start && o.end >= b.occurrences[i].end));
    if (!inside) kept.push(b);
  }
  return kept;
}

// ---------- imports ----------

const JS_IMPORT = /(?:import\s[^'"`;]*?from\s*|import\s*\(\s*|import\s+|require\s*\(\s*|export\s[^'"`;]*?from\s*)['"`]([^'"`]+)['"`]/g;
const PY_IMPORT = /^\s*(?:from\s+([.\w]+)\s+import\s+([\w*, ()]+)|import\s+([\w., ]+))/gm;

export function jsSpecifiers(text) {
  const out = [];
  for (const m of text.matchAll(JS_IMPORT)) out.push(m[1]);
  return out;
}

export function pyImports(text) {
  const out = [];
  for (const m of text.matchAll(PY_IMPORT)) {
    if (m[1]) {
      out.push(m[1]);
      for (const name of m[2].replace(/[()]/g, '').split(',')) {
        const n = name.trim().split(/\s+as\s+/)[0];
        if (n && n !== '*') out.push(`${m[1]}${m[1].endsWith('.') ? '' : '.'}${n}`);
      }
    } else {
      for (const part of m[3].split(',')) out.push(part.trim().split(/\s+as\s+/)[0]);
    }
  }
  return out.filter(Boolean);
}

// Go: removes comments, keeping string and rune literals intact.
const GO_TOKENS = /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`)|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g;
function goStripComments(text) {
  return text.replace(GO_TOKENS, (m, literal) => literal ?? (m.startsWith('/*') ? ' ' : ''));
}

const GO_IMPORT_ONE = /^[ \t]*import[ \t]+(?:[^\s"`(]+[ \t]+)?["`]([^"`\n]+)["`]/gm;
const GO_IMPORT_GROUP = /^[ \t]*import[ \t]*\(([^)]*)\)/gm;

// Import paths in a Go file: `import "a"`, `import x "a"` and import ( ... )
// blocks with `_`, `.` or named aliases.
export function goImports(text, { stripped = false } = {}) {
  const src = stripped ? text : goStripComments(text);
  const out = [];
  for (const m of src.matchAll(GO_IMPORT_ONE)) out.push(m[1]);
  for (const m of src.matchAll(GO_IMPORT_GROUP)) for (const p of m[1].matchAll(/["`]([^"`\n]+)["`]/g)) out.push(p[1]);
  return out;
}

// Does any file in the checkout, including ones codegrowth skips (generated
// code such as wire_gen.go or *.pb.go), mention the import path as a string?
function goPathAnywhere(root, importPath) {
  const r = tryGit(['grep', '-q', '--untracked', '-F', '-e', `"${importPath}"`, '-e', `\`${importPath}\``, '--', '*.go'], root);
  return r.ok;
}

// Go source files in internal/ packages that nothing in the repo imports. A
// package outside internal/ can be imported by other modules, so it is never
// flagged. Package main, build-tagged files, cmd/, testdata/, test helper
// packages and directories the go tool ignores (_x, .x) are skipped too.
function unreferencedGoFiles(root, files) {
  const modules = new Map(); // dir of go.mod -> module path
  for (const f of files) {
    if (posix.basename(f.path) !== 'go.mod') continue;
    const m = /^\s*module\s+["`]?([^\s"`]+)/m.exec(f.text);
    if (m) modules.set(posix.dirname(f.path), m[1]);
  }
  if (!modules.size) return [];

  const imported = new Set();
  const pkgs = new Map(); // dir -> { files, skip }
  for (const f of files) {
    if (ext(f.path) !== 'go') continue;
    const src = goStripComments(f.text);
    for (const p of goImports(src, { stripped: true })) imported.add(p);
    if (f.category !== 'source' || /_test\.go$/.test(f.path)) continue;
    const dir = posix.dirname(f.path);
    if (!pkgs.has(dir)) pkgs.set(dir, { files: [], skip: false });
    const pkg = pkgs.get(dir);
    pkg.files.push(f);
    const clause = /^\s*package\s+(\w+)/m.exec(src);
    if (!clause || clause[1] === 'main' || /^\s*\/\/(go:build\s|\s*\+build\s)/m.test(f.text)) pkg.skip = true;
  }

  const out = [];
  for (const [dir, pkg] of pkgs) {
    if (pkg.skip) continue;
    const segs = dir.split('/');
    if (segs.some((s) => /^[._]/.test(s) || /^(cmd|testdata|vendor|examples?|tools|scripts)$/.test(s))) continue;
    if (/test/i.test(segs[segs.length - 1])) continue; // testutil, footest ...
    let modDir = dir;
    while (!modules.has(modDir) && modDir !== '.') modDir = posix.dirname(modDir);
    const mod = modules.get(modDir);
    if (!mod) continue;
    const rel = modDir === '.' ? dir : dir.slice(modDir.length + 1);
    if (!rel.split('/').includes('internal')) continue;
    const importPath = `${mod}/${rel}`;
    if (imported.has(importPath) || goPathAnywhere(root, importPath)) continue;
    for (const f of pkg.files) out.push({ path: f.path, lines: f.lines });
  }
  return out;
}

// Rust module declarations that load a file: `mod foo;`, `pub mod foo;`,
// `pub(crate) mod foo;`. Inline modules (`mod foo { ... }`) load no file.
// Matching raw text is deliberate: a `mod foo;` inside a comment or string
// counts as a reference, which can only hide a suggestion, never invent one.
export function rustMods(text) {
  const out = [];
  for (const m of text.matchAll(/\bmod\s+(?:r#)?([A-Za-z_][A-Za-z0-9_]*)\s*;/g)) out.push(m[1]);
  return out;
}

// Rust source files under a crate's src/ that no `mod name;` anywhere in the
// repo declares. Conservative, like the Go check: crate roots (main.rs,
// lib.rs, mod.rs), binaries (src/bin/), tests, benches and examples are
// never flagged, and a repo using #[path = "..."] or include!() is skipped
// entirely, because those load files this check cannot follow. Matching by
// module name alone can miss a dead file whose name is declared in another
// crate; a miss is fine, a false positive is not.
function unreferencedRustFiles(files) {
  const cargo = files.filter((f) => posix.basename(f.path) === 'Cargo.toml');
  if (!cargo.length) return [];
  // A custom [[bin]]/[lib] path in Cargo.toml loads a file with no mod.
  const cargoText = cargo.map((f) => f.text).join('\n');
  const declared = new Set();
  for (const f of files) {
    if (ext(f.path) !== 'rs') continue;
    if (/#\[\s*path\s*=/.test(f.text) || /\binclude!\s*\(/.test(f.text)) return [];
    for (const name of rustMods(f.text)) declared.add(name);
  }
  const out = [];
  for (const f of files) {
    if (f.category !== 'source' || ext(f.path) !== 'rs') continue;
    const segs = f.path.split('/');
    if (!segs.includes('src')) continue;
    if (segs.some((seg) => ['bin', 'tests', 'benches', 'examples'].includes(seg))) continue;
    const stem = posix.basename(f.path, '.rs');
    if (['main', 'lib', 'mod', 'build'].includes(stem)) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(stem) || /_test$/.test(stem) || /^test_/.test(stem)) continue;
    if (declared.has(stem) || cargoText.includes(posix.basename(f.path))) continue;
    out.push({ path: f.path, lines: f.lines });
  }
  return out;
}

function stripExt(p) {
  return p.replace(/\.[^./]+$/, '');
}

// Files under source dirs that no other file imports. Heuristic: a file
// counts as referenced if any import specifier resolves to it, or ends in its
// name. Entry points, configs, tests and package.json targets are exempt.
export function unreferencedFiles(root, files) {
  const pkgTargets = new Set();
  for (const f of files.filter((x) => posix.basename(x.path) === 'package.json')) {
    try {
      const j = JSON.parse(f.text);
      const dir = posix.dirname(f.path);
      const add = (v) => {
        if (typeof v === 'string') pkgTargets.add(stripExt(posix.normalize(posix.join(dir, v))));
        else if (v && typeof v === 'object') Object.values(v).forEach(add);
      };
      add(j.main); add(j.module); add(j.bin); add(j.exports); add(j.types); add(j.browser);
      for (const s of Object.values(j.scripts || {})) {
        for (const tok of String(s).split(/\s+/)) if (/\.[cm]?[jt]sx?$/.test(tok)) pkgTargets.add(stripExt(posix.normalize(posix.join(dir, tok))));
      }
    } catch { /* ignore */ }
  }

  const refs = new Set(); // normalized, extensionless paths and bare stems
  const stems = new Set();
  for (const f of files) {
    const e = ext(f.path);
    const dir = posix.dirname(f.path);
    if (JS_EXT.has(e) || ['html', 'json', 'yml', 'yaml', 'toml', 'md', 'mdx'].includes(e)) {
      for (const s of jsSpecifiers(f.text)) {
        if (s.startsWith('.')) refs.add(stripExt(posix.normalize(posix.join(dir, s))));
        stems.add(stripExt(s.split('/').pop()));
      }
      // Any relative-path string literal, e.g. loaders like format('./users').
      for (const m of f.text.matchAll(/['"`](\.{1,2}\/[^'"`\s]+)['"`]/g)) {
        refs.add(stripExt(posix.normalize(posix.join(dir, m[1]))));
      }
      // Paths mentioned in config/markup (e.g. vite entry, script src).
      for (const m of f.text.matchAll(/['"(=]\.?\/?([\w@./-]+\.[cm]?[jt]sx?)['")\s]/g)) stems.add(stripExt(m[1].split('/').pop()));
    }
    if (PY_EXT.has(e) || e === 'toml' || e === 'cfg' || e === 'ini') {
      for (const s of pyImports(f.text)) for (const part of s.split('.')) if (part) stems.add(part);
      for (const m of f.text.matchAll(/["'=\s]([A-Za-z_][\w.]*):[A-Za-z_]\w*/g)) for (const part of m[1].split('.')) stems.add(part); // entry points "pkg.mod:func"
    }
  }

  const ENTRY = /^(index|main|cli|app|server|setup|manage|conftest|__init__|__main__|wsgi|asgi|vite\.config|webpack\.config|rollup\.config|next\.config|jest\.config|vitest\.config|eslint\.config|tailwind\.config|postcss\.config|babel\.config|svelte\.config|astro\.config|nuxt\.config|tsup\.config|playwright\.config|global\.d|env\.d|vite-env\.d)$/;
  const out = [];
  for (const f of files) {
    if (f.category !== 'source') continue;
    const e = ext(f.path);
    const isJs = JS_EXT.has(e);
    const isPy = PY_EXT.has(e);
    if (!isJs && !isPy) continue;
    const noExt = stripExt(f.path);
    const base = posix.basename(noExt);
    if (ENTRY.test(base) || /\.d$/.test(base)) continue;
    if (/(^|\/)(bin|scripts|cli|migrations|\.github|examples?|benchmarks?|bench|demos?|tools)\//.test(f.path)) continue; // run directly
    if (/^\./.test(posix.basename(f.path)) || /rc\.[cm]?[jt]s$/.test(f.path)) continue; // .prettierrc.js, .eslintrc.cjs ...
    if (/\.test-d\.ts$/.test(f.path)) continue; // tsd type tests
    if (isJs && /(^|\/)(pages|app|routes|stories|\.storybook)\//.test(f.path)) continue; // filesystem-routed (Next, Remix, SvelteKit...)
    if (/\.(stories|config|setup)\./.test(f.path)) continue;
    if (pkgTargets.has(noExt)) continue;
    if (refs.has(noExt) || refs.has(`${noExt}/index`)) continue;
    if (isJs && base === 'index' && refs.has(posix.dirname(f.path))) continue;
    if (stems.has(base)) continue;
    if (isPy && /^#!/.test(f.text)) continue; // script
    if (isPy && /if __name__ == ['"]__main__['"]/.test(f.text)) continue;
    out.push({ path: f.path, lines: f.lines });
  }
  out.push(...unreferencedGoFiles(root, files));
  out.push(...unreferencedRustFiles(files));
  return out.sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
}

// ---------- unused dependencies ----------

const JS_TOOLING = /^(@types\/|eslint|(@[^/]+\/)?(eslint|prettier|stylelint)-(plugin|config)|neostandard$|standard$|tsd$|@eslint\/|prettier|typescript$|ts-node$|tsx$|tslib$|vitest$|jest$|@jest\/|ts-jest$|mocha$|chai$|nyc$|c8$|husky$|lint-staged$|@commitlint\/|commitlint|vite$|@vitejs\/|webpack|rollup|esbuild$|@swc\/|swc$|babel|@babel\/|postcss|autoprefixer$|tailwindcss$|@tailwindcss\/|nodemon$|concurrently$|rimraf$|cross-env$|npm-run-all|turbo$|lerna$|nx$|@nx\/|semantic-release|@changesets\/|playwright$|@playwright\/|cypress$|storybook$|@storybook\/|typedoc$|knip$|depcheck$|ts-prune$|jscpd$|@biomejs\/|biome$|oxlint$|tsup$|unbuild$)/;

const PY_IMPORT_NAMES = {
  beautifulsoup4: ['bs4'], pyyaml: ['yaml'], pillow: ['PIL'], 'scikit-learn': ['sklearn'], 'python-dateutil': ['dateutil'],
  'opencv-python': ['cv2'], 'opencv-python-headless': ['cv2'], protobuf: ['google'], 'python-dotenv': ['dotenv'],
  'pyjwt': ['jwt'], 'pymysql': ['pymysql'], 'psycopg2-binary': ['psycopg2'], 'psycopg-binary': ['psycopg'], 'attrs': ['attr', 'attrs'],
  'google-cloud-storage': ['google'], 'typing-extensions': ['typing_extensions'], 'msgpack-python': ['msgpack'],
};
const PY_TOOLING = /^(pytest|pytest-.*|black|ruff|flake8.*|mypy|pylint|isort|coverage|tox|nox|pre-commit|setuptools|wheel|build|twine|hatchling|hatch|poetry-core|uv|pip|ipython|ipykernel|jupyter.*|sphinx.*|mkdocs.*|vulture|deadcode|types-.*|gunicorn|uvicorn|celery|alembic)$/i;

function pyReqName(line) {
  const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(line);
  return m ? m[1] : null;
}

// Is `name` imported anywhere in the checkout, including files codegrowth
// skips (build scripts, generated code)? Used to double-check npm candidates.
function importedAnywhere(root, name) {
  const pats = [`'${name}'`, `"${name}"`, `'${name}/`, `"${name}/`, `\`${name}\``];
  const r = tryGit(['grep', '-q', '-F', ...pats.flatMap((p) => ['-e', p]), '--', '.', ':!*package.json', ':!*package-lock.json', ':!*npm-shrinkwrap.json', ':!*.lock', ':!*pnpm-lock.yaml'], root);
  return r.ok;
}

export function unusedDependencies(files, root = null) {
  const results = [];
  const specRoots = new Set();
  const configTexts = [];
  const literals = new Set(); // short string literals in JS, e.g. app.set('view engine', 'hbs')
  for (const f of files) {
    if (JS_EXT.has(ext(f.path))) {
      for (const m of f.text.matchAll(/['"`]([@\w./-]{1,80})['"`]/g)) literals.add(m[1]);
      for (const s of jsSpecifiers(f.text)) {
        if (s.startsWith('.') || s.startsWith('/')) continue;
        const parts = s.replace(/^node:/, '').split('/');
        specRoots.add(s.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
      }
    }
    // Plugins and presets are often named only in config files (.eslintrc, babel.config.json, ...).
    if (f.category === 'config' && posix.basename(f.path) !== 'package.json') configTexts.push(f.text);
  }
  const configText = configTexts.join('\n');

  for (const f of files.filter((x) => posix.basename(x.path) === 'package.json')) {
    let j;
    try { j = JSON.parse(f.text); } catch { continue; }
    const scripts = Object.values(j.scripts || {}).join('\n');
    for (const [field, deps] of [['dependencies', j.dependencies], ['devDependencies', j.devDependencies]]) {
      for (const name of Object.keys(deps || {})) {
        if (specRoots.has(name) || literals.has(name)) continue;
        if (JS_TOOLING.test(name)) continue;
        if (scripts.includes(name) || scripts.includes(name.split('/').pop())) continue;
        if (configText.includes(name)) continue;
        if (root && importedAnywhere(root, name)) continue;
        results.push({ ecosystem: 'npm', manifest: f.path, name, field });
      }
    }
  }

  // Python: requirements*.txt and pyproject [project] dependencies.
  const pyMods = new Set();
  for (const f of files) {
    if (!PY_EXT.has(ext(f.path))) continue;
    for (const s of pyImports(f.text)) if (!s.startsWith('.')) pyMods.add(s.split('.')[0].toLowerCase());
  }
  if (pyMods.size) {
    for (const f of files) {
      const b = posix.basename(f.path);
      let names = [];
      if (/^requirements[^/]*\.txt$/.test(b)) {
        names = f.text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter((l) => l && !l.startsWith('-')).map(pyReqName);
      } else if (b === 'pyproject.toml') {
        const m = /^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(f.text);
        if (m) names = (m[1].match(/["']([^"']+)["']/g) || []).map((s) => pyReqName(s.slice(1)));
      } else continue;
      for (const name of names.filter(Boolean)) {
        const lower = name.toLowerCase();
        if (PY_TOOLING.test(lower)) continue;
        const candidates = PY_IMPORT_NAMES[lower] || [lower.replace(/-/g, '_'), lower.replace(/^python-/, '').replace(/-/g, '_'), lower.replace(/-/g, '')];
        if (candidates.some((c) => pyMods.has(c.toLowerCase()))) continue;
        results.push({ ecosystem: 'python', manifest: f.path, name, field: 'dependencies' });
      }
    }
  }

  // Go: direct requires in go.mod that no .go file imports.
  const goImported = new Set();
  for (const f of files) if (ext(f.path) === 'go') for (const p of goImports(f.text)) goImported.add(p);
  for (const f of files.filter((x) => posix.basename(x.path) === 'go.mod')) {
    let inBlock = false;
    for (const raw of f.text.split(/\r?\n/)) {
      if (/\/\/\s*indirect\b/.test(raw)) continue;
      const l = raw.replace(/\/\/.*/, '').trim();
      let name = null;
      if (inBlock) {
        if (l === ')') inBlock = false;
        else name = l.split(/\s+/)[0] || null;
      } else if (/^require\s*\($/.test(l)) inBlock = true;
      else {
        const m = /^require\s+(\S+)/.exec(l);
        if (m) name = m[1];
      }
      if (!name) continue;
      const used = [...goImported].some((p) => p === name || p.startsWith(`${name}/`));
      if (!used) results.push({ ecosystem: 'go', manifest: f.path, name, field: 'require' });
    }
  }

  // Rust: [dependencies] / [target.*.dependencies] crates no .rs file uses.
  // [dev-dependencies] and [build-dependencies] are skipped: they are used
  // from tests and build.rs, which are easy to get wrong.
  const rsText = files.filter((f) => ext(f.path) === 'rs').map((f) => f.text).join('\n');
  for (const f of files.filter((x) => posix.basename(x.path) === 'Cargo.toml')) {
    for (const name of tomlSectionKeys(f.text, /^\[dependencies\]$|^\[target\..*\.dependencies\]$/)) {
      const rustName = name.replace(/-/g, '_');
      const esc = rustName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const used = new RegExp(`\\buse\\s+${esc}\\b|\\b${esc}::|\\bextern\\s+crate\\s+${esc}\\b|#\\[derive\\([^)]*\\b${esc}\\b`).test(rsText);
      if (!used) results.push({ ecosystem: 'rust', manifest: f.path, name, field: 'dependencies' });
    }
  }
  return results;
}

// ---------- external tools ----------

function onPath(cmd, root) {
  if (existsSync(join(root, 'node_modules', '.bin', cmd)) || existsSync(join(root, 'node_modules', '.bin', `${cmd}.cmd`))) return 'local';
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { windowsHide: true });
  return r.ok ? 'path' : null;
}

export function suggestTools(root, files) {
  const has = (re) => files.some((f) => re.test(f.path));
  const js = has(/\.[cm]?[jt]sx?$/);
  const ts = has(/\.[cm]?tsx?$/);
  const py = has(/\.py$/);
  const tools = [];
  const add = (name, why, run, install) => {
    const where = onPath(name, root);
    tools.push({ name, why, installed: Boolean(where), command: where === 'local' ? `npx --no-install ${run}` : run, install });
  };
  if (js) {
    add('knip', 'unused files, exports and dependencies (JS/TS)', 'knip --no-progress', 'npx knip');
    if (!files.some((f) => posix.basename(f.path) === 'knip.json')) {
      add('depcheck', 'unused and missing npm dependencies', 'depcheck', 'npx depcheck');
    }
    if (ts) add('ts-prune', 'unused TypeScript exports', 'ts-prune', 'npx ts-prune');
  }
  if (py) {
    add('vulture', 'dead Python code', 'vulture .', 'pip install vulture');
    add('deadcode', 'unused Python code', 'deadcode .', 'pip install deadcode');
  }
  if (has(/(^|\/)go\.mod$/)) add('go', 'unused Go modules (go mod tidy)', 'go mod tidy', 'https://go.dev/dl/');
  if (has(/(^|\/)Cargo\.toml$/)) {
    add('cargo-machete', 'unused Rust crates', 'cargo machete', 'cargo install cargo-machete');
    add('cargo-udeps', 'unused Rust crates (nightly)', 'cargo +nightly udeps', 'cargo install cargo-udeps');
  }
  if (js || py || has(/\.(go|rs|java|kt|rb|php|cs|c|cpp|swift)$/)) {
    add('jscpd', 'copy-pasted code across many languages', 'jscpd --silent --reporters console .', 'npx jscpd');
  }
  return tools;
}

// ---------- report ----------

export function pruneReport(root, config, { snapshot: snap, limit = 10 } = {}) {
  const files = readWorkingTree(root, config);
  const dupFiles = duplicateFiles(files);
  const dupPaths = new Set(dupFiles.flatMap((d) => d.paths.slice(1)));
  const blocks = duplicateBlocks(files, { wholeFileDupes: dupPaths });
  const report = {
    duplicateFiles: dupFiles.slice(0, limit),
    duplicateBlocks: blocks.slice(0, limit),
    unreferencedFiles: unreferencedFiles(root, files).slice(0, limit),
    unusedDependencies: unusedDependencies(files, root).slice(0, limit * 2),
    biggestAdditions: [],
    tools: suggestTools(root, files),
    totals: {
      duplicateFileLines: dupFiles.reduce((s, d) => s + d.wasted, 0),
      duplicateBlockLines: blocks.reduce((s, b) => s + b.lines, 0),
    },
  };
  if (snap && snap.points.length > 1) {
    const first = snap.points[0].fileLines;
    const last = snap.points[snap.points.length - 1].fileLines;
    if (first && last) {
      const grown = fileGrowth(snap, snap.points[0])
        .filter((f) => f.delta > 0)
        .map(({ path, category, delta, isNew }) => ({ path, category, delta, isNew }));
      report.biggestAdditions = grown.slice(0, limit);
      report.since = snap.points[0].label;
    }
  }
  return report;
}
