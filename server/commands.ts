import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SkillDef, SlashCommand } from '../shared/types.js';

/** Commands Invoke handles itself or passes to the SDK as they are. */
export const RESERVED = new Set(['compact', 'link-chat']);
export const CMD_RE = /^\/([\w:-]+)(?:\s+([\s\S]*))?$/;

/** Commands Invoke answers itself, without a model call. */
export const BUILTIN_COMMANDS: SlashCommand[] = [
  { name: 'help', description: 'List the commands you can use here', source: 'builtin' },
  { name: 'mcp', description: 'Show this session\'s connectors (MCP servers) and their status', source: 'builtin' },
  { name: 'model', description: 'Show or change the model', hint: '[sonnet|opus|haiku|fable]', source: 'builtin' },
  { name: 'mode', description: 'Show or change the mode', hint: '[default|acceptEdits|plan]', source: 'builtin' },
  { name: 'plan', description: 'Turn plan mode on', source: 'builtin' },
  { name: 'effort', description: 'Show or change the thinking effort', hint: '[low|medium|high|xhigh|max|auto]', source: 'builtin' },
  { name: 'cost', description: 'Show what this session has cost so far', source: 'builtin' },
  { name: 'context', description: 'Show how full the context window is', source: 'builtin' },
  { name: 'status', description: 'Show the session\'s folder, model, mode and limits', source: 'builtin' },
  { name: 'skills', description: 'List the skills this session can use', source: 'builtin' },
  { name: 'agents', description: 'List the agents this session can use', source: 'builtin' },
  { name: 'hooks', description: 'List the hooks that run in this session', source: 'builtin' },
  { name: 'clear', description: 'Start a fresh conversation; the messages stay visible but Claude forgets them', source: 'builtin' },
];
const BUILTIN_NAMES = new Set(BUILTIN_COMMANDS.map(c => c.name));
interface Found extends SlashCommand { body: string }

function frontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: {}, body: raw };
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
  }
  return { meta, body: raw.slice(m[0].length) };
}

/** Markdown files under a commands folder; a file in a subfolder is named "sub:file". */
function scan(dir: string, source: SlashCommand['source']): Found[] {
  const out: Found[] = [];
  const walk = (d: string, prefix: string, depth: number) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory() && depth < 3) walk(path.join(d, e.name), `${prefix}${e.name}:`, depth + 1);
      else if (e.isFile() && e.name.endsWith('.md')) {
        try {
          const { meta, body } = frontmatter(fs.readFileSync(path.join(d, e.name), 'utf8'));
          out.push({ name: prefix + e.name.slice(0, -3), description: meta.description ?? '', hint: meta['argument-hint'], source, body });
        } catch { /* unreadable file */ }
      }
    }
  };
  walk(dir, '', 0);
  return out;
}

/** The folder's commands first, then the user's own, then the session's skills. The first of each name wins. */
function all(folder: string, skills: SkillDef[]): Found[] {
  const list = [
    ...scan(path.join(folder, '.claude', 'commands'), 'project'),
    ...scan(path.join(os.homedir(), '.claude', 'commands'), 'user'),
    ...skills.map((k): Found => ({ name: k.name, description: k.description, source: 'skill', body: k.body })),
  ];
  const seen = new Set<string>();
  return list.filter(c => !RESERVED.has(c.name) && !BUILTIN_NAMES.has(c.name) && !seen.has(c.name) && !!seen.add(c.name));
}

export function listCommands(folder: string, skills: SkillDef[], sdk: string[] = []): SlashCommand[] {
  const own = all(folder, skills).map(({ body: _body, ...c }) => c);
  const taken = new Set([...RESERVED, ...BUILTIN_NAMES, ...own.map(c => c.name)]);
  const fromSdk = sdk.filter(n => !taken.has(n)).map((name): SlashCommand => ({ name, description: name.startsWith('mcp__') ? 'Connector prompt' : 'Built-in command', source: 'sdk' }));
  return [...BUILTIN_COMMANDS, ...own, ...fromSdk];
}

/**
 * Turns "/name args" into the command's full prompt, so it works on any model and without loading project settings.
 * Returns undefined when the text is not a known command.
 */
export function expandCommand(text: string, folder: string, skills: SkillDef[]): { name: string; prompt: string } | undefined {
  const m = text.trim().match(CMD_RE);
  if (!m) return undefined;
  const cmd = all(folder, skills).find(c => c.name === m[1]);
  if (!cmd) return undefined;
  const args = (m[2] ?? '').trim();
  if (cmd.source === 'skill') {
    return { name: cmd.name, prompt: `Follow the "${cmd.name}" skill for this request.\n\n<skill name="${cmd.name}">\n${cmd.body.trim()}\n</skill>${args ? `\n\n${args}` : ''}` };
  }
  const parts = args.split(/\s+/).filter(Boolean);
  const usesArgs = /\$ARGUMENTS|\$[1-9]/.test(cmd.body);
  let body = cmd.body.replace(/\$ARGUMENTS/g, args).replace(/\$([1-9])/g, (_, n) => parts[Number(n) - 1] ?? '');
  if (args && !usesArgs) body += `\n\n${args}`;
  return { name: cmd.name, prompt: body.trim() };
}
