import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expandCommand, listCommands } from '../commands.js';
import type { SkillDef } from '../../shared/types.js';

let folder = '';
const skills: SkillDef[] = [{ id: 'sk-write-tests', name: 'write-tests', description: 'Write tests', body: 'Test behaviour, not code.' }];

before(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-cmd-'));
  fs.mkdirSync(path.join(folder, '.claude/commands/ops'), { recursive: true });
  fs.writeFileSync(path.join(folder, '.claude/commands/greet.md'), '---\ndescription: Greet someone\nargument-hint: "<name>"\n---\nSay hello to $ARGUMENTS (first: $1).\n');
  fs.writeFileSync(path.join(folder, '.claude/commands/ops/deploy.md'), 'Deploy now.\n');
});
after(() => fs.rmSync(folder, { recursive: true, force: true }));

test('lists built-in commands, command files (with sub-folders) and skills', () => {
  const names = listCommands(folder, skills).map(c => c.name);
  for (const n of ['help', 'mcp', 'greet', 'ops:deploy', 'write-tests']) assert.ok(names.includes(n), n);
});

test('reads the description and argument hint from frontmatter', () => {
  const greet = listCommands(folder, skills).find(c => c.name === 'greet');
  assert.deepEqual([greet?.description, greet?.hint, greet?.source], ['Greet someone', '<name>', 'project']);
});

test('fills $ARGUMENTS and $1 in a command file', () => {
  assert.equal(expandCommand('/greet Ada Lovelace', folder, skills)?.prompt, 'Say hello to Ada Lovelace (first: Ada).');
});

test('appends arguments when the file has no placeholder', () => {
  assert.match(expandCommand('/ops:deploy prod', folder, skills)!.prompt, /Deploy now\.\s+prod$/);
});

test('wraps a skill so any model follows it', () => {
  const p = expandCommand('/write-tests for auth', folder, skills)!.prompt;
  assert.match(p, /<skill name="write-tests">/);
  assert.match(p, /for auth$/);
});

test('leaves unknown, reserved and mid-sentence commands alone', () => {
  assert.equal(expandCommand('/nope', folder, skills), undefined);
  assert.equal(expandCommand('/compact', folder, skills), undefined);
  assert.equal(expandCommand('please /greet Ada', folder, skills), undefined);
});
