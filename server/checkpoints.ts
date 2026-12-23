import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './store.js';

/**
 * File checkpoints. Before a session's file tool changes a file for the first time in a turn,
 * Invoke copies the file (or notes that it did not exist). Rewinding to a message restores every
 * file changed from that turn on. Changes made through shell commands are not tracked.
 */
const ROOT = path.join(HOME, 'checkpoints');

interface Entry { path: string; existed: boolean; copy?: string }

const dirOf = (sessionId: string, turnId: string) => path.join(ROOT, sessionId, turnId);
const manifestOf = (dir: string) => path.join(dir, 'manifest.json');

function readManifest(dir: string): Entry[] {
  try { return JSON.parse(fs.readFileSync(manifestOf(dir), 'utf8')) as Entry[]; } catch { return []; }
}

/** Saves a file's state before this turn first touches it. Returns true when a new snapshot was taken. */
export function snapshot(sessionId: string, turnId: string, absPath: string): boolean {
  const dir = dirOf(sessionId, turnId);
  const entries = readManifest(dir);
  if (entries.some(e => e.path === absPath)) return false;
  fs.mkdirSync(dir, { recursive: true });
  const existed = fs.existsSync(absPath) && fs.statSync(absPath).isFile();
  const entry: Entry = { path: absPath, existed };
  if (existed) {
    entry.copy = `${entries.length}.bak`;
    fs.copyFileSync(absPath, path.join(dir, entry.copy));
  }
  entries.push(entry);
  fs.writeFileSync(manifestOf(dir), JSON.stringify(entries, null, 1));
  return true;
}

/**
 * Restores files to how they were before the first of `turnIds` ran. Pass turns oldest first.
 * Each turn's snapshots are applied newest turn first, so the oldest turn's copy wins.
 */
export function rewind(sessionId: string, turnIds: string[]): string[] {
  const restored = new Set<string>();
  for (const turnId of [...turnIds].reverse()) {
    const dir = dirOf(sessionId, turnId);
    for (const e of readManifest(dir)) {
      if (e.existed && e.copy) {
        fs.mkdirSync(path.dirname(e.path), { recursive: true });
        fs.copyFileSync(path.join(dir, e.copy), e.path);
      } else if (fs.existsSync(e.path)) {
        fs.rmSync(e.path, { force: true });
      }
      restored.add(e.path);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return [...restored];
}

export function dropCheckpoints(sessionId: string) {
  fs.rmSync(path.join(ROOT, sessionId), { recursive: true, force: true });
}
