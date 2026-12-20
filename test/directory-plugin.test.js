// The skills-only plugin in directory-plugin/ is what the Claude plugin
// directory lists. Accounts that aren't a Verified organization can only ship
// Markdown, text, JSON, YAML and images there, with tool grants limited to
// Read, Grep, Glob and LS, so these tests keep it inside those rules and in
// step with the full plugin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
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

test('directory plugin manifest uses only allowed fields', () => {
  const plugin = JSON.parse(read('directory-plugin/.claude-plugin/plugin.json'));
  const allowed = new Set(['name', 'displayName', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'privacyPolicyUrl', 'icon', 'categories', 'tags', 'contributors']);
  for (const key of Object.keys(plugin)) assert.ok(allowed.has(key), `plugin.json: ${key}`);
  assert.equal(plugin.name, 'codegrowth');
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
  // c844ef8 was refused again, so plugin.json carries no web address at all
  // and doesn't name the README.
  assert.equal(plugin.homepage, undefined, 'plugin.json: homepage');
  assert.ok(!/readme/i.test(read('directory-plugin/.claude-plugin/plugin.json')), 'plugin.json names the README');
  // 162dea9 was still refused for a 13-line README.md (install) with no
  // install word in it, so the directory plugin ships no README; the listing
  // uses plugin.json's description.
  assert.ok(!existsSync(join(DIR, 'README.md')), 'directory-plugin/README.md: the directory refuses it');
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

// v0.3.0 @ ac4f69c was refused with "Needs a person's approval": sending data
// elsewhere, running a little-known package, having Claude add another plugin,
// or a lasting change to the machine (#240). The skills only run the local
// `codegrowth` command, never other tools, and write files only when asked.
test('directory plugin skills need no extra approval', () => {
  const skills = files.filter((f) => /^skills\/[^/]+\/SKILL\.md$/.test(f));
  assert.ok(skills.length >= 2);
  for (const f of skills) {
    const text = read(`directory-plugin/${f}`);
    assert.match(text, /send nothing over the network and change nothing outside the repository/, `${f}: local-only note`);
    assert.match(text, /don't add it or any other package, tool or plugin yourself/, `${f}: no-add note`);
    assert.ok(!/--decline/.test(text), `${f}: writes a setting the user didn't ask for`);
    assert.ok(!/GitHub Action|workflow/i.test(text), `${f}: points to a workflow or service`);
    assert.ok(!/run (its|their) `command`|fold its findings in/i.test(text), `${f}: runs other analyzers`);
  }
  assert.match(read('directory-plugin/skills/prune/SKILL.md'), /Don't run anything from `tools`/);
});

// 197f319 was still refused with "Needs a person's approval", so each skill
// asks the user before it runs the `codegrowth` command at all (#240).
test('directory plugin skills ask before running codegrowth', () => {
  for (const f of files.filter((f) => /^skills\/[^/]+\/SKILL\.md$/.test(f))) {
    const text = read(`directory-plugin/${f}`);
    const ask = text.indexOf('**Ask first.**');
    assert.ok(ask > 0, `${f}: no ask-first step`);
    const firstRun = text.search(/`codegrowth (--version|snapshot|check|prune|readme)/);
    assert.ok(firstRun > ask, `${f}: runs codegrowth before asking`);
    assert.match(text, /Run nothing until they say yes/);
  }
});

// docs/RELEASING.md step 6 lists every finding the directory policy check
// refused (#248). The cases above cover most of them in place; this one
// guards the list as a whole so a new file or folder cannot slip past:
// a README at any depth, link fields creeping back into plugin.json, or a
// skill/agent telling Claude to run some other tool or package (#240).
test('directory plugin guards every refused finding from RELEASING step 6', () => {
  // 162dea9 was refused for a README.md; no README at any depth or casing.
  for (const f of files) {
    assert.ok(!/(^|\/)readme(\.|$)/i.test(f), `${f}: README in directory-plugin/`);
  }
  // homepage, privacyPolicyUrl and author.url were refused as web
  // addresses outside link fields.
  const plugin = JSON.parse(read('directory-plugin/.claude-plugin/plugin.json'));
  assert.equal(plugin.homepage, undefined, 'plugin.json: homepage');
  assert.equal(plugin.privacyPolicyUrl, undefined, 'plugin.json: privacyPolicyUrl');
  assert.equal(plugin.author?.url, undefined, 'plugin.json: author.url');
  // "Run a little-known package" (#240): the only command a skill or agent
  // may put in backticks to be run is `codegrowth` itself. Naming other
  // tools so the user can choose is fine; instructing Claude to run them
  // is not, so any other backticked command line fails here.
  const md = files.filter((f) => f.endsWith('.md'));
  for (const f of md) {
    for (const [, cmd] of read(`directory-plugin/${f}`).matchAll(/`([a-z][\w-]*(?:\s+--?[\w-]+(?:[ =]\S+)?)+)`/g)) {
      assert.ok(cmd.startsWith('codegrowth '), `${f}: runs another tool: ${cmd}`);
    }
    assert.ok(
      !/\b(run|execute|invoke)\s+(the\s+|each\s+|every\s+)?(other\s+)?(analy[sz]ers?|tools?|packages?)\b/i.test(read(`directory-plugin/${f}`)),
      `${f}: instructs running other tools`,
    );
  }
});
