import { useEffect, useState } from 'react';
import type { GuardRule, Session, Workspace } from '../../../shared/types';
import { api, money } from '../api';
import { Icon, IconButton, Markdown, relTime, useLocalState, useToastError, type IconName } from './ui';
import { describeGuard, GuardEditor } from './GuardEditor';
import { PickSession } from './Chat';
import { DesignPreview } from './DesignPreview';
import { StatusDot } from './Sidebar';

export type PanelTab = 'setup' | 'docs' | 'activity';

export function RightPanel(props: {
  session: Session; sessions: Session[]; workspace: Workspace;
  tab: PanelTab; onTab: (t: PanelTab) => void;
  openDoc?: string; onOpenDoc: (p?: string) => void;
  docsTick?: { path: string; n: number }; onClose: () => void; onAdd: (kind: 'packs' | 'connectors') => void;
}) {
  const TABS: { id: PanelTab; label: string; icon: IconName }[] = [
    { id: 'setup', label: 'Setup', icon: 'settings' }, { id: 'docs', label: 'Docs', icon: 'file' }, { id: 'activity', label: 'Activity', icon: 'activity' },
  ];
  return (
    <aside className="panel">
      <div className="tabs panel-tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.id} role="tab" aria-selected={props.tab === t.id} className={props.tab === t.id ? 'on' : ''} onClick={() => props.onTab(t.id)}>
            <Icon name={t.icon} size={14} />{t.label}
          </button>
        ))}
        <IconButton icon="x" label="Close panel" onClick={props.onClose} className="right" />
      </div>
      {props.tab === 'setup' && <Setup key={props.session.id} session={props.session} sessions={props.sessions} workspace={props.workspace} onAdd={props.onAdd} />}
      {props.tab === 'docs' && <Docs key={props.session.id} session={props.session} sessions={props.sessions} open={props.openDoc} onOpen={props.onOpenDoc} tick={props.docsTick} />}
      {props.tab === 'activity' && <Activity key={props.session.id} session={props.session} />}
    </aside>
  );
}

/** A titled block in the panel. Click the title to fold it; the choice is remembered. */
function Section({ title, children, right, id }: { title: string; children: React.ReactNode; right?: React.ReactNode; id?: string }) {
  const [open, setOpen] = useLocalState(`invoke.sec.${id ?? title}`, true);
  return (
    <section className={`psec ${open ? '' : 'closed'}`}>
      <div className="psec-head">
        <button className="psec-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} /><h3>{title}</h3>
        </button>
        {open && right}
      </div>
      {open && <div className="psec-body">{children}</div>}
    </section>
  );
}

function Setup({ session: s, sessions, workspace: ws, onAdd }: { session: Session; sessions: Session[]; workspace: Workspace; onAdd: (kind: 'packs' | 'connectors') => void }) {
  const fail = useToastError();
  const [instructions, setInstructions] = useState(s.instructions);
  const [guards, setGuards] = useState<GuardRule[]>(s.guards);
  const [connect, setConnect] = useState(false);
  const patch = (body: Partial<Session>) => api('PATCH', `/api/sessions/${s.id}`, body).catch(fail);
  const linked = s.linkedSessionIds.map(id => sessions.find(x => x.id === id)).filter((x): x is Session => !!x);
  const linkable = sessions.filter(x => x.id !== s.id && !x.archived && !s.linkedSessionIds.includes(x.id));
  const guardsDirty = JSON.stringify(guards) !== JSON.stringify(s.guards);
  const kit = ws.kits.find(k => k.id === (s.kitId ?? s.templateId));

  return (
    <div className="panel-body">
      <Section title={s.todos.length ? `Checklist · ${s.todos.filter(t => t.status === 'completed').length}/${s.todos.length}` : 'Checklist'} id="checklist">
        {s.todos.length === 0 ? <p className="muted small">Claude adds steps here as it plans the work.</p> : (
          <ul className="todos">
            {s.todos.map((t, i) => <li key={i} className={`todo-${t.status}`}><span className="box">{t.status === 'completed' && <Icon name="check" size={10} />}</span>{t.content}</li>)}
          </ul>
        )}
      </Section>

      <Section title="Linked sessions" right={<button className="small-btn" disabled={!linkable.length} onClick={() => setConnect(true)}>Connect session</button>}>
        {linked.length === 0 ? <p className="muted small">Not linked. Sessions share nothing unless you link them here or with <code>/link-chat</code>.</p> : (
          <ul className="plain">
            {linked.map(l => (
              <li key={l.id}><StatusDot status={l.status} /> <a href={`#/s/${l.id}`}>{l.name}</a>
                <button className="link small" onClick={() => api('DELETE', `/api/sessions/${s.id}/link/${l.id}`).catch(fail)}>unlink</button></li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Instructions" right={instructions !== s.instructions && <button className="small-btn primary" onClick={() => patch({ instructions })}>Save</button>}>
        <textarea rows={4} value={instructions} onChange={e => setInstructions(e.target.value)} placeholder="Extra instructions for this session, on top of workspace rules" />
      </Section>

      {kit && <p className="kit-line"><Icon name="layers" size={13} /><span>Started from the <b>{kit.name}</b> kit. <span className="kit-tag">kit</span> marks its items.
        {!!kit.suggestedConnectors?.length && <> Suggested connectors: {kit.suggestedConnectors.join(', ')}.</>}</span></p>}

      <Toggles title="Skills" hint="Loaded only when a task matches. Edit them in Settings → Skills."
        all={ws.skills} on={s.skillIds ?? []} kitIds={kit?.skillIds} onChange={skillIds => patch({ skillIds })} />
      <Toggles title="Agents" hint="Helpers Claude can hand tasks to. Edit them in Settings → Agents."
        all={ws.agents} on={s.agentIds ?? []} kitIds={kit?.agentIds} onChange={agentIds => patch({ agentIds })} />
      <Toggles title="Hooks" hint="Commands run in this folder at set moments. Edit them in Settings → Hooks."
        all={ws.hooks} on={s.hookIds ?? []} kitIds={kit?.hookIds} onChange={hookIds => patch({ hookIds })} />

      <Section title="Knowledge" right={<IconButton icon="plus" size={14} label="Add knowledge" onClick={() => onAdd('packs')} />}>
        {ws.packs.length === 0 ? <p className="muted small">No knowledge yet. Add some with the + button.</p> : ws.packs.map(p => (
          <label key={p.id} className="check">
            <input type="checkbox" checked={s.packIds.includes(p.id)}
              onChange={e => patch({ packIds: e.target.checked ? [...s.packIds, p.id] : s.packIds.filter(x => x !== p.id) })} />
            {p.name} <span className="muted small">{p.files.length} files</span>
          </label>
        ))}
      </Section>

      <Section title="Connectors" right={<IconButton icon="plus" size={14} label="Add connector" onClick={() => onAdd('connectors')} />}>
        {ws.connectors.length === 0 ? <p className="muted small">No MCP servers yet. Add one with the + button.</p> : ws.connectors.map(c => (
          <label key={c.id} className="check">
            <input type="checkbox" checked={s.connectorIds.includes(c.id)}
              onChange={e => patch({ connectorIds: e.target.checked ? [...s.connectorIds, c.id] : s.connectorIds.filter(x => x !== c.id) })} />
            {c.name} {s.connectorStatus[c.name] && <span className={`pill pill-${s.connectorStatus[c.name] === 'connected' ? 'done' : 'error'}`}>{s.connectorStatus[c.name]}</span>}
          </label>
        ))}
        <p className="muted small">Changes apply from the next message.</p>
      </Section>

      <Section title="Guards for this session" right={guardsDirty && <button className="small-btn primary" onClick={() => patch({ guards })}>Save</button>}>
        <GuardEditor value={guards} onChange={setGuards} />
        <details className="small">
          <summary>Workspace guards ({ws.guards.length}) always apply</summary>
          <ul className="plain grules-ro">{ws.guards.map(g => <li key={g.id}><span className={`gpill gpill-${g.action}`}>{g.action === 'ask' ? 'Ask me' : g.action === 'block' ? 'Block' : 'Allow'}</span>{describeGuard(g)}</li>)}</ul>
        </details>
        {s.sessionAllow.length > 0 && <p className="muted small">Allowed for this session: {s.sessionAllow.join(', ')}</p>}
      </Section>

      <Limits session={s} />

      {connect && (
        <PickSession title="Connect session" others={linkable} onClose={() => setConnect(false)}
          note="Linked sessions can read each other's recent messages when they need them. Nothing is shared until you link."
          onPick={async id => { await api('POST', `/api/sessions/${s.id}/link`, { otherId: id }).catch(fail); setConnect(false); }} />
      )}
    </div>
  );
}

interface DocEntry { path: string; size: number; mtime: number }

function Docs({ session: s, sessions, open, onOpen, tick }: {
  session: Session; sessions: Session[]; open?: string; onOpen: (p?: string) => void; tick?: { path: string; n: number };
}) {
  const fail = useToastError();
  const [docs, setDocs] = useState<DocEntry[]>([]);
  const [content, setContent] = useState<string>('');
  const [err, setErr] = useState('');
  const [sendTo, setSendTo] = useState(false);
  const others = sessions.filter(x => x.id !== s.id && !x.archived);

  // A build can change hundreds of files at once: refresh the list once they settle.
  useEffect(() => {
    const t = setTimeout(() => api<DocEntry[]>('GET', `/api/sessions/${s.id}/docs`).then(setDocs).catch(e => setErr(String(e.message))), tick ? 300 : 0);
    return () => clearTimeout(t);
  }, [s.id, tick?.n]);
  // The open doc reloads only when that file changed.
  const [version, setVersion] = useState(0);
  useEffect(() => { if (tick && tick.path === open) setVersion(v => v + 1); }, [tick?.n]);
  useEffect(() => {
    if (!open) return;
    api<{ content: string }>('GET', `/api/sessions/${s.id}/doc?path=${encodeURIComponent(open)}`)
      .then(r => { setContent(r.content); setErr(''); })
      .catch(e => setErr(String(e.message)));
  }, [s.id, open, version]);

  if (open) {
    return (
      <div className="panel-body reader">
        <div className="reader-head">
          <button className="link" onClick={() => onOpen(undefined)}>‹ All docs</button>
          <span className="small reader-path" title={open}>{open}</span>
          <button className="small-btn" disabled={!others.length} onClick={() => setSendTo(true)}>Send to session</button>
        </div>
        {err ? <p className="error-bar">{err}</p> : /\.(svg|html?)$/i.test(open) ? <DesignPreview sessionId={s.id} path={open} tick={version} /> : <Markdown text={content} />}
        {sendTo && (
          <PickSession title="Send this doc to…" others={others} onClose={() => setSendTo(false)}
            note="The doc is added to that session as shared context and goes out with its next message."
            onPick={async id => { await api('POST', `/api/sessions/${s.id}/share`, { targetId: id, mode: 'doc', docPath: open }).catch(fail); setSendTo(false); }} />
        )}
      </div>
    );
  }
  return (
    <div className="panel-body">
      <p className="muted small">Docs, logos (SVG) and web pages (HTML) in <code>{s.folder}</code>. They refresh as sessions write them.</p>
      {err && <p className="error-bar">{err}</p>}
      {docs.length === 0 ? <p className="muted small">Nothing here yet.</p> : (
        <ul className="docs">
          {docs.map(d => (
            <li key={d.path}><button className="doc" onClick={() => onOpen(d.path)}>
              <Icon name={/\.svg$/i.test(d.path) ? 'layers' : /\.html?$/i.test(d.path) ? 'monitor' : 'file'} size={15} />
              <span className="doc-text"><span className="doc-name">{d.path.split('/').pop()}</span>
                <span className="muted small truncate">{d.path.includes('/') ? `${d.path.slice(0, d.path.lastIndexOf('/'))} · ` : ''}{relTime(d.mtime)}</span></span>
            </button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Limits({ session: s }: { session: Session }) {
  const fail = useToastError();
  const [budget, setBudget] = useState(s.budgetUsd?.toString() ?? '');
  const [turns, setTurns] = useState(s.maxTurns?.toString() ?? '');
  const patch = (body: Record<string, unknown>) => api('PATCH', `/api/sessions/${s.id}`, body).catch(fail);
  const dirty = budget !== (s.budgetUsd?.toString() ?? '') || turns !== (s.maxTurns?.toString() ?? '');
  return (
    <Section title="Limits and behaviour" right={dirty && <button className="small-btn primary" onClick={() => patch({ budgetUsd: budget ? Number(budget) : null, maxTurns: turns ? Number(turns) : null })}>Save</button>}>
      <div className="grid2">
        <label className="field">Budget (USD)<input type="number" min="0" step="0.5" value={budget} onChange={e => setBudget(e.target.value)} placeholder="No cap" /></label>
        <label className="field">Max turns per message<input type="number" min="1" step="1" value={turns} onChange={e => setTurns(e.target.value)} placeholder="No limit" /></label>
      </div>
      <p className="muted small">The session stops when it reaches the budget ({money(s.costUsd)} spent so far).</p>
      <label className="check">
        <input type="checkbox" checked={!!s.loadProjectSettings} onChange={e => patch({ loadProjectSettings: e.target.checked })} />
        Load the folder's CLAUDE.md and .claude settings
      </label>
      <label className="check">
        <input type="checkbox" checked={!!s.orchestrator} onChange={e => patch({ orchestrator: e.target.checked })} />
        Orchestrator: can create and message other sessions (you approve each)
      </label>
      <p className="muted small">Changes apply from the next message.</p>
    </Section>
  );
}

interface AuditEntry { ts: number; event: string; tool?: string; summary?: string; decision?: string; reason?: string; costUsd?: number }

const EVENT_LABEL: Record<string, string> = {
  session_created: 'Created', session_deleted: 'Deleted', message: 'Message', tool_allowed: 'Allowed', tool_blocked: 'Blocked',
  tool_asked: 'Asked you', approval: 'You decided', tool_done: 'Finished', turn_end: 'Turn ended', rewind: 'Rewound files', budget_stop: 'Budget reached',
};

function Activity({ session: s }: { session: Session }) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<'all' | 'decisions'>('decisions');
  useEffect(() => {
    api<AuditEntry[]>('GET', `/api/audit?session=${s.id}&limit=500`).then(setEntries).catch(e => setErr(String(e.message)));
  }, [s.id, s.updatedAt]);
  const shown = filter === 'all' ? entries : entries.filter(e => ['tool_blocked', 'tool_asked', 'approval', 'rewind', 'budget_stop', 'plan_review', 'message', 'turn_end'].includes(e.event));
  return (
    <div className="panel-body">
      <div>
        <p className="muted small">Audit log of this session: every tool call, guard decision and approval. Saved in <code>~/.invoke/audit.jsonl</code>.</p>
      </div>
      <div className="segmented">
        <button className={filter === 'decisions' ? 'on' : ''} onClick={() => setFilter('decisions')}>Decisions</button>
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Everything</button>
      </div>
      {err && <p className="error-bar">{err}</p>}
      {shown.length === 0 ? <p className="muted small">Nothing recorded yet.</p> : (
        <ul className="audit">
          {shown.map((e, i) => (
            <li key={i} className={`audit-${e.event}`}>
              <div className="audit-head">
                <span className="audit-event">{EVENT_LABEL[e.event] ?? e.event}{e.decision ? ` · ${e.decision}` : ''}</span>
                <span className="muted small">{new Date(e.ts).toLocaleTimeString()}</span>
              </div>
              {e.summary && <div className="audit-summary">{e.summary}</div>}
              {e.reason && <div className="muted small">{e.reason}</div>}
              {e.costUsd !== undefined && e.costUsd > 0 && <div className="muted small">{money(e.costUsd)}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** On/off list for library items, with the session's kit items marked. Shows what is on first. */
function Toggles<T extends { id: string; name: string; description?: string }>({ title, hint, all, on, kitIds, onChange }: {
  title: string; hint: string; all: T[]; on: string[]; kitIds?: string[]; onChange: (ids: string[]) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const enabled = all.filter(x => on.includes(x.id));
  const shown = showAll ? all : enabled;
  return (
    <Section id={title} title={`${title} · ${enabled.length}`} right={all.length > 0 && <button className="link small" onClick={() => setShowAll(v => !v)}>{showAll ? 'Show on only' : `Browse all ${all.length}`}</button>}>
      {shown.length === 0 ? <p className="muted small">{all.length ? `None on. Browse to add some.` : hint}</p> : shown.map(x => (
        <label key={x.id} className="check" title={x.description}>
          <input type="checkbox" checked={on.includes(x.id)} onChange={e => onChange(e.target.checked ? [...on, x.id] : on.filter(y => y !== x.id))} />
          {x.name} {kitIds?.includes(x.id) && <span className="kit-tag">kit</span>}
        </label>
      ))}
      {showAll && <p className="muted small">{hint} Changes apply from the next message.</p>}
    </Section>
  );
}
