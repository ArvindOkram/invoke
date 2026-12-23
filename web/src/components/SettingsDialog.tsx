import { useState } from 'react';
import type { Connector, ContextPack, Workspace } from '../../../shared/types';
import { api, shortModel } from '../api';
import { Icon, Modal, type IconName } from './ui';
import { GuardEditor } from './GuardEditor';
import { AgentsTab, HooksTab, KitsTab, SkillsTab } from './LibraryEditors';

type Tab = 'rules' | 'kits' | 'skills' | 'agents' | 'hooks' | 'packs' | 'connectors' | 'guards';

const TABS: { id: Tab; label: string; icon: IconName; group: string }[] = [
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

export function SettingsDialog({ workspace, models, onClose }: { workspace: Workspace; models: string[]; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('rules');
  const [ws, setWs] = useState<Workspace>(structuredClone(workspace));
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
  const setConn = (i: number, c: Partial<Connector>) => setWs({ ...ws, connectors: ws.connectors.map((x, j) => (j === i ? { ...x, ...c } : x)) });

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
        <button className="small-btn" onClick={() => setWs({ ...ws, packs: [...ws.packs, { id: '', name: 'New knowledge', notes: '', files: [] }] })}>+ Add knowledge</button>
      </>}

      {tab === 'connectors' && <>
        <p className="muted small">MCP servers. Set up once here, then switch them on per session. Tools appear as <code>mcp__name__tool</code>; a workspace guard asks before they run.</p>
        {ws.connectors.map((c, i) => (
          <div className="box-card" key={c.id || i}>
            <div className="grid3">
              <label>Name<input value={c.name} onChange={e => setConn(i, { name: e.target.value })} /></label>
              <label>Type
                <select value={c.config.type} onChange={e => setConn(i, { config: e.target.value === 'stdio' ? { type: 'stdio', command: '' } : { type: e.target.value as 'http' | 'sse', url: '' } })}>
                  <option value="stdio">Local command (stdio)</option><option value="http">HTTP</option><option value="sse">SSE</option>
                </select>
              </label>
              <div className="right-align"><button className="danger small-btn" onClick={() => setWs({ ...ws, connectors: ws.connectors.filter((_, j) => j !== i) })}>Remove</button></div>
            </div>
            {c.config.type === 'stdio' ? <>
              <label>Command<input value={c.config.command} placeholder="npx" onChange={e => setConn(i, { config: { ...c.config, command: e.target.value } as Connector['config'] })} /></label>
              <label>Arguments (one per line)<textarea rows={2} value={(c.config.args ?? []).join('\n')} onChange={e => setConn(i, { config: { ...c.config, args: e.target.value.split('\n').filter(Boolean) } as Connector['config'] })} /></label>
              <label>Environment (KEY=value per line)<textarea rows={2} value={kv(c.config.env)} onChange={e => setConn(i, { config: { ...c.config, env: parseKv(e.target.value) } as Connector['config'] })} /></label>
            </> : <>
              <label>URL<input value={c.config.url} placeholder="https://…/mcp" onChange={e => setConn(i, { config: { ...c.config, url: e.target.value } as Connector['config'] })} /></label>
              <label>Headers (Name=value per line)<textarea rows={2} value={kv(c.config.headers)} onChange={e => setConn(i, { config: { ...c.config, headers: parseKv(e.target.value) } as Connector['config'] })} /></label>
            </>}
          </div>
        ))}
        <button className="small-btn" onClick={() => setWs({ ...ws, connectors: [...ws.connectors, { id: '', name: 'server', config: { type: 'stdio', command: '' } }] })}>+ Add connector</button>
        <p className="muted small">Secrets you enter here are saved in Invoke's local data folder (~/.invoke) on this machine.</p>
      </>}
      </div>
      </div>
    </Modal>
  );
}
