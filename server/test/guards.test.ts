import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../guards.js';
import { defaultWorkspace } from '../store.js';
import type { GuardRule, Session } from '../../shared/types.js';

const FOLDER = '/work/app';
const session = (guards: GuardRule[] = [], sessionAllow: string[] = []) => ({ folder: FOLDER, guards, sessionAllow }) as unknown as Session;
const ws = (guards: GuardRule[] = []) => ({ ...defaultWorkspace(), guards });
const rule = (kind: GuardRule['kind'], pattern: string, action: GuardRule['action']): GuardRule => ({ id: pattern, kind, pattern, action });

test('reads and writes inside the working folder are allowed by default', () => {
  assert.equal(evaluate('Read', { file_path: 'src/a.ts' }, session(), ws()).action, 'allow');
  assert.equal(evaluate('Write', { file_path: `${FOLDER}/b.ts` }, session(), ws()).action, 'allow');
});

test('writes outside the working folder are always blocked', () => {
  assert.equal(evaluate('Write', { file_path: '/etc/hosts' }, session(), ws()).action, 'block');
  assert.equal(evaluate('Edit', { file_path: '../other/x.ts' }, session(), ws()).action, 'block');
});

test('reads outside the working folder ask first', () => {
  assert.equal(evaluate('Read', { file_path: '/etc/hosts' }, session(), ws()).action, 'ask');
});

test('tools with no rule ask by default', () => {
  assert.equal(evaluate('Bash', { command: 'ls' }, session(), ws()).action, 'ask');
});

test('the strictest matching rule wins, so a session cannot loosen a workspace rule', () => {
  const d = evaluate('Bash', { command: 'git push --force' }, session([rule('bash', 'git push', 'allow')]), ws([rule('bash', 'git push', 'block')]));
  assert.equal(d.action, 'block');
});

test('command rules match plain text case-insensitively, or a /regex/', () => {
  assert.equal(evaluate('Bash', { command: 'RM -RF build' }, session([rule('bash', 'rm -rf', 'block')]), ws()).action, 'block');
  assert.equal(evaluate('Bash', { command: 'npm install left-pad' }, session([rule('bash', '/\\bnpm\\s+install\\b/', 'block')]), ws()).action, 'block');
});

test('path rules match globs against relative and absolute paths', () => {
  const s = session([rule('path', '**/.env*', 'block')]);
  assert.equal(evaluate('Read', { file_path: 'config/.env.local' }, s, ws()).action, 'block');
  assert.equal(evaluate('Read', { file_path: `${FOLDER}/.env` }, s, ws()).action, 'block');
  assert.equal(evaluate('Read', { file_path: 'src/env.ts' }, s, ws()).action, 'allow');
});

test('tool rules accept * wildcards', () => {
  assert.equal(evaluate('mcp__github__create_issue', {}, session([rule('tool', 'mcp__github__*', 'allow')]), ws()).action, 'allow');
});

test('"Allow for session" skips the default question, but never a rule that asks or blocks', () => {
  assert.equal(evaluate('Bash', { command: 'ls' }, session([], ['Bash']), ws()).action, 'allow');
  assert.equal(evaluate('Bash', { command: 'ls' }, session([], ['Bash']), ws([rule('tool', 'Bash', 'ask')])).action, 'allow', 'a broad tool rule is answered');
  assert.equal(evaluate('Read', { file_path: '/etc/hosts' }, session([], ['Read']), ws()).action, 'ask', 'reads outside the folder still ask');
  assert.equal(evaluate('Bash', { command: 'git push' }, session([rule('bash', 'git push', 'ask')], ['Bash']), ws()).action, 'ask');
  assert.equal(evaluate('Bash', { command: 'rm -rf /' }, session([rule('bash', 'rm -rf', 'block')], ['Bash']), ws()).action, 'block');
});

test('asks from a specific rule are marked, so the approval card does not offer "Allow for session"', () => {
  assert.equal(evaluate('Read', { file_path: '/etc/hosts' }, session(), ws()).specific, true);
  assert.equal(evaluate('Bash', { command: 'git push' }, session([rule('bash', 'git push', 'ask')]), ws()).specific, true);
  assert.equal(evaluate('Bash', { command: 'ls' }, session(), ws()).specific, undefined, 'the default question can be allowed for the session');
});
