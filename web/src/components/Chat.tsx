import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChatItem, Effort, PermissionMode, Session, SlashCommand, Workspace } from '../../../shared/types';
import { api, compactNumber, money, sessionLink, shortModel, tokenBreakdown, tokens } from '../api';
import { Icon, IconButton, Markdown, Menu, Modal, MOD, chooseDialog, confirmDialog, toast, useToastError, type IconName } from './ui';
import { StatusDot } from './Sidebar';

const SLASH = [
  { cmd: '/compact', desc: 'Summarise the conversation to free up the context window' },
  { cmd: '/link-chat ', desc: 'Pull another session’s context into this message (paste its link)' },
];

const STARTERS: Record<string, string[]> = {
  coding: ['Give me a tour of this codebase', 'Find and fix the failing tests', 'Review my uncommitted changes', 'Add tests for the least-covered module'],
  marketing: ['Draft a campaign brief for our next launch', 'Write 5 LinkedIn posts from the latest blog', 'Plan a 4-email welcome sequence', 'Rewrite this landing page hero'],
  research: ['Write a research brief on…', 'Compare the top 5 competitors in…', 'Summarise the key papers on…', 'Fact-check this draft'],
  data: ['Profile the CSV files in this folder', 'What changed in the numbers last month?', 'Suggest the right chart for this data', 'Review this SQL for mistakes'],
  design: ['Critique this screen design', 'Write UI copy for the signup flow', 'Run an accessibility check', 'Map the user flow for onboarding'],
};
const DEFAULT_STARTERS = ['What is in this folder?', 'Make a plan before changing anything', 'Summarise the README', 'Find TODOs and list them'];

export function Chat(props: {
  session: Session; sessions: Session[]; models: string[]; workspace?: Workspace;
  onOpenDoc: (path: string) => void; panelOpen: boolean; onTogglePanel: () => void;
  sidebarOpen: boolean; onShowSidebar: () => void; onSelect: (id: string) => void;
}) {
  const s = props.session;
  const fail = useToastError();
  const draftKey = `invoke.draft.${s.id}`;
  const [text, setText] = useState(() => { try { return sessionStorage.getItem(draftKey) ?? ''; } catch { return ''; } });
  const [sending, setSending] = useState(false);
  const [share, setShare] = useState(false);
  const [handoffItem, setHandoffItem] = useState<ChatItem | undefined>();
  const [compareItem, setCompareItem] = useState<ChatItem | undefined>();
  const [attachments, setAttachments] = useState<{ name: string; path: string }[]>([]);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [editingName, setEditingName] = useState(false);
  const [slashI, setSlashI] = useState(0);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  // Command files can change on disk, so reload them each time the user starts typing a command.
  const typingSlash = text.startsWith('/');
  useEffect(() => {
    if (!typingSlash) return;
    let live = true;
    api<SlashCommand[]>('GET', `/api/sessions/${s.id}/commands`).then(c => { if (live) setCommands(c); }, () => { /* keep the last list */ });
    return () => { live = false; };
  }, [s.id, typingSlash]);
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const busy = s.status === 'running' || s.status === 'needs_you';
  const others = props.sessions.filter(x => x.id !== s.id && !x.archived);
  const kit = props.workspace?.kits.find(k => k.id === (s.kitId ?? s.templateId));

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [s.messages, s.approvals, s.status]);

  useEffect(() => { try { if (text) sessionStorage.setItem(draftKey, text); else sessionStorage.removeItem(draftKey); } catch { /* storage unavailable */ } }, [text, draftKey]);

  // The message box grows with its text, up to a cap.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, window.innerHeight * 0.4)}px`;
  }, [text]);

  const patch = (body: Record<string, unknown>) => api('PATCH', `/api/sessions/${s.id}`, body).catch(fail);

  const send = async (override?: string) => {
    const body = override ?? [
      text.trim(),
      attachments.length ? `Attached files (open them with the Read tool):\n${attachments.map(a => `- ${a.path}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n');
    if (!body || uploading) return;
    setSending(true);
    try {
      const r = await api<{ queued?: boolean }>('POST', `/api/sessions/${s.id}/message`, { text: body });
      if (override === undefined) { setText(''); setAttachments([]); }
      if (r?.queued) toast('Queued: it runs when the current message finishes');
      stick.current = true;
    } catch (e) { fail(e); } finally { setSending(false); }
  };

  const stop = () => api('POST', `/api/sessions/${s.id}/stop`).catch(fail);

  const attach = async (files: Iterable<File>) => {
    for (const f of files) {
      if (f.size > 20 * 1024 * 1024) { fail(new Error(`${f.name} is over 20 MB`)); continue; }
      setUploading(n => n + 1);
      try {
        const data = await new Promise<string>((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, ''));
          r.onerror = () => rej(r.error);
          r.readAsDataURL(f);
        });
        const saved = await api<{ path: string; name: string }>('POST', `/api/sessions/${s.id}/attachments`, { name: f.name || 'pasted.png', data });
        setAttachments(a => [...a, saved]);
      } catch (e) { fail(e); } finally { setUploading(n => n - 1); }
    }
  };

  const fork = async () => {
    try { const f = await api<Session>('POST', `/api/sessions/${s.id}/fork`); props.onSelect(f.id); toast('Forked into a new session', 'success'); }
    catch (e) { fail(e); }
  };

  const rewind = async (item: ChatItem) => {
    const ok = await confirmDialog({
      title: 'Rewind files?', confirm: 'Rewind files',
      body: 'Puts back the files Claude changed from this message on. Changes made by shell commands are not undone, and the chat stays as it is.',
    });
    if (ok) await api('POST', `/api/sessions/${s.id}/rewind`, { itemId: item.id }).then(() => toast('Files rewound', 'success')).catch(fail);
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(`/link-chat ${sessionLink(s.id)}`).catch(() => {});
    toast('Copied a /link-chat line. Paste it into another session.', 'success');
  };

  const saveToFolder = async () => {
    try {
      const { path: folder } = await api<{ path: string | null }>('POST', '/api/pick-folder', { start: s.folder });
      if (!folder) return;
      const format = await chooseDialog({ title: 'Save transcript as', choices: [{ label: 'Markdown (.md)', value: 'md' }, { label: 'JSON with every setting (.json)', value: 'json' }] });
      if (!format) return;
      const r = await api<{ path: string }>('POST', `/api/sessions/${s.id}/export`, { format, folder });
      toast(`Saved to ${r.path}`, 'success');
    } catch (e) { fail(e); }
  };

  const remove = async () => {
    const ok = await confirmDialog({ title: `Delete “${s.name}”?`, body: 'Its chat history is removed. Files in the folder stay.', confirm: 'Delete', danger: true });
    if (ok) await api('DELETE', `/api/sessions/${s.id}`).catch(fail);
  };

  const ctx = s.context;
  const ctxPct = ctx ? Math.min(100, Math.round((ctx.used / ctx.max) * 100)) : 0;
  const allSlash = [...SLASH, ...commands.map(c => ({ cmd: `/${c.name} `, desc: [c.hint, c.description || (c.source === 'skill' ? 'Skill' : 'Command file')].filter(Boolean).join(' · ') }))];
  const slash = typingSlash && !text.includes('\n') ? allSlash.filter(c => c.cmd.startsWith(text.split(' ')[0]) && text.length <= c.cmd.length) : [];
  const canSend = !sending && uploading === 0 && (!!text.trim() || attachments.length > 0);
  const starters = STARTERS[kit?.id ?? ''] ?? DEFAULT_STARTERS;
  const groups = groupItems(s.messages);

  return (
    <section className="chat">
      <header className="chat-head">
        {!props.sidebarOpen && <IconButton icon="panelLeft" label={`Show sidebar (${MOD}B)`} onClick={props.onShowSidebar} />}
        <IconButton icon="menu" label="Sessions" onClick={props.onShowSidebar} className="only-mobile" />
        <div className="chat-title">
          <div className="chat-title-row">
            <StatusDot status={s.status} />
            {editingName ? (
              <input className="title-input" autoFocus defaultValue={s.name}
                onBlur={e => { const v = e.target.value.trim(); if (v && v !== s.name) void patch({ name: v }); setEditingName(false); }}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditingName(false); }} />
            ) : <h1 onClick={() => setEditingName(true)} title="Click to rename">{s.name}</h1>}
          </div>
          <div className="chat-sub">
            <button className="chip-btn" title={`${s.folder}\nClick to copy`} onClick={() => { void navigator.clipboard.writeText(s.folder).catch(() => {}); toast('Folder path copied'); }}>
              <Icon name="folder" size={13} /><span className="truncate">{s.folder.replace(/^\/Users\/[^/]+/, '~')}</span>
            </button>
            {kit && <span className="chip"><Icon name="layers" size={12} />{kit.name}</span>}
            {s.orchestrator && <span className="chip chip-accent" title="Can create and message other sessions, with your approval"><Icon name="bot" size={12} />Orchestrator</span>}
          </div>
        </div>
        <div className="chat-actions">
          <span className="stat" title={tokenBreakdown(s.tokens)}><b>{money(s.costUsd)}</b><span>{tokens(s.tokens)}</span></span>
          {busy && <button className="stop-btn" onClick={stop}><Icon name="stop" size={12} />Stop</button>}
          <IconButton icon="fork" label="Fork: copy this session with its history to try another direction" onClick={fork} />
          <Menu items={[
            { label: 'Copy /link-chat line', icon: 'link', onClick: copyLink },
            { label: 'Share context with a session…', icon: 'share', onClick: () => setShare(true), disabled: others.length === 0 },
            'sep',
            { label: 'Download .md', icon: 'download', onClick: () => { location.href = `/api/sessions/${s.id}/export?format=md`; } },
            { label: 'Download .json', icon: 'download', onClick: () => { location.href = `/api/sessions/${s.id}/export?format=json`; } },
            { label: 'Save transcript to a folder…', icon: 'folder', onClick: saveToFolder },
            'sep',
            { label: 'Rename', icon: 'edit', onClick: () => setEditingName(true) },
            { label: s.archived ? 'Unarchive' : 'Archive', icon: 'archive', onClick: () => patch({ archived: !s.archived }) },
            { label: 'Delete session', icon: 'trash', onClick: remove, danger: true },
          ]} />
          <IconButton icon="panelRight" label={`${props.panelOpen ? 'Hide' : 'Show'} side panel (${MOD}\\)`} onClick={props.onTogglePanel} active={props.panelOpen} />
        </div>
      </header>

      <div className="controls">
        <label className="ctl" title="How much the session may do without asking">
          <Icon name="shield" size={13} />
          <select value={s.permissionMode ?? 'default'} onChange={e => patch({ permissionMode: e.target.value as PermissionMode })}>
            <option value="default">Guards decide</option>
            <option value="acceptEdits">Accept edits</option>
            <option value="plan">Plan first</option>
          </select>
        </label>
        <label className="ctl" title="Model for this session">
          <Icon name="sparkles" size={13} />
          <select value={s.model} disabled={busy} onChange={e => patch({ model: e.target.value })}>
            {[...new Set([s.model, ...props.models])].map(m => <option key={m} value={m}>{shortModel(m)}</option>)}
          </select>
        </label>
        <label className="ctl" title="How hard Claude thinks before answering">
          <Icon name="bolt" size={13} />
          <select value={s.effort ?? ''} onChange={e => patch({ effort: (e.target.value || null) as Effort | null })}>
            <option value="">Default effort</option>
            {(['low', 'medium', 'high', 'xhigh', 'max'] as const).map(x => <option key={x} value={x}>{x} effort</option>)}
          </select>
        </label>
        <span className="ctl ctx" title={ctx ? `${ctx.used.toLocaleString()} of ${ctx.max.toLocaleString()} tokens in the context window after the last reply` : 'Shown after the first reply'}>
          <span className="meter"><span className={`meter-fill ${ctxPct >= 80 ? 'hot' : ''}`} style={{ width: `${ctxPct}%` }} /></span>
          {ctx ? `${ctxPct}% context` : 'Context –'}
          {ctx && ctxPct >= 60 && <button className="link small" disabled={busy || !s.sdkSessionId} onClick={() => send('/compact')}>Compact</button>}
        </span>
        {s.budgetUsd !== undefined && (
          <span className={`ctl ${s.costUsd >= s.budgetUsd ? 'bad' : ''}`} title="Session budget (change it in Setup → Limits)">
            Budget {money(s.costUsd)} / {money(s.budgetUsd)}
          </span>
        )}
      </div>

      <div className="messages" ref={scroller} onScroll={e => {
        const el = e.currentTarget;
        const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        stick.current = near;
        if (near !== atBottom) setAtBottom(near);
      }}>
        <div className="thread">
          {s.messages.length === 0 && (
            <div className="start">
              <div className="start-icon"><Icon name="sparkles" size={26} /></div>
              <h2>What should this session work on?</h2>
              <p>It works in <code>{s.folder}</code>{kit ? <> with the <b>{kit.name}</b> kit</> : null}. {s.permissionMode === 'plan' ? 'It plans first and waits for your approval before changing files.' : 'Risky actions wait for your approval.'}</p>
              <div className="starters">
                {starters.map(t => <button key={t} onClick={() => { setText(t); input.current?.focus(); }}>{t}</button>)}
              </div>
            </div>
          )}
          {groups.map((g, gi) => Array.isArray(g)
            ? <ToolGroup key={g[0].id} items={g} live={busy && gi === groups.length - 1} onOpenDoc={props.onOpenDoc} />
            : <Item key={g.id} item={g} onHandoff={others.length ? () => setHandoffItem(g) : undefined}
                onRewind={!busy && g.checkpoint ? () => rewind(g) : undefined} onCompare={() => setCompareItem(g)}
                sourceName={g.sourceSessionId ? props.sessions.find(x => x.id === g.sourceSessionId)?.name : undefined} />)}
          {s.status === 'running' && <div className="thinking"><span className="typing"><i /><i /><i /></span>{s.currentStep || 'Working…'}</div>}
        </div>
      </div>

      <div className="dock">
        {!atBottom && (
          <button className="jump" onClick={() => { const el = scroller.current; if (el) { stick.current = true; el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); } }}>
            <Icon name="arrowDown" size={14} />Latest
          </button>
        )}
        {s.approvals.map(a => <ApprovalCard key={a.id} sessionId={s.id} a={a} />)}
        {s.status === 'error' && s.error && <div className="error-bar"><Icon name="alert" size={14} />{s.error}</div>}
        {s.contextInbox.length > 0 && <div className="inbox-bar"><Icon name="share" size={14} />{s.contextInbox.length} shared context item{s.contextInbox.length > 1 ? 's' : ''} will go out with your next message.</div>}

        {(s.queue?.length ?? 0) > 0 && (
          <div className="queue">
            <div className="queue-title">Queued · runs when the current message finishes</div>
            {s.queue!.map((q, i) => (
              <div key={q.id} className="queue-item">
                <span className="queue-n">{i + 1}</span><span className="queue-text">{q.text}</span>
                <IconButton icon="x" size={13} label="Remove from queue" onClick={() => api('DELETE', `/api/sessions/${s.id}/queue/${q.id}`).catch(fail)} />
              </div>
            ))}
          </div>
        )}

        <div className={`composer ${dragging ? 'drag' : ''}`}
          onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); void attach(e.dataTransfer.files); }}>
          {slash.length > 0 && (
            <div className="slash">
              {slash.map((c, i) => (
                <button key={c.cmd} className={i === slashI % slash.length ? 'on' : ''} onMouseDown={e => { e.preventDefault(); setText(c.cmd); }}>
                  <code>{c.cmd.trim()}</code><span>{c.desc}</span>
                </button>
              ))}
            </div>
          )}
          {(attachments.length > 0 || uploading > 0) && (
            <div className="attachments">
              {attachments.map(a => (
                <span key={a.path} className="attachment" title={a.path}><Icon name="file" size={12} />{a.name}
                  <button onClick={() => setAttachments(x => x.filter(y => y.path !== a.path))} aria-label={`Remove ${a.name}`}><Icon name="x" size={11} /></button>
                </span>
              ))}
              {uploading > 0 && <span className="attachment"><span className="spinner sm" />Uploading…</span>}
            </div>
          )}
          <textarea
            ref={input}
            value={text}
            rows={1}
            placeholder={busy ? 'Working… anything you send now is queued' : `Message ${s.name}`}
            onChange={e => { setText(e.target.value); setSlashI(0); }}
            onPaste={e => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void attach(files); } }}
            onKeyDown={e => {
              if (slash.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setSlashI(i => i + (e.key === 'ArrowDown' ? 1 : slash.length - 1)); return; }
              if (slash.length && e.key === 'Tab') { e.preventDefault(); setText(slash[slashI % slash.length].cmd); return; }
              if (e.key === 'Escape' && busy && !text) { e.preventDefault(); void stop(); return; }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
            }}
          />
          <div className="composer-foot">
            <input ref={fileInput} type="file" multiple hidden onChange={e => { void attach(e.target.files ?? []); e.target.value = ''; }} />
            <IconButton icon="paperclip" label="Attach files (or drop / paste them here)" onClick={() => fileInput.current?.click()} />
            <span className="composer-hint">{busy && !text ? <><kbd>esc</kbd> stop</> : <><kbd>↵</kbd> send · <kbd>⇧↵</kbd> new line · <kbd>/</kbd> commands</>}</span>
            {busy && !canSend
              ? <button className="send stop" onClick={stop} title="Stop (Esc)"><Icon name="stop" size={14} /></button>
              : <button className="send" onClick={() => send()} disabled={!canSend} title={busy ? 'Queue message' : 'Send (Enter)'}>
                  {busy ? <span className="send-label">Queue</span> : <Icon name="send" size={16} />}
                </button>}
          </div>
          {dragging && <div className="drop-hint"><Icon name="paperclip" />Drop files to attach</div>}
        </div>
      </div>

      {compareItem && <CompareDialog session={s} item={compareItem} models={props.models} onClose={() => setCompareItem(undefined)} />}
      {share && <ShareDialog session={s} others={others} onClose={() => setShare(false)} />}
      {handoffItem && (
        <PickSession title="Hand off to…" others={others} onClose={() => setHandoffItem(undefined)}
          onPick={async id => { await api('POST', `/api/sessions/${s.id}/handoff`, { targetId: id, itemId: handoffItem.id }).then(() => toast('Handed off', 'success')).catch(fail); setHandoffItem(undefined); }}
          note="The selected message is sent to that session as its next message, and it starts working." />
      )}
    </section>
  );
}

/** Runs of tool calls collapse into one group, so the conversation reads as text. */
function groupItems(items: ChatItem[]): (ChatItem | ChatItem[])[] {
  const out: (ChatItem | ChatItem[])[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (it.role === 'tool' && it.tool) {
      if (Array.isArray(last)) last.push(it); else out.push([it]);
    } else out.push(it);
  }
  return out;
}

function toolIcon(name: string): IconName {
  if (name === 'Bash' || name === 'BashOutput') return 'terminal';
  if (/^(Read|Write|Edit|MultiEdit|NotebookEdit)$/.test(name)) return 'file';
  if (/^(Grep|Glob|WebSearch|WebFetch)$/.test(name)) return 'search';
  if (name === 'Task' || name === 'Agent') return 'bot';
  if (name === 'TodoWrite') return 'list';
  if (name.startsWith('mcp__')) return 'plug';
  return 'tool';
}

function ToolGroup({ items, live, onOpenDoc }: { items: ChatItem[]; live: boolean; onOpenDoc: (p: string) => void }) {
  const failed = items.filter(i => i.tool!.status === 'error' || i.tool!.status === 'blocked').length;
  const running = items.some(i => i.tool!.status === 'running');
  const [open, setOpen] = useState(false);
  const expanded = open || live || running;
  if (items.length === 1) return <ToolRow item={items[0]} onOpenDoc={onOpenDoc} />;
  return (
    <div className={`tool-group ${expanded ? 'open' : ''}`}>
      <button className="tool-group-head" onClick={() => setOpen(o => !o)}>
        <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={13} />
        <span>{running ? 'Working' : 'Used'} {items.length} tools</span>
        {failed > 0 && <span className="pill pill-error">{failed} failed</span>}
        <span className="tool-icons">{[...new Set(items.map(i => toolIcon(i.tool!.name)))].slice(0, 5).map(n => <Icon key={n} name={n} size={12} />)}</span>
      </button>
      {expanded && <div className="tool-group-body">{items.map(i => <ToolRow key={i.id} item={i} onOpenDoc={onOpenDoc} />)}</div>}
    </div>
  );
}

function ToolRow({ item, onOpenDoc }: { item: ChatItem; onOpenDoc: (p: string) => void }) {
  const [open, setOpen] = useState(false);
  const t = item.tool!;
  return (
    <div className={`tool tool-${t.status}`}>
      <button className="tool-row" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="tool-ic">{t.status === 'running' ? <span className="spinner sm" /> : <Icon name={toolIcon(t.name)} size={13} />}</span>
        <span className="tool-summary">{t.summary}</span>
        {t.status !== 'done' && t.status !== 'running' && <span className={`pill pill-${t.status}`}>{t.status === 'blocked' ? 'blocked' : 'failed'}</span>}
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} className="tool-chev" />
      </button>
      {t.docPath && <button className="link small tool-doc" onClick={() => onOpenDoc(t.docPath!)}><Icon name="external" size={12} />Open in reader</button>}
      {open && (
        <div className="tool-detail">
          <div className="tool-name">{t.name}</div>
          <pre>{JSON.stringify(t.input, null, 2)}</pre>
          {t.resultPreview && <pre className="result">{t.resultPreview}</pre>}
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="act" onClick={() => { void navigator.clipboard.writeText(text).catch(() => {}); setDone(true); setTimeout(() => setDone(false), 1200); }}>
      <Icon name={done ? 'check' : 'copy'} size={13} />{done ? 'Copied' : 'Copy'}
    </button>
  );
}

const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function Item({ item, onHandoff, onRewind, onCompare, sourceName }: {
  item: ChatItem; onHandoff?: () => void; onRewind?: () => void; onCompare?: () => void; sourceName?: string;
}) {
  const [open, setOpen] = useState(false);
  if (item.role === 'user') {
    return (
      <div className="msg user">
        <div className="bubble">{item.text}</div>
        <div className="msg-actions">
          <span className="msg-time">{time(item.ts)}</span>
          <CopyButton text={item.text} />
          {onRewind && <button className="act" onClick={onRewind} title="Restore files Claude changed from this message on"><Icon name="undo" size={13} />Rewind files</button>}
          {onCompare && <button className="act" onClick={onCompare} title="Run this message again with other models, side by side"><Icon name="columns" size={13} />Compare models</button>}
        </div>
      </div>
    );
  }
  if (item.stats) {
    const st = item.stats;
    return (
      <div className="msg stats"><span>
        {(st.durationMs / 1000).toFixed(1)}s · {compactNumber(st.tokens)} tokens · {money(st.costUsd)}{st.turns ? ` · ${st.turns} turns` : ''}
      </span></div>
    );
  }
  if (item.commandOutput) return <div className="msg cmd-out"><Markdown text={item.text} /></div>;
  if (item.role === 'system') return <div className="msg system"><span>{item.text}</span></div>;
  if (item.role === 'context') {
    return (
      <div className="msg context">
        <button className="context-head" onClick={() => setOpen(o => !o)}>
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={13} /><Icon name="share" size={13} />Context from {sourceName ?? 'another session'}
        </button>
        {open && <Markdown text={item.text} />}
      </div>
    );
  }
  return (
    <div className="msg assistant">
      <div className="avatar"><Icon name="sparkles" size={14} /></div>
      <div className="msg-body">
        <Markdown text={item.text || '…'} />
        {item.text && (
          <div className="msg-actions">
            <CopyButton text={item.text} />
            {onHandoff && <button className="act" onClick={onHandoff}><Icon name="send" size={13} />Send to another session</button>}
            <span className="msg-time">{time(item.ts)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function ApprovalCard({ sessionId, a }: { sessionId: string; a: Session['approvals'][number] }) {
  const fail = useToastError();
  const [note, setNote] = useState('');
  const [showInput, setShowInput] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const decide = (decision: 'approve' | 'allow_session' | 'deny') =>
    api('POST', `/api/sessions/${sessionId}/approvals/${a.id}`, { decision, note }).catch(fail);
  if (a.toolName === 'ExitPlanMode') {
    const plan = String((a.input as { plan?: unknown })?.plan ?? '');
    return (
      <div className="approval">
        <div className="approval-title"><Icon name="list" />Plan ready for your approval</div>
        {a.reviews && a.reviews.length > 0 && (
          <div className="reviews">
            <span className="muted small">{a.planRevised ? 'First draft reviewed by' : 'Reviewed by'}</span>
            {a.reviews.map(v => (
              <details key={v.reviewer} className={`review review-${v.verdict}`}>
                <summary><Icon name={v.verdict === 'pass' ? 'check' : 'alert'} size={12} />{v.reviewer}</summary>
                <div className="review-notes"><Markdown text={v.notes || '(no notes)'} /></div>
              </details>
            ))}
          </div>
        )}
        {a.planRevised && <div className="approval-note">Reviewers raised concerns on the first draft and Claude revised the plan below. The revision was not reviewed again; open a chip to check its points.</div>}
        <div className="plan"><Markdown text={plan || '(no plan text)'} /></div>
        <div className="approval-note">{a.planPath && <>Saved to <code>{a.planPath}</code>. </>}Approving ends plan mode, so the session can change files (guards still apply).</div>
        {showInput && <input autoFocus placeholder="What should change in the plan?" value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void decide('deny'); }} />}
        <div className="approval-actions">
          <button className="primary" onClick={() => decide('approve')}><Icon name="check" size={14} />Approve plan</button>
          <button onClick={() => (showInput ? decide('deny') : setShowInput(true))}>{showInput ? 'Send feedback' : 'Keep planning'}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="approval">
      <div className="approval-title"><Icon name="shield" />Approval needed<span className="approval-tool">{a.toolName}</span></div>
      <div className="approval-what">{a.summary}</div>
      {a.reason && <div className="approval-note">{a.reason}</div>}
      {showDetails && <pre>{JSON.stringify(a.input, null, 2)}</pre>}
      {showInput && <input autoFocus placeholder="Optional note for Claude (why, or what to do instead)" value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void decide('deny'); }} />}
      <div className="approval-actions">
        <button className="primary" onClick={() => decide('approve')}><Icon name="check" size={14} />Approve</button>
        <button onClick={() => decide('allow_session')} title={`Allow ${a.toolName} for the rest of this session`}>Allow for session</button>
        <button className="danger" onClick={() => (showInput ? decide('deny') : setShowInput(true))}>{showInput ? 'Deny with note' : 'Deny'}</button>
        <button className="link small right" onClick={() => setShowDetails(v => !v)}>{showDetails ? 'Hide details' : 'Details'}</button>
      </div>
    </div>
  );
}

export function PickSession(props: { title: string; note?: string; others: Session[]; onClose: () => void; onPick: (id: string) => void }) {
  return (
    <Modal title={props.title} onClose={props.onClose}>
      {props.note && <p className="muted">{props.note}</p>}
      <div className="pick-list">
        {props.others.map(o => (
          <button key={o.id} className="pick" onClick={() => props.onPick(o.id)}>
            <StatusDot status={o.status} /><span className="pick-name">{o.name}</span><span className="muted small truncate">{o.folder}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function ShareDialog({ session, others, onClose }: { session: Session; others: Session[]; onClose: () => void }) {
  const fail = useToastError();
  const [target, setTarget] = useState(others[0]?.id ?? '');
  const [mode, setMode] = useState<'summary' | 'last' | 'transcript'>('summary');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await api('POST', `/api/sessions/${session.id}/share`, { targetId: target, mode }); toast('Context shared', 'success'); onClose(); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  const MODES = [
    { id: 'summary', label: 'A summary written by Claude', sub: 'Best for long sessions' },
    { id: 'last', label: 'The last reply only', sub: 'Quick and exact' },
    { id: 'transcript', label: 'Recent messages, as they are', sub: 'Most detail' },
  ] as const;
  return (
    <Modal title={`Share context from “${session.name}”`} onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={!target || busy} onClick={go}>{busy ? 'Preparing…' : 'Share'}</button></>}>
      <label>Send to
        <select value={target} onChange={e => setTarget(e.target.value)}>
          {others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <div className="option-cards">
        {MODES.map(m => (
          <button key={m.id} className={`option-card ${mode === m.id ? 'on' : ''}`} onClick={() => setMode(m.id)}>
            <b>{m.label}</b><span>{m.sub}</span>
          </button>
        ))}
      </div>
      <p className="muted small">The receiving session shows it as a context card and sends it with its next message. Nothing is shared automatically.</p>
    </Modal>
  );
}

function CompareDialog({ session, item, models, onClose }: { session: Session; item: ChatItem; models: string[]; onClose: () => void }) {
  const fail = useToastError();
  const [picked, setPicked] = useState<string[]>(models.filter(m => m !== session.model).slice(0, 2));
  const [mode, setMode] = useState<PermissionMode>('plan');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await api('POST', `/api/sessions/${session.id}/compare`, { itemId: item.id, models: picked, mode }); toast(`Started ${picked.length} sessions in the sidebar`, 'success'); onClose(); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <Modal title="Compare models" onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={!picked.length || busy} onClick={go}>Start {picked.length} session{picked.length === 1 ? '' : 's'}</button></>}>
      <p className="muted small">Runs this message in a new session per model, with this session's instructions, knowledge and guards. They appear in the sidebar and work side by side.</p>
      <blockquote className="quote">{item.text.slice(0, 400)}</blockquote>
      <div className="model-pick">
        {models.map(m => (
          <button key={m} className={`option-card ${picked.includes(m) ? 'on' : ''}`} onClick={() => setPicked(p => p.includes(m) ? p.filter(x => x !== m) : [...p, m])}>
            <b>{shortModel(m)}</b><span>{m === session.model ? 'This session' : picked.includes(m) ? 'Selected' : 'Click to add'}</span>
          </button>
        ))}
      </div>
      <label>Mode for the new sessions
        <select value={mode} onChange={e => setMode(e.target.value as PermissionMode)}>
          <option value="plan">Plan first (read-only): safe, they share this folder</option>
          <option value="default">Guards decide</option>
          <option value="acceptEdits">Accept edits</option>
        </select>
      </label>
    </Modal>
  );
}
