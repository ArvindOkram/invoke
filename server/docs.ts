import fs from 'node:fs';
import path from 'node:path';
import { isInside } from './guards.js';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', 'venv', '__pycache__']);
const DOC_EXT = /\.(md|markdown|mdx)$/i;

export interface DocEntry { path: string; size: number; mtime: number }

export function listDocs(folder: string): DocEntry[] {
  const out: DocEntry[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 6 || out.length >= 500) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.') && e.name !== '.github') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(full, depth + 1); }
      else if (DOC_EXT.test(e.name)) {
        try {
          const st = fs.statSync(full);
          out.push({ path: path.relative(folder, full), size: st.size, mtime: st.mtimeMs });
        } catch { /* gone */ }
      }
    }
  };
  walk(folder, 0);
  return out.sort((a, b) => b.mtime - a.mtime);
}

export function readDoc(folder: string, rel: string): string {
  if (!DOC_EXT.test(rel) || !isInside(folder, rel)) throw new Error('Only Markdown files inside the working folder can be opened');
  const full = path.resolve(folder, rel);
  const st = fs.statSync(full);
  if (st.size > 2_000_000) throw new Error('File is larger than 2 MB');
  return fs.readFileSync(full, 'utf8');
}

/** Watches working folders and reports changed Markdown files (debounced). */
export class DocWatcher {
  private watchers = new Map<string, fs.FSWatcher>();
  private timers = new Map<string, NodeJS.Timeout>();
  constructor(private onChange: (sessionId: string, rel: string) => void) {}

  watch(sessionId: string, folder: string) {
    if (this.watchers.has(sessionId)) return;
    try {
      const w = fs.watch(folder, { recursive: true }, (_e, file) => {
        if (!file || !DOC_EXT.test(String(file))) return;
        const rel = String(file);
        if (rel.split(path.sep).some(p => SKIP.has(p))) return;
        const k = sessionId + ':' + rel;
        clearTimeout(this.timers.get(k));
        this.timers.set(k, setTimeout(() => { this.timers.delete(k); this.onChange(sessionId, rel); }, 200));
      });
      w.on('error', () => this.unwatch(sessionId));
      this.watchers.set(sessionId, w);
    } catch { /* folder missing or not watchable */ }
  }

  unwatch(sessionId: string) {
    this.watchers.get(sessionId)?.close();
    this.watchers.delete(sessionId);
  }
}
