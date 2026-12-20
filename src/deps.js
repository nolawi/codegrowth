// Counts declared dependencies in common manifest files. Rough on purpose:
// the aim is to show the trend, not to resolve the dependency graph.

const MANIFESTS = [
  [/(^|\/)package\.json$/, countPackageJson],
  [/(^|\/)requirements[^/]*\.txt$/, countRequirements],
  [/(^|\/)pyproject\.toml$/, countPyproject],
  [/(^|\/)Pipfile$/, (t) => countTomlSections(t, /^\[(dev-)?packages\]$/)],
  [/(^|\/)go\.mod$/, countGoMod],
  [/(^|\/)Cargo\.toml$/, countCargo],
  [/(^|\/)Gemfile$/, (t) => (t.match(/^\s*gem\s+['"]/gm) || []).length],
  [/(^|\/)composer\.json$/, (t) => countJsonKeys(t, ['require', 'require-dev'], (k) => k !== 'php' && !k.startsWith('ext-'))],
  [/(^|\/)pubspec\.yaml$/, countPubspec],
  [/\.csproj$/, countCsproj],
  [/(^|\/)pom\.xml$/, countPom],
  [/(^|\/)build\.gradle(?:\.kts)?$/, countGradle],
];

export function isManifest(path) {
  return MANIFESTS.some(([rx]) => rx.test(path));
}

export function countDeps(path, text) {
  for (const [rx, fn] of MANIFESTS) {
    if (rx.test(path)) {
      try { return fn(text); } catch { return 0; }
    }
  }
  return 0;
}

function countJsonKeys(text, fields, keep = () => true) {
  const json = JSON.parse(text);
  let n = 0;
  for (const f of fields) {
    if (json[f] && typeof json[f] === 'object') n += Object.keys(json[f]).filter(keep).length;
  }
  return n;
}

function countPackageJson(text) {
  return countJsonKeys(text, ['dependencies', 'devDependencies', 'optionalDependencies']);
}

function countRequirements(text) {
  return text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim())
    .filter((l) => l && !l.startsWith('-')).length;
}

function countGoMod(text) {
  let n = 0;
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/\/\/\s*indirect\b/.test(raw)) continue; // transitive, not chosen by the project
    const l = raw.replace(/\/\/.*/, '').trim();
    if (inBlock) {
      if (l === ')') inBlock = false;
      else if (l) n++;
    } else if (/^require\s*\($/.test(l)) inBlock = true;
    else if (/^require\s+\S/.test(l)) n++;
  }
  return n;
}

// Keys inside the sections matching `header`. When `entryHeader` is given, a
// table header it matches (e.g. Cargo's [dependencies.serde]) is one entry,
// named by its first capture group, and its own keys are not counted.
export function tomlSectionKeys(text, header, entryHeader) {
  const keys = [];
  let inSection = false;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/#.*/, '').trim();
    if (l.startsWith('[')) {
      inSection = header.test(l);
      const entry = entryHeader?.exec(l);
      if (entry) keys.push(entry[1].replace(/^["']|["']$/g, ''));
    } else if (inSection) {
      const m = /^([A-Za-z0-9_.-]+)\s*=/.exec(l);
      if (m) keys.push(m[1]);
    }
  }
  return keys;
}

function countTomlSections(text, header, entryHeader) {
  return tomlSectionKeys(text, header, entryHeader).length;
}

// [dependencies], [dev-dependencies], [build-dependencies] and their
// [target.'cfg(..)'.*] forms, plus one entry per [dependencies.name] table.
// [workspace.dependencies] only pins versions, so it is not counted.
function countCargo(text) {
  const section = String.raw`^\[\s*(?:target\s*\.\s*(?:"[^"]+"|'[^']+'|[\w-]+)\s*\.\s*)?(?:dev-|build-)?dependencies`;
  return countTomlSections(text, new RegExp(section + String.raw`\s*\]$`),
    new RegExp(section + String.raw`\s*\.\s*([\w-]+|"[^"]+"|'[^']+')\s*\]$`));
}

function countPyproject(text) {
  // Only the number of strings matters. Mask them before matching arrays so
  // brackets in extras and environment markers aren't treated as TOML syntax.
  const structure = text.replace(/"(?:\\.|[^"\\])*"|'[^']*'|#[^\r\n]*/g,
    (token) => token.startsWith('#') ? '' : '""');
  const fields = /^[ \t]*(?:\[([^\]\r\n]+)\][ \t]*\r?$|([\w-]+)[ \t]*=[ \t]*\[([^\]]*)\])/gm;
  let n = 0;
  let section = '';
  for (const [, header, key, items] of structure.matchAll(fields)) {
    if (header) section = header;
    else if ((section === 'project' && key === 'dependencies') || section === 'project.optional-dependencies' || section === 'dependency-groups') {
      n += (items.match(/""/g) || []).length;
    }
  }
  n += countTomlSections(text, /^\[tool\.poetry\.(dev-)?dependencies\]$|^\[tool\.poetry\.group\..*\.dependencies\]$/);
  return n - (/^\[tool\.poetry\.dependencies\][\s\S]*?^python\s*=/m.test(text) ? 1 : 0);
}

function countPubspec(text) {
  let n = 0;
  let inSection = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\S/.test(raw)) inSection = /^(dev_)?dependencies:/.test(raw);
    else if (inSection && /^ {2}[A-Za-z0-9_]+:/.test(raw)) n++;
  }
  return n;
}

function countCsproj(text) {
  // <PackageReference Include="..."> elements; Update="..." only changes one that is already there.
  const live = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  return (live.match(/<PackageReference\b[^>]*?\bInclude\s*=/gi) || []).length;
}

function countPom(text) {
  // <dependency> elements. <dependencyManagement> only pins versions, and a
  // <plugin> can list dependencies of its own for the build, so drop both first.
  const live = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<dependencyManagement\b[\s\S]*?(?:<\/dependencyManagement\s*>|$)/g, '')
    .replace(/<plugin\b[\s\S]*?(?:<\/plugin\s*>|$)/g, '');
  return (live.match(/<dependency[\s>]/g) || []).length;
}

function countGradle(text) {
  // Keep quoted coordinates intact when stripping comments and locating braces.
  const live = text.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
    (token) => token.startsWith('/') ? token.replace(/[^\r\n]/g, ' ') : token);
  const blocks = [];
  let n = 0;
  for (const line of live.split(/\r?\n/)) {
    if (blocks.at(-1) === 'project-dependencies' && isGradleDependency(line)) n++;
    const tokens = line.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:([\w.]+)\s*)?\{|}/g);
    for (const match of tokens) {
      const [token, name] = match;
      if (token === '}') {
        blocks.pop();
      } else if (token.endsWith('{')) {
        const dependencies = name === 'dependencies' && !blocks.includes('buildscript');
        blocks.push(dependencies ? 'project-dependencies' : name);
        if (dependencies && isGradleDependency(line.slice(match.index + token.length))) n++;
      }
    }
  }
  return n;
}

function isGradleDependency(line) {
  const declaration = line.match(/^\s*(?!(?:if|for|while|when|switch)\b)[A-Za-z_]\w*(?:\s*\(\s*(?=["'A-Za-z_])|\s+(?=["']))(.*)/);
  return Boolean(declaration && !/^(?:platform|enforcedPlatform)\s*\(/.test(declaration[1]));
}
