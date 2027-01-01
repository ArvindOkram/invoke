import { useState } from 'react';
import type { Connector, ContextPack, Workspace } from '../../../shared/types';
import { api, shortModel } from '../api';
import { Icon, IconButton, Modal, type IconName } from './ui';
import { GuardEditor } from './GuardEditor';
import { KeyForm, useSetup } from './Setup';
import { AgentsTab, HooksTab, KitsTab, SkillsTab } from './LibraryEditors';

type Tab = 'apikey' | 'rules' | 'kits' | 'skills' | 'agents' | 'hooks' | 'packs' | 'connectors' | 'guards';

const TABS: { id: Tab; label: string; icon: IconName; group: string }[] = [
  { id: 'apikey', label: 'API key', icon: 'key', group: 'Account' },
  { id: 'rules', label: 'Rules', icon: 'edit', group: 'Workspace' },
  { id: 'guards', label: 'Guards', icon: 'shield', group: 'Workspace' },
  { id: 'kits', label: 'Kits', icon: 'layers', group: 'Library' },
  { id: 'skills', label: 'Skills', icon: 'sparkles', group: 'Library' },
  { id: 'agents', label: 'Agents', icon: 'bot', group: 'Library' },
  { id: 'hooks', label: 'Hooks', icon: 'hook', group: 'Library' },
  { id: 'packs', label: 'Knowledge', icon: 'book', group: 'Library' },
  { id: 'connectors', label: 'Connectors', icon: 'plug', group: 'Library' },
];

const kv = (o?: Record<string, string>) => Object.entries(o ?? {}).map(([k, v]) => `${k}=${v}`).join('\n');
const parseKv = (s: string) => Object.fromEntries(s.split('\n').map(l => l.trim()).filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));

/** Opens the dialog on that tab with a new, empty item ready to fill in. */
export type SettingsAdd = 'packs' | 'connectors' | 'apikey';
const NEW_PACK: ContextPack = { id: '', name: 'New knowledge', notes: '', files: [] };

export function SettingsDialog({ workspace, models, add, onClose }: { workspace: Workspace; models: string[]; add?: SettingsAdd; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>(add ?? 'rules');
  const setup = useSetup();
  const [ws, setWs] = useState<Workspace>(() => {
    const w = structuredClone(workspace);
    if (add === 'packs') w.packs.push({ ...NEW_PACK });
    return w;
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(ws) !== JSON.stringify(workspace);

  const save = async () => {
    setSaving(true); setError('');
    try { await api('PUT', '/api/workspace', ws); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const setPack = (i: number, p: Partial<ContextPack>) => setWs({ ...ws, packs: ws.packs.map((x, j) => (j === i ? { ...x, ...p } : x)) });

  return (
    <Modal title="Workspace settings" onClose={onClose} wide className="settings"
      footer={<>{error ? <span className="error-inline">{error}</span> : dirty && <span className="foot-note"><span className="dot dot-needs_you" /> Unsaved changes</span>}<button onClick={onClose}>{dirty ? 'Discard' : 'Close'}</button><button className="primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button></>}>
      <div className="settings-layout">
      <nav className="settings-nav">
        {TABS.map((t, i) => (
          <div key={t.id}>
            {(i === 0 || TABS[i - 1].group !== t.group) && <div className="settings-group">{t.group}</div>}
            <button className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} size={15} />{t.label}
              <span className="count">{t.id === 'kits' ? ws.kits.length : t.id === 'skills' ? ws.skills.length : t.id === 'agents' ? ws.agents.length : t.id === 'hooks' ? ws.hooks.length : t.id === 'packs' ? ws.packs.length : t.id === 'connectors' ? ws.connectors.length : t.id === 'guards' ? ws.guards.length : ''}</span>
            </button>
          </div>
        ))}
      </nav>
      <div className="settings-main">
      <h3 className="settings-title">{TABS.find(t => t.id === tab)?.label}</h3>

      {tab === 'apikey' && <>
        <p className="muted small">Invoke uses your Anthropic API key to run sessions. It stays on this computer.</p>
        {setup.status ? <KeyForm status={setup.status} onChange={setup.setStatus} /> : <span className="spinner" />}
      </>}

      {tab === 'rules' && <>
        <p className="muted small">Added to every session's instructions. Applies from each session's next message.</p>
        <textarea rows={10} value={ws.rules} onChange={e => setWs({ ...ws, rules: e.target.value })} />
        <label>Default model
          <select value={ws.defaultModel} onChange={e => setWs({ ...ws, defaultModel: e.target.value })}>
            {models.map(m => <option key={m} value={m}>{shortModel(m)}</option>)}
          </select>
        </label>
      </>}

      {tab === 'kits' && <KitsTab ws={ws} setWs={setWs} models={models} />}
      {tab === 'skills' && <SkillsTab ws={ws} setWs={setWs} />}
      {tab === 'agents' && <AgentsTab ws={ws} setWs={setWs} models={models} />}
      {tab === 'hooks' && <HooksTab ws={ws} setWs={setWs} />}

      {tab === 'guards' && <>
        <p className="muted small">Apply to every session. The strictest matching rule wins (Block, then Ask me, then Allow), so a session can add rules but never loosen these. Writes outside a session's folder are always blocked.</p>
        <GuardEditor value={ws.guards} onChange={guards => setWs({ ...ws, guards })} />
      </>}

      {tab === 'packs' && <>
        <p className="muted small">Reference material such as brand guides, personas, product facts or API docs. Notes go into the session's instructions. Files and folders are not pasted in: Claude searches them with a built-in tool and reads only what it needs.</p>
        {ws.packs.map((p, i) => (
          <div className="box-card" key={p.id || i}>
            <div className="grid2">
              <label>Name<input value={p.name} onChange={e => setPack(i, { name: e.target.value })} /></label>
              <div className="right-align"><button className="danger small-btn" onClick={() => setWs({ ...ws, packs: ws.packs.filter((_, j) => j !== i) })}>Remove</button></div>
            </div>
            <label>Notes<textarea rows={4} value={p.notes} onChange={e => setPack(i, { notes: e.target.value })} /></label>
            <label>Files and folders (one absolute path per line)<textarea rows={3} value={p.files.join('\n')} onChange={e => setPack(i, { files: e.target.value.split('\n') })} /></label>
            <div><button className="small-btn" onClick={async () => {
              const { path } = await api<{ path: string | null }>('POST', '/api/pick-folder', {});
              if (path) setPack(i, { files: [...p.files.filter(Boolean), path] });
            }}>Add folder…</button></div>
          </div>
        ))}
        {ws.packs.length === 0 && <div className="conn-empty"><Icon name="book" size={20} /><b>No knowledge yet</b><span className="muted small">Add a brand guide, product facts or a docs folder, then switch it on per session.</span></div>}
        <button className="small-btn add-wide" onClick={() => setWs({ ...ws, packs: [...ws.packs, { ...NEW_PACK }] })}>+ Add knowledge</button>
      </>}

      {tab === 'connectors' && <ConnectorsTab list={ws.connectors} onChange={connectors => setWs({ ...ws, connectors })} />}
      </div>
      </div>
    </Modal>
  );
}

/** Well-known connectors, one click to add. */
const PRESETS: { name: string; label: string; note: string; config: Connector['config'] }[] = [
  { name: 'figma', label: 'Figma (desktop app)', note: 'Figma Dev Mode server: turn it on in the Figma desktop app (Preferences → Enable Dev Mode MCP server).', config: { type: 'http', url: 'http://127.0.0.1:3845/mcp' } },
  { name: 'playwright', label: 'Playwright (browser screenshots)', note: 'Lets Claude open pages in a browser and take screenshots to check its own designs.', config: { type: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'] } },
  { name: 'arxiv', label: 'arXiv (papers)', note: 'Search and read arXiv papers. Needs uv installed (uvx).', config: { type: 'stdio', command: 'uvx', args: ['arxiv-mcp-server'] } },
  { name: 'github', label: 'GitHub', note: 'Issues, pull requests and code. Add GITHUB_PERSONAL_ACCESS_TOKEN under Environment.', config: { type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'] } },
];

/** Connectors: paste a command or URL to add one; open a row only to change the optional details. */
function ConnectorsTab({ list, onChange }: { list: Connector[]; onChange: (list: Connector[]) => void }) {
  const [quick, setQuick] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, c: Partial<Connector>) => onChange(list.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const setConfig = (i: number, c: Partial<Connector['config']>) => set(i, { config: { ...list[i].config, ...c } as Connector['config'] });
  const add = () => {
    const v = quick.trim();
    if (!v) return;
    onChange([...list, { id: '', name: '', config: /^https?:\/\//i.test(v) ? { type: 'http', url: v } : { type: 'stdio', command: v } }]);
    setQuick('');
  };
  const remove = (i: number) => { onChange(list.filter((_, j) => j !== i)); setOpen(null); };
  const summary = (c: Connector) => (c.config.type === 'stdio' ? [c.config.command, ...(c.config.args ?? [])].join(' ') : c.config.url);

  return <>
    <p className="muted small">Connectors (MCP servers) give sessions extra tools. Add one here, then switch it on per session.</p>
    <div className="conn-add">
      <Icon name="plug" size={16} />
      <input autoFocus value={quick} onChange={e => setQuick(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }}
        placeholder="Paste a command (npx -y …) or a URL (https://…/mcp)" aria-label="Command or URL of the connector" />
      <button className="primary" disabled={!quick.trim()} onClick={add}><Icon name="plus" size={14} />Add</button>
    </div>
    <p className="muted small conn-hint">That is all a connector needs. Invoke names it and works out the type for you.</p>
    <div className="conn-presets">
      <span className="muted small">Popular:</span>
      {PRESETS.filter(p => !list.some(c => c.name === p.name)).map(p => (
        <button key={p.name} className="small-btn" title={p.note} onClick={() => onChange([...list, { id: '', name: p.name, config: p.config }])}><Icon name="plus" size={11} />{p.label}</button>
      ))}
    </div>

    {list.length === 0 && <div className="conn-empty"><Icon name="plug" size={20} /><b>No connectors yet</b><span className="muted small">Try <code>npx -y @modelcontextprotocol/server-github</code></span></div>}
    <div className="conn-list">
      {list.map((c, i) => {
        const isOpen = open === i;
        const stdio = c.config.type === 'stdio';
        return (
          <div className={`conn ${isOpen ? 'open' : ''}`} key={c.id || `new-${i}`}>
            <div className="conn-row">
              <button className="conn-main" onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen}>
                <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={13} />
                <span className="conn-ic"><Icon name={stdio ? 'terminal' : 'link'} size={14} /></span>
                <span className="conn-text">
                  <span className="conn-name">{c.name || <i className="muted">Named when you save</i>}{!c.id && <span className="conn-new">new</span>}</span>
                  <code className="conn-sum">{summary(c) || 'No command yet'}</code>
                </span>
              </button>
              <IconButton icon="trash" size={14} label={`Remove ${c.name || 'connector'}`} onClick={() => remove(i)} />
            </div>
            {isOpen && (
              <div className="conn-body">
                {c.config.type === 'stdio'
                  ? <label>Command<input value={c.config.command} placeholder="npx" onChange={e => setConfig(i, { command: e.target.value })} /></label>
                  : <label>URL<input value={c.config.url} placeholder="https://…/mcp" onChange={e => setConfig(i, { url: e.target.value })} /></label>}
                <div className="grid2">
                  <label><span>Name <span className="opt">optional</span></span><input value={c.name} placeholder="Named from the command" onChange={e => set(i, { name: e.target.value })} /></label>
                  <label>Type
                    <select value={c.config.type} onChange={e => set(i, { config: e.target.value === 'stdio' ? { type: 'stdio', command: '' } : { type: e.target.value as 'http' | 'sse', url: c.config.type === 'stdio' ? '' : c.config.url } })}>
                      <option value="stdio">Local command</option><option value="http">HTTP</option><option value="sse">SSE</option>
                    </select>
                  </label>
                </div>
                {c.config.type === 'stdio' ? <>
                  <label><span>Extra arguments <span className="opt">optional, one per line</span></span><textarea rows={2} value={(c.config.args ?? []).join('\n')} onChange={e => setConfig(i, { args: e.target.value.split('\n').filter(Boolean) })} /></label>
                  <label><span>Environment <span className="opt">optional, KEY=value per line</span></span><textarea rows={2} value={kv(c.config.env)} placeholder="GITHUB_TOKEN=…" onChange={e => setConfig(i, { env: parseKv(e.target.value) })} /></label>
                </> : <label><span>Headers <span className="opt">optional, Name=value per line</span></span><textarea rows={2} value={kv(c.config.headers)} placeholder="Authorization=Bearer …" onChange={e => setConfig(i, { headers: parseKv(e.target.value) })} /></label>}
              </div>
            )}
          </div>
        );
      })}
    </div>
    {list.length > 0 && <p className="muted small">Secrets you enter here are saved in Invoke's local data folder (~/.invoke) on this machine. Tools appear to Claude as <code>mcp__name__tool</code>, and a workspace guard asks before they run.</p>}
  </>;
}
