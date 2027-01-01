import { useEffect, useState } from 'react';
import { api } from '../api';
import { Icon, confirmDialog, toast } from './ui';
import { Logo } from './Sidebar';

export interface SetupStatus { hasKey: boolean; source?: 'env' | 'saved' | 'login'; masked?: string; mock?: boolean }

export function useSetup() {
  const [status, setStatus] = useState<SetupStatus | undefined>();
  const refresh = () => api<SetupStatus>('GET', '/api/setup').then(s => { setStatus(s); return true; }, () => false);
  // Keeps asking until the server answers, so a slow start cannot skip the setup screen.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const poll = () => refresh().then(ok => { if (!ok) t = setTimeout(poll, 1500); });
    void poll();
    return () => clearTimeout(t);
  }, []);
  return { status, refresh, setStatus };
}

const KEYS_URL = 'https://console.anthropic.com/settings/keys';

/** Enter, check, view or remove the Anthropic API key. The saved key is only fetched when the user asks to see it. */
export function KeyForm({ status, onChange }: { status: SetupStatus; onChange: (s: SetupStatus) => void }) {
  const [editing, setEditing] = useState(!status.hasKey);
  const [key, setKey] = useState('');
  const [show, setShow] = useState(false);
  const [revealed, setRevealed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setEditing(!status.hasKey); setRevealed(''); }, [status.hasKey]);

  const save = async () => {
    setBusy(true); setError('');
    try {
      const r = await api<{ verified: boolean }>('POST', '/api/setup/key', { key });
      const s = await api<SetupStatus>('GET', '/api/setup');
      setKey(''); setShow(false); onChange(s);
      toast(r.verified ? 'API key checked and saved' : 'API key saved. It could not be checked right now (offline?).');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const toggleReveal = async (on: boolean) => {
    if (!on) { setRevealed(''); return; }
    try { setRevealed((await api<{ key: string }>('GET', '/api/setup/key')).key); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const remove = async () => {
    if (!(await confirmDialog({ title: 'Remove the API key?', body: 'Sessions cannot run until you add a key again.', confirm: 'Remove key', danger: true }))) return;
    try { onChange(await api<SetupStatus>('DELETE', '/api/setup/key')); toast('API key removed'); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  if (status.source === 'login') return <p className="key-note"><Icon name="check" size={14} />Signed in with a Claude login token. No API key needed.</p>;

  if (!editing && status.hasKey) {
    return (
      <div className="key-form">
        <div className="key-saved">
          <Icon name="key" size={15} />
          <code className="key-value">{revealed || status.masked}</code>
          <span className="key-ok"><Icon name="check" size={12} />Active</span>
        </div>
        <label className="check"><input type="checkbox" checked={!!revealed} onChange={e => void toggleReveal(e.target.checked)} /> Show key</label>
        {status.source === 'env'
          ? <p className="muted small">Comes from the <code>ANTHROPIC_API_KEY</code> environment variable, so change it there.</p>
          : <div className="key-actions"><button onClick={() => setEditing(true)}>Replace key</button><button className="danger" onClick={remove}>Remove</button></div>}
        {error && <p className="error-inline">{error}</p>}
      </div>
    );
  }

  return (
    <div className="key-form">
      <label className="key-field">
        <span>Anthropic API key</span>
        <input type={show ? 'text' : 'password'} value={key} autoFocus autoComplete="off" spellCheck={false} placeholder="sk-ant-…"
          onChange={e => { setKey(e.target.value); setError(''); }} onKeyDown={e => { if (e.key === 'Enter' && key.trim()) void save(); }} />
      </label>
      <label className="check"><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Show key</label>
      {error && <p className="error-inline">{error}</p>}
      <div className="key-actions">
        <button className="primary" disabled={!key.trim() || busy} onClick={save}>{busy ? <><span className="spinner sm" />Checking…</> : 'Save key'}</button>
        {status.hasKey && <button onClick={() => { setEditing(false); setKey(''); setError(''); }}>Cancel</button>}
        <a href={KEYS_URL} target="_blank" rel="noreferrer" className="small">Get a key <Icon name="external" size={12} /></a>
      </div>
      <p className="key-privacy"><Icon name="shield" size={13} />Stored only on this computer, in a file only your user can read. Claude uses it to reach Anthropic; it is kept out of the commands, hooks and connectors it runs, and never shown again unless you tick “Show key”.</p>
    </div>
  );
}

/** First-run screen: shown until a key is set (or the user chooses to look around first). */
export function Onboarding({ status, onChange, onSkip, onStart }: { status: SetupStatus; onChange: (s: SetupStatus) => void; onSkip: () => void; onStart: () => void }) {
  const done = status.hasKey;
  return (
    <div className="onboard">
      <div className="onboard-card">
        <Logo size={44} />
        <h1>Welcome to Invoke</h1>
        <p className="muted">Run several Claude sessions side by side. One step and you are ready.</p>
        <ol className="onboard-steps">
          <li className={done ? 'done' : 'on'}>
            <div className="onboard-step-head"><span className="onboard-n">{done ? <Icon name="check" size={13} /> : 1}</span>Add your Anthropic API key</div>
            <KeyForm status={status} onChange={onChange} />
          </li>
          <li className={done ? 'on' : ''}>
            <div className="onboard-step-head"><span className="onboard-n">2</span>Start your first session</div>
            {done && <button className="primary lg" onClick={onStart}><Icon name="plus" />Start a session</button>}
          </li>
        </ol>
        {!done && <button className="link-btn" onClick={onSkip}>Look around first</button>}
      </div>
    </div>
  );
}
