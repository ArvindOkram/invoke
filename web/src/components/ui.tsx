import { Component, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { InsightBlock } from './Insights';

// ---------- Icons (stroke icons on a 24px grid) ----------
const PATHS = {
  plus: 'M12 5v14M5 12h14',
  settings: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M21 21l-4.3-4.3',
  x: 'M18 6 6 18M6 6l12 12',
  send: 'M5 12h14M13 6l6 6-6 6',
  stop: 'M7 7h10v10H7z',
  paperclip: 'm21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48',
  more: 'M12 12h.01M19 12h.01M5 12h.01',
  panelRight: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M15 3v18',
  panelLeft: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 3v18',
  fork: 'M6 3v12 M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 9a9 9 0 0 1-9 9',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  share: 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8 M16 6l-4-4-4 4 M12 2v13',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3',
  archive: 'M3 4h18v4H3z M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8 M10 12h4',
  trash: 'M3 6h18 M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6 M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  edit: 'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z',
  copy: 'M9 9h11v11H9z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  check: 'M20 6 9 17l-5-5',
  chevronDown: 'm6 9 6 6 6-6',
  chevronRight: 'm9 6 6 6-6 6',
  arrowDown: 'M12 5v14 M19 12l-7 7-7-7',
  undo: 'M3 7v6h6 M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13',
  columns: 'M12 3v18 M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v2 M12 20v2 M4.93 4.93l1.41 1.41 M17.66 17.66l1.41 1.41 M2 12h2 M20 12h2 M6.34 17.66l-1.41 1.41 M19.07 4.93l-1.41 1.41',
  moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z',
  monitor: 'M2 4h20v12H2z M8 20h8 M12 16v4',
  folder: 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2z',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6',
  terminal: 'm4 17 6-6-6-6 M12 19h8',
  tool: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  sparkles: 'M12 3l1.9 5.8L20 10.7l-5.8 1.9L12 18.5l-1.9-5.9L4 10.7l6.1-1.9z M5 3v4 M3 5h4 M19 17v4 M17 19h4',
  bolt: 'M13 2 3 14h9l-1 8 10-12h-9z',
  key: 'M15 7a4 4 0 1 1-3.9 4.9L3 20v-3h3v-3h3l1.1-1.1A4 4 0 0 1 15 7z M16.5 9.5h.01',
  keyboard: 'M2 6h20v12H2z M6 10h.01 M10 10h.01 M14 10h.01 M18 10h.01 M7 14h10',
  command: 'M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  layers: 'm12 2 10 5-10 5L2 7z M2 17l10 5 10-5 M2 12l10 5 10-5',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z M4 19.5V22h16',
  activity: 'M22 12h-4l-3 9L9 3l-3 9H2',
  plug: 'M12 22v-5 M9 8V2 M15 8V2 M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z',
  bot: 'M12 8V4H8 M4 8h16v12H4z M2 14h2 M20 14h2 M15 13v2 M9 13v2',
  hook: 'M18 6a3 3 0 1 0-6 0v9a3 3 0 1 1-6 0v-3',
  alert: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z M12 9v4 M12 17h.01',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 16v-4 M12 8h.01',
  list: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
  external: 'M15 3h6v6 M10 14 21 3 M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={`ic ${className ?? ''}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

export function IconButton({ icon, label, onClick, disabled, active, className, size }: {
  icon: IconName; label: string; onClick?: () => void; disabled?: boolean; active?: boolean; className?: string; size?: number;
}) {
  return (
    <button className={`icon-btn ${active ? 'on' : ''} ${className ?? ''}`} onClick={onClick} disabled={disabled} title={label} aria-label={label}>
      <Icon name={icon} size={size} />
    </button>
  );
}

// ---------- Error boundary ----------
/** Shows the fallback instead of unmounting the whole app when one part fails to render (for example odd model output). */
export class Boundary extends Component<{ fallback: ReactNode; resetKey?: unknown; children?: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(prev: { resetKey?: unknown }) { if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false }); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

// ---------- Markdown, with a copy button on code blocks ----------
function CodeBlock({ children, streaming }: { children?: ReactNode; streaming: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const lang = (() => {
    const c = (children as { props?: { className?: string } } | undefined)?.props?.className;
    return c?.match(/language-(\S+)/)?.[1];
  })();
  if (lang === 'insights') {
    const raw = String((children as { props?: { children?: unknown } } | undefined)?.props?.children ?? '');
    return <Boundary fallback={<pre className="insights">{raw}</pre>}><InsightBlock raw={raw} streaming={streaming} /></Boundary>;
  }
  return (
    <div className="codeblock">
      <div className="codeblock-head">
        <span>{lang ?? 'code'}</span>
        <button className="codeblock-copy" onClick={() => {
          void navigator.clipboard.writeText(ref.current?.innerText ?? '').catch(() => {});
          setCopied(true); setTimeout(() => setCopied(false), 1200);
        }}><Icon name={copied ? 'check' : 'copy'} size={13} />{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}

export function Markdown({ text }: { text: string }) {
  // An odd number of fences means the last code block is still streaming in.
  const streaming = (text.match(/^\s*```/gm)?.length ?? 0) % 2 === 1;
  return (
    <div className="md">
      <Boundary resetKey={text} fallback={<pre>{text}</pre>}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noreferrer noopener" />,
            pre: ({ node: _n, children }) => <CodeBlock streaming={streaming}>{children}</CodeBlock>,
          }}
        >
          {text}
        </ReactMarkdown>
      </Boundary>
    </div>
  );
}

// ---------- Modal ----------
const modalStack: object[] = [];

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode; className?: string }) {
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    // Only the topmost dialog closes on Escape.
    const me = {};
    modalStack.push(me);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && modalStack[modalStack.length - 1] === me) { e.stopPropagation(); onClose.current(); } };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); modalStack.splice(modalStack.indexOf(me), 1); };
  }, []);
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) props.onClose(); }}>
      <div className={`modal ${props.wide ? 'wide' : ''} ${props.className ?? ''}`} role="dialog" aria-modal aria-label={props.title}>
        <header className="modal-head">
          <h2>{props.title}</h2>
          <IconButton icon="x" label="Close" onClick={props.onClose} />
        </header>
        <div className="modal-body">{props.children}</div>
        {props.footer && <footer className="modal-foot">{props.footer}</footer>}
      </div>
    </div>
  );
}

// ---------- Toasts ----------
export interface Toast { id: number; kind: 'error' | 'success' | 'info'; text: string }
let toasts: Toast[] = [];
let nextToast = 1;
const toastSubs = new Set<() => void>();
const emitToasts = () => toastSubs.forEach(f => f());

export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = nextToast++;
  toasts = [...toasts, { id, kind, text }].slice(-4);
  emitToasts();
  setTimeout(() => dismissToast(id), kind === 'error' ? 6000 : 3000);
}
function dismissToast(id: number) { toasts = toasts.filter(t => t.id !== id); emitToasts(); }

export function Toaster() {
  const list = useSyncExternalStore(f => { toastSubs.add(f); return () => toastSubs.delete(f); }, () => toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map(t => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <Icon name={t.kind === 'error' ? 'alert' : t.kind === 'success' ? 'check' : 'info'} />
          <span>{t.text}</span>
          <button className="icon-btn" onClick={() => dismissToast(t.id)} aria-label="Dismiss"><Icon name="x" size={14} /></button>
        </div>
      ))}
    </div>
  );
}

export function useToastError() {
  return (e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error');
}

// ---------- Confirm and prompt, as promises ----------
interface Ask {
  title: string; body?: string; confirm?: string; danger?: boolean;
  input?: { value: string; placeholder?: string };
  choices?: { label: string; value: string }[];
  resolve: (v: string | boolean | null) => void;
}
let ask: Ask | null = null;
const askSubs = new Set<() => void>();
const setAsk = (a: Ask | null) => { ask = a; askSubs.forEach(f => f()); };

export function confirmDialog(o: { title: string; body?: string; confirm?: string; danger?: boolean }): Promise<boolean> {
  return new Promise(resolve => setAsk({ ...o, resolve: v => resolve(v === true) }));
}
export function promptDialog(o: { title: string; body?: string; value?: string; placeholder?: string; confirm?: string }): Promise<string | null> {
  return new Promise(resolve => setAsk({ ...o, input: { value: o.value ?? '', placeholder: o.placeholder }, resolve: v => resolve(typeof v === 'string' ? v : null) }));
}
export function chooseDialog(o: { title: string; body?: string; choices: { label: string; value: string }[] }): Promise<string | null> {
  return new Promise(resolve => setAsk({ ...o, resolve: v => resolve(typeof v === 'string' ? v : null) }));
}

export function AskHost() {
  const a = useSyncExternalStore(f => { askSubs.add(f); return () => askSubs.delete(f); }, () => ask);
  const [value, setValue] = useState('');
  useEffect(() => { setValue(a?.input?.value ?? ''); }, [a]);
  if (!a) return null;
  const done = (v: string | boolean | null) => { setAsk(null); a.resolve(v); };
  const ok = () => done(a.input ? value : true);
  return (
    <Modal title={a.title} onClose={() => done(null)} className="ask"
      footer={a.choices ? <button onClick={() => done(null)}>Cancel</button> : <>
        <button onClick={() => done(null)}>Cancel</button>
        <button className={a.danger ? 'danger-solid' : 'primary'} onClick={ok} autoFocus={!a.input}>{a.confirm ?? 'OK'}</button>
      </>}>
      {a.body && <p className="ask-body">{a.body}</p>}
      {a.input && <input autoFocus value={value} placeholder={a.input.placeholder} onChange={e => setValue(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') ok(); }} />}
      {a.choices && <div className="choice-list">{a.choices.map(c => <button key={c.value} onClick={() => done(c.value)}>{c.label}</button>)}</div>}
    </Modal>
  );
}

// ---------- Dropdown menu ----------
export interface MenuItem { label: string; icon?: IconName; onClick: () => void; danger?: boolean; disabled?: boolean; hint?: string }

export function Menu({ items, icon = 'more', label = 'More actions' }: { items: (MenuItem | 'sep')[]; icon?: IconName; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close); window.addEventListener('keydown', close);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', close); };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref}>
      <IconButton icon={icon} label={label} onClick={() => setOpen(o => !o)} active={open} />
      {open && (
        <div className="menu" role="menu">
          {items.map((it, i) => it === 'sep' ? <div key={i} className="menu-sep" /> : (
            <button key={i} role="menuitem" className={`menu-item ${it.danger ? 'danger' : ''}`} disabled={it.disabled}
              onClick={() => { setOpen(false); it.onClick(); }}>
              {it.icon && <Icon name={it.icon} />}<span>{it.label}</span>{it.hint && <kbd>{it.hint}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Small helpers ----------
export function useLocalState<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(() => {
    try { const raw = localStorage.getItem(key); return raw === null ? initial : JSON.parse(raw) as T; } catch { return initial; }
  });
  const set = (next: T | ((p: T) => T)) => setV(prev => {
    const val = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* storage unavailable */ }
    return val;
  });
  return [v, set];
}

export function relTime(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.round(s / 86400)}d ago`;
  return new Date(ts).toLocaleDateString();
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';
