import path from 'node:path';
import type { GuardAction, GuardRule, Session, Workspace } from '../shared/types.js';

const READ_ONLY = new Set([
  'Read', 'Glob', 'Grep', 'LS', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet',
  'WebSearch', 'WebFetch', 'Task', 'Agent', 'ToolSearch', 'ListMcpResourcesTool', 'ReadMcpResourceTool',
]);
export const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
/** Orchestrator tools that act on other sessions; they always need approval unless allowed for the session. */
const INVOKE_ACTIONS = new Set(['mcp__invoke__create_session', 'mcp__invoke__send_to_session']);
const RANK: Record<GuardAction, number> = { allow: 0, ask: 1, block: 2 };

/** `specific`: an ask raised by a command or path rule or the folder boundary, which "Allow for session" does not answer. */
export interface Decision { action: GuardAction; reason: string; specific?: boolean }

function globToRegex(glob: string, pathMode: boolean): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
      else re += pathMode ? '[^/]*' : '.*';
    } else if (c === '?') re += '.';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', 'i');
}

function matchText(pattern: string, text: string): boolean {
  const m = pattern.match(/^\/(.*)\/([a-z]*)$/);
  if (m) {
    try { return new RegExp(m[1], m[2] || 'i').test(text); } catch { return false; }
  }
  return text.toLowerCase().includes(pattern.toLowerCase());
}

export function filePathsOf(input: unknown): string[] {
  if (!input || typeof input !== 'object') return [];
  const o = input as Record<string, unknown>;
  return ['file_path', 'path', 'notebook_path'].map(k => o[k]).filter((v): v is string => typeof v === 'string');
}

function ruleMatches(rule: GuardRule, toolName: string, input: unknown, folder: string): boolean {
  if (rule.kind === 'tool') return globToRegex(rule.pattern, false).test(toolName);
  if (rule.kind === 'bash') {
    if (toolName !== 'Bash') return false;
    const cmd = String((input as { command?: unknown })?.command ?? '');
    return matchText(rule.pattern, cmd);
  }
  // path rules: match absolute path and path relative to the folder
  const re = globToRegex(rule.pattern, true);
  return filePathsOf(input).some(p => {
    const abs = path.resolve(folder, p);
    return re.test(abs) || re.test(path.relative(folder, abs));
  });
}

export function isInside(folder: string, p: string): boolean {
  const rel = path.relative(folder, path.resolve(folder, p));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Decide what to do with a tool call. Workspace and session rules are combined and the most
 * restrictive match wins, so a session can tighten workspace guards but never loosen them.
 */
export function evaluate(toolName: string, input: unknown, session: Session, ws: Workspace, extraReadDirs: string[] = []): Decision {
  if (INVOKE_ACTIONS.has(toolName)) {
    return session.sessionAllow.includes(toolName)
      ? { action: 'allow', reason: 'You allowed this tool for the session' }
      : { action: 'ask', reason: 'Orchestrator actions on other sessions need your approval' };
  }
  if (toolName.startsWith('mcp__invoke__')) return { action: 'allow', reason: 'Invoke built-in tool' };

  let best: Decision | undefined;
  // Whether an "ask" came from something more specific than "ask before this tool" (a command, a path, the folder boundary).
  let specificAsk = false;
  const consider = (d: Decision, specific = true) => {
    if (d.action === 'ask' && specific) specificAsk = true;
    if (!best || RANK[d.action] > RANK[best.action]) best = d;
  };

  for (const r of ws.guards) if (ruleMatches(r, toolName, input, session.folder)) consider({ action: r.action, reason: `Workspace rule: ${r.label || r.pattern}` }, r.kind !== 'tool');
  for (const r of session.guards) if (ruleMatches(r, toolName, input, session.folder)) consider({ action: r.action, reason: `Session rule: ${r.label || r.pattern}` }, r.kind !== 'tool');

  // Working-folder confinement for file tools.
  for (const p of filePathsOf(input)) {
    const inside = isInside(session.folder, p) || extraReadDirs.some(d => isInside(d, p));
    if (!inside) {
      if (WRITE_TOOLS.has(toolName)) consider({ action: 'block', reason: `Writes outside the working folder are blocked (${p})` });
      else consider({ action: 'ask', reason: `Reads outside the working folder need approval (${p})` });
    }
  }

  if (!best) {
    best = READ_ONLY.has(toolName) || WRITE_TOOLS.has(toolName)
      ? { action: 'allow', reason: 'Default: allowed inside the working folder' }
      : { action: 'ask', reason: 'Default: ask before this tool runs' };
  }
  // "Allow for session" answers the general "ask before this tool" question; specific rules (a command, a path) still ask.
  const decided: Decision = best;
  if (decided.action === 'ask' && !specificAsk && session.sessionAllow.includes(toolName)) {
    return { action: 'allow', reason: 'You allowed this tool for the session' };
  }
  return decided.action === 'ask' && specificAsk ? { ...decided, specific: true } : decided;
}

/** One-line, plain-language description of a tool call. */
export function describeTool(name: string, input: unknown, folder: string): string {
  const o = (input ?? {}) as Record<string, unknown>;
  const rel = (p: unknown) => (typeof p === 'string' ? (isInside(folder, p) ? path.relative(folder, path.resolve(folder, p)) || '.' : p) : '');
  switch (name) {
    case 'Read': return `Read ${rel(o.file_path)}`;
    case 'Write': return `Wrote ${rel(o.file_path)}`;
    case 'Edit': case 'MultiEdit': return `Edited ${rel(o.file_path)}`;
    case 'NotebookEdit': return `Edited notebook ${rel(o.notebook_path)}`;
    case 'Bash': return `Ran: ${String(o.command ?? '').slice(0, 120)}`;
    case 'Glob': return `Listed files matching ${String(o.pattern ?? '')}`;
    case 'Grep': return `Searched for "${String(o.pattern ?? '')}"`;
    case 'WebSearch': return `Searched the web for "${String(o.query ?? '')}"`;
    case 'WebFetch': return `Opened ${String(o.url ?? '')}`;
    case 'TodoWrite': case 'TaskCreate': case 'TaskUpdate': return 'Updated the checklist';
    case 'Task': case 'Agent': return `Started a helper: ${String(o.description ?? '')}`;
    case 'ExitPlanMode': return 'Plan ready for your approval';
    case 'mcp__invoke__create_session': return `Create session "${String(o.name ?? '')}"`;
    case 'mcp__invoke__send_to_session': return `Send a message to session ${String(o.session ?? '')}`;
    case 'mcp__invoke__read_session': return `Read session ${String(o.session ?? '')}`;
    case 'mcp__invoke__list_sessions': return 'Listed sessions';
    default: {
      const m = name.match(/^mcp__(.+?)__(.+)$/);
      if (m) return `Used ${m[1]}: ${m[2].replace(/_/g, ' ')}`;
      return `Used ${name}`;
    }
  }
}
