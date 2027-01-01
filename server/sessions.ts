import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { createSdkMcpServer, tool, type McpServerConfig, type SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk';
import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import { MODELS, REVIEW_MODEL } from '../shared/types.js';
import type { AgentDef, Approval, ChatItem, Effort, GuardRule, Kit, PermissionMode, PlanReview, ServerEvent, Session, SessionMeta, SessionStatus, SkillDef, Todo, TokenUsage, Workspace } from '../shared/types.js';
import { describeTool, evaluate, filePathsOf, isInside, WRITE_TOOLS } from './guards.js';
import { quickTitle, type Engine, type EngineEvent } from './engine.js';
import { HOME, id, save } from './store.js';
import { DocWatcher } from './docs.js';
import { audit } from './audit.js';
import { dropCheckpoints, rewind, snapshot } from './checkpoints.js';
import { HookSet } from './hooks.js';
import { dropSkillPlugin, qualifiedSkill, skillName, writeSkillPlugin } from './kitfiles.js';
import { searchKnowledge } from './knowledge.js';
import { renderPreview } from './preview.js';
import { CMD_RE, expandCommand, listCommands, RESERVED } from './commands.js';

export class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

interface Running {
  abort: AbortController;
  approvals: Map<string, (d: { allow: boolean; message: string }) => void>;
  streamItem?: ChatItem;
  tools: Map<string, ChatItem>;
}

const LINK_RE = /^[ \t]*\/link-chat[ \t]+(.+?)[ \t]*$/gim;
const MODES: PermissionMode[] = ['default', 'acceptEdits', 'plan'];
const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const ATTACH_ROOT = path.join(HOME, 'attachments');

const zeroTokens = (): TokenUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const sumTokens = (t?: TokenUsage) => t ? t.input + t.output + t.cacheRead + t.cacheWrite : 0;
const shortModel = (m: string) => m.replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/^./, c => c.toUpperCase());

export interface Limits {
  permissionMode?: PermissionMode; effort?: Effort | null; budgetUsd?: number | null; maxTurns?: number | null;
  loadProjectSettings?: boolean; orchestrator?: boolean;
}

export interface CreateInput extends Limits {
  name?: string; folder: string; model?: string; kitId?: string; templateId?: string; instructions?: string;
  packIds?: string[]; connectorIds?: string[]; skillIds?: string[]; agentIds?: string[]; hookIds?: string[]; createFolder?: boolean;
  /** Overrides the kit's plan reviewers; an empty list turns plan review off. */
  planReviewerIds?: string[];
}

export type UpdateInput = Limits & Partial<Pick<Session, 'name' | 'model' | 'instructions' | 'guards' | 'packIds' | 'connectorIds' | 'skillIds' | 'agentIds' | 'hookIds' | 'archived'>>;

const union = (...lists: (string[] | undefined)[]) => [...new Set(lists.flatMap(l => l ?? []))];

export class SessionManager {
  private running = new Map<string, Running>();
  readonly docs: DocWatcher;

  constructor(
    public workspace: Workspace,
    public sessions: Session[],
    private engine: Engine,
    private broadcast: (ev: ServerEvent) => void,
  ) {
    this.docs = new DocWatcher((sessionId, p) => this.broadcast({ type: 'docs_changed', sessionId, path: p }));
    for (const s of sessions) if (!s.archived) this.docs.watch(s.id, s.folder);
  }

  // ---------- helpers ----------
  get(sessionId: string): Session {
    const s = this.sessions.find(x => x.id === sessionId);
    if (!s) throw new HttpError(404, 'Session not found');
    return s;
  }

  private persist() { save({ workspace: this.workspace, sessions: this.sessions }); }

  private meta(s: Session): SessionMeta { const { messages: _m, ...rest } = s; return rest; }

  private touch(s: Session) {
    s.updatedAt = Date.now();
    this.broadcast({ type: 'session', session: this.meta(s) });
    this.persist();
  }

  private pushItem(s: Session, item: Omit<ChatItem, 'id' | 'ts'> & Partial<Pick<ChatItem, 'id'>>): ChatItem {
    const full: ChatItem = { id: item.id ?? id(), ts: Date.now(), ...item };
    s.messages.push(full);
    this.broadcast({ type: 'item', sessionId: s.id, item: full });
    this.persist();
    return full;
  }

  private updateItem(s: Session, item: ChatItem) {
    this.broadcast({ type: 'item', sessionId: s.id, item });
    this.persist();
  }

  /** Accepts invoke://session/<id>, a URL ending in #/s/<id>, a bare id, or a session name. */
  resolveLink(link: string): Session | undefined {
    const m = link.match(/(?:invoke:\/\/session\/|#\/s\/)([\w-]+)/);
    const key = (m ? m[1] : link).trim().toLowerCase();
    return this.sessions.find(s => s.id.toLowerCase() === key)
      ?? this.sessions.find(s => s.name.toLowerCase() === key || slug(s.name) === key);
  }

  transcript(s: Session, last = 40, maxChars = 12000): string {
    const lines = s.messages.slice(-last).filter(m => !m.stats).map(m => {
      if (m.role === 'tool') return `[tool] ${m.tool?.summary ?? m.text}`;
      if (m.role === 'context') return `[shared context] ${m.text}`;
      return `${m.role === 'user' ? 'User' : m.role === 'assistant' ? 'Assistant' : 'Note'}: ${m.text}`;
    });
    const text = lines.join('\n\n');
    return text.length > maxChars ? '…' + text.slice(-maxChars) : text;
  }

  // ---------- CRUD ----------
  create(input: CreateInput): Session {
    const name = input.name?.trim() || 'New chat';
    if (!input.folder?.trim()) throw new HttpError(400, 'A working folder is required');
    const folder = path.resolve(input.folder.trim().replace(/^~(?=$|\/)/, process.env.HOME || '~'));
    if (!fs.existsSync(folder)) {
      if (!input.createFolder) throw new HttpError(400, `Folder does not exist: ${folder}`);
      fs.mkdirSync(folder, { recursive: true });
    }
    if (!fs.statSync(folder).isDirectory()) throw new HttpError(400, `Not a folder: ${folder}`);
    const kit: Kit | undefined = this.workspace.kits.find(k => k.id === (input.kitId ?? input.templateId));
    const now = Date.now();
    const s: Session = {
      id: id(), name, autoName: !input.name?.trim(), folder,
      model: input.model || kit?.model || this.workspace.defaultModel,
      kitId: kit?.id,
      instructions: input.instructions ?? kit?.instructions ?? '',
      guards: (kit?.guards ?? []).map(g => ({ ...g, id: id() })),
      packIds: union(kit?.packIds, input.packIds), connectorIds: union(kit?.connectorIds, input.connectorIds),
      skillIds: union(input.skillIds ?? kit?.skillIds), agentIds: union(input.agentIds ?? kit?.agentIds), hookIds: union(input.hookIds ?? kit?.hookIds),
      linkedSessionIds: [],
      status: 'idle', todos: [], messages: [], approvals: [], sessionAllow: [], contextInbox: [],
      connectorStatus: {}, costUsd: 0, tokens: zeroTokens(), turns: 0, createdAt: now, updatedAt: now,
      permissionMode: kit?.permissionMode ?? 'default', queue: [],
      planReviewerIds: input.planReviewerIds ?? kit?.planReviewerIds ?? [], reviewModel: kit?.reviewModel,
    };
    applyLimits(s, input);
    this.sessions.unshift(s);
    this.docs.watch(s.id, s.folder);
    this.broadcast({ type: 'session', session: this.meta(s) });
    this.persist();
    audit({ sessionId: s.id, session: s.name, event: 'session_created', summary: `${s.folder} · ${s.model} · ${s.permissionMode}` });
    return s;
  }

  update(sessionId: string, patch: UpdateInput) {
    const s = this.get(sessionId);
    if (patch.name?.trim()) { s.name = patch.name.trim(); s.autoName = false; }
    if (patch.model) s.model = patch.model;
    if (patch.instructions !== undefined) s.instructions = patch.instructions;
    if (patch.guards) s.guards = sanitizeGuards(patch.guards);
    if (patch.packIds) s.packIds = patch.packIds;
    if (patch.connectorIds) s.connectorIds = patch.connectorIds;
    if (patch.skillIds) s.skillIds = patch.skillIds;
    if (patch.agentIds) s.agentIds = patch.agentIds;
    if (patch.hookIds) s.hookIds = patch.hookIds;
    applyLimits(s, patch);
    if (patch.archived !== undefined) {
      s.archived = patch.archived;
      if (s.archived) { this.stop(s.id); this.docs.unwatch(s.id); } else this.docs.watch(s.id, s.folder);
    }
    this.touch(s);
    return s;
  }

  delete(sessionId: string) {
    const s = this.get(sessionId);
    this.stop(sessionId);
    this.docs.unwatch(sessionId);
    this.sessions = this.sessions.filter(x => x.id !== sessionId);
    for (const x of this.sessions) x.linkedSessionIds = x.linkedSessionIds.filter(y => y !== sessionId);
    dropCheckpoints(sessionId);
    dropSkillPlugin(sessionId);
    fs.rmSync(path.join(ATTACH_ROOT, sessionId), { recursive: true, force: true });
    this.broadcast({ type: 'session_deleted', sessionId });
    this.persist();
    audit({ sessionId, session: s.name, event: 'session_deleted' });
  }

  setWorkspace(ws: Partial<Workspace>) {
    if (ws.rules !== undefined) this.workspace.rules = ws.rules;
    if (ws.defaultModel) this.workspace.defaultModel = ws.defaultModel;
    if (ws.guards) this.workspace.guards = sanitizeGuards(ws.guards);
    if (ws.packs) this.workspace.packs = ws.packs.map(p => ({ id: p.id || id(), name: p.name || 'Untitled pack', notes: p.notes || '', files: (p.files || []).filter(Boolean) }));
    if (ws.connectors) this.workspace.connectors = cleanConnectors(ws.connectors);
    if (ws.templates) this.workspace.templates = ws.templates;
    // Remember built-ins the user removed so upgrades do not bring them back.
    const dismissed = new Set(this.workspace.dismissed ?? []);
    const track = <T extends { id: string; builtin?: boolean }>(before: T[], after: T[] | undefined) => {
      if (!after) return before;
      const keep = new Set(after.map(x => x.id));
      for (const b of before) if (b.builtin && !keep.has(b.id)) dismissed.add(b.id);
      return after;
    };
    this.workspace.skills = track(this.workspace.skills, ws.skills?.map(cleanSkill));
    this.workspace.agents = track(this.workspace.agents, ws.agents?.map(a => ({ ...a, id: a.id || id(), name: slug(a.name) || 'agent', tools: a.tools?.filter(Boolean) })));
    this.workspace.hooks = track(this.workspace.hooks, ws.hooks?.map(h => ({ ...h, id: h.id || id(), name: h.name?.trim() || 'Hook', onFail: (['feedback', 'block', 'ignore'] as const).includes(h.onFail) ? h.onFail : 'feedback' })));
    this.workspace.kits = track(this.workspace.kits, ws.kits?.map(k => ({ ...k, id: k.id || id(), name: k.name?.trim() || 'Kit', guards: sanitizeGuards(k.guards ?? []) })));
    this.workspace.dismissed = [...dismissed];
    this.broadcast({ type: 'workspace', workspace: this.workspace });
    this.persist();
  }

  // ---------- state: fork, rewind, export, attachments ----------
  /** A new session with the same setup and history. Its first message branches the conversation. */
  fork(sessionId: string): Session {
    const src = this.get(sessionId);
    const now = Date.now();
    const s: Session = {
      ...structuredClone(src),
      id: id(), name: `${src.name} (fork)`, autoName: false,
      status: 'idle', currentStep: undefined, error: undefined, approvals: [], queue: [], contextInbox: [],
      linkedSessionIds: [], archived: false, forkNext: !!src.sdkSessionId,
      messages: src.messages.map(m => ({ ...structuredClone(m), checkpoint: undefined })),
      createdAt: now, updatedAt: now,
    };
    this.sessions.unshift(s);
    this.docs.watch(s.id, s.folder);
    this.pushItem(s, { role: 'system', text: `Forked from "${src.name}". New messages here do not change the original.` });
    this.broadcast({ type: 'session', session: this.meta(s) });
    audit({ sessionId: s.id, session: s.name, event: 'session_created', summary: `Fork of ${src.id}` });
    return s;
  }

  /** Puts files back the way they were before the given user message. The conversation itself stays. */
  rewindTo(sessionId: string, itemId: string) {
    const s = this.get(sessionId);
    if (this.running.has(s.id)) throw new HttpError(409, 'Stop the session before rewinding files.');
    const from = s.messages.findIndex(m => m.id === itemId);
    if (from === -1) throw new HttpError(404, 'Message not found');
    const turns = s.messages.slice(from).filter(m => m.role === 'user' && m.checkpoint);
    if (!turns.length) throw new HttpError(400, 'No file changes were recorded from this message on.');
    const files = rewind(s.id, turns.map(t => t.id));
    for (const t of turns) { t.checkpoint = false; this.updateItem(s, t); }
    const list = files.map(f => `- ${isInside(s.folder, f) ? path.relative(s.folder, f) : f}`).join('\n');
    this.pushItem(s, { role: 'system', text: `Rewound ${files.length} file${files.length === 1 ? '' : 's'} to before that message:\n${list}\n\nTell Claude the files were restored if you continue this chat.` });
    audit({ sessionId: s.id, session: s.name, event: 'rewind', summary: files.join(', ') });
    return { files };
  }

  exportSession(sessionId: string, format: 'md' | 'json'): { filename: string; body: string } {
    const s = this.get(sessionId);
    const base = slug(s.name) || s.id;
    if (format === 'json') return { filename: `${base}.json`, body: JSON.stringify(s, null, 2) };
    const lines = [
      `# ${s.name}`, '',
      `- Folder: \`${s.folder}\``,
      `- Model: ${s.model}`,
      `- Cost: $${s.costUsd.toFixed(4)} · ${sumTokens(s.tokens).toLocaleString()} tokens · ${s.turns} turns`,
      `- Exported: ${new Date().toISOString()}`, '',
    ];
    for (const m of s.messages) {
      const when = new Date(m.ts).toLocaleString();
      if (m.role === 'user') lines.push(`## You · ${when}`, '', m.text, '');
      else if (m.role === 'assistant') lines.push(`## Claude · ${when}`, '', m.text, '');
      else if (m.role === 'tool' && m.tool) lines.push(`> 🔧 ${m.tool.summary} (${m.tool.status})`, '');
      else if (m.stats) lines.push(`> ⏱ ${(m.stats.durationMs / 1000).toFixed(1)}s · ${m.stats.tokens.toLocaleString()} tokens · $${m.stats.costUsd.toFixed(4)}`, '');
      else lines.push(`> ${m.text.replace(/\n/g, '\n> ')}`, '');
    }
    return { filename: `${base}.md`, body: lines.join('\n') };
  }

  saveExport(sessionId: string, format: 'md' | 'json', folder: string) {
    if (!folder || !fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new HttpError(400, `Not a folder: ${folder}`);
    const { filename, body } = this.exportSession(sessionId, format);
    let file = path.join(folder, filename);
    for (let n = 2; fs.existsSync(file); n++) file = path.join(folder, filename.replace(/(\.\w+)$/, `-${n}$1`));
    fs.writeFileSync(file, body);
    return { path: file };
  }

  /** Stores an uploaded file where the session can read it. Returns the path to mention in the message. */
  saveAttachment(sessionId: string, name: string, base64: string) {
    this.get(sessionId);
    const clean = path.basename(String(name || 'file')).replace(/[^\w.\- ]/g, '_').slice(0, 120) || 'file';
    const dir = path.join(ATTACH_ROOT, sessionId);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${id()}-${clean}`);
    fs.writeFileSync(file, Buffer.from(String(base64), 'base64'));
    return { path: file, name: clean };
  }

  // ---------- linking and sharing ----------
  link(a: string, b: string) {
    if (a === b) throw new HttpError(400, 'A session cannot link to itself');
    const sa = this.get(a), sb = this.get(b);
    if (!sa.linkedSessionIds.includes(b)) sa.linkedSessionIds.push(b);
    if (!sb.linkedSessionIds.includes(a)) sb.linkedSessionIds.push(a);
    this.touch(sa); this.touch(sb);
  }

  unlink(a: string, b: string) {
    const sa = this.get(a), sb = this.get(b);
    sa.linkedSessionIds = sa.linkedSessionIds.filter(x => x !== b);
    sb.linkedSessionIds = sb.linkedSessionIds.filter(x => x !== a);
    this.touch(sa); this.touch(sb);
  }

  /** Copies context from one session into another's inbox; it goes out with the target's next prompt. */
  async share(sourceId: string, targetId: string, mode: 'summary' | 'last' | 'transcript' | 'doc', docText?: string, docPath?: string) {
    const src = this.get(sourceId), dst = this.get(targetId);
    if (sourceId === targetId) throw new HttpError(400, 'Pick a different session');
    let text: string;
    if (mode === 'summary') text = await this.engine.summarize(this.transcript(src, 80, 40000), src.model);
    else if (mode === 'last') text = [...src.messages].reverse().find(m => m.role === 'assistant')?.text ?? '';
    else if (mode === 'doc') text = `File ${docPath} from ${src.folder}:\n\n${docText ?? ''}`;
    else text = this.transcript(src);
    if (!text.trim()) throw new HttpError(400, 'Nothing to share yet');
    dst.contextInbox.push({ sourceSessionId: src.id, text });
    this.pushItem(dst, {
      role: 'context', sourceSessionId: src.id,
      text: `Context from "${src.name}" (${mode === 'summary' ? 'summary' : mode === 'last' ? 'last reply' : mode === 'doc' ? docPath : 'recent messages'}). It will be sent with your next message.\n\n${text}`,
    });
    this.touch(dst);
  }

  async handoff(sourceId: string, targetId: string, itemId?: string) {
    const src = this.get(sourceId);
    const item = itemId ? src.messages.find(m => m.id === itemId) : [...src.messages].reverse().find(m => m.role === 'assistant');
    if (!item?.text) throw new HttpError(400, 'Nothing to hand off');
    await this.send(targetId, `Handoff from session "${src.name}":\n\n${item.text}`);
  }

  // ---------- orchestration and evals ----------
  /** Runs one of this session's messages again in new sessions, one per model, to compare answers. */
  compare(sessionId: string, itemId: string, models: string[], mode: PermissionMode) {
    const src = this.get(sessionId);
    const item = src.messages.find(m => m.id === itemId && m.role === 'user');
    if (!item) throw new HttpError(404, 'Pick one of your messages to compare');
    const picked = [...new Set(models)].filter(Boolean);
    if (!picked.length) throw new HttpError(400, 'Pick at least one model');
    const created = picked.map(model => {
      const s = this.create({
        name: `${quickTitle(item.text)} · ${shortModel(model)}`, folder: src.folder, model,
        instructions: src.instructions, packIds: src.packIds, connectorIds: src.connectorIds,
        permissionMode: mode, effort: src.effort, maxTurns: src.maxTurns, budgetUsd: src.budgetUsd, loadProjectSettings: src.loadProjectSettings,
        kitId: src.kitId, skillIds: src.skillIds ?? [], agentIds: src.agentIds ?? [], hookIds: src.hookIds ?? [],
        planReviewerIds: [], // comparing answers; reviewing every copy's plan would multiply the cost
      });
      s.guards = structuredClone(src.guards);
      void this.send(s.id, item.text).catch(() => {});
      return s.id;
    });
    return { sessionIds: created };
  }

  removeQueued(sessionId: string, queuedId: string) {
    const s = this.get(sessionId);
    s.queue = (s.queue ?? []).filter(q => q.id !== queuedId);
    this.touch(s);
  }

  // ---------- running ----------
  /** Sends a message, or queues it while the session is working. */
  async send(sessionId: string, rawText: string): Promise<{ queued: boolean }> {
    const s = this.get(sessionId);
    if (!rawText.trim()) throw new HttpError(400, 'Message is empty');
    // Commands Invoke answers itself run at once, even mid-turn, and never reach the model.
    const cmd = rawText.trim().match(CMD_RE);
    const reply = cmd ? this.localCommand(s, cmd[1], (cmd[2] ?? '').trim()) : undefined;
    if (reply !== undefined) {
      this.pushItem(s, { role: 'user', text: rawText.trim() });
      this.pushItem(s, { role: 'system', text: reply, commandOutput: true });
      this.touch(s);
      return { queued: false };
    }
    if (this.running.has(s.id)) {
      (s.queue ??= []).push({ id: id(), text: rawText.trim(), ts: Date.now() });
      this.touch(s);
      return { queued: true };
    }
    this.start(s, rawText);
    return { queued: false };
  }

  private skillsFor(s: Session) { return this.workspace.skills.filter(k => s.skillIds?.includes(k.id)); }

  /** The "/" commands this session's composer can offer. */
  commands(sessionId: string) {
    const s = this.get(sessionId);
    return listCommands(s.folder, this.skillsFor(s), s.sdkCommands);
  }

  /** Answers a built-in "/" command, or returns undefined when the message should go to the model. */
  private localCommand(s: Session, name: string, arg: string): string | undefined {
    const list = (items: { name: string; description?: string }[], none: string) =>
      items.length ? items.map(i => `- **${i.name}**${i.description ? `: ${i.description}` : ''}`).join('\n') : none;
    const on = <T extends { id: string }>(all: T[], ids?: string[]) => all.filter(x => ids?.includes(x.id));
    switch (name) {
      case 'help': {
        const cmds = this.commands(s.id);
        const group = (title: string, src: string[]) => {
          const g = cmds.filter(c => src.includes(c.source));
          return g.length ? `**${title}**\n${g.map(c => `- \`/${c.name}${c.hint ? ` ${c.hint}` : ''}\`${c.description ? `: ${c.description}` : ''}`).join('\n')}` : '';
        };
        return [group('Invoke', ['builtin']) + '\n- `/compact`: Summarise the conversation to free up the context window\n- `/link-chat <link>`: Pull another session\'s context into this message',
          group('Command files', ['project', 'user']), group('Skills', ['skill']), group('From the runtime and connectors', ['sdk'])].filter(Boolean).join('\n\n');
      }
      case 'mcp': {
        const all = this.workspace.connectors;
        if (!all.length) return 'No connectors (MCP servers) are set up. Add one with the + button next to Connectors in the Setup panel.';
        const row = (c: typeof all[number]) => {
          const where = c.config.type === 'stdio' ? `${c.config.command} ${(c.config.args ?? []).join(' ')}`.trim() : c.config.url;
          const state = s.connectorIds.includes(c.id) ? (s.connectorStatus[c.name] ?? 'on, connects with the next message') : 'off for this session';
          return `- **${c.name}** (${c.config.type}): ${state}\n  \`${where}\``;
        };
        return `${all.map(row).join('\n')}\n\nTurn connectors on or off under Connectors in the Setup panel. Their tools appear to Claude as \`mcp__<name>__<tool>\`.`;
      }
      case 'model': {
        if (!arg) return `Model: **${s.model}**. Choose from: ${MODELS.join(', ')}.`;
        const pick = MODELS.find(m => m === arg) ?? MODELS.find(m => m.includes(arg.toLowerCase()));
        if (!pick) return `No model matches "${arg}". Choose from: ${MODELS.join(', ')}.`;
        s.model = pick;
        return `Model set to **${pick}**. It applies from the next message.`;
      }
      case 'plan':
      case 'mode': {
        const want = name === 'plan' ? 'plan' : arg;
        if (!want) return `Mode: **${s.permissionMode ?? 'default'}**. Choose from: ${MODES.join(', ')}.`;
        const pick = MODES.find(m => m.toLowerCase() === want.toLowerCase());
        if (!pick) return `No mode called "${want}". Choose from: ${MODES.join(', ')}.`;
        s.permissionMode = pick;
        return `Mode set to **${pick}**.`;
      }
      case 'effort': {
        if (!arg) return `Effort: **${s.effort ?? 'auto'}**. Choose from: ${EFFORTS.join(', ')}, auto.`;
        if (arg !== 'auto' && !EFFORTS.includes(arg as Effort)) return `No effort level called "${arg}". Choose from: ${EFFORTS.join(', ')}, auto.`;
        s.effort = arg === 'auto' ? undefined : arg as Effort;
        return `Effort set to **${arg}**. It applies from the next message.`;
      }
      case 'cost': {
        const t = s.tokens ?? zeroTokens();
        return `Cost so far: **$${s.costUsd.toFixed(4)}**${s.budgetUsd !== undefined ? ` of a $${s.budgetUsd.toFixed(2)} budget` : ''}.\nTokens: ${t.input} input, ${t.output} output, ${t.cacheRead} read from cache, ${t.cacheWrite} written to cache.`;
      }
      case 'context':
        return s.context ? `Context: **${s.context.used.toLocaleString('en-US')}** of ${s.context.max.toLocaleString('en-US')} tokens (${Math.round(s.context.used / s.context.max * 100)}%). Use \`/compact\` to free space.` : 'No context yet: send a message first.';
      case 'status':
        return [`Folder: \`${s.folder}\``, `Model: ${s.model}`, `Mode: ${s.permissionMode ?? 'default'}`, `Effort: ${s.effort ?? 'auto'}`,
          `Budget: ${s.budgetUsd !== undefined ? `$${s.budgetUsd.toFixed(2)}` : 'none'}`, `Kit: ${this.workspace.kits.find(k => k.id === s.kitId)?.name ?? 'none'}`,
          `Plan reviewers: ${s.planReviewerIds?.length ?? 0}`].map(l => `- ${l}`).join('\n');
      case 'skills': return list(this.skillsFor(s), 'This session has no skills. Turn some on in the Setup panel.');
      case 'agents': return list(on(this.workspace.agents, s.agentIds), 'This session has no agents. Turn some on in the Setup panel.');
      case 'hooks': return list(on(this.workspace.hooks, s.hookIds).map(h => ({ name: h.name, description: `on ${h.event}` })), 'This session has no hooks. Turn some on in the Setup panel.');
      case 'clear':
        if (this.running.has(s.id)) return 'Stop the session first, then run /clear.';
        s.sdkSessionId = undefined; s.forkNext = false; s.lastSdkCost = undefined; s.context = undefined;
        s.todos = []; s.planCycle = undefined; s.queue = []; s.status = 'idle'; s.currentStep = undefined; s.error = undefined;
        return 'Conversation cleared. Claude starts fresh from your next message; the messages above stay here for you only.';
    }
    if (RESERVED.has(name) || expandCommand(`/${name}`, s.folder, this.skillsFor(s))) return undefined;
    // The runtime lists its own commands once a turn has started; until then, let it decide.
    if (!s.sdkCommands || s.sdkCommands.includes(name)) return undefined;
    return `There is no command called \`/${name}\`. Type \`/help\` to see what you can use.`;
  }

  private overBudget(s: Session) { return s.budgetUsd !== undefined && s.costUsd >= s.budgetUsd; }

  private start(s: Session, rawText: string) {
    if (this.overBudget(s)) {
      throw new HttpError(402, `This session reached its $${s.budgetUsd!.toFixed(2)} budget. Raise or clear it in Setup → Limits to continue.`);
    }

    // /link-chat <link> lines link a session and pull its context into this message.
    const linkedBlocks: string[] = [];
    const notFound: string[] = [];
    for (const m of rawText.matchAll(LINK_RE)) {
      const other = this.resolveLink(m[1]);
      if (!other || other.id === s.id) { notFound.push(m[1]); continue; }
      if (!s.linkedSessionIds.includes(other.id)) this.link(s.id, other.id);
      linkedBlocks.push(`<linked_session name="${other.name}" id="${other.id}" folder="${other.folder}">\n${this.transcript(other)}\n</linked_session>`);
    }
    const userText = rawText.replace(LINK_RE, '').trim();

    const turn = this.pushItem(s, { role: 'user', text: rawText.trim() });
    audit({ sessionId: s.id, session: s.name, event: 'message', summary: rawText.trim().slice(0, 300) });
    if (s.autoName && userText !== '/compact') this.autoTitle(s, userText || rawText.trim());
    if (notFound.length) this.pushItem(s, { role: 'system', text: `Could not find a session for: ${notFound.join(', ')}` });

    const inbox = s.contextInbox.map(c => {
      const from = this.sessions.find(x => x.id === c.sourceSessionId);
      return `<shared_context from="${from?.name ?? c.sourceSessionId}">\n${c.text}\n</shared_context>`;
    });
    s.contextInbox = [];
    // "/name args" for a command file or a skill is expanded here, so it works whatever the model or settings.
    const command = expandCommand(userText, s.folder, this.skillsFor(s));
    const prompt = [...inbox, ...linkedBlocks, command?.prompt ?? (userText || 'Use the linked context above.')].join('\n\n');
    void this.runTurn(s, prompt, turn);
  }

  /** Runs the next queued message, if the last turn finished cleanly. */
  private drainQueue(s: Session) {
    const next = s.queue?.[0];
    if (!next || s.status === 'error' || s.status === 'idle' || !this.sessions.includes(s)) return;
    if (this.overBudget(s)) {
      this.pushItem(s, { role: 'system', text: `Budget reached; ${s.queue!.length} queued message${s.queue!.length > 1 ? 's are' : ' is'} waiting.` });
      return;
    }
    s.queue = s.queue!.slice(1);
    this.start(s, next.text);
  }

  /** Names the session from its first message: the opening words now, a generated title once it arrives. */
  private autoTitle(s: Session, text: string) {
    const quick = quickTitle(text);
    s.autoName = false;
    s.name = quick;
    this.touch(s);
    this.engine.title(text).then(t => {
      // Skip if the user renamed or deleted the session meanwhile.
      if (s.name === quick && this.sessions.includes(s)) { s.name = t; this.touch(s); }
    }, () => { /* keep the quick title */ });
  }

  stop(sessionId: string) {
    const r = this.running.get(sessionId);
    if (!r) return;
    for (const resolve of r.approvals.values()) resolve({ allow: false, message: 'Session stopped by the user' });
    r.abort.abort();
  }

  decide(sessionId: string, approvalId: string, decision: 'approve' | 'allow_session' | 'deny', note?: string) {
    const s = this.get(sessionId);
    const r = this.running.get(sessionId);
    const a = s.approvals.find(x => x.id === approvalId);
    const resolve = r?.approvals.get(approvalId);
    if (!a || !resolve || !r) throw new HttpError(404, 'This approval is no longer waiting');
    r.approvals.delete(approvalId);
    s.approvals = s.approvals.filter(x => x.id !== approvalId);
    if (decision === 'allow_session' && !a.specific && !s.sessionAllow.includes(a.toolName) && a.toolName !== 'ExitPlanMode') s.sessionAllow.push(a.toolName);
    // Approving a plan ends plan mode, so the session may now make the changes.
    if (a.toolName === 'ExitPlanMode' && decision !== 'deny') { s.permissionMode = 'default'; s.planCycle = undefined; }
    if (s.approvals.length === 0) s.status = 'running';
    this.touch(s);
    audit({ sessionId: s.id, session: s.name, event: 'approval', tool: a.toolName, summary: a.summary, decision, reason: note });
    resolve(decision === 'deny'
      ? { allow: false, message: `The user denied this action${note ? `: ${note}` : '.'}` }
      : { allow: true, message: decision === 'allow_session' ? 'Allowed for this session by the user' : 'Approved by the user' });
  }

  private systemAppend(s: Session): string {
    const parts: string[] = [];
    parts.push(`You are running inside Invoke, a workspace where the user runs several sessions side by side. This session is "${s.name}". Its working folder is ${s.folder}.`);
    parts.push(WORKING_STYLE);
    if (this.workspace.rules.trim()) parts.push(`<workspace_rules>\n${this.workspace.rules.trim()}\n</workspace_rules>`);
    if (s.instructions.trim()) parts.push(`<session_instructions>\n${s.instructions.trim()}\n</session_instructions>`);
    for (const p of this.workspace.packs.filter(p => s.packIds.includes(p.id))) {
      const files = p.files.length ? `\nFiles and folders you may read when relevant (search them with mcp__invoke__search_knowledge):\n${p.files.map(f => `- ${f}`).join('\n')}` : '';
      parts.push(`<knowledge name="${p.name}">\n${p.notes.trim()}${files}\n</knowledge>`);
    }
    const linked = s.linkedSessionIds.map(x => this.sessions.find(y => y.id === x)).filter((x): x is Session => !!x);
    if (linked.length) {
      parts.push(`Linked sessions (read them with the mcp__invoke__read_linked_session tool when useful):\n${linked.map(l => `- "${l.name}" (id ${l.id}, folder ${l.folder})`).join('\n')}`);
    }
    if (s.orchestrator) {
      parts.push([
        '<orchestrator>',
        'You are an orchestrator. You can split work across other Invoke sessions with the mcp__invoke__ tools: list_sessions, create_session, send_to_session and read_session.',
        'Before creating or messaging any session, write a short plan (which sessions, which folder, what each one does) and wait for the user to agree.',
        'The user approves every create_session and send_to_session call. Sessions work in parallel; check on them with read_session and report back with a combined summary.',
        '</orchestrator>',
      ].join('\n'));
    }
    if (s.permissionMode === 'plan') {
      parts.push('Plan mode is on: investigate with read-only tools, then present your plan with the ExitPlanMode tool. File changes are blocked until the user approves the plan.');
    }
    return parts.join('\n\n');
  }

  private invokeServer(s: Session): McpServerConfig {
    const text = (t: string, isError = false) => ({ content: [{ type: 'text' as const, text: t }], isError });
    // Each tool has its own input shape.
    const tools: SdkMcpToolDefinition<any>[] = [
      tool('list_linked_sessions', 'List the Invoke sessions linked to this one.', {}, async () => {
        const linked = s.linkedSessionIds.map(x => this.sessions.find(y => y.id === x)).filter((x): x is Session => !!x);
        return text(linked.length ? linked.map(l => `${l.id}\t${l.name}\t${l.status}\t${l.folder}`).join('\n') : 'No linked sessions.');
      }),
      tool('read_linked_session', 'Read the recent transcript of a linked Invoke session.', { session: z.string().describe('Session id or name'), last: z.number().int().min(1).max(200).optional() }, async args => {
        const other = this.resolveLink(args.session);
        if (!other || !s.linkedSessionIds.includes(other.id)) return text('That session is not linked to this one. Ask the user to link it.', true);
        return text(this.transcript(other, args.last ?? 40, 30000));
      }),
    ];
    tools.push(tool('preview_design', 'Look at an HTML page or SVG you made in the working folder, rendered in a real browser. Pages come back as screenshots at each width (default 375 and 1440); an SVG comes back on light and dark backgrounds and at 64, 32 and 16px. Use it to check your own visual work and fix what you see.',
      { path: z.string().describe('File path inside the working folder, e.g. site/index.html or brand/logo/primary.svg'), widths: z.array(z.number().int().min(320).max(1920)).max(4).optional() },
      async args => {
        try {
          const shots = await renderPreview(s.folder, args.path, args.widths?.length ? args.widths : [375, 1440]);
          return { content: shots.flatMap(x => [{ type: 'text' as const, text: `${args.path}: ${x.label}` }, { type: 'image' as const, data: x.png, mimeType: 'image/png' }]) };
        } catch (e) { return text(e instanceof Error ? e.message : String(e), true); }
      }));
    const packs = this.workspace.packs.filter(p => s.packIds.includes(p.id) && p.files.length);
    if (packs.length) {
      tools.push(tool('search_knowledge', `Search this session's knowledge (${packs.map(p => p.name).join(', ')}) by keywords. Returns matching files and lines.`,
        { query: z.string().describe('Keywords to look for') }, async args => text(searchKnowledge(packs, args.query))));
    }
    if (s.orchestrator) {
      tools.push(
        tool('list_sessions', 'List all Invoke sessions with their status, model and folder.', {}, async () =>
          text(this.sessions.filter(x => !x.archived && x.id !== s.id).map(x => `${x.id}\t${x.name}\t${x.status}\t${x.model}\t${x.folder}${x.queue?.length ? `\t${x.queue.length} queued` : ''}`).join('\n') || 'No other sessions.')),
        tool('create_session', 'Create a new Invoke session that works in parallel. Returns its id. It starts idle; give it work with send_to_session.', {
          name: z.string(), folder: z.string().describe('Absolute working folder. Defaults to your own folder.').optional(),
          instructions: z.string().optional(), model: z.string().optional(),
          mode: z.enum(['default', 'acceptEdits', 'plan']).optional(),
          kit: z.string().describe(`Kit id for its skills, agents and rules: ${this.workspace.kits.map(k => k.id).join(', ')}`).optional(),
        }, async args => {
          const child = this.create({
            name: args.name, folder: args.folder || s.folder, model: args.model, instructions: args.instructions, kitId: args.kit,
            permissionMode: args.mode, budgetUsd: s.budgetUsd, maxTurns: s.maxTurns,
          });
          this.link(s.id, child.id);
          return text(`Created session ${child.id} ("${child.name}") in ${child.folder}. It is linked to you.`);
        }),
        tool('send_to_session', 'Send a message to another session. It starts working (or queues the message if busy).', { session: z.string().describe('Session id or name'), message: z.string() }, async args => {
          const other = this.resolveLink(args.session);
          if (!other || other.id === s.id) return text('No such session.', true);
          const r = await this.send(other.id, `From orchestrator "${s.name}":\n\n${args.message}`);
          return text(r.queued ? `Queued for ${other.name}; it is busy.` : `Sent to ${other.name}; it is working.`);
        }),
        tool('read_session', 'Read another session\'s status, checklist and recent transcript.', { session: z.string(), last: z.number().int().min(1).max(200).optional() }, async args => {
          const other = this.resolveLink(args.session);
          if (!other) return text('No such session.', true);
          const todos = other.todos.map(t => `[${t.status === 'completed' ? 'x' : t.status === 'in_progress' ? '~' : ' '}] ${t.content}`).join('\n');
          return text(`Status: ${other.status}${other.currentStep ? ` (${other.currentStep})` : ''}\n${todos ? `Checklist:\n${todos}\n` : ''}\n${this.transcript(other, args.last ?? 30, 30000)}`);
        }),
      );
    }
    return createSdkMcpServer({ name: 'invoke', version: '1.0.0', tools });
  }

  /** The session's subagents in the SDK's shape. Their skills come from the session's skill plugin. */
  private agentsFor(s: Session): Record<string, AgentDefinition> | undefined {
    const list = this.workspace.agents.filter(a => s.agentIds?.includes(a.id));
    if (!list.length) return undefined;
    const enabledSkills = new Set(s.skillIds ?? []);
    return Object.fromEntries(list.map((a: AgentDef) => [slug(a.name), {
      description: a.description, prompt: a.prompt,
      tools: a.tools?.length ? a.tools : undefined,
      model: a.model || undefined,
      skills: this.workspace.skills.filter(k => a.skillIds?.includes(k.id) && enabledSkills.has(k.id)).map(qualifiedSkill),
    } satisfies AgentDefinition]));
  }

  private async runTurn(s: Session, prompt: string, turn: ChatItem) {
    const r: Running = { abort: new AbortController(), approvals: new Map(), tools: new Map() };
    this.running.set(s.id, r);
    s.status = 'running'; s.error = undefined; s.currentStep = 'Thinking…';
    this.touch(s);
    const started = Date.now();
    const costBefore = s.costUsd, tokensBefore = sumTokens(s.tokens), turnsBefore = s.turns;
    const mode = s.permissionMode ?? 'default';

    const packDirs = this.workspace.packs.filter(p => s.packIds.includes(p.id)).flatMap(p => p.files.filter(Boolean).map(f => isDir(f) ? f : path.dirname(f)));
    const linkedDirs = s.linkedSessionIds.map(x => this.sessions.find(y => y.id === x)?.folder).filter((x): x is string => !!x);
    const attachDir = path.join(ATTACH_ROOT, s.id);
    const readDirs = [...new Set([...packDirs, ...linkedDirs, ...(fs.existsSync(attachDir) ? [attachDir] : [])])].filter(d => !isInside(s.folder, d));

    const mcpServers: Record<string, McpServerConfig> = {};
    for (const c of this.workspace.connectors.filter(c => s.connectorIds.includes(c.id))) mcpServers[c.name] = c.config as McpServerConfig;
    mcpServers.invoke = this.invokeServer(s);

    const skills = this.workspace.skills.filter(k => s.skillIds?.includes(k.id));
    const skillPlugin = writeSkillPlugin(s.id, skills);
    const agents = this.agentsFor(s);
    const hooks = new HookSet(this.workspace.hooks.filter(h => s.hookIds?.includes(h.id)), {
      folder: s.folder, sessionId: s.id,
      onRun: run => {
        audit({ sessionId: s.id, session: s.name, event: 'hook', tool: run.hook.event, summary: run.hook.name, decision: run.ok ? 'ok' : `exit ${run.code}`, reason: run.ok ? undefined : run.output.slice(0, 500) });
        if (!run.ok && run.hook.onFail !== 'ignore') this.pushItem(s, { role: 'system', text: `Hook "${run.hook.name}" failed (exit ${run.code}):\n${run.output.slice(0, 1500)}` });
      },
    });

    const guard = async (toolName: string, input: unknown) => {
      const summary = describeTool(toolName, input, s.folder);
      let d = evaluate(toolName, input, s, this.workspace, readDirs);
      // The mode reads the session live, so approving a plan unlocks edits within the same turn.
      const liveMode = s.permissionMode ?? 'default';
      if (WRITE_TOOLS.has(toolName) && d.action !== 'block') {
        if (liveMode === 'plan') d = { action: 'block', reason: 'Plan mode is on: present your plan with ExitPlanMode before changing files.' };
        else if (liveMode === 'acceptEdits' && d.action === 'ask') d = { action: 'allow', reason: 'Accept edits mode' };
      }
      let planInfo: Pick<Approval, 'planPath' | 'reviews' | 'planRevised'> = {};
      if (toolName === 'ExitPlanMode') {
        d = { action: 'ask', reason: 'Approve the plan to let the session make changes' };
        const plan = String((input as { plan?: unknown })?.plan ?? '');
        const cycle = s.planCycle ??= { path: planFile(s.folder, plan, s.name) };
        try {
          fs.mkdirSync(path.dirname(path.join(s.folder, cycle.path)), { recursive: true });
          fs.writeFileSync(path.join(s.folder, cycle.path), plan);
        } catch (e) { console.warn('[invoke] could not save plan:', e); }
        // Reviewers see the first version of each plan; Claude answers their concerns once before the user decides.
        if (!cycle.reviews && s.planReviewerIds?.length && !this.overBudget(s)) {
          const reviews = await this.reviewPlan(s, plan, turn.text, r.abort);
          // Stopped mid-review: the turn is ending, so post no card and let the next plan be reviewed afresh.
          if (r.abort.signal.aborted) return { allow: false, message: 'Session stopped by the user' };
          cycle.reviews = reviews;
          const concerns = reviews.filter(v => v.verdict === 'concerns');
          if (concerns.length) {
            cycle.revised = true;
            audit({ sessionId: s.id, session: s.name, event: 'plan_review', summary: `${concerns.length} of ${cycle.reviews.length} reviewers raised concerns` });
            s.currentStep = 'Revising the plan after review';
            this.touch(s);
            return { allow: false, message: `Plan review: Invoke's reviewers raised concerns. Revise the plan to address each one, or explain in a "Review notes" section why you are keeping a point as it is. Then call ExitPlanMode again with the full revised plan.\n\n${concerns.map(c => `<review by="${c.reviewer}">\n${c.notes}\n</review>`).join('\n\n')}` };
          }
        }
        planInfo = { planPath: cycle.path, reviews: cycle.reviews, planRevised: cycle.revised };
      }
      const allow = () => {
        if (WRITE_TOOLS.has(toolName)) {
          for (const p of filePathsOf(input)) {
            const abs = path.resolve(s.folder, p);
            try { if (snapshot(s.id, turn.id, abs) && !turn.checkpoint) { turn.checkpoint = true; this.updateItem(s, turn); } }
            catch (e) { console.warn('[invoke] checkpoint failed:', e); }
          }
        }
      };
      if (d.action === 'allow') {
        audit({ sessionId: s.id, session: s.name, event: 'tool_allowed', tool: toolName, summary, reason: d.reason });
        allow();
        return { allow: true, message: d.reason };
      }
      if (d.action === 'block') {
        audit({ sessionId: s.id, session: s.name, event: 'tool_blocked', tool: toolName, summary, reason: d.reason });
        return { allow: false, message: `Blocked by Invoke guard. ${d.reason}` };
      }
      audit({ sessionId: s.id, session: s.name, event: 'tool_asked', tool: toolName, summary, reason: d.reason });
      const a: Approval = { id: id(), toolName, summary, reason: d.reason, input, createdAt: Date.now(), specific: d.specific, ...planInfo };
      s.approvals.push(a);
      s.status = 'needs_you';
      this.touch(s);
      const res = await new Promise<{ allow: boolean; message: string }>(resolve => r.approvals.set(a.id, resolve));
      if (res.allow) allow();
      return res;
    };

    const onEvent = (ev: EngineEvent) => {
      switch (ev.type) {
        case 'init':
          s.sdkSessionId = ev.sdkSessionId;
          if (ev.commands) s.sdkCommands = ev.commands;
          s.forkNext = false;
          s.connectorStatus = Object.fromEntries(ev.mcp.filter(m => m.name !== 'invoke').map(m => [m.name, m.status]));
          this.touch(s);
          break;
        case 'text_delta':
          if (!r.streamItem) r.streamItem = this.pushItem(s, { role: 'assistant', text: '' });
          r.streamItem.text += ev.text;
          this.updateItem(s, r.streamItem);
          break;
        case 'assistant_text':
          if (r.streamItem) { r.streamItem.text = ev.text; this.updateItem(s, r.streamItem); }
          else this.pushItem(s, { role: 'assistant', text: ev.text });
          r.streamItem = undefined;
          break;
        case 'tool_start': {
          r.streamItem = undefined;
          if (this.applyChecklist(s, ev.name, ev.input)) { this.touch(s); break; }
          const summary = describeTool(ev.name, ev.input, s.folder);
          const item = this.pushItem(s, { role: 'tool', text: summary, tool: { toolUseId: ev.toolUseId, name: ev.name, summary, input: ev.input, status: 'running' } });
          r.tools.set(ev.toolUseId, item);
          if (!s.todos.some(t => t.status === 'in_progress')) s.currentStep = summary;
          this.touch(s);
          break;
        }
        case 'tool_end': {
          const item = r.tools.get(ev.toolUseId);
          if (!item?.tool) break;
          const blocked = ev.isError && /Blocked by Invoke guard|denied this action/.test(ev.output);
          item.tool.status = blocked ? 'blocked' : ev.isError ? 'error' : 'done';
          item.tool.resultPreview = ev.output.slice(0, 2000);
          const fp = (ev.isError ? undefined : (item.tool.input as { file_path?: string })?.file_path);
          if (fp && /\.(md|markdown|mdx|svg|html?)$/i.test(fp) && ['Write', 'Edit', 'MultiEdit'].includes(item.tool.name) && isInside(s.folder, fp)) {
            item.tool.docPath = path.relative(s.folder, path.resolve(s.folder, fp));
          }
          this.updateItem(s, item);
          audit({ sessionId: s.id, session: s.name, event: 'tool_done', tool: item.tool.name, summary: item.tool.summary, decision: item.tool.status });
          break;
        }
        case 'usage': {
          const t = s.tokens ??= zeroTokens();
          t.input += ev.tokens.input; t.output += ev.tokens.output;
          t.cacheRead += ev.tokens.cacheRead; t.cacheWrite += ev.tokens.cacheWrite;
          this.touch(s);
          break;
        }
        case 'context':
          s.context = { used: ev.used, max: ev.max ?? s.context?.max ?? 200_000 };
          this.touch(s);
          break;
        case 'result': {
          // A resumed conversation reports a running total that can include earlier turns; count only the new part.
          const base = s.lastSdkCost ?? 0;
          s.costUsd += ev.totalCostUsd >= base ? ev.totalCostUsd - base : ev.totalCostUsd;
          s.lastSdkCost = ev.totalCostUsd;
          s.turns += ev.turns;
          if (ev.isError) { s.status = 'error'; s.error = ev.errorText; }
          break;
        }
      }
    };

    try {
      await this.engine.runTurn({
        folder: s.folder, model: s.model, prompt, systemAppend: this.systemAppend(s),
        sdkSessionId: s.sdkSessionId, forkSession: s.forkNext,
        permissionMode: mode, effort: s.effort, maxTurns: s.maxTurns,
        maxBudgetUsd: s.budgetUsd !== undefined ? Math.max(0.01, s.budgetUsd - s.costUsd) : undefined,
        loadProjectSettings: s.loadProjectSettings,
        skillPlugin, skills: s.loadProjectSettings ? 'all' : skills.map(qualifiedSkill),
        agents, hooks,
        mcpServers, additionalDirectories: readDirs, abort: r.abort, guard, emit: onEvent,
      });
      if ((s.status as SessionStatus) !== 'error') s.status = 'done';
      const open = s.todos.filter(t => t.status !== 'completed').length;
      s.currentStep = (s.status as SessionStatus) === 'error' ? 'Stopped with an error' : open ? `Paused with ${open} step${open > 1 ? 's' : ''} left` : 'Finished';
    } catch (e) {
      if (r.abort.signal.aborted) {
        s.status = 'idle'; s.currentStep = 'Stopped by you';
        this.pushItem(s, { role: 'system', text: 'Stopped.' });
      } else {
        s.status = 'error';
        s.error = e instanceof Error ? e.message : String(e);
        s.currentStep = 'Stopped with an error';
        this.pushItem(s, { role: 'system', text: `Error: ${s.error}` });
      }
    } finally {
      for (const item of r.tools.values()) if (item.tool?.status === 'running') { item.tool.status = 'error'; this.updateItem(s, item); }
      s.approvals = [];
      this.running.delete(s.id);
      const stats = { durationMs: Date.now() - started, costUsd: s.costUsd - costBefore, tokens: sumTokens(s.tokens) - tokensBefore, turns: s.turns - turnsBefore };
      if (this.sessions.includes(s)) this.pushItem(s, { role: 'system', text: '', stats });
      audit({ sessionId: s.id, session: s.name, event: 'turn_end', decision: s.status, costUsd: stats.costUsd, summary: `${(stats.durationMs / 1000).toFixed(1)}s · ${stats.tokens} tokens` });
      if (this.overBudget(s)) audit({ sessionId: s.id, session: s.name, event: 'budget_stop', costUsd: s.costUsd });
      this.touch(s);
      this.drainQueue(s);
    }
  }

  /** Runs the session's plan reviewers in parallel, read-only, and adds their cost to the session. */
  private async reviewPlan(s: Session, plan: string, request: string, abort: AbortController): Promise<PlanReview[]> {
    const reviewers = (s.planReviewerIds ?? []).map(x => this.workspace.agents.find(a => a.id === x)).filter((a): a is AgentDef => !!a);
    // The message that led to this plan, plus the session's opening message when that is a different one.
    const first = s.messages.find(m => m.role === 'user')?.text ?? '';
    const goal = [first !== request ? first.slice(0, 2000) : '', request.slice(0, 4000)].filter(Boolean).join('\n\n');
    const budget = s.budgetUsd !== undefined && reviewers.length ? Math.max(0.01, (s.budgetUsd - s.costUsd) / reviewers.length) : undefined;
    s.currentStep = `Reviewing the plan (${reviewers.map(a => a.name).join(', ')})`;
    this.touch(s);
    const reviews = await Promise.all(reviewers.map(async (a): Promise<PlanReview> => {
      try {
        const out = await this.engine.review({
          folder: s.folder, model: a.model || s.reviewModel || REVIEW_MODEL, effort: 'high', maxBudgetUsd: budget, abort, system: a.prompt,
          prompt: `<goal>\n${goal}\n</goal>\n\n<plan>\n${plan}\n</plan>\n\nReview this plan. The repository is the current folder.`,
        });
        s.costUsd += out.costUsd;
        const t = s.tokens ??= zeroTokens();
        t.input += out.tokens.input; t.output += out.tokens.output; t.cacheRead += out.tokens.cacheRead; t.cacheWrite += out.tokens.cacheWrite;
        const m = out.text.match(/VERDICT:\s*(PASS|CONCERNS)/i);
        return { reviewer: a.name, verdict: m ? (m[1].toLowerCase() as PlanReview['verdict']) : 'error', notes: out.text.replace(/\n?\s*VERDICT:[^\n]*\s*$/i, '').trim() };
      } catch (e) {
        return { reviewer: a.name, verdict: 'error', notes: e instanceof Error ? e.message : String(e) };
      }
    }));
    audit({ sessionId: s.id, session: s.name, event: 'plan_review', summary: reviews.map(v => `${v.reviewer}: ${v.verdict}`).join(', ') });
    return reviews;
  }

  /** Mirrors the model's to-do tool calls into the session checklist. Returns true if the call was a checklist call. */
  private applyChecklist(s: Session, name: string, input: unknown): boolean {
    const o = (input ?? {}) as Record<string, any>;
    if (name === 'TodoWrite' && Array.isArray(o.todos)) {
      s.todos = o.todos.map((t: any): Todo => ({ content: String(t.content ?? t.subject ?? ''), status: normStatus(t.status) }));
    } else if (name === 'TaskCreate' && (o.subject || o.content)) {
      s.todos.push({ content: String(o.subject ?? o.content), status: 'pending' });
    } else if (name === 'TaskUpdate' && o.taskId !== undefined) {
      const i = Number(o.taskId) - 1;
      if (s.todos[i] && o.status) s.todos[i].status = normStatus(o.status);
    } else return false;
    const current = s.todos.find(t => t.status === 'in_progress');
    if (current) s.currentStep = current.content;
    return true;
  }
}

/** Applies mode, effort and limit settings. null clears a limit. */
function applyLimits(s: Session, l: Limits) {
  if (l.permissionMode && MODES.includes(l.permissionMode)) s.permissionMode = l.permissionMode;
  if (l.effort !== undefined) s.effort = l.effort && EFFORTS.includes(l.effort) ? l.effort : undefined;
  if (l.budgetUsd !== undefined) s.budgetUsd = Number(l.budgetUsd) > 0 ? Number(l.budgetUsd) : undefined;
  if (l.maxTurns !== undefined) s.maxTurns = Number(l.maxTurns) >= 1 ? Math.floor(Number(l.maxTurns)) : undefined;
  if (l.loadProjectSettings !== undefined) s.loadProjectSettings = !!l.loadProjectSettings;
  if (l.orchestrator !== undefined) s.orchestrator = !!l.orchestrator;
}

function normStatus(v: unknown): Todo['status'] {
  return v === 'completed' || v === 'in_progress' ? v : 'pending';
}

/**
 * House rules for every session, whatever the kit. They come from evaluating each kit: these were the habits
 * that separated trustworthy work from plausible-looking work.
 */
const WORKING_STYLE = `<working_style>
- Lead with the answer or result, then the detail. Keep it plain and short.
- If you had to assume something that matters, say so near the top.
- Use only facts from the user, their files and sources you can cite. Mark a missing fact as [NEEDS SOURCE] and a choice only the user can make as [NEEDS DECISION]. Never invent numbers, quotes, reviews or personal stories for real people.
- Save anything the user will keep (code, reports, drafts, designs) as files in the working folder and name them.
- Before you say you are done, check your work in the way that fits it: run the tests, recompute key numbers, preview what you designed (preview_design), or re-read against the request. End with one line starting "Checked:" saying what you checked and anything you could not check.
</working_style>`;

/** A new file under .claude/plans/ named from the plan's first heading, never overwriting an older plan. */
function planFile(folder: string, plan: string, fallback: string) {
  const title = plan.match(/^#+\s+(.+)$/m)?.[1] ?? fallback;
  const base = `.claude/plans/${new Date().toISOString().slice(0, 10)}-${slug(title).slice(0, 40) || 'plan'}`;
  let p = `${base}.md`;
  for (let n = 2; fs.existsSync(path.join(folder, p)); n++) p = `${base}-${n}.md`;
  return p;
}

/** Only the command or URL is required: a pasted command line is split into command and arguments, and a blank name is taken from it. */
function cleanConnectors(list: Workspace['connectors']): Workspace['connectors'] {
  const names = new Set<string>(['invoke']);
  const kept = list.filter(c => (c.config.type === 'stdio' ? c.config.command : c.config.url)?.trim());
  return kept.map(c => {
    let config = c.config;
    if (config.type === 'stdio') {
      const [command, ...pasted] = config.command.trim().split(/\s+/);
      config = { ...config, command, args: [...pasted, ...(config.args ?? [])] };
    } else config = { ...config, url: config.url.trim() };
    let guess = '';
    if (config.type === 'stdio') {
      // The package or script is the last argument that is not a flag; fall back to the command itself.
      const pkg = [...(config.args ?? [])].reverse().find(a => !a.startsWith('-') && !a.includes('=')) ?? config.command;
      guess = path.basename(pkg).replace(/\.[a-z]+$/i, '').replace(/^(mcp-server-|server-|mcp-)|(-mcp-server|-mcp|-server)$/g, '');
    } else { try { guess = new URL(config.url).hostname.replace(/^(mcp|www|api)\./, '').split('.')[0]; } catch { /* keep the fallback */ } }
    const base = (c.name.trim() || guess || 'server').replace(/[^\w-]/g, '_');
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base}_${n}`;
    names.add(name);
    return { ...c, id: c.id || id(), name, config };
  });
}

function slug(s: string) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

function sanitizeGuards(gs: GuardRule[]): GuardRule[] {
  return gs.filter(g => g.pattern?.trim()).map(g => ({
    id: g.id || id(), kind: (['tool', 'bash', 'path'] as const).includes(g.kind) ? g.kind : 'tool',
    pattern: g.pattern.trim(), action: (['block', 'ask', 'allow'] as const).includes(g.action) ? g.action : 'ask', label: g.label?.trim() || undefined,
  }));
}

function isDir(p: string) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

function cleanSkill(k: SkillDef): SkillDef {
  return { ...k, id: k.id || id(), name: skillName(k), description: (k.description || '').trim(), body: k.body || '' };
}

