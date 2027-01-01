import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { BUILTIN_AGENTS, BUILTIN_HOOKS, BUILTIN_KITS, BUILTIN_SKILLS, upgradeWorkspace } from '../library.js';
import { evaluate } from '../guards.js';
import { defaultWorkspace } from '../store.js';
import type { Session, Workspace } from '../../shared/types.js';

const ids = (xs: { id: string }[]) => new Set(xs.map(x => x.id));
const skills = ids(BUILTIN_SKILLS), agents = ids(BUILTIN_AGENTS), hooks = ids(BUILTIN_HOOKS);

test('every kit, agent and plan reviewer points at built-ins that exist', () => {
  for (const k of BUILTIN_KITS) {
    for (const s of k.skillIds) assert.ok(skills.has(s), `${k.id} → missing skill ${s}`);
    for (const a of k.agentIds) assert.ok(agents.has(a), `${k.id} → missing agent ${a}`);
    for (const h of k.hookIds) assert.ok(hooks.has(h), `${k.id} → missing hook ${h}`);
    for (const r of k.planReviewerIds ?? []) assert.ok(agents.has(r), `${k.id} → missing reviewer ${r}`);
  }
  for (const a of BUILTIN_AGENTS) for (const s of a.skillIds ?? []) assert.ok(skills.has(s), `${a.id} → missing skill ${s}`);
});

test('ids are unique and skills are named and described so Claude can pick them', () => {
  for (const list of [BUILTIN_SKILLS, BUILTIN_AGENTS, BUILTIN_HOOKS, BUILTIN_KITS]) assert.equal(ids(list).size, list.length);
  for (const s of BUILTIN_SKILLS) {
    assert.match(s.name, /^[a-z0-9]+(-[a-z0-9]+)*$/, s.name);
    assert.match(s.description, /\bUse (when|for|at|before|whenever)\b/, `${s.name}: description should say when to use it`);
  }
  for (const a of BUILTIN_AGENTS) assert.match(a.description, /\bUse(d)? (when|for|after|before|to|on)\b/, `${a.name}: description should say when to use it`);
});

test('upgrading adds new built-ins to built-in kits once, and keeps items the user removed out', () => {
  const ws = upgradeWorkspace(structuredClone(defaultWorkspace()) as Workspace);
  const data = ws.kits.find(k => k.id === 'data')!;
  // Simulate an older workspace: the data scientist did not exist yet, and the user removed sql-review.
  ws.agents = ws.agents.filter(a => a.id !== 'ag-data-scientist');
  data.agentIds = data.agentIds.filter(a => a !== 'ag-data-scientist');
  data.skillIds = data.skillIds.filter(s => s !== 'sk-sql-review');
  const up = upgradeWorkspace(ws);
  const k = up.kits.find(x => x.id === 'data')!;
  assert.ok(k.agentIds.includes('ag-data-scientist'), 'new agent joins the kit');
  assert.ok(!k.skillIds.includes('sk-sql-review'), 'removed skill stays removed');
  assert.equal(upgradeWorkspace(up).kits.find(x => x.id === 'data')!.agentIds.filter(a => a === 'ag-data-scientist').length, 1, 'added only once');
});

const runHook = (id: string, env: Record<string, string>, stdin = '{}') => {
  const h = BUILTIN_HOOKS.find(x => x.id === id)!;
  return spawnSync('/bin/bash', ['-c', h.command], { input: stdin, env: { ...process.env, ...env } }).status;
};

test('the personal-data hook flags emails and phone numbers in reports, and ignores clean ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-pii-'));
  const dirty = path.join(dir, 'report.md'), clean = path.join(dir, 'clean.md'), code = path.join(dir, 'x.py');
  fs.writeFileSync(dirty, 'Top customer: jane.doe@example.com, +1 415 555 0100');
  fs.writeFileSync(clean, 'Revenue grew 18% to $1.24M across 3,410 signups.');
  fs.writeFileSync(code, 'email = "a@b.co"');
  const dated = path.join(dir, 'dated.csv'), phone = path.join(dir, 'phone.md');
  fs.writeFileSync(dated, 'Period: 2026-01-01 to 2026-03-31\n2026-01-05,1200\norder 1234567890123\n');
  fs.writeFileSync(phone, 'Call (415) 555-0100');
  assert.notEqual(runHook('hk-pii-check', { INVOKE_FILE: dirty }), 0);
  assert.notEqual(runHook('hk-pii-check', { INVOKE_FILE: phone }), 0);
  assert.equal(runHook('hk-pii-check', { INVOKE_FILE: dated }), 0, 'dates and ids are not phone numbers');
  assert.equal(runHook('hk-pii-check', { INVOKE_FILE: clean }), 0);
  assert.equal(runHook('hk-pii-check', { INVOKE_FILE: code }), 0, 'source code is not a report');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the data kit asks before changing a database, but not before reading it', () => {
  const kit = BUILTIN_KITS.find(k => k.id === 'data')!;
  const s = { folder: '/work', guards: kit.guards, sessionAllow: ['Bash'] } as unknown as Session;
  const ws = defaultWorkspace();
  ws.guards = [];
  const act = (command: string) => evaluate('Bash', { command }, s, ws).action;
  for (const c of ['psql -c "DROP TABLE users"', 'sqlite3 db "delete from orders where id=1"', 'bq query "UPDATE ds.t SET x=1"', 'psql -c "ALTER TABLE a ADD b int"'])
    assert.equal(act(c), 'ask', c);
  assert.equal(act('psql -c "SELECT count(*) FROM orders"'), 'allow');
});

const gitRepo = (branch: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-git-'));
  const git = (...a: string[]) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', branch); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a'); git('add', 'a.txt'); git('commit', '-qm', 'init');
  return { dir, git };
};
const hookIn = (id: string, dir: string, command: string) => {
  const h = BUILTIN_HOOKS.find(x => x.id === id)!;
  return spawnSync('/bin/bash', ['-c', h.command], { cwd: dir, input: JSON.stringify({ tool_input: { command } }) }).status;
};

test('pushes to main, master or develop are blocked; feature-branch pushes are not', () => {
  const main = gitRepo('main');
  for (const c of ['git push', 'git push origin main', 'git push -u origin HEAD:main', 'git push origin develop', 'git push --force', 'git push -f origin',
    'git push origin HEAD', 'git push --set-upstream origin HEAD', 'git add . && git push', 'git -C . push origin +main'])
    assert.equal(hookIn('hk-protect-branches', main.dir, c), 2, c);
  assert.equal(hookIn('hk-protect-branches', main.dir, 'ls -la'), 0);
  const feat = gitRepo('feat/x');
  assert.equal(hookIn('hk-protect-branches', feat.dir, 'git push -u origin feat/x'), 0);
  assert.equal(hookIn('hk-protect-branches', feat.dir, 'git push'), 0);
  assert.equal(hookIn('hk-protect-branches', feat.dir, 'git push origin maintenance'), 0, 'branch names that only start with main are fine');
  assert.equal(hookIn('hk-protect-branches', feat.dir, 'git push -u origin feat/x && git checkout main'), 0, 'mentioning main elsewhere is fine');
  assert.equal(hookIn('hk-protect-branches', feat.dir, 'git push --all'), 2, '--all includes main');
  for (const r of [main, feat]) fs.rmSync(r.dir, { recursive: true, force: true });
});

test('commits with a staged secret are blocked; clean commits are not', () => {
  const r = gitRepo('feat/x');
  fs.writeFileSync(path.join(r.dir, 'config.ts'), 'export const url = "https://api.example.com";\n');
  r.git('add', 'config.ts');
  assert.equal(hookIn('hk-commit-secrets', r.dir, 'git commit -m "add config"'), 0);
  fs.writeFileSync(path.join(r.dir, 'config.ts'), `export const key = "ghp_${'a'.repeat(36)}";\n`);
  r.git('add', 'config.ts');
  assert.equal(hookIn('hk-commit-secrets', r.dir, 'git commit -m "add key"'), 2);
  assert.equal(hookIn('hk-commit-secrets', r.dir, 'git status'), 0, 'only commits are checked');
  r.git('reset', '-q');
  fs.writeFileSync(path.join(r.dir, 'config.ts'), 'export const url = "https://api.example.com";\n');
  r.git('add', 'config.ts'); r.git('commit', '-qm', 'config');
  fs.writeFileSync(path.join(r.dir, 'config.ts'), `export const key = "ghp_${'a'.repeat(36)}";\n`);
  assert.equal(hookIn('hk-commit-secrets', r.dir, 'git commit -am "key"'), 2, 'commit -a picks up tracked changes');
  assert.equal(hookIn('hk-commit-secrets', r.dir, 'git add config.ts && git commit -m "key"'), 2, 'staged in the same command');
  r.git('checkout', '-q', '--', 'config.ts');
  fs.writeFileSync(path.join(r.dir, 'new.ts'), `const t = "ghp_${'b'.repeat(36)}";\n`);
  assert.equal(hookIn('hk-commit-secrets', r.dir, 'git add new.ts && git commit -m "new"'), 2, 'new files being added are checked');
  assert.equal(hookIn('hk-commit-secrets', r.dir, 'git add config.ts && git commit -m "other"'), 0, 'untracked files not being added are ignored');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('the lint hook reports problems from the linter', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-lint-'));
  fs.mkdirSync(path.join(dir, 'node_modules', '.bin'), { recursive: true });
  const eslint = path.join(dir, 'node_modules', '.bin', 'eslint');
  fs.writeFileSync(eslint, '#!/bin/sh\necho "1:1 error no-unused-vars"\nexit 1\n', { mode: 0o755 });
  const h = BUILTIN_HOOKS.find(x => x.id === 'hk-lint')!;
  const run = (file: string) => spawnSync('/bin/bash', ['-c', h.command], { cwd: dir, env: { ...process.env, INVOKE_FILE: file } }).status;
  assert.notEqual(run('a.ts'), 0);
  assert.equal(run('notes.md'), 0, 'other files are skipped');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('upgrading adds a new built-in kit guard once, and refreshes old kit wording', () => {
  const ws = upgradeWorkspace(structuredClone(defaultWorkspace()) as Workspace);
  const data = ws.kits.find(k => k.id === 'data')!, design = ws.kits.find(k => k.id === 'design')!;
  const dbGuard = BUILTIN_KITS.find(k => k.id === 'data')!.guards[2].pattern;
  // A workspace from before shipped records, with the old Design wording and no database guard.
  delete ws.shipped;
  data.guards = data.guards.filter(x => x.pattern !== dbGuard);
  design.instructions = 'You are a product designer. Start from the user and their goal, keep interfaces simple and consistent, write specific UI copy, and check accessibility (WCAG 2.2 AA) in every review. Save specs and critiques to docs/.';
  const up = upgradeWorkspace(ws);
  assert.ok(up.kits.find(k => k.id === 'data')!.guards.some(x => x.pattern === dbGuard), 'new guard added');
  assert.equal(up.kits.find(k => k.id === 'design')!.instructions, BUILTIN_KITS.find(k => k.id === 'design')!.instructions);
  // The user removes the guard: it stays removed.
  up.kits.find(k => k.id === 'data')!.guards = data.guards.filter(x => x.pattern !== dbGuard);
  assert.ok(!upgradeWorkspace(up).kits.find(k => k.id === 'data')!.guards.some(x => x.pattern === dbGuard));
});

test('unedited built-in text takes new wording on upgrade; edited text is kept', () => {
  const ws = upgradeWorkspace(structuredClone(defaultWorkspace()) as Workspace);
  const reviewer = ws.agents.find(a => a.id === 'ag-code-reviewer')!;
  const tests = ws.skills.find(s => s.id === 'sk-write-tests')!;
  // Pretend both shipped with older wording; the user then edited the skill.
  ws.shipped!['ag-code-reviewer'] = reviewer.prompt = 'old reviewer wording';
  ws.shipped!['sk-write-tests'] = 'old skill wording';
  tests.body = 'my own testing rules';
  const up = upgradeWorkspace(ws);
  assert.equal(up.agents.find(a => a.id === 'ag-code-reviewer')!.prompt, BUILTIN_AGENTS.find(a => a.id === 'ag-code-reviewer')!.prompt);
  assert.equal(up.skills.find(s => s.id === 'sk-write-tests')!.body, 'my own testing rules');
});

test('the design-file hook flags broken SVGs and pages, and passes clean ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-design-'));
  const file = (name: string, body: string) => { const p = path.join(dir, name); fs.writeFileSync(p, body); return p; };
  const good = file('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g id="symbol"><circle cx="32" cy="32" r="20"/></g></svg>');
  const noBox = file('bad.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><image href="data:image/png;base64,AAAA"/></svg>');
  const page = file('index.html', '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tideline</title></head><body><img src="a.png" alt="Wave"></body></html>');
  const sloppy = file('rough.html', '<html><body><img src="a.png"><p>Surf 🌊</p></body></html>');
  assert.equal(runHook('hk-design-check', { INVOKE_FILE: good }), 0);
  assert.equal(runHook('hk-design-check', { INVOKE_FILE: page }), 0);
  assert.notEqual(runHook('hk-design-check', { INVOKE_FILE: noBox }), 0);
  assert.notEqual(runHook('hk-design-check', { INVOKE_FILE: sloppy }), 0);
  assert.equal(runHook('hk-design-check', { INVOKE_FILE: file('notes.md', '# hi 🌊') }), 0, 'other files are ignored');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the claims hook flags unsourced superlatives and numbers, and accepts sourced or marked ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-claims-'));
  const file = (name: string, body: string) => { const p = path.join(dir, name); fs.writeFileSync(p, body); return p; };
  assert.notEqual(runHook('hk-claims-check', { INVOKE_FILE: file('a.md', 'The best surf wax in Britain.') }), 0);
  assert.notEqual(runHook('hk-claims-check', { INVOKE_FILE: file('b.md', 'Grips 3x longer than paraffin.') }), 0);
  assert.notEqual(runHook('hk-claims-check', { INVOKE_FILE: file('c.md', 'Loved by 12,000 surfers.') }), 0);
  assert.equal(runHook('hk-claims-check', { INVOKE_FILE: file('d.md', 'Grips 3x longer than paraffin [NEEDS SOURCE].\nMade in Cornwall from local beeswax.') }), 0);
  assert.equal(runHook('hk-claims-check', { INVOKE_FILE: file('e.md', '40% less plastic (source: https://example.org/study)') }), 0);
  assert.equal(runHook('hk-claims-check', { INVOKE_FILE: file('f.md', '| utm_campaign=spring_launch | 3 posts |\nPost 2 of 3 goes out at 9am.') }), 0, 'counts and UTM tables are fine');
  assert.equal(runHook('hk-claims-check', { INVOKE_FILE: file('h.md', 'Recap: sign-ups by source and the best post of the week.') }), 0, '"best post" is not a claim');
  assert.equal(runHook('hk-claims-check', { INVOKE_FILE: file('g.ts', 'const best = 100;') }), 0, 'code is not checked');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the citation hook catches missing, unused and unlinked sources', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-cite-'));
  const file = (name: string, body: string) => { const p = path.join(dir, name); fs.writeFileSync(p, body); return p; };
  const good = file('good.md', 'Output rose 4% [1], though others disagree [2, 3].\n\n## Sources\n1. Lee. "Pilot." J Econ, 2026. DOI: 10.1/x\n2. Bureau. https://stats.example/q2\n3. [3] Kim, working paper, sources/s6.md');
  assert.equal(runHook('hk-citation-check', { INVOKE_FILE: good }), 0);
  assert.notEqual(runHook('hk-citation-check', { INVOKE_FILE: file('missing.md', 'Claim [4].\n\n## Sources\n1. A. https://a.example') }), 0);
  assert.notEqual(runHook('hk-citation-check', { INVOKE_FILE: file('nolink.md', 'Claim [1].\n\n## References\n1. Someone said so') }), 0);
  assert.equal(runHook('hk-citation-check', { INVOKE_FILE: file('plain.md', '# Notes\nNo source list here [1].') }), 0, 'files without a source list are skipped');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('every kit names a final-check agent it actually includes', () => {
  // Each kit's instructions tell Claude which agent checks the work before it is shown.
  for (const k of BUILTIN_KITS) {
    const named = BUILTIN_AGENTS.filter(a => k.instructions.includes(`${a.name} agent`));
    assert.ok(named.length > 0, `${k.id}: instructions should name a checking agent`);
    for (const a of named) assert.ok(k.agentIds.includes(a.id), `${k.id}: names ${a.name} but does not include it`);
  }
});

test('every kit says where its work is saved', () => {
  // Coding edits the project in place, so it has no output folder.
  for (const k of BUILTIN_KITS.filter(x => x.id !== 'coding')) assert.match(k.instructions, /\b(docs|brand|site|design|analysis)\//, `${k.id}: say which folder results go in`);
});
