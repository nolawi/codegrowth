import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countDeps, isManifest, listDeps } from '../src/deps.js';

test('isManifest matches supported manifest paths and rejects non-manifests', () => {
  for (const path of [
    'package.json',
    'a/b/package.json',
    'requirements.txt',
    'env/requirements-dev.txt',
    'pyproject.toml',
    'Pipfile',
    'go.mod',
    'Cargo.toml',
    'Gemfile',
    'composer.json',
    'apps/example/pubspec.yaml',
    'src/App/App.csproj',
    'pom.xml',
    'app/build.gradle',
    'modules/example/build.gradle.kts',
  ]) {
    assert.equal(isManifest(path), true, `expected manifest: ${path}`);
  }

  for (const path of [
    'package.json.bak',
    'mypackage.json',
    'package-lock.json',
    'pubspec.lock',
    'settings.gradle',
    'pom.xml.bak',
    'Cargo.lock',
    'src/index.js',
  ]) {
    assert.equal(isManifest(path), false, `expected non-manifest: ${path}`);
  }
});

test('countDeps across ecosystems', () => {
  assert.equal(countDeps('package.json', JSON.stringify({ dependencies: { a: '1' }, devDependencies: { b: '1', c: '1' } })), 3);
  assert.equal(countDeps('requirements.txt', '# c\nflask==3\n-r base.txt\nrequests\n'), 2);
  assert.equal(countDeps('go.mod', 'module x\n\nrequire (\n\ta v1\n\tb v2 // indirect\n)\nrequire c v3\n'), 2, 'indirect (transitive) requires are not counted');
  assert.equal(countDeps('Cargo.toml', '[package]\nname="x"\n[dependencies]\nserde = "1"\ntokio = { version = "1" }\n[dev-dependencies]\nproptest = "1"\n'), 3);
  assert.equal(countDeps('pyproject.toml', '[project]\nname = "x"\ndependencies = [\n  "httpx>=0.27",\n  "rich",\n]\n[project.optional-dependencies]\ndev = ["pytest"]\n'), 3);
  assert.equal(countDeps('pyproject.toml', '[tool.poetry.dependencies]\npython = "^3.11"\nflask = "^3"\n'), 1);
  assert.equal(countDeps('package.json', '{ broken'), 0);
});

test('counts package.json dependencies, devDependencies and optionalDependencies', () => {
  const pkg = {
    dependencies: { express: '^4.19.0' },
    devDependencies: { eslint: '^9.0.0' },
    optionalDependencies: { fsevents: '^2.3.3' },
    peerDependencies: { react: '^18.0.0' },
  };
  assert.equal(countDeps('packages/web/package.json', JSON.stringify(pkg)), 3);
});

test('counts requirements*.txt while ignoring comments, blanks and pip options', () => {
  const reqs = [
    '# base requirements',
    '',
    '-r base.txt',
    '--index-url https://pypi.org/simple',
    'flask==3.0.3  # inline comment',
    'requests>=2.32.0',
    '--hash=sha256:abcdef',
    '   ',
    'uvicorn[standard]==0.30.0',
  ].join('\n');
  assert.equal(countDeps('requirements-dev.txt', reqs), 3);
});

test('counts pyproject.toml PEP 621, dependency-groups and Poetry dependencies', () => {
  const pep621 = [
    '[project]',
    'name = "demo"',
    'dependencies = [',
    '  "fastapi>=0.115",',
    '  "pydantic>=2",',
    ']',
    '[project.optional-dependencies]',
    'test = ["pytest", "httpx"]',
    '[dependency-groups]',
    'lint = ["ruff"]',
  ].join('\n');
  assert.equal(countDeps('pyproject.toml', pep621), 5);

  const poetry = [
    '[tool.poetry.dependencies]',
    'python = "^3.12"',
    'django = "^5.1"',
    '[tool.poetry.group.dev.dependencies]',
    'pytest = "^8.3"',
  ].join('\n');
  assert.equal(countDeps('services/api/pyproject.toml', poetry), 2);
});

test('counts Pipfile packages and dev-packages', () => {
  const pipfile = [
    '[packages]',
    'httpx = "*"',
    'pydantic = ">=2.0"',
    '[dev-packages]',
    'pytest = "*"',
    '[requires]',
    'python_version = "3.13"',
  ].join('\n');
  assert.equal(countDeps('Pipfile', pipfile), 3);
});

test('counts direct go.mod requires and skips indirect entries', () => {
  const gomod = [
    'module example.com/app',
    'go 1.23',
    '',
    'require (',
    '\tgithub.com/pkg/errors v0.9.1',
    '\tgolang.org/x/sys v0.20.0 // indirect',
    ')',
    'require github.com/stretchr/testify v1.9.0',
  ].join('\n');
  assert.equal(countDeps('cmd/server/go.mod', gomod), 2);
});

test('counts Cargo.toml dependencies, dev, build and target sections', () => {
  const cargo = [
    '[package]',
    'name = "demo"',
    'version = "0.1.0"',
    '[dependencies]',
    'serde = "1"',
    '[dev-dependencies]',
    'insta = "1"',
    '[build-dependencies]',
    'cc = "1"',
    '[target.\'cfg(unix)\'.dependencies]',
    'libc = "0.2"',
  ].join('\n');
  assert.equal(countDeps('crates/core/Cargo.toml', cargo), 4);
});

test('counts Gemfile gem declarations', () => {
  const gemfile = [
    'source "https://rubygems.org"',
    'gem "rails", "~> 7.2"',
    "gem 'pg'",
    '# gem "commented"',
    'group :development, :test do',
    '  gem "rspec-rails"',
    'end',
  ].join('\n');
  assert.equal(countDeps('Gemfile', gemfile), 3);
});

test('counts composer.json require and require-dev while excluding php and ext-*', () => {
  const composer = {
    require: { php: '^8.2', 'ext-json': '*', 'ext-mbstring': '*', 'psr/log': '^3.0', 'guzzlehttp/guzzle': '^7.9' },
    'require-dev': { 'phpunit/phpunit': '^11.0' },
  };
  assert.equal(countDeps('composer.json', JSON.stringify(composer)), 3);
});

test('counts Gradle dependencies in nested Groovy and Kotlin build files', () => {
  const groovy = `
buildscript {
  dependencies { classpath 'example:build-plugin:1' }
}
dependencies {
  implementation 'example:core:1'
  testImplementation('example:tests:1')
  api 'example:api:1'
  // runtimeOnly 'example:commented:1'
  /* testImplementation 'example:also-commented:1' */
}
`;
  const kotlin = `
dependencies {
  implementation(platform(libs.bom))
  api(enforcedPlatform("example:versions:1"))
  implementation("example:core:1") {
    exclude(group = "example", module = "extra")
  }
  testImplementation(libs.test)
  kapt("example:processor:1")
  constraints {
    implementation("example:constraint:1")
  }
  if (useCustomConfiguration) {}
}
`;
  assert.equal(countDeps('app/build.gradle', groovy), 3);
  assert.equal(countDeps('modules/example/build.gradle.kts', kotlin.replaceAll('\n', '\r\n')), 3);
  assert.equal(countDeps('settings.gradle', groovy), 0);
  assert.equal(countDeps('build.gradle', "dependencies { api 'a:b:1' }"), 1);
});

test('counts .csproj PackageReference Include entries and ignores comments and Update', () => {
  const csproj = [
    '<Project Sdk="Microsoft.NET.Sdk">',
    '  <ItemGroup>',
    '    <PackageReference Include="Newtonsoft.Json" Version="13.0.3" />',
    '    <PackageReference',
    '        Include="Serilog"',
    '        Version="4.0.0" />',
    '    <PackageReference Include="xunit">',
    '      <Version>2.9.0</Version>',
    '    </PackageReference>',
    '    <PackageReference Update="Newtonsoft.Json" Version="13.0.4" />',
    '    <!-- <PackageReference Include="Old.Package" Version="1.0.0" /> -->',
    '    <ProjectReference Include="..\\Lib\\Lib.csproj" />',
    '  </ItemGroup>',
    '</Project>',
  ].join('\n');
  assert.equal(countDeps('src/App/App.csproj', csproj), 3);
  assert.equal(countDeps('src/App/App.csproj', csproj.replaceAll('\n', '\r\n')), 3);
  assert.equal(countDeps('src/App/App.csproj', '<Project><!-- unclosed comment'), 0);
});

test('counts top-level Dart dependencies in pubspec.yaml', () => {
  const pubspec = [
    'name: example',
    'dependencies:',
    '  flutter:',
    '    sdk: flutter',
    '  http: ^1.0.0',
    'dev_dependencies:',
    '  flutter_test:',
    '    sdk: flutter',
    'flutter:',
    '  uses-material-design: true',
  ].join('\n');
  assert.equal(countDeps('apps/example/pubspec.yaml', pubspec), 3);
  assert.equal(countDeps('apps/example/pubspec.yaml', pubspec.replaceAll('\n', '\r\n')), 3);
  assert.equal(countDeps('pubspec.lock', pubspec), 0);
});

test('counts Maven dependencies in pom.xml', () => {
  const pom = [
    '<project>',
    '  <dependencies>',
    '    <dependency>',
    '      <groupId>org.slf4j</groupId>',
    '      <artifactId>slf4j-api</artifactId>',
    '    </dependency>',
    '    <dependency>',
    '      <groupId>com.google.guava</groupId>',
    '      <artifactId>guava</artifactId>',
    '    </dependency>',
    '    <dependency>',
    '      <groupId>org.junit.jupiter</groupId>',
    '      <artifactId>junit-jupiter</artifactId>',
    '      <scope>test</scope>',
    '    </dependency>',
    '  </dependencies>',
    '  <build>',
    '    <plugins>',
    '      <plugin>',
    '        <artifactId>maven-surefire-plugin</artifactId>',
    '        <dependencies>',
    '          <dependency><groupId>a</groupId><artifactId>plugin-only</artifactId></dependency>',
    '        </dependencies>',
    '      </plugin>',
    '    </plugins>',
    '  </build>',
    '</project>',
  ].join('\n');
  assert.equal(countDeps('pom.xml', pom), 3, 'a plugin and its own dependencies are not counted');
  assert.equal(countDeps('services/api/pom.xml', pom.replaceAll('\n', '\r\n')), 3);

  const managed = [
    '<project>',
    '  <dependencyManagement>',
    '    <dependencies>',
    '      <dependency><groupId>a</groupId><artifactId>pinned-one</artifactId></dependency>',
    '      <dependency><groupId>a</groupId><artifactId>pinned-two</artifactId></dependency>',
    '    </dependencies>',
    '  </dependencyManagement>',
    '  <dependencies>',
    '    <dependency><groupId>a</groupId><artifactId>pinned-one</artifactId></dependency>',
    '  </dependencies>',
    '</project>',
  ].join('\n');
  assert.equal(countDeps('pom.xml', managed), 1, '<dependencyManagement> only pins versions');

  const commented = [
    '<project>',
    '  <dependencies>',
    '    <dependency><groupId>a</groupId><artifactId>kept</artifactId></dependency>',
    '    <!-- <dependency><groupId>a</groupId><artifactId>old</artifactId></dependency> -->',
    '    <!--',
    '    <dependency><groupId>a</groupId><artifactId>older</artifactId></dependency>',
    '    -->',
    '  </dependencies>',
    '</project>',
  ].join('\n');
  assert.equal(countDeps('pom.xml', commented), 1, 'commented-out dependencies are not counted');
  assert.equal(countDeps('pom.xml.bak', pom), 0);
});

test('pyproject counts extras in project and group dependency lists', () => {
  const project = '[project]\ndependencies = ["requests[socks]>=2", "flask", "rich"]\n';
  assert.equal(countDeps('pyproject.toml', project), 3);

  const groups = `[project.optional-dependencies]
web = [
  'uvicorn[standard]>=0.30',
  # "old" dependency ] no longer declared
  "jinja2",
]
[dependency-groups]
dev = ["coverage[toml]; python_version >= '3.10'", "pytest"]
[tool.example]
keywords = ["not", "dependencies"]`;
  assert.equal(countDeps('pyproject.toml', groups.replaceAll('\n', '\r\n')), 4);
});

test('listDeps returns names for every manifest type', () => {
  assert.deepEqual(listDeps('package.json', JSON.stringify({
    dependencies: { zod: '1', react: '1' },
    devDependencies: { zod: '1', eslint: '1' },
    optionalDependencies: { fsevents: '1' },
    peerDependencies: { vue: '1' },
  })), ['zod', 'react', 'eslint', 'fsevents'], 'deduped within the manifest');
  assert.deepEqual(listDeps('requirements.txt', 'flask==3\nuvicorn[standard]>=0.30\n-r base.txt\n'), ['flask', 'uvicorn']);
  assert.deepEqual(listDeps('pyproject.toml', '[project]\ndependencies = ["httpx>=0.27", "rich"]\n[project.optional-dependencies]\ndev = ["pytest"]\n'),
    ['httpx', 'rich', 'pytest']);
  assert.deepEqual(listDeps('pyproject.toml', '[tool.poetry.dependencies]\npython = "^3.11"\nflask = "^3"\n'), ['flask']);
  assert.deepEqual(listDeps('Pipfile', '[packages]\nhttpx = "*"\n[dev-packages]\npytest = "*"\n'), ['httpx', 'pytest']);
  assert.deepEqual(listDeps('go.mod', 'module x\nrequire (\n\tgithub.com/pkg/errors v0.9.1\n\tgolang.org/x/sys v0.20.0 // indirect\n)\nrequire github.com/stretchr/testify v1.9.0\n'),
    ['github.com/pkg/errors', 'github.com/stretchr/testify']);
  assert.deepEqual(listDeps('Cargo.toml', '[dependencies]\nserde = "1"\n[dev-dependencies]\nproptest = "1"\n'), ['serde', 'proptest']);
  assert.deepEqual(listDeps('Gemfile', 'gem "rails", "~> 7.2"\ngem \'pg\'\n# gem "commented"\n'), ['rails', 'pg']);
  assert.deepEqual(listDeps('composer.json', JSON.stringify({ require: { php: '^8.2', 'ext-json': '*', 'psr/log': '^3.0' }, 'require-dev': { 'phpunit/phpunit': '^11.0' } })),
    ['psr/log', 'phpunit/phpunit']);
  assert.deepEqual(listDeps('pubspec.yaml', 'dependencies:\n  http: ^1.0.0\ndev_dependencies:\n  test: ^1.0.0\n'), ['http', 'test']);
  assert.deepEqual(listDeps('App.csproj', '<PackageReference Include="Newtonsoft.Json" Version="13.0.3" />'), ['Newtonsoft.Json']);
  assert.deepEqual(listDeps('pom.xml', '<dependencies><dependency><groupId>org.slf4j</groupId><artifactId>slf4j-api</artifactId></dependency></dependencies>'),
    ['org.slf4j:slf4j-api']);
  assert.deepEqual(listDeps('build.gradle', "dependencies { implementation 'example:core:1' }"), ['example:core']);
  assert.deepEqual(listDeps('build.gradle.kts', 'dependencies {\n  testImplementation(libs.test)\n}'), ['libs.test']);
  assert.deepEqual(listDeps('package.json', '{ broken'), []);
  assert.deepEqual(listDeps('src/index.js', 'import x from "y";'), []);
});
