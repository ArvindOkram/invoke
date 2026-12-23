import fs from 'node:fs';
import path from 'node:path';
import type { SkillDef } from '../shared/types.js';
import { HOME } from './store.js';

export const PLUGIN_NAME = 'invoke-session';
const ROOT = path.join(HOME, 'plugins');

const safe = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'skill';
export const skillName = (s: SkillDef) => safe(s.name);
export const qualifiedSkill = (s: SkillDef) => `${PLUGIN_NAME}:${skillName(s)}`;

/**
 * Writes the session's skills as a local Claude Code plugin and returns its folder.
 * Rewritten before every turn so edits in the library take effect on the next message.
 */
export function writeSkillPlugin(sessionId: string, skills: SkillDef[]): string | undefined {
  const dir = path.join(ROOT, sessionId);
  fs.rmSync(dir, { recursive: true, force: true });
  if (!skills.length) return undefined;
  fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({
    name: PLUGIN_NAME, version: '1.0.0', description: 'Skills Invoke enabled for this session', author: { name: 'Invoke' },
  }, null, 2));
  for (const s of skills) {
    const sd = path.join(dir, 'skills', skillName(s));
    fs.mkdirSync(sd, { recursive: true });
    const desc = s.description.replace(/\s+/g, ' ').trim();
    fs.writeFileSync(path.join(sd, 'SKILL.md'), `---\nname: ${skillName(s)}\ndescription: ${JSON.stringify(desc)}\n---\n\n${s.body.trim()}\n`);
    for (const f of s.files ?? []) {
      const target = path.resolve(sd, f.path);
      if (!target.startsWith(sd + path.sep)) continue; // keep helper files inside the skill folder
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, f.content);
    }
  }
  return dir;
}

export function dropSkillPlugin(sessionId: string) {
  fs.rmSync(path.join(ROOT, sessionId), { recursive: true, force: true });
}

const MAX_SKILL_FILES = 40;
const MAX_FILE_BYTES = 200_000;

/** Reads SKILL.md folders under a directory (such as ~/.claude/skills) so they can be imported. */
export function scanSkills(root: string): SkillDef[] {
  if (!fs.existsSync(root)) return [];
  const out: SkillDef[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const dir = path.join(root, entry.name);
    const md = path.join(dir, 'SKILL.md');
    if (!entry.isDirectory() || !fs.existsSync(md)) continue;
    const raw = fs.readFileSync(md, 'utf8');
    const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
    const field = (k: string) => fm?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1].trim().replace(/^["']|["']$/g, '');
    const files: { path: string; content: string }[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (files.length >= MAX_SKILL_FILES || e.name.startsWith('.') || e.name === 'node_modules') continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (p !== md && fs.statSync(p).size <= MAX_FILE_BYTES) files.push({ path: path.relative(dir, p), content: fs.readFileSync(p, 'utf8') });
      }
    };
    walk(dir);
    out.push({ id: '', name: field('name') || entry.name, description: field('description') || '', body: fm ? raw.slice(fm[0].length).trim() : raw.trim(), files });
  }
  return out;
}
