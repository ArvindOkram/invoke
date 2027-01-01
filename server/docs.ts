import fs from 'node:fs';
import path from 'node:path';
import { isInside } from './guards.js';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', 'venv', '__pycache__', 'coverage']);
const DOC_EXT = /\.(md|markdown|mdx)$/i;
/** Design files the Docs tab previews: vector art and web pages. */
const DESIGN_EXT = /\.(svg|html?)$/i;
const LISTED = /\.(md|markdown|mdx|svg|html?)$/i;
const MIME: Record<string, string> = {
  '.html': 'text/html', '.htm': 'text/html', '.svg': 'image/svg+xml', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
};

/**
 * A file inside the working folder, for previewing design files and the images, styles and fonts they use.
 * Hidden files and folders are never served, except .github, which the Docs tab lists.
 */
export function rawFile(folder: string, rel: string): { full: string; type: string } {
  const full = path.resolve(folder, rel);
  const type = MIME[path.extname(full).toLowerCase()];
  if (!isInside(folder, full) || path.relative(folder, full).split(path.sep).some(p => p.startsWith('.') && p !== '.github')) throw new Error('Only files inside the working folder can be previewed');
  if (!type) throw new Error('This file type cannot be previewed');
  if (!fs.statSync(full).isFile()) throw new Error('Not a file');
  return { full, type };
}

export interface DocEntry { path: string; size: number; mtime: number }

/** Docs and design files are capped separately, so a folder full of icons cannot push the Markdown docs out. */
const MAX_DOCS = 500, MAX_DESIGNS = 200;

export function listDocs(folder: string): DocEntry[] {
  const out: DocEntry[] = [];
  let docs = 0, designs = 0;
  const walk = (dir: string, depth: number) => {
    if (depth > 6 || (docs >= MAX_DOCS && designs >= MAX_DESIGNS)) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.') && e.name !== '.github') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(full, depth + 1); }
      else if (LISTED.test(e.name)) {
        const design = DESIGN_EXT.test(e.name);
        if (design ? designs >= MAX_DESIGNS : docs >= MAX_DOCS) continue;
        try {
          const st = fs.statSync(full);
          out.push({ path: path.relative(folder, full), size: st.size, mtime: st.mtimeMs });
          if (design) designs++; else docs++;
        } catch { /* gone */ }
      }
    }
  };
  walk(folder, 0);
  return out.sort((a, b) => b.mtime - a.mtime);
}

export function readDoc(folder: string, rel: string): string {
  if (!(DOC_EXT.test(rel) || DESIGN_EXT.test(rel)) || !isInside(folder, rel)) throw new Error('Only Markdown, SVG and HTML files inside the working folder can be opened');
  const full = path.resolve(folder, rel);
  const st = fs.statSync(full);
  if (st.size > 2_000_000) throw new Error('File is larger than 2 MB');
  return fs.readFileSync(full, 'utf8');
}

/** Watches working folders and reports changed docs and design files (debounced). */
export class DocWatcher {
  private watchers = new Map<string, fs.FSWatcher>();
  private timers = new Map<string, NodeJS.Timeout>();
  constructor(private onChange: (sessionId: string, rel: string) => void) {}

  watch(sessionId: string, folder: string) {
    if (this.watchers.has(sessionId)) return;
    try {
      const w = fs.watch(folder, { recursive: true }, (_e, file) => {
        if (!file || !LISTED.test(String(file))) return;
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
