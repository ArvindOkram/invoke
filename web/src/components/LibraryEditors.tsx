import { useState, type ReactNode } from 'react';
import type { AgentDef, HookDef, HookEvent, Kit, PermissionMode, SkillDef, Workspace } from '../../../shared/types';
import { api, plural, shortModel } from '../api';
import { GuardEditor } from './GuardEditor';
import { confirmDialog } from './ui';

type SetWs = (ws: Workspace) => void;

/** A list on the left, the selected item's form on the right. */
function MasterDetail<T extends { id: string; name: string; builtin?: boolean }>(props: {
  items: T[]; selected?: string; onSelect: (id: string) => void; onAdd: () => void; addLabel: string;
  subtitle?: (x: T) => string; extra?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="md-split">
      <div className="md-list">
        <button className="small-btn add-wide" onClick={props.onAdd}>{props.addLabel}</button>
        {props.extra}
        {props.items.map(x => (
          <button key={x.id} className={`md-item ${props.selected === x.id ? 'on' : ''}`} onClick={() => props.onSelect(x.id)}>
            <span>{x.name || '(unnamed)'}</span>
            <span className="muted small">{props.subtitle?.(x) ?? (x.builtin ? 'built-in' : 'yours')}</span>
          </button>
        ))}
      </div>
      <div className="md-detail">{props.children}</div>
    </div>
  );
}

const newId = () => `u-${Math.random().toString(36).slice(2, 10)}`;
const lines = (s: string) => s.split('\n').map(x => x.trim()).filter(Boolean);

function Remove({ onRemove, what }: { onRemove: () => void; what: string }) {
  return <button className="danger small-btn" onClick={async () => { if (await confirmDialog({ title: `Remove this ${what}?`, body: 'Kits and sessions that use it stop using it. Nothing changes until you save.', confirm: 'Remove', danger: true })) onRemove(); }}>Remove</button>;
}

function Checklist<T extends { id: string; name: string }>({ all, value, onChange, empty }: { all: T[]; value: string[]; onChange: (v: string[]) => void; empty: string }) {
  if (!all.length) return <p className="muted small">{empty}</p>;
  return (
    <div className="checklist">
      {all.map(x => (
        <label key={x.id} className="check">
          <input type="checkbox" checked={value.includes(x.id)} onChange={e => onChange(e.target.checked ? [...value, x.id] : value.filter(y => y !== x.id))} />
          {x.name}
        </label>
      ))}
    </div>
  );
}

// ---------- Kits ----------
export function KitsTab({ ws, setWs, models }: { ws: Workspace; setWs: SetWs; models: string[] }) {
  const [sel, setSel] = useState<string | undefined>(ws.kits[0]?.id);
  const k = ws.kits.find(x => x.id === sel);
  const set = (patch: Partial<Kit>) => setWs({ ...ws, kits: ws.kits.map(x => (x.id === sel ? { ...x, ...patch } : x)) });
  const add = () => {
    const kit: Kit = { id: newId(), name: 'New kit', description: '', instructions: '', guards: [], skillIds: [], agentIds: [], hookIds: [], connectorIds: [], packIds: [] };
    setWs({ ...ws, kits: [...ws.kits, kit] }); setSel(kit.id);
  };
  return (
    <>
      <p className="muted small">A kit is a starting setup for a kind of work. New sessions copy its rules, skills, agents, hooks, connectors, knowledge and guards; each session can then switch items on or off.</p>
      <MasterDetail items={ws.kits} selected={sel} onSelect={setSel} onAdd={add} addLabel="+ New kit"
        subtitle={x => `${plural(x.skillIds.length, 'skill')} · ${plural(x.agentIds.length, 'agent')}`}>
        {k ? <>
          <div className="grid2">
            <label>Name<input value={k.name} onChange={e => set({ name: e.target.value })} /></label>
            <label>Description<input value={k.description} onChange={e => set({ description: e.target.value })} /></label>
          </div>
          <label>Rules for sessions of this kind<textarea rows={4} value={k.instructions} onChange={e => set({ instructions: e.target.value })} /></label>
          <div className="grid2">
            <label>Model
              <select value={k.model ?? ''} onChange={e => set({ model: e.target.value || undefined })}>
                <option value="">Workspace default</option>
                {models.map(m => <option key={m} value={m}>{shortModel(m)}</option>)}
              </select>
            </label>
            <label>Mode
              <select value={k.permissionMode ?? 'default'} onChange={e => set({ permissionMode: e.target.value as PermissionMode })}>
                <option value="default">Default (guards decide)</option>
                <option value="acceptEdits">Accept edits</option>
                <option value="plan">Plan first</option>
              </select>
            </label>
          </div>
          <div className="label">Skills</div>
          <Checklist all={ws.skills} value={k.skillIds} onChange={skillIds => set({ skillIds })} empty="No skills in the library." />
          <div className="label">Agents</div>
          <Checklist all={ws.agents} value={k.agentIds} onChange={agentIds => set({ agentIds })} empty="No agents in the library." />
          <div className="label">Hooks</div>
          <Checklist all={ws.hooks} value={k.hookIds} onChange={hookIds => set({ hookIds })} empty="No hooks in the library." />
          <div className="label">Connectors (MCP)</div>
          <Checklist all={ws.connectors} value={k.connectorIds} onChange={connectorIds => set({ connectorIds })} empty="No connectors yet; add them in the Connectors tab." />
          {!!k.suggestedConnectors?.length && <p className="muted small">Suggested for this kit: {k.suggestedConnectors.join(', ')}</p>}
          <div className="label">Knowledge</div>
          <Checklist all={ws.packs} value={k.packIds} onChange={packIds => set({ packIds })} empty="No knowledge yet; add it in the Knowledge tab." />
          <div className="label">Guards (added to the workspace guards; the strictest wins)</div>
          <GuardEditor value={k.guards} onChange={guards => set({ guards })} />
          <div className="right-align"><Remove what="kit" onRemove={() => { setWs({ ...ws, kits: ws.kits.filter(x => x.id !== k.id) }); setSel(undefined); }} /></div>
        </> : <p className="muted">Pick a kit, or make a new one.</p>}
      </MasterDetail>
    </>
  );
}

// ---------- Skills ----------
export function SkillsTab({ ws, setWs }: { ws: Workspace; setWs: SetWs }) {
  const [sel, setSel] = useState<string | undefined>(ws.skills[0]?.id);
  const [importing, setImporting] = useState<{ dir: string; skills: SkillDef[]; picked: string[] } | undefined>();
  const [err, setErr] = useState('');
  const k = ws.skills.find(x => x.id === sel);
  const set = (patch: Partial<SkillDef>) => setWs({ ...ws, skills: ws.skills.map(x => (x.id === sel ? { ...x, ...patch } : x)) });
  const add = () => {
    const sk: SkillDef = { id: newId(), name: 'new-skill', description: 'What it does. Use when …', body: '1. …' };
    setWs({ ...ws, skills: [...ws.skills, sk] }); setSel(sk.id);
  };
  const scan = async (dir?: string) => {
    setErr('');
    try {
      const r = await api<{ dir: string; skills: SkillDef[] }>('GET', `/api/skills/scan${dir ? `?dir=${encodeURIComponent(dir)}` : ''}`);
      if (!r.skills.length) { setErr(`No SKILL.md folders found in ${r.dir}`); return; }
      setImporting({ dir: r.dir, skills: r.skills, picked: r.skills.map(x => x.name) });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const browse = async () => {
    const { path } = await api<{ path: string | null }>('POST', '/api/pick-folder', {});
    if (path) await scan(path);
  };
  const doImport = () => {
    if (!importing) return;
    const taken = new Set(ws.skills.map(x => x.name));
    const added = importing.skills.filter(x => importing.picked.includes(x.name)).map(x => ({ ...x, id: newId(), name: taken.has(x.name) ? `${x.name}-imported` : x.name }));
    setWs({ ...ws, skills: [...ws.skills, ...added] });
    setImporting(undefined);
    if (added[0]) setSel(added[0].id);
  };
  return (
    <>
      <p className="muted small">Skills are instructions Claude loads only when a task matches the description, so many can be on without filling the context. The description decides when a skill is used: say what it does and when to use it.</p>
      {err && <p className="error-bar">{err}</p>}
      {importing && (
        <div className="box-card">
          <b>Import from {importing.dir}</b>
          <Checklist all={importing.skills.map(x => ({ id: x.name, name: `${x.name}${x.files?.length ? ` (+${x.files.length} files)` : ''}` }))} value={importing.picked}
            onChange={picked => setImporting({ ...importing, picked })} empty="" />
          <div className="row-btns"><button className="primary small-btn" disabled={!importing.picked.length} onClick={doImport}>Import {importing.picked.length}</button><button className="small-btn" onClick={() => setImporting(undefined)}>Cancel</button></div>
        </div>
      )}
      <MasterDetail items={ws.skills} selected={sel} onSelect={setSel} onAdd={add} addLabel="+ New skill"
        extra={<div className="row-btns"><button className="small-btn" onClick={() => scan()} title="Import from ~/.claude/skills">Import ~/.claude</button><button className="small-btn" onClick={browse}>Import folder…</button></div>}>
        {k ? <>
          <label>Name (lowercase-with-hyphens)<input value={k.name} onChange={e => set({ name: e.target.value })} /></label>
          <label>Description: what it does and when to use it<textarea rows={2} value={k.description} onChange={e => set({ description: e.target.value })} /></label>
          <label>Instructions (Markdown)<textarea rows={12} className="mono" spellCheck={false} value={k.body} onChange={e => set({ body: e.target.value })} /></label>
          {!!k.files?.length && <p className="muted small">Helper files: {k.files.map(f => f.path).join(', ')}</p>}
          <div className="right-align"><Remove what="skill" onRemove={() => { setWs({ ...ws, skills: ws.skills.filter(x => x.id !== k.id) }); setSel(undefined); }} /></div>
        </> : <p className="muted">Pick a skill, or make a new one.</p>}
      </MasterDetail>
    </>
  );
}

// ---------- Agents ----------
export function AgentsTab({ ws, setWs, models }: { ws: Workspace; setWs: SetWs; models: string[] }) {
  const [sel, setSel] = useState<string | undefined>(ws.agents[0]?.id);
  const a = ws.agents.find(x => x.id === sel);
  const set = (patch: Partial<AgentDef>) => setWs({ ...ws, agents: ws.agents.map(x => (x.id === sel ? { ...x, ...patch } : x)) });
  const add = () => {
    const ag: AgentDef = { id: newId(), name: 'new-agent', description: 'What it does. Use when …', prompt: 'You are …' };
    setWs({ ...ws, agents: [...ws.agents, ag] }); setSel(ag.id);
  };
  return (
    <>
      <p className="muted small">Agents are helpers Claude can hand a task to. Each works in its own context with its own instructions, tools and model, then reports back. Guards apply to their tool calls too.</p>
      <MasterDetail items={ws.agents} selected={sel} onSelect={setSel} onAdd={add} addLabel="+ New agent">
        {a ? <>
          <div className="grid2">
            <label>Name<input value={a.name} onChange={e => set({ name: e.target.value })} /></label>
            <label>Model
              <select value={a.model ?? ''} onChange={e => set({ model: e.target.value || undefined })}>
                <option value="">Same as the session</option>
                {models.map(m => <option key={m} value={m}>{shortModel(m)}</option>)}
              </select>
            </label>
          </div>
          <label>Description: when Claude should use it<textarea rows={2} value={a.description} onChange={e => set({ description: e.target.value })} /></label>
          <label>Instructions<textarea rows={8} spellCheck={false} value={a.prompt} onChange={e => set({ prompt: e.target.value })} /></label>
          <label>Tools it may use (one per line; empty = all the session's tools)<textarea rows={3} className="mono" value={(a.tools ?? []).join('\n')} onChange={e => set({ tools: lines(e.target.value) })} placeholder={'Read\nGlob\nGrep'} /></label>
          <div className="label">Skills preloaded into this agent (when they are on in the session)</div>
          <Checklist all={ws.skills} value={a.skillIds ?? []} onChange={skillIds => set({ skillIds })} empty="No skills in the library." />
          <div className="right-align"><Remove what="agent" onRemove={() => { setWs({ ...ws, agents: ws.agents.filter(x => x.id !== a.id) }); setSel(undefined); }} /></div>
        </> : <p className="muted">Pick an agent, or make a new one.</p>}
      </MasterDetail>
    </>
  );
}

// ---------- Hooks ----------
const EVENTS: { id: HookEvent; label: string }[] = [
  { id: 'PreToolUse', label: 'Before a tool runs' },
  { id: 'PostToolUse', label: 'After a tool runs' },
  { id: 'UserPromptSubmit', label: 'When you send a message' },
  { id: 'Stop', label: 'When Claude finishes' },
  { id: 'SessionStart', label: 'When a session starts' },
];

export function HooksTab({ ws, setWs }: { ws: Workspace; setWs: SetWs }) {
  const [sel, setSel] = useState<string | undefined>(ws.hooks[0]?.id);
  const h = ws.hooks.find(x => x.id === sel);
  const set = (patch: Partial<HookDef>) => setWs({ ...ws, hooks: ws.hooks.map(x => (x.id === sel ? { ...x, ...patch } : x)) });
  const add = () => {
    const hk: HookDef = { id: newId(), name: 'New hook', event: 'PostToolUse', matcher: 'Write,Edit', command: 'echo "$INVOKE_FILE"', onFail: 'feedback', timeoutSec: 60 };
    setWs({ ...ws, hooks: [...ws.hooks, hk] }); setSel(hk.id);
  };
  const tool = h?.event === 'PreToolUse' || h?.event === 'PostToolUse';
  return (
    <>
      <p className="muted small">Hooks are shell commands Invoke runs in the session's folder at set moments: format after edits, run tests when Claude finishes, add context to every message. They run on this computer as you, so only add commands you trust.</p>
      <MasterDetail items={ws.hooks} selected={sel} onSelect={setSel} onAdd={add} addLabel="+ New hook"
        subtitle={x => EVENTS.find(e => e.id === x.event)?.label ?? x.event}>
        {h ? <>
          <div className="grid2">
            <label>Name<input value={h.name} onChange={e => set({ name: e.target.value })} /></label>
            <label>When
              <select value={h.event} onChange={e => set({ event: e.target.value as HookEvent })}>
                {EVENTS.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
              </select>
            </label>
          </div>
          {tool && <label>Tools (comma-separated, * allowed)<input value={h.matcher ?? ''} onChange={e => set({ matcher: e.target.value })} placeholder="Write,Edit or * for all" /></label>}
          <label>Command (bash)<textarea rows={4} className="mono code" spellCheck={false} value={h.command} onChange={e => set({ command: e.target.value })} /></label>
          <p className="muted small">Gets the event as JSON on stdin, and <code>$INVOKE_FILE</code>, <code>$INVOKE_TOOL</code>, <code>$INVOKE_EVENT</code>, <code>$INVOKE_FOLDER</code>. Exit 0 is success; output from a successful message or start hook is given to Claude as context. Exit 2 always stops the action.</p>
          <div className="grid2">
            <label>If it fails
              <select value={h.onFail} onChange={e => set({ onFail: e.target.value as HookDef['onFail'] })}>
                <option value="feedback">Tell Claude (it can fix it)</option>
                <option value="block">Stop the action</option>
                <option value="ignore">Ignore</option>
              </select>
            </label>
            <label>Timeout (seconds)<input type="number" min="1" value={h.timeoutSec ?? 60} onChange={e => set({ timeoutSec: Number(e.target.value) || 60 })} /></label>
          </div>
          <div className="right-align"><Remove what="hook" onRemove={() => { setWs({ ...ws, hooks: ws.hooks.filter(x => x.id !== h.id) }); setSel(undefined); }} /></div>
        </> : <p className="muted">Pick a hook, or make a new one.</p>}
      </MasterDetail>
    </>
  );
}
