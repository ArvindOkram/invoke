import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './store.js';

// The API key lives in its own file, readable only by this user, and never in state.json,
// which is sent to the browser.
const FILE = path.join(HOME, 'secrets.json');
const KEY_RE = /^sk-ant-[A-Za-z0-9_-]{20,}$/;

export type KeySource = 'env' | 'saved' | 'login';
export interface KeyStatus { hasKey: boolean; source?: KeySource; masked?: string }

const fromEnv = !!process.env.ANTHROPIC_API_KEY;
let saved: string | undefined;
try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8')).anthropicApiKey; } catch { /* no saved key yet */ }
// A key in the environment wins; otherwise the saved key is used for every session.
const currentKey = () => process.env.ANTHROPIC_API_KEY || saved;
const CREDENTIALS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'];

/**
 * The environment for Claude itself. The saved key is never put in Invoke's own environment, and Claude Code is told
 * to strip credentials from the commands, hooks and connectors it starts.
 */
export function claudeEnv(): Record<string, string | undefined> {
  const key = currentKey();
  return { ...process.env, ...(key ? { ANTHROPIC_API_KEY: key } : {}), CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1' };
}

/** The environment for hooks and other commands Invoke runs: everything except the API key and sign-in tokens. */
export function withoutCredentials(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env };
  for (const k of CREDENTIALS) delete out[k];
  return out;
}

const mask = (k: string) => `${k.slice(0, 7)}…${k.slice(-4)}`;

export function keyStatus(): KeyStatus {
  const key = currentKey();
  if (key) return { hasKey: true, source: fromEnv ? 'env' : 'saved', masked: mask(key) };
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return { hasKey: true, source: 'login' };
  return { hasKey: false };
}

export function revealKey(): string {
  const key = currentKey();
  if (!key) throw new KeyError('No API key is set.');
  return key;
}

export class KeyError extends Error {}

/** Checks the key with Anthropic, then saves it. Returns whether Anthropic could be reached to check it. */
export async function saveKey(raw: string): Promise<{ verified: boolean }> {
  const key = raw.trim();
  if (fromEnv) throw new KeyError('This key comes from the ANTHROPIC_API_KEY environment variable. Change it there, or unset it to save one here.');
  if (!KEY_RE.test(key)) throw new KeyError('That does not look like an Anthropic API key. Keys start with "sk-ant-".');
  let verified = false;
  try {
    const res = await fetch('https://api.anthropic.com/v1/models?limit=1', {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401 || res.status === 403) throw new KeyError('Anthropic did not accept this key. Check it was copied in full and is still active.');
    verified = res.ok;
  } catch (e) {
    if (e instanceof KeyError) throw e;
    // Offline or blocked: save it anyway; the first session will show any problem.
  }
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ anthropicApiKey: key }), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
  saved = key;
  return { verified };
}

export function removeKey() {
  if (fromEnv) throw new KeyError('This key comes from the ANTHROPIC_API_KEY environment variable, so it can only be removed there.');
  fs.rmSync(FILE, { force: true });
  saved = undefined;
}
