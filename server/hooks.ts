import { spawn } from 'node:child_process';
import type { HookDef, HookEvent } from '../shared/types.js';
import { withoutCredentials } from './secrets.js';

export interface HookRun { hook: HookDef; ok: boolean; code: number | null; output: string; ms: number }

/** Tool events match on a comma-separated list of tool name globs; other events always match. */
export function hookMatches(h: HookDef, event: HookEvent, toolName?: string): boolean {
  if (h.event !== event) return false;
  if (!toolName || !h.matcher?.trim() || h.matcher.trim() === '*') return true;
  return h.matcher.split(/[,|]/).map(x => x.trim()).filter(Boolean).some(p =>
    new RegExp('^' + p.replace(/[.+^${}()[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i').test(toolName));
}

/** Runs one hook in the session folder with the event JSON on stdin. */
export function runHook(h: HookDef, input: Record<string, unknown>, ctx: { folder: string; sessionId: string }): Promise<HookRun> {
  const started = Date.now();
  const toolInput = (input.tool_input ?? {}) as Record<string, unknown>;
  const file = [toolInput.file_path, toolInput.notebook_path, toolInput.path].find(v => typeof v === 'string') as string | undefined;
  return new Promise(resolve => {
    const child = spawn('/bin/bash', ['-c', h.command], {
      cwd: ctx.folder,
      env: {
        ...withoutCredentials(process.env),
        INVOKE_EVENT: h.event, INVOKE_TOOL: String(input.tool_name ?? ''), INVOKE_FILE: file ?? '',
        INVOKE_FOLDER: ctx.folder, INVOKE_SESSION: ctx.sessionId,
      },
    });
    let out = '';
    const add = (b: Buffer) => { if (out.length < 20000) out += b.toString(); };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    const timer = setTimeout(() => { out += `\n(timed out after ${h.timeoutSec ?? 60}s)`; child.kill('SIGKILL'); }, (h.timeoutSec ?? 60) * 1000);
    child.on('error', e => { out += String(e); });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ hook: h, ok: code === 0, code, output: out.trim().slice(-8000), ms: Date.now() - started });
    });
    child.stdin.on('error', () => { /* hook did not read stdin */ });
    child.stdin.end(JSON.stringify(input));
  });
}

export interface HookContext { folder: string; sessionId: string; onRun: (r: HookRun) => void }

/** The session's hooks for one turn, with plain results each engine maps to its own format. */
export class HookSet {
  constructor(private defs: HookDef[], private ctx: HookContext) {}

  get size() { return this.defs.length; }

  private async run(event: HookEvent, input: Record<string, unknown>, toolName?: string) {
    const runs: HookRun[] = [];
    for (const h of this.defs.filter(d => hookMatches(d, event, toolName))) {
      const r = await runHook(h, { hook_event_name: event, ...input }, this.ctx);
      this.ctx.onRun(r);
      runs.push(r);
    }
    return runs;
  }

  /** Exit code 2, or any failure of a "block" hook, stops the tool call. */
  async pre(toolName: string, toolInput: unknown): Promise<{ block?: string }> {
    const runs = await this.run('PreToolUse', { tool_name: toolName, tool_input: toolInput }, toolName);
    const stop = runs.find(r => !r.ok && (r.code === 2 || r.hook.onFail === 'block'));
    return stop ? { block: `Hook "${stop.hook.name}" stopped this: ${stop.output || `exit ${stop.code}`}` } : {};
  }

  async post(toolName: string, toolInput: unknown, toolResponse: unknown): Promise<{ block?: string; context?: string }> {
    const runs = await this.run('PostToolUse', { tool_name: toolName, tool_input: toolInput, tool_response: toolResponse }, toolName);
    const failed = runs.filter(r => !r.ok && r.hook.onFail !== 'ignore');
    const text = failed.map(r => `Hook "${r.hook.name}" failed:\n${r.output}`).join('\n\n');
    if (failed.some(r => r.hook.onFail === 'block' || r.code === 2)) return { block: text };
    return text ? { context: text } : {};
  }

  /** Output of successful hooks is added to the prompt as context. */
  async prompt(prompt: string): Promise<{ block?: string; context?: string }> {
    const runs = await this.run('UserPromptSubmit', { prompt });
    const stop = runs.find(r => !r.ok && (r.code === 2 || r.hook.onFail === 'block'));
    if (stop) return { block: `Hook "${stop.hook.name}" stopped this message: ${stop.output}` };
    const context = runs.filter(r => r.ok && r.output).map(r => r.output).join('\n');
    return context ? { context } : {};
  }

  async sessionStart(): Promise<{ context?: string }> {
    const runs = await this.run('SessionStart', {});
    const context = runs.filter(r => r.ok && r.output).map(r => r.output).join('\n');
    return context ? { context } : {};
  }

  /** A failing feedback or block hook sends Claude back to work once, with the output. */
  async stop(alreadyContinued: boolean): Promise<{ continueWith?: string }> {
    if (alreadyContinued) return {};
    const runs = await this.run('Stop', {});
    const failed = runs.filter(r => !r.ok && r.hook.onFail !== 'ignore');
    if (!failed.length) return {};
    return { continueWith: `${failed.map(r => `Hook "${r.hook.name}" failed:\n${r.output}`).join('\n\n')}\n\nFix this before you finish.` };
  }
}
