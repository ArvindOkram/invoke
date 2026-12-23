import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Session, Workspace } from '../shared/types.js';
import { upgradeWorkspace } from './library.js';

export const HOME = process.env.INVOKE_HOME || path.join(os.homedir(), '.invoke');
const FILE = path.join(HOME, 'state.json');

export const id = () => randomUUID().slice(0, 8);

export function defaultWorkspace(): Workspace {
  return {
    rules: [
      'Keep a to-do list with your to-do tool for any task with more than two steps, and keep it current.',
      'Work only inside the session working folder unless told otherwise.',
      'When you write a report, plan or notes, save it as a Markdown file in a docs/ folder.',
    ].join('\n'),
    defaultModel: 'claude-sonnet-5-5',
    guards: [
      { id: id(), kind: 'bash', pattern: 'rm -rf', action: 'block', label: 'No recursive force delete' },
      { id: id(), kind: 'bash', pattern: '/git\\s+push\\s+.*(--force|-f)\\b/', action: 'block', label: 'No force push' },
      { id: id(), kind: 'bash', pattern: '/\\b(sudo|shutdown|reboot|mkfs)\\b/', action: 'block', label: 'No system-level commands' },
      { id: id(), kind: 'tool', pattern: 'Bash', action: 'ask', label: 'Ask before running shell commands' },
      { id: id(), kind: 'tool', pattern: 'mcp__*', action: 'ask', label: 'Ask before using connectors' },
      { id: id(), kind: 'path', pattern: '**/.env*', action: 'block', label: 'Never touch .env files' },
    ],
    packs: [],
    connectors: [],
    templates: [],
    kits: [], skills: [], agents: [], hooks: [],
  };
}

interface State { workspace: Workspace; sessions: Session[] }

export function load(): State {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8')) as State;
    // Sessions that were running when the app stopped can be resumed, but are no longer running.
    for (const s of raw.sessions) {
      if (s.status === 'running' || s.status === 'needs_you') {
        s.status = 'idle';
        s.approvals = [];
        s.currentStep = 'Stopped when Invoke closed. Send a message to continue.';
      }
    }
    upgradeWorkspace(raw.workspace);
    return raw;
  } catch {
    return { workspace: upgradeWorkspace(defaultWorkspace()), sessions: [] };
  }
}

let timer: NodeJS.Timeout | undefined;
let latest: State | undefined;

/** Debounced, atomic save. */
export function save(state: State) {
  latest = state;
  if (timer) return;
  timer = setTimeout(flush, 250);
}

export function flush() {
  if (timer) clearTimeout(timer);
  timer = undefined;
  if (!latest) return;
  fs.mkdirSync(HOME, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(latest, null, 1));
  fs.renameSync(tmp, FILE);
}
