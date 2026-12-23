import fs from 'node:fs';
import path from 'node:path';
import type { ContextPack } from '../shared/types.js';

const TEXT = /\.(md|mdx|txt|csv|tsv|json|ya?ml|html?|xml|js|jsx|ts|tsx|py|rb|go|rs|java|kt|swift|sql|sh|css|scss|toml|ini|rst|tex)$/i;
const MAX_FILES = 2000;
const MAX_BYTES = 1_000_000;

/** Every readable text file in the knowledge's files and folders. */
export function knowledgeFiles(pack: ContextPack): string[] {
  const out: string[] = [];
  const walk = (p: string, depth: number) => {
    if (out.length >= MAX_FILES || depth > 8) return;
    let st: fs.Stats;
    try { st = fs.statSync(p); } catch { return; }
    if (st.isDirectory()) {
      for (const e of fs.readdirSync(p)) if (!e.startsWith('.') && e !== 'node_modules') walk(path.join(p, e), depth + 1);
    } else if (TEXT.test(p) && st.size <= MAX_BYTES) out.push(p);
  };
  for (const f of pack.files.filter(Boolean)) walk(f, 0);
  return out;
}

/** Simple keyword search: files ranked by how many query words they contain, with matching lines. */
export function searchKnowledge(packs: ContextPack[], query: string, limit = 8): string {
  const words = query.toLowerCase().split(/\W+/).filter(w => w.length > 2);
  if (!words.length) return 'Give a few keywords to search for.';
  const hits: { file: string; score: number; lines: string[] }[] = [];
  for (const pack of packs) {
    for (const file of knowledgeFiles(pack)) {
      const text = fs.readFileSync(file, 'utf8');
      const lower = text.toLowerCase();
      const score = words.reduce((n, w) => n + (lower.includes(w) ? 1 + Math.min(5, lower.split(w).length - 2) * 0.1 : 0), 0);
      if (!score) continue;
      const lines = text.split('\n').map((l, i) => ({ l, i })).filter(({ l }) => words.some(w => l.toLowerCase().includes(w))).slice(0, 4)
        .map(({ l, i }) => `  ${i + 1}: ${l.trim().slice(0, 200)}`);
      hits.push({ file: `${file} (${pack.name})`, score, lines });
    }
  }
  if (!hits.length) return `No matches for "${query}" in ${packs.map(p => p.name).join(', ')}.`;
  return hits.sort((a, b) => b.score - a.score).slice(0, limit).map(h => `${h.file}\n${h.lines.join('\n')}`).join('\n\n')
    + '\n\nOpen a file with the Read tool for the full text.';
}
