import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('prune skill description is a quoted scalar', () => {
  const skill = readFileSync(new URL('../skills/prune/SKILL.md', import.meta.url), 'utf8');
  const [, frontmatter] = skill.split(/^---\r?$/m);
  const description = frontmatter.match(/^description: (.+)$/m)?.[1];
  assert.match(JSON.parse(description), /\("tree shake"\): duplicate files/);
});
