import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './store.js';

const FILE = path.join(HOME, 'audit.jsonl');
const TAIL_BYTES = 4 * 1024 * 1024;

export interface AuditEntry {
  ts: number;
  sessionId: string;
  session: string;
  event: 'session_created' | 'session_deleted' | 'message' | 'tool_allowed' | 'tool_blocked' | 'tool_asked' | 'approval' | 'tool_done' | 'turn_end' | 'rewind' | 'budget_stop' | 'hook' | 'plan_review';
  tool?: string;
  summary?: string;
  decision?: string;
  reason?: string;
  costUsd?: number;
}

/** Append-only record of what every session did and who decided. One JSON object per line. */
export function audit(e: Omit<AuditEntry, 'ts'>) {
  try {
    fs.mkdirSync(HOME, { recursive: true });
    fs.appendFileSync(FILE, JSON.stringify({ ts: Date.now(), ...e }) + '\n');
  } catch (err) {
    console.warn('[invoke] audit write failed:', err);
  }
}

/** Newest first. Reads only the end of the file, so very old entries drop off the view (not the file). */
export function readAudit(sessionId?: string, limit = 300): AuditEntry[] {
  if (!fs.existsSync(FILE)) return [];
  const size = fs.statSync(FILE).size;
  const start = Math.max(0, size - TAIL_BYTES);
  const fd = fs.openSync(FILE, 'r');
  const buf = Buffer.alloc(size - start);
  fs.readSync(fd, buf, 0, buf.length, start);
  fs.closeSync(fd);
  const lines = buf.toString('utf8').split('\n');
  if (start > 0) lines.shift(); // first line may be cut
  const out: AuditEntry[] = [];
  for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
    if (!lines[i]) continue;
    try {
      const e = JSON.parse(lines[i]) as AuditEntry;
      if (!sessionId || e.sessionId === sessionId) out.push(e);
    } catch { /* skip a torn line */ }
  }
  return out;
}
