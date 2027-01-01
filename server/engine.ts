import fs from 'node:fs';
import path from 'node:path';
import { query, type AgentDefinition, type McpServerConfig, type HookCallback, type HookCallbackMatcher, type HookEvent as SdkHookEvent } from '@anthropic-ai/claude-agent-sdk';
import type { HookSet } from './hooks.js';
import { isInside } from './guards.js';
import { claudeEnv } from './secrets.js';
import type { Effort, PermissionMode, TokenUsage } from '../shared/types.js';

export type EngineEvent =
  | { type: 'init'; sdkSessionId: string; mcp: { name: string; status: string }[]; commands?: string[] }
  | { type: 'text_delta'; text: string }
  | { type: 'assistant_text'; text: string }
  | { type: 'tool_start'; toolUseId: string; name: string; input: unknown }
  | { type: 'tool_end'; toolUseId: string; isError: boolean; output: string }
  | { type: 'usage'; tokens: TokenUsage }
  | { type: 'context'; used: number; max?: number }
  /** totalCostUsd is the SDK's running total for the conversation, which can include earlier turns. */
  | { type: 'result'; totalCostUsd: number; turns: number; isError: boolean; errorText?: string };

export interface TurnInput {
  folder: string;
  model: string;
  prompt: string;
  systemAppend: string;
  sdkSessionId?: string;
  /** Branch a new conversation from sdkSessionId instead of continuing it. */
  forkSession?: boolean;
  permissionMode: PermissionMode;
  effort?: Effort;
  maxTurns?: number;
  maxBudgetUsd?: number;
  loadProjectSettings?: boolean;
  /** Folder of the plugin holding this session's skills. */
  skillPlugin?: string;
  /** Skills to enable, or 'all' when project settings are loaded too. */
  skills?: string[] | 'all';
  agents?: Record<string, AgentDefinition>;
  hooks: HookSet;
  mcpServers: Record<string, McpServerConfig>;
  additionalDirectories: string[];
  abort: AbortController;
  /** Evaluates guards and, for "Ask me", waits for the user. */
  guard: (toolName: string, input: unknown) => Promise<{ allow: boolean; message: string }>;
  emit: (ev: EngineEvent) => void;
}

export interface Engine {
  runTurn(t: TurnInput): Promise<void>;
  summarize(text: string, model: string): Promise<string>;
  /** A short title for a session, from its first message. */
  title(text: string): Promise<string>;
  /** A one-off, read-only review run in the folder. Returns the reviewer's final reply. */
  review(r: ReviewInput): Promise<ReviewOutput>;
}

export interface ReviewInput {
  folder: string;
  model: string;
  system: string;
  prompt: string;
  effort?: Effort;
  maxBudgetUsd?: number;
  abort?: AbortController;
}

export interface ReviewOutput { text: string; costUsd: number; tokens: TokenUsage }

/** Reviewers may only read inside the folder they review. */
function reviewPathOutside(folder: string, input: unknown): string | undefined {
  const o = (input ?? {}) as Record<string, unknown>;
  const paths = [o.file_path, o.path, typeof o.pattern === 'string' && path.isAbsolute(o.pattern) ? o.pattern : undefined];
  return paths.find((p): p is string => typeof p === 'string' && !!p && !isInside(folder, p));
}

const REVIEW_TOOLS = ['Read', 'Glob', 'Grep'];

/** First few words of a message, used until (or instead of) a generated title. */
export function quickTitle(text: string) {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const t = words.slice(0, 6).join(' ');
  return (t.length > 48 ? t.slice(0, 47) + '…' : words.length > 6 ? t + '…' : t) || 'New chat';
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(c => (c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text) : '')).join('\n');
  }
  return '';
}

function resultError(msg: Record<string, any>): string {
  if (msg.subtype === 'error_max_budget_usd') return 'Stopped: this session reached its budget. Raise the budget in Setup to continue.';
  if (msg.subtype === 'error_max_turns') return 'Stopped: this message used its maximum number of turns. Send another message to continue, or raise the limit in Setup.';
  return msg.errors?.join?.('\n') || msg.subtype;
}

/** Runs sessions on the Claude Agent SDK. */
export class ClaudeEngine implements Engine {
  async runTurn(t: TurnInput) {
    const approvedByHook = new Set<string>();
    const key = (n: string, i: unknown) => n + ':' + JSON.stringify(i);

    const preToolUse: HookCallback = async (input) => {
      if (input.hook_event_name !== 'PreToolUse') return {};
      const h = await t.hooks.pre(input.tool_name, input.tool_input);
      if (h.block) return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: h.block } };
      const d = await t.guard(input.tool_name, input.tool_input);
      if (d.allow) approvedByHook.add(key(input.tool_name, input.tool_input));
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: d.allow ? 'allow' : 'deny',
          permissionDecisionReason: d.message,
        },
      };
    };

    // The session's own hooks, beyond the guard above.
    const userHooks: Partial<Record<SdkHookEvent, HookCallbackMatcher[]>> = {};
    const on = (event: SdkHookEvent, fn: HookCallback) => { userHooks[event] = [{ hooks: [fn], timeout: 600 }]; };
    on('PostToolUse', async input => {
      if (input.hook_event_name !== 'PostToolUse') return {};
      const r = await t.hooks.post(input.tool_name, input.tool_input, input.tool_response);
      if (r.block) return { decision: 'block', reason: r.block };
      return r.context ? { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: r.context } } : {};
    });
    on('UserPromptSubmit', async input => {
      if (input.hook_event_name !== 'UserPromptSubmit') return {};
      const r = await t.hooks.prompt(input.prompt);
      if (r.block) return { decision: 'block', reason: r.block };
      return r.context ? { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: r.context } } : {};
    });
    on('SessionStart', async input => {
      if (input.hook_event_name !== 'SessionStart') return {};
      const r = await t.hooks.sessionStart();
      return r.context ? { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: r.context } } : {};
    });
    on('Stop', async input => {
      if (input.hook_event_name !== 'Stop') return {};
      const r = await t.hooks.stop(!!input.stop_hook_active);
      return r.continueWith ? { decision: 'block', reason: r.continueWith } : {};
    });

    const q = query({
      prompt: t.prompt,
      options: {
        env: claudeEnv(),
        cwd: t.folder,
        model: t.model,
        resume: t.sdkSessionId,
        forkSession: t.forkSession || undefined,
        effort: t.effort,
        maxTurns: t.maxTurns,
        maxBudgetUsd: t.maxBudgetUsd,
        abortController: t.abort,
        includePartialMessages: true,
        systemPrompt: { type: 'preset', preset: 'claude_code', append: t.systemAppend },
        mcpServers: t.mcpServers,
        additionalDirectories: t.additionalDirectories,
        permissionMode: t.permissionMode,
        settingSources: t.loadProjectSettings ? ['project', 'local'] : [],
        hooks: { ...(t.hooks.size ? userHooks : {}), PreToolUse: [{ hooks: [preToolUse], timeout: 86400 }] },
        plugins: t.skillPlugin ? [{ type: 'local', path: t.skillPlugin }] : undefined,
        skills: t.skills,
        agents: t.agents,
        // Backstop: if the SDK still asks for permission, route it through the same guards.
        canUseTool: async (name, input) => {
          if (approvedByHook.has(key(name, input))) return { behavior: 'allow', updatedInput: input };
          const d = await t.guard(name, input);
          return d.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: d.message };
        },
      },
    });

    let turns = 0;
    // Usage comes per API call. One call can arrive as several assistant messages with the same id, so count each id once.
    const counted = new Set<string>();
    for await (const m of q) {
      const msg = m as Record<string, any>;
      const u = msg.type === 'assistant' ? msg.message?.usage : undefined;
      if (u && msg.message.id && !counted.has(msg.message.id)) {
        counted.add(msg.message.id);
        t.emit({ type: 'usage', tokens: {
          input: u.input_tokens ?? 0, output: u.output_tokens ?? 0,
          cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0,
        } });
      }
      if (msg.parent_tool_use_id) continue; // hide helper-agent internals
      if (u) t.emit({ type: 'context', used: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0) });
      switch (msg.type) {
        case 'system':
          if (msg.subtype === 'init') t.emit({ type: 'init', sdkSessionId: msg.session_id, mcp: msg.mcp_servers ?? [], commands: Array.isArray(msg.slash_commands) ? msg.slash_commands : undefined });
          break;
        case 'stream_event': {
          const ev = msg.event;
          if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta') t.emit({ type: 'text_delta', text: ev.delta.text });
          break;
        }
        case 'assistant': {
          const blocks: any[] = msg.message?.content ?? [];
          const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('');
          if (text) t.emit({ type: 'assistant_text', text });
          for (const b of blocks) if (b.type === 'tool_use') t.emit({ type: 'tool_start', toolUseId: b.id, name: b.name, input: b.input });
          break;
        }
        case 'user': {
          const blocks: any[] = Array.isArray(msg.message?.content) ? msg.message.content : [];
          for (const b of blocks) {
            if (b.type === 'tool_result') t.emit({ type: 'tool_end', toolUseId: b.tool_use_id, isError: !!b.is_error, output: toolResultText(b.content) });
          }
          break;
        }
        case 'result': {
          turns += msg.num_turns ?? 0;
          // The window size is only known to the live query; ask once per turn, briefly.
          const usage = await Promise.race([
            q.getContextUsage({ detail: 'summary' }).catch(() => undefined),
            new Promise<undefined>(res => setTimeout(res, 3000)),
          ]);
          if (usage) t.emit({ type: 'context', used: usage.totalTokens, max: usage.maxTokens });
          t.emit({
            type: 'result', totalCostUsd: msg.total_cost_usd ?? 0, turns,
            isError: msg.subtype !== 'success' || !!msg.is_error,
            errorText: msg.subtype !== 'success' ? resultError(msg) : undefined,
          });
          break;
        }
      }
    }
  }

  async summarize(text: string, model: string): Promise<string> {
    const q = query({
      prompt: `Summarise this work session so another assistant can pick it up. Keep decisions, facts, file paths, open questions and next steps. Under 300 words.\n\n<session>\n${text}\n</session>`,
      options: { env: claudeEnv(), model, maxTurns: 1, tools: [], settingSources: [], persistSession: false },
    });
    let out = '';
    for await (const m of q) {
      const msg = m as Record<string, any>;
      if (msg.type === 'result' && typeof msg.result === 'string') out = msg.result;
    }
    return out || text.slice(-4000);
  }

  async title(text: string): Promise<string> {
    const q = query({
      prompt: `Write a title of 2 to 6 words for a chat that starts with the message below. Reply with the title only: no quotes, no trailing punctuation.\n\n<message>\n${text.slice(0, 4000)}\n</message>`,
      options: { env: claudeEnv(), model: 'claude-haiku-5-5', maxTurns: 1, tools: [], settingSources: [], persistSession: false },
    });
    let out = '';
    for await (const m of q) {
      const msg = m as Record<string, any>;
      if (msg.type === 'result' && typeof msg.result === 'string') out = msg.result;
    }
    return out.trim().replace(/^["'*#\s]+|["'.*\s]+$/g, '').slice(0, 60) || quickTitle(text);
  }

  async review(r: ReviewInput): Promise<ReviewOutput> {
    const decide = (name: string, input: unknown) => {
      if (!REVIEW_TOOLS.includes(name)) return `Reviewers can only use ${REVIEW_TOOLS.join(', ')}.`;
      const outside = reviewPathOutside(r.folder, input);
      return outside ? `Reviewers can only read inside the working folder (${outside}).` : undefined;
    };
    const preToolUse: HookCallback = async (input) => {
      if (input.hook_event_name !== 'PreToolUse') return {};
      const deny = decide(input.tool_name, input.tool_input);
      return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: deny ? 'deny' : 'allow', permissionDecisionReason: deny ?? 'Read inside the working folder' } };
    };
    const q = query({
      prompt: r.prompt,
      options: {
        env: claudeEnv(),
        cwd: r.folder, model: r.model, effort: r.effort, maxTurns: 20, maxBudgetUsd: r.maxBudgetUsd, abortController: r.abort,
        systemPrompt: r.system, tools: REVIEW_TOOLS,
        settingSources: [], persistSession: false,
        hooks: { PreToolUse: [{ hooks: [preToolUse] }] },
        canUseTool: async (name, input) => {
          const deny = decide(name, input);
          return deny ? { behavior: 'deny', message: deny } : { behavior: 'allow', updatedInput: input };
        },
      },
    });
    const tokens: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const counted = new Set<string>();
    for await (const m of q) {
      const msg = m as Record<string, any>;
      const u = msg.type === 'assistant' ? msg.message?.usage : undefined;
      if (u && msg.message.id && !counted.has(msg.message.id)) {
        counted.add(msg.message.id);
        tokens.input += u.input_tokens ?? 0; tokens.output += u.output_tokens ?? 0;
        tokens.cacheRead += u.cache_read_input_tokens ?? 0; tokens.cacheWrite += u.cache_creation_input_tokens ?? 0;
      }
      if (msg.type === 'result') return { text: typeof msg.result === 'string' ? msg.result : resultError(msg), costUsd: msg.total_cost_usd ?? 0, tokens };
    }
    return { text: '', costUsd: 0, tokens };
  }
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((res, rej) => {
  const t = setTimeout(res, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); rej(new Error('aborted')); }, { once: true });
});

/** Simulated engine for trying Invoke without an API key (INVOKE_MOCK=1). It still goes through real guards. */
export class MockEngine implements Engine {
  private n = 0;
  async runTurn(t: TurnInput) {
    const s = t.abort.signal;
    const run = ++this.n;
    t.emit({ type: 'init', sdkSessionId: t.sdkSessionId ?? 'mock-' + Date.now(), mcp: Object.keys(t.mcpServers).filter(k => k !== 'invoke').map(name => ({ name, status: 'connected' })) });
    const todos = (done: number) => ({
      todos: ['Understand the request', 'Write notes to docs/', 'Check the folder'].map((content, i) => ({
        content, status: i < done ? 'completed' : i === done ? 'in_progress' : 'pending', activeForm: content,
      })),
    });
    const tool = async (name: string, input: unknown, out: () => string) => {
      const id = `mock_${run}_${name}_${Math.random().toString(36).slice(2, 7)}`;
      t.emit({ type: 'tool_start', toolUseId: id, name, input });
      const h = await t.hooks.pre(name, input);
      if (h.block) { t.emit({ type: 'tool_end', toolUseId: id, isError: true, output: h.block }); return false; }
      const d = await t.guard(name, input);
      if (!d.allow) { t.emit({ type: 'tool_end', toolUseId: id, isError: true, output: d.message }); return false; }
      await sleep(300, s);
      const output = out();
      t.emit({ type: 'tool_end', toolUseId: id, isError: false, output });
      await t.hooks.post(name, input, output);
      return true;
    };
    await t.hooks.prompt(t.prompt);

    if (t.prompt.trim() === '/compact') {
      t.emit({ type: 'assistant_text', text: '(Mock mode) Conversation compacted.' });
      t.emit({ type: 'context', used: 4000, max: 200000 });
      t.emit({ type: 'result', totalCostUsd: 0.001, turns: 1, isError: false });
      return;
    }
    if (t.permissionMode === 'plan') {
      const ok = await tool('ExitPlanMode', { plan: '1. Understand the request\n2. Write notes to docs/\n3. Check the folder' }, () => 'Plan approved');
      if (!ok) {
        t.emit({ type: 'assistant_text', text: '(Mock mode) Plan not approved, so I stopped.' });
        t.emit({ type: 'result', totalCostUsd: 0.001, turns: 1, isError: false });
        return;
      }
    }
    await tool('TodoWrite', todos(0), () => 'ok');
    const intro = `(Mock mode) Working on: "${t.prompt.split('\n').filter(l => l.trim()).pop()?.slice(0, 120)}". `;
    for (const word of intro.split(/(?<= )/)) { t.emit({ type: 'text_delta', text: word }); await sleep(30, s); }
    t.emit({ type: 'assistant_text', text: intro });
    await sleep(400, s);
    await tool('TodoWrite', todos(1), () => 'ok');
    const file = path.join(t.folder, 'docs', `notes-${run}.md`);
    await tool('Write', { file_path: file, content: '' }, () => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const linked = t.prompt.includes('<linked_session') ? '\n\nThis turn included context from a linked session.' : '';
      fs.writeFileSync(file, `# Notes ${run}\n\nRequest:\n\n> ${t.prompt.replace(/\n/g, '\n> ').slice(0, 2000)}\n\n| Step | Status |\n| --- | --- |\n| Understand | done |\n| Write notes | done |${linked}\n`);
      return `File created at ${file}`;
    });
    await tool('TodoWrite', todos(2), () => 'ok');
    await tool('Bash', { command: 'ls -la', description: 'List the folder' }, () => fs.readdirSync(t.folder).join('\n'));
    await tool('TodoWrite', todos(3), () => 'ok');
    const skills = Array.isArray(t.skills) && t.skills.length ? ` Skills on: ${t.skills.length}. Agents: ${Object.keys(t.agents ?? {}).join(', ') || 'none'}.` : '';
    const stop = await t.hooks.stop(false);
    if (stop.continueWith) {
      t.emit({ type: 'assistant_text', text: `(Mock mode) A hook asked me to keep going: ${stop.continueWith.split('\n')[0]}` });
      await t.hooks.stop(true);
    }
    const outro = `Done. I wrote docs/notes-${run}.md; open it from the Docs tab.${skills}`;
    for (const word of outro.split(/(?<= )/)) { t.emit({ type: 'text_delta', text: word }); await sleep(30, s); }
    t.emit({ type: 'assistant_text', text: outro });
    t.emit({ type: 'usage', tokens: { input: 1200, output: 340, cacheRead: 8800, cacheWrite: 0 } });
    t.emit({ type: 'context', used: 10340 * run, max: 200000 });
    t.emit({ type: 'result', totalCostUsd: 0.0042, turns: 3, isError: false });
  }

  async summarize(text: string) {
    return `(Mock summary) ${text.replace(/\s+/g, ' ').slice(-600)}`;
  }

  async title(text: string) {
    return quickTitle(text);
  }

  async review() {
    return { text: 'Looks fine for a mock run.\nVERDICT: PASS', costUsd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  }
}
