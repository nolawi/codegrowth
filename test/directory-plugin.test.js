// The skills-only plugin in directory-plugin/ is what the Claude plugin
// directory lists. Accounts that aren't a Verified organization can only ship
// Markdown, text, JSON, YAML and images there, with tool grants limited to
// Read, Grep, Glob and LS, so these tests keep it inside those rules and in
// step with the full plugin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'directory-plugin');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

function walk(dir, base = '') {
  return readdirSync(dir).flatMap((name) => {
    const rel = base ? `${base}/${name}` : name;
    return statSync(join(dir, name)).isDirectory() ? walk(join(dir, name), rel) : [rel];
  });
}
const files = walk(DIR);
const TEXT = new Set(['.md', '.json', '.yaml', '.yml', '.txt', '']);
const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico']);

test('directory plugin ships only text and images', () => {
  for (const f of files) {
    const ext = extname(f).toLowerCase();
    assert.ok(TEXT.has(ext) || IMAGE.has(ext), `${f}: not Markdown, text, JSON, YAML or an image`);
    assert.ok(!/(^|\/)(hooks|bin|node_modules)(\/|$)/.test(f), `${f}: folder the directory refuses`);
    assert.ok(!/(^|\/)(claude|claude\.local|agents)\.md$/i.test(f) || f.startsWith('agents/'), `${f}: reserved name`);
    if (TEXT.has(ext)) assert.ok(!read(`directory-plugin/${f}`).startsWith('#!'), `${f}: starts with #!`);
  }
  const textBytes = files.filter((f) => !IMAGE.has(extname(f).toLowerCase())).reduce((n, f) => n + statSync(join(DIR, f)).size, 0);
  assert.ok(textBytes < 500 * 1024, `non-image files are ${textBytes} bytes; the limit is 500 KiB`);
});

test('directory plugin grants only Read, Grep, Glob and LS', () => {
  for (const f of files.filter((f) => f.endsWith('.md'))) {
    const front = read(`directory-plugin/${f}`).match(/^---\n([\s\S]*?)\n---/);
    if (!front) continue;
    for (const key of ['allowed-tools', 'tools']) {
      const line = front[1].match(new RegExp(`^${key}:\\s*(.*)$`, 'm'));
      if (!line) continue;
      for (const tool of line[1].split(',').map((s) => s.trim())) {
        assert.ok(['Read', 'Grep', 'Glob', 'LS'].includes(tool), `${f}: ${key} has ${tool}`);
      }
    }
    assert.ok(!/^\s*(hooks|mcpServers):/m.test(front[1]), `${f}: hooks or mcpServers in frontmatter`);
  }
});

test('directory plugin text has no launchers, plugin-root paths or download-and-run lines', () => {
  const bad = /\bnpx\b|\buvx\b|\bpipx\b|\bbunx?\b|\bcurl\b|\bwget\b|\|\s*(ba|z)?sh\b|\biex\b|\beval\b|CLAUDE_PLUGIN_ROOT|\bnpm (i|install|ci)\b/i;
  for (const f of files.filter((f) => TEXT.has(extname(f).toLowerCase()))) {
    const text = read(`directory-plugin/${f}`);
    const hit = text.split('\n').find((l) => bad.test(l));
    assert.equal(hit, undefined, `${f}: ${hit}`);
  }
});

// The directory's policy check refuses plugin text with install steps,
// package manager names, web addresses, variables, hook names, agent file
// names or HTML character codes (it matches words, so it flags harmless text
// too). Only the top-level README, changelog and license, and link fields in
// plugin.json, may have them. This keeps the Markdown files clear of them.
test('directory plugin Markdown has no install steps, package managers, web addresses or variables', () => {
  const rules = [
    [/\binstall/i, 'install'],
    // Setup steps count as install steps too, even without the word.
    [/\bset (it |them )?up\b|\bsetup\b|how to get|\binit\b|\bnode(\.js)? ?\d+|\bfetch\b|\bdownload/i, 'setup step'],
    [/\b(npm|npx|pnpm|yarn|pip|pipx|brew|cargo|gem|bun|uvx?)\b/i, 'package manager'],
    [/https?:\/\/|\bwww\.|\b[\w-]+\.(com|org|net|io|dev|app|ai|co|sh)\b/i, 'web address'],
    [/[\w.+-]+@[\w-]+\.[a-z]{2,}/i, 'email address'],
    [/\$\{?[A-Za-z_][\w.]*\}?/, 'variable'],
    [/\b(SessionStart|SessionEnd|PreToolUse|PostToolUse|UserPromptSubmit|SubagentStop|PreCompact)\b/, 'hook name'],
    [/\b(CLAUDE|AGENTS)\.md\b|\.mcp\.json|--allowedTools|--dangerously/i, 'agent file or option'],
    [/&#?\w+;/, 'character code'],
    [/\]\([^)]*\s[^)]*\)/, 'link target with a space'],
  ];
  for (const f of files.filter((f) => f.endsWith('.md'))) {
    const lines = read(`directory-plugin/${f}`).split('\n');
    for (const [re, what] of rules) {
      const hit = lines.find((l) => re.test(l));
      assert.equal(hit, undefined, `${f}: ${what}: ${hit}`);
    }
  }
});

test('directory plugin manifest uses only allowed fields and matches the release version', () => {
  const plugin = JSON.parse(read('directory-plugin/.claude-plugin/plugin.json'));
  const allowed = new Set(['name', 'displayName', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'privacyPolicyUrl', 'icon', 'categories', 'tags', 'contributors']);
  for (const key of Object.keys(plugin)) assert.ok(allowed.has(key), `plugin.json: ${key}`);
  assert.equal(plugin.name, 'codegrowth');
  assert.equal(plugin.version, JSON.parse(read('package.json')).version);
  assert.equal(plugin.version, JSON.parse(read('.claude-plugin/plugin.json')).version);
  assert.deepEqual(readFileSync(join(DIR, '.claude-plugin/icon.png')), readFileSync(join(ROOT, '.claude-plugin/icon.png')));
  // The directory only allows web addresses in link fields, and refuses
  // package manager names, install steps and addresses anywhere else.
  const LINKS = new Set();
  const bad = /\binstall|\b(npm|npx|pnpm|yarn|pip|brew|bun)\b|https?:\/\/|\bwww\.|\b[\w-]+\.(com|org|net|io|dev|app)\b|@[\w-]+\.[a-z]{2,}|download|set (it )?up|setup|\binit\b/i;
  (function check(obj, path) {
    for (const [key, value] of Object.entries(obj)) {
      const where = `plugin.json: ${path}${key}`;
      if (value && typeof value === 'object') check(value, `${path}${key}.`);
      else if (LINKS.has(key)) assert.match(value, /^https:\/\/\S+$/, `${where}: not an https address`);
      else if (typeof value === 'string' && key !== 'icon') assert.ok(!bad.test(value), `${where}: ${value}`);
    }
  })(plugin, '');
  assert.equal(plugin.repository, undefined, 'plugin.json: repository is a web address outside a link field; homepage covers it');
  // The directory refused privacyPolicyUrl and author.url as web addresses
  // outside link fields; the privacy link goes on the portal's Listing tab.
  assert.equal(plugin.privacyPolicyUrl, undefined, 'plugin.json: privacyPolicyUrl; set the privacy link on the directory Listing tab');
  assert.equal(plugin.author?.url, undefined, 'plugin.json: author.url');
  // v0.3.0 @ 96bf204 was still refused for plugin.json (download, web
  // address, or link) with only homepage left, so the icon path goes too; the
  // listing keeps the icon it read at submission.
  assert.equal(plugin.icon, undefined, 'plugin.json: icon');
  // c844ef8 was refused again for both files, so plugin.json carries no web
  // address at all, and neither file names the README.
  assert.equal(plugin.homepage, undefined, 'plugin.json: homepage');
  for (const f of ['README.md', '.claude-plugin/plugin.json']) {
    assert.ok(!/readme/i.test(read(`directory-plugin/${f}`).replace(/^# .*$/m, '')), `directory-plugin/${f} names the README`);
  }
  // ...and for README.md (install) with no install word in it, so the README
  // only describes the skills and agent, not the tool behind them.
  assert.ok(!/command-line|\bbundles?\b|full plugin|\bCLI\b/i.test(read('directory-plugin/README.md')), 'directory-plugin/README.md mentions the command-line tool');
});

test('directory plugin has the same skills and agents as the full plugin', () => {
  const names = (base, sub) => readdirSync(join(ROOT, base, sub)).sort();
  assert.deepEqual(names('directory-plugin', 'skills'), names('', 'skills'));
  assert.deepEqual(names('directory-plugin', 'agents'), names('', 'agents'));
  for (const skill of names('', 'skills')) {
    const desc = (p) => read(p).match(/^description: "?(.*?)"?$/m)[1];
    // Same trigger words, so the directory version is picked for the same asks.
    const words = (s) => new Set(s.toLowerCase().match(/[a-z]{5,}/g));
    const full = words(desc(`skills/${skill}/SKILL.md`));
    const dir = words(desc(`directory-plugin/skills/${skill}/SKILL.md`));
    const missing = [...full].filter((w) => !dir.has(w));
    assert.ok(missing.length <= 2, `skills/${skill} description words missing from the directory copy: ${missing.join(', ')}`);
  }
});
