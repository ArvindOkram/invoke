#!/usr/bin/env node
// `invoke`: builds the web app the first time, starts the server and opens it in the browser.
// Run `npm link` once in this folder to use `invoke` from anywhere.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: invoke [--port <n>] [--mock] [--no-open]\n\nStarts Invoke and opens it in your browser. Data lives in ~/.invoke.');
  process.exit(0);
}
const env = { ...process.env, INVOKE_OPEN: args.includes('--no-open') ? '0' : '1' };
const port = args[args.indexOf('--port') + 1];
if (args.includes('--port') && port) env.PORT = port;
if (args.includes('--mock')) env.INVOKE_MOCK = '1';

// Build when there is no build yet, or the web code changed since the last one.
const built = path.join(root, 'web/dist/index.html');
const newest = dir => fs.readdirSync(dir, { withFileTypes: true })
  .reduce((t, e) => Math.max(t, e.isDirectory() ? newest(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).mtimeMs), 0);
if (!fs.existsSync(built) || newest(path.join(root, 'web/src')) > fs.statSync(built).mtimeMs) {
  console.log('[invoke] Building the app…');
  const b = spawnSync('npx', ['vite', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (b.status !== 0) process.exit(b.status ?? 1);
}
const server = spawn(process.execPath, ['--import', 'tsx', path.join(root, 'server/index.ts')], { cwd: root, env, stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.kill(sig));
server.on('exit', code => process.exit(code ?? 0));
