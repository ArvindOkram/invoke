import { useEffect, useReducer, useRef } from 'react';
import type { ChatItem, ServerEvent, Session, SessionMeta, TokenUsage, Workspace } from '../../shared/types';

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || res.statusText);
  return data as T;
}

export interface AppState {
  connected: boolean;
  loaded: boolean;
  mock: boolean;
  models: string[];
  workspace?: Workspace;
  sessions: Record<string, Session>;
  order: string[];
  docsTick: Record<string, { path: string; n: number }>;
}

type Action = { type: 'event'; ev: ServerEvent } | { type: 'connected'; value: boolean };

const initial: AppState = { connected: false, loaded: false, mock: false, models: [], sessions: {}, order: [], docsTick: {} };

function upsertItem(items: ChatItem[], item: ChatItem): ChatItem[] {
  const i = items.findIndex(x => x.id === item.id);
  if (i === -1) return [...items, item];
  const copy = items.slice();
  copy[i] = item;
  return copy;
}

function reducer(state: AppState, action: Action): AppState {
  if (action.type === 'connected') return { ...state, connected: action.value };
  const ev = action.ev;
  switch (ev.type) {
    case 'snapshot': {
      const sessions: Record<string, Session> = {};
      for (const s of ev.sessions) sessions[s.id] = s;
      return { ...state, loaded: true, mock: ev.mock, models: ev.models, workspace: ev.workspace, sessions, order: ev.sessions.map(s => s.id) };
    }
    case 'workspace':
      return { ...state, workspace: ev.workspace };
    case 'session': {
      const prev = state.sessions[ev.session.id];
      const next: Session = { ...(ev.session as SessionMeta), messages: prev?.messages ?? [] };
      return {
        ...state,
        sessions: { ...state.sessions, [next.id]: next },
        order: prev ? state.order : [next.id, ...state.order],
      };
    }
    case 'session_deleted': {
      const { [ev.sessionId]: _gone, ...rest } = state.sessions;
      return { ...state, sessions: rest, order: state.order.filter(x => x !== ev.sessionId) };
    }
    case 'item': {
      const s = state.sessions[ev.sessionId];
      if (!s) return state;
      return { ...state, sessions: { ...state.sessions, [s.id]: { ...s, messages: upsertItem(s.messages, ev.item) } } };
    }
    case 'docs_changed': {
      const n = (state.docsTick[ev.sessionId]?.n ?? 0) + 1;
      return { ...state, docsTick: { ...state.docsTick, [ev.sessionId]: { path: ev.path, n } } };
    }
  }
  return state;
}

/** Live app state over a WebSocket that reconnects on its own. */
export function useInvoke() {
  const [state, dispatch] = useReducer(reducer, initial);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let stopped = false;
    let retry: number | undefined;
    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => dispatch({ type: 'connected', value: true });
      ws.onmessage = e => dispatch({ type: 'event', ev: JSON.parse(e.data) });
      ws.onclose = () => {
        dispatch({ type: 'connected', value: false });
        if (!stopped) retry = window.setTimeout(connect, 1000);
      };
    };
    connect();
    return () => { stopped = true; clearTimeout(retry); wsRef.current?.close(); };
  }, []);

  return state;
}

export const sessionLink = (id: string) => `invoke://session/${id}`;

export function shortModel(m: string) {
  return m.replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/^./, c => c.toUpperCase());
}

export function money(n: number) {
  return n < 0.01 && n > 0 ? '<$0.01' : `$${n.toFixed(2)}`;
}

export const compactNumber = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);

export const totalTokens = (t?: TokenUsage) => t ? t.input + t.output + t.cacheRead + t.cacheWrite : 0;

export function tokens(t?: TokenUsage) {
  return `${compactNumber(totalTokens(t))} tokens`;
}

export function tokenBreakdown(t?: TokenUsage) {
  if (!t) return 'No token usage recorded yet';
  return `Input ${t.input.toLocaleString()} · Output ${t.output.toLocaleString()}\nCache read ${t.cacheRead.toLocaleString()} · Cache write ${t.cacheWrite.toLocaleString()}`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
