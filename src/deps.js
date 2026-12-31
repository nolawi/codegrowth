// Lists declared dependencies in common manifest files. Rough on purpose:
// the aim is to show the trend, not to resolve the dependency graph. Names
// come from the same matches the counters always used, so counting the list
// gives the same numbers as before (duplicates within one manifest aside,
// which are now listed once).

const MANIFESTS = [
  [/(^|\/)package\.json$/, listPackageJson, 'npm'],
  [/(^|\/)requirements[^/]*\.txt$/, listRequirements, 'pypi'],
  [/(^|\/)pyproject\.toml$/, listPyproject, 'pypi'],
  [/(^|\/)Pipfile$/, (t) => tomlSectionKeys(t, /^\[(dev-)?packages\]$/), 'pypi'],
  [/(^|\/)go\.mod$/, listGoMod, 'go'],
  [/(^|\/)Cargo\.toml$/, (t) => tomlSectionKeys(t, /^\[(dev-|build-)?dependencies\]$|^\[target\..*dependencies\]$/), 'cargo'],
  [/(^|\/)Gemfile$/, listGemfile, 'gem'],
  [/(^|\/)composer\.json$/, (t) => jsonKeys(t, ['require', 'require-dev'], (k) => k !== 'php' && !k.startsWith('ext-')), 'composer'],
  [/(^|\/)pubspec\.yaml$/, listPubspec, 'pub'],
  [/\.csproj$/, listCsproj, 'nuget'],
  [/(^|\/)pom\.xml$/, listPom, 'maven'],
  [/(^|\/)build\.gradle(?:\.kts)?$/, listGradle, 'gradle'],
];

export function isManifest(path) {
  return MANIFESTS.some(([rx]) => rx.test(path));
}

// The ecosystem a manifest belongs to ('npm', 'go', ...), or null.
export function manifestEcosystem(path) {
  for (const [rx, , ecosystem] of MANIFESTS) {
    if (rx.test(path)) return ecosystem;
  }
  return null;
}

// Dependency names declared in one manifest, deduped, in declaration order.
export function listDeps(path, text) {
  for (const [rx, fn] of MANIFESTS) {
    if (rx.test(path)) {
      try { return [...new Set(fn(text).filter(Boolean))]; } catch { return []; }
    }
  }
  return [];
}

export function countDeps(path, text) {
  return listDeps(path, text).length;
}

function jsonKeys(text, fields, keep = () => true) {
  const json = JSON.parse(text);
  const keys = [];
  for (const f of fields) {
    if (json[f] && typeof json[f] === 'object') keys.push(...Object.keys(json[f]).filter(keep));
  }
  return keys;
}

function listPackageJson(text) {
  return jsonKeys(text, ['dependencies', 'devDependencies', 'optionalDependencies']);
}

// The package name at the start of a requirement string: 'flask==3',
// 'uvicorn[standard]>=0.30', 'requests[socks]>=2; python_version > "3.8"'.
function requirementName(text) {
  const m = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?/.exec(text.trim());
  return m ? m[0] : '';
}

function listRequirements(text) {
  return text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim())
    .filter((l) => l && !l.startsWith('-'))
    .map(requirementName);
}

function listGoMod(text) {
  const names = [];
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/\/\/\s*indirect\b/.test(raw)) continue; // transitive, not chosen by the project
    const l = raw.replace(/\/\/.*/, '').trim();
    if (inBlock) {
      if (l === ')') inBlock = false;
      else if (l) names.push(l.split(/\s+/)[0]);
    } else if (/^require\s*\($/.test(l)) inBlock = true;
    else if (/^require\s+\S/.test(l)) names.push(l.split(/\s+/)[1]);
  }
  return names;
}

export function tomlSectionKeys(text, header) {
  const keys = [];
  let inSection = false;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/#.*/, '').trim();
    if (l.startsWith('[')) inSection = header.test(l);
    else if (inSection) {
      const m = /^([A-Za-z0-9_.-]+)\s*=/.exec(l);
      if (m) keys.push(m[1]);
    }
  }
  return keys;
}

function listPyproject(text) {
  // Mask strings before matching arrays so brackets in extras and
  // environment markers aren't treated as TOML syntax. Each string becomes
  // a numbered placeholder so its name can be read back afterwards.
  const strings = [];
  const structure = text.replace(/"(?:\\.|[^"\\])*"|'[^']*'|#[^\r\n]*/g,
    (token) => {
      if (token.startsWith('#')) return '';
      strings.push(token.slice(1, -1));
      return `"\u0001${strings.length - 1}\u0001"`;
    });
  const fields = /^[ \t]*(?:\[([^\]\r\n]+)\][ \t]*\r?$|([\w-]+)[ \t]*=[ \t]*\[([^\]]*)\])/gm;
  const names = [];
  let section = '';
  for (const [, header, key, items] of structure.matchAll(fields)) {
    if (header) section = header;
    else if ((section === 'project' && key === 'dependencies') || section === 'project.optional-dependencies' || section === 'dependency-groups') {
      for (const m of items.matchAll(/"\u0001(\d+)\u0001"/g)) {
        names.push(requirementName(strings[Number(m[1])]));
      }
    }
  }
  const poetry = tomlSectionKeys(text, /^\[tool\.poetry\.(dev-)?dependencies\]$|^\[tool\.poetry\.group\..*\.dependencies\]$/);
  // Poetry lists the Python version itself as a dependency; it isn't one.
  const hasPython = /^\[tool\.poetry\.dependencies\][\s\S]*?^python\s*=/m.test(text);
  if (hasPython) {
    const i = poetry.indexOf('python');
    if (i !== -1) poetry.splice(i, 1);
  }
  names.push(...poetry);
  return names;
}

function listPubspec(text) {
  const names = [];
  let inSection = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\S/.test(raw)) inSection = /^(dev_)?dependencies:/.test(raw);
    else if (inSection) {
      const m = /^ {2}([A-Za-z0-9_]+):/.exec(raw);
      if (m) names.push(m[1]);
    }
  }
  return names;
}

function listCsproj(text) {
  // <PackageReference Include="..."> elements; Update="..." only changes one that is already there.
  const live = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  return [...live.matchAll(/<PackageReference\b[^>]*?\bInclude\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
}

function listPom(text) {
  // <dependency> elements. <dependencyManagement> only pins versions, and a
  // <plugin> can list dependencies of its own for the build, so drop both first.
  const live = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<dependencyManagement\b[\s\S]*?(?:<\/dependencyManagement\s*>|$)/g, '')
    .replace(/<plugin\b[\s\S]*?(?:<\/plugin\s*>|$)/g, '');
  const names = [];
  for (const block of live.matchAll(/<dependency[\s>][\s\S]*?(?:<\/dependency\s*>|$)/g)) {
    const group = /<groupId>\s*([^<]+?)\s*<\/groupId>/.exec(block[0])?.[1];
    const artifact = /<artifactId>\s*([^<]+?)\s*<\/artifactId>/.exec(block[0])?.[1];
    names.push(artifact ? (group ? `${group}:${artifact}` : artifact) : group || '(unnamed)');
  }
  return names;
}

function listGemfile(text) {
  return [...text.matchAll(/^\s*gem\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
}

function listGradle(text) {
  // Keep quoted coordinates intact when stripping comments and locating braces.
  const live = text.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
    (token) => token.startsWith('/') ? token.replace(/[^\r\n]/g, ' ') : token);
  const blocks = [];
  const names = [];
  for (const line of live.split(/\r?\n/)) {
    if (blocks.at(-1) === 'project-dependencies' && isGradleDependency(line)) {
      names.push(gradleName(line));
    }
    const tokens = line.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:([\w.]+)\s*)?\{|}/g);
    for (const match of tokens) {
      const [token, name] = match;
      if (token === '}') {
        blocks.pop();
      } else if (token.endsWith('{')) {
        const dependencies = name === 'dependencies' && !blocks.includes('buildscript');
        blocks.push(dependencies ? 'project-dependencies' : name);
        if (dependencies && isGradleDependency(line.slice(match.index + token.length))) {
          names.push(gradleName(line.slice(match.index + token.length)));
        }
      }
    }
  }
  return names;
}

// 'example:core:1' -> 'example:core'; a version-catalog reference like
// libs.test keeps its written name.
function gradleName(line) {
  const quoted = /["']([^"']+)["']/.exec(line);
  if (quoted) return quoted[1].split(':').slice(0, 2).join(':');
  const ref = /\(\s*([A-Za-z_][\w.]*)/.exec(line);
  return ref ? ref[1] : '';
}

function isGradleDependency(line) {
  const declaration = line.match(/^\s*(?!(?:if|for|while|when|switch)\b)[A-Za-z_]\w*(?:\s*\(\s*(?=["'A-Za-z_])|\s+(?=["']))(.*)/);
  return Boolean(declaration && !/^(?:platform|enforcedPlatform)\s*\(/.test(declaration[1]));
}
