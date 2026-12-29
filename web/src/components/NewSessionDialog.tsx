import { useState } from 'react';
import type { PermissionMode, Session, Workspace } from '../../../shared/types';
import { api, plural, shortModel } from '../api';
import { Icon, Modal, type IconName } from './ui';

const LAST_FOLDER = 'invoke.lastFolder';
const recall = () => { try { return localStorage.getItem(LAST_FOLDER) ?? ''; } catch { return ''; } };

const KIT_ICON: Record<string, IconName> = { coding: 'terminal', marketing: 'sparkles', research: 'book', data: 'activity', design: 'layers' };

export function NewSessionDialog({ workspace: ws, models, onClose, onCreated }: {
  workspace: Workspace; models: string[]; onClose: () => void; onCreated: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [folder, setFolder] = useState(recall());
  const [kitId, setKitId] = useState<string | undefined>();
  const [model, setModel] = useState(ws.defaultModel);
  const [packIds, setPackIds] = useState<string[]>([]);
  const [connectorIds, setConnectorIds] = useState<string[]>([]);
  const [createFolder, setCreateFolder] = useState(false);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('default');
  const [budget, setBudget] = useState('');
  const [orchestrator, setOrchestrator] = useState(false);
  const [loadProjectSettings, setLoadProjectSettings] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [planReview, setPlanReview] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);

  const browse = async () => {
    setPicking(true); setError('');
    try {
      const { path } = await api<{ path: string | null }>('POST', '/api/pick-folder', { start: folder });
      if (path) { setFolder(path); setCreateFolder(false); }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setPicking(false); }
  };

  const pickKit = (id?: string) => {
    setKitId(id);
    const k = ws.kits.find(x => x.id === id);
    setModel(k?.model ?? ws.defaultModel);
    setPermissionMode(k?.permissionMode ?? 'default');
  };

  const create = async () => {
    if (!folder.trim()) { setError('Choose a working folder first.'); return; }
    setBusy(true); setError('');
    try {
      const s = await api<Session>('POST', '/api/sessions', {
        name, folder, kitId, model, packIds, connectorIds, createFolder,
        permissionMode, orchestrator, loadProjectSettings, budgetUsd: budget ? Number(budget) : undefined,
        planReviewerIds: planReview ? undefined : [],
      });
      try { localStorage.setItem(LAST_FOLDER, folder); } catch { /* storage unavailable */ }
      onCreated(s.id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      if (msg.startsWith('Folder does not exist')) setCreateFolder(true);
    } finally { setBusy(false); }
  };

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
  const kit = ws.kits.find(k => k.id === kitId);

  return (
    <Modal title="New session" onClose={onClose} wide
      footer={<>
        <span className="foot-note">{kit ? <>Kit: <b>{kit.name}</b> · </> : null}{shortModel(model)}</span>
        <button onClick={onClose}>Cancel</button>
        <button className="primary" disabled={busy || !folder.trim()} onClick={create}>{busy ? 'Starting…' : 'Start session'}</button>
      </>}>
      <div className="step-label"><span>1</span>What kind of work?</div>
      <div className="kits">
        <button className={`kit-card ${!kitId ? 'on' : ''}`} onClick={() => pickKit(undefined)}>
          <span className="kit-ic"><Icon name="plus" /></span>
          <b>Blank</b><span className="kit-desc">Plain chat with workspace rules only</span>
        </button>
        {ws.kits.map(k => (
          <button key={k.id} className={`kit-card ${kitId === k.id ? 'on' : ''}`} onClick={() => pickKit(k.id)}>
            <span className="kit-ic"><Icon name={KIT_ICON[k.id] ?? 'layers'} /></span>
            <b>{k.name}</b><span className="kit-desc">{k.description}</span>
            <span className="kit-counts">{plural(k.skillIds.length, 'skill')} · {plural(k.agentIds.length, 'agent')} · {plural(k.hookIds.length, 'hook')}</span>
          </button>
        ))}
      </div>

      <div className="step-label"><span>2</span>Where should it work?</div>
      <div className="input-row">
        <div className="input-icon"><Icon name="folder" size={15} /><input value={folder} onChange={e => setFolder(e.target.value)} placeholder="/Users/you/code/project"
          onKeyDown={e => { if (e.key === 'Enter') void create(); }} aria-label="Working folder" /></div>
        <button type="button" disabled={picking} onClick={browse}>{picking ? 'Choosing…' : 'Browse…'}</button>
      </div>
      {createFolder && <label className="check"><input type="checkbox" checked={createFolder} onChange={e => setCreateFolder(e.target.checked)} /> Create this folder</label>}

      <div className="grid2">
        <label><span>Name <span className="opt">optional</span></span><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Named from your first message" /></label>
        <label>Model
          <select value={model} onChange={e => setModel(e.target.value)}>
            {models.map(m => <option key={m} value={m}>{shortModel(m)}</option>)}
          </select>
        </label>
      </div>

      <button className="disclosure" onClick={() => setAdvanced(v => !v)} aria-expanded={advanced}>
        <Icon name={advanced ? 'chevronDown' : 'chevronRight'} size={13} />More options
        <span className="muted small">mode, budget, knowledge, connectors</span>
      </button>
      {advanced && <div className="advanced">
        <div className="grid2">
          <label>Mode
            <select value={permissionMode} onChange={e => setPermissionMode(e.target.value as PermissionMode)}>
              <option value="default">Guards decide</option>
              <option value="acceptEdits">Accept edits</option>
              <option value="plan">Plan first (read-only until you approve)</option>
            </select>
          </label>
          <label><span>Budget in USD <span className="opt">optional</span></span><input type="number" min="0" step="0.5" value={budget} onChange={e => setBudget(e.target.value)} placeholder="No cap" /></label>
        </div>
        <div className="chips">
          <label className="check"><input type="checkbox" checked={loadProjectSettings} onChange={e => setLoadProjectSettings(e.target.checked)} /> Load the folder's CLAUDE.md</label>
          {(kit?.planReviewerIds?.length ?? 0) > 0 && <label className="check"><input type="checkbox" checked={planReview} onChange={e => setPlanReview(e.target.checked)} /> Review plans with {plural(kit!.planReviewerIds!.length, 'reviewer agent')} (costs extra)</label>}
          <label className="check"><input type="checkbox" checked={orchestrator} onChange={e => setOrchestrator(e.target.checked)} /> Orchestrator (can run other sessions)</label>
        </div>
        {ws.packs.length > 0 && <>
          <div className="label">Knowledge</div>
          <div className="chips">{ws.packs.map(p => <label key={p.id} className="check"><input type="checkbox" checked={packIds.includes(p.id)} onChange={() => toggle(packIds, setPackIds, p.id)} />{p.name}</label>)}</div>
        </>}
        {ws.connectors.length > 0 && <>
          <div className="label">Connectors</div>
          <div className="chips">{ws.connectors.map(c => <label key={c.id} className="check"><input type="checkbox" checked={connectorIds.includes(c.id)} onChange={() => toggle(connectorIds, setConnectorIds, c.id)} />{c.name}</label>)}</div>
        </>}
      </div>}
      {error && <p className="error-bar"><Icon name="alert" size={14} />{error}</p>}
    </Modal>
  );
}
