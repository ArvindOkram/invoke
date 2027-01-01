import { useState } from 'react';
import type { Session } from '../../../shared/types';
import { compactNumber, money, shortModel, tokenBreakdown, totalTokens } from '../api';
import { Icon, IconButton, Menu, MOD, relTime } from './ui';
import type { Theme } from '../App';

const STATUS_LABEL: Record<Session['status'], string> = {
  idle: 'Idle', running: 'Working', needs_you: 'Needs you', done: 'Done', error: 'Error',
};

export function StatusDot({ status }: { status: Session['status'] }) {
  return <span className={`dot dot-${status}`} aria-label={STATUS_LABEL[status]} />;
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    // Three sessions side by side; the active one carries a spark. Source files: brand/logo/.
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="logo">
      <rect width="64" height="64" rx="16" fill="var(--accent)" />
      <rect x="11" y="15" width="10" height="34" rx="3.5" fill="#fff" fillOpacity="0.5" />
      <rect x="25" y="15" width="14" height="34" rx="3.5" fill="#fff" />
      <rect x="43" y="15" width="10" height="34" rx="3.5" fill="#fff" fillOpacity="0.5" />
      <path fill="var(--accent)" d="M32 24C32.7 28.3 33.7 29.3 38 30C33.7 30.7 32.7 31.7 32 36C31.3 31.7 30.3 30.7 26 30C30.3 29.3 31.3 28.3 32 24Z" />
    </svg>
  );
}

export function Sidebar(props: {
  sessions: Session[]; selected?: string; mock: boolean; connected: boolean;
  onSelect: (id: string) => void; onNew: () => void; onSettings: () => void; onPalette: () => void;
  onCollapse: () => void; onShortcuts: () => void; theme: Theme; onTheme: (t: Theme) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const [q, setQ] = useState('');
  const active = props.sessions.filter(s => !s.archived);
  const archived = props.sessions.filter(s => s.archived);
  const match = (s: Session) => !q || `${s.name} ${s.folder} ${s.model}`.toLowerCase().includes(q.toLowerCase());
  const filtered = active.filter(match);
  const groups: { title: string; items: Session[] }[] = [
    { title: 'Needs you', items: filtered.filter(s => s.status === 'needs_you') },
    { title: 'Working', items: filtered.filter(s => s.status === 'running') },
    { title: 'Sessions', items: filtered.filter(s => s.status !== 'needs_you' && s.status !== 'running') },
  ];
  const spend = active.reduce((n, s) => n + s.costUsd, 0);
  const toks = active.reduce((n, s) => n + totalTokens(s.tokens), 0);

  return (
    <aside className="sidebar">
      <header className="sidebar-head">
        <div className="brand"><Logo /><span>Invoke</span></div>
        <IconButton icon="panelLeft" label={`Hide sidebar (${MOD}B)`} onClick={props.onCollapse} />
      </header>
      <button className="new-btn" onClick={props.onNew}>
        <Icon name="plus" /><span>New session</span><kbd>C</kbd>
      </button>
      <div className="search">
        <Icon name="search" size={14} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Filter sessions" aria-label="Filter sessions"
          onKeyDown={e => { if (e.key === 'Escape') setQ(''); }} />
        <button className="search-k" onClick={props.onPalette} title="Command palette">{MOD}K</button>
      </div>
      {props.mock && <div className="banner banner-mock"><Icon name="info" size={14} />Mock mode: no API calls</div>}
      {!props.connected && <div className="banner banner-off"><span className="spinner sm" />Reconnecting to the server…</div>}

      <nav className="cards" aria-label="Sessions">
        {groups.map(g => g.items.length > 0 && (
          <div className="group" key={g.title}>
            <div className="group-title">{g.title}<span>{g.items.length}</span></div>
            {g.items.map(s => <Card key={s.id} s={s} index={active.indexOf(s)} selected={s.id === props.selected} onClick={() => props.onSelect(s.id)} />)}
          </div>
        ))}
        {active.length === 0 && (
          <div className="side-empty">
            <p>No sessions yet.</p>
            <button className="link" onClick={props.onNew}>Start your first one</button>
          </div>
        )}
        {active.length > 0 && filtered.length === 0 && <p className="side-empty">No sessions match “{q}”.</p>}
        {archived.length > 0 && (
          <div className="group">
            <button className="group-title as-btn" onClick={() => setShowArchived(v => !v)}>
              <Icon name={showArchived ? 'chevronDown' : 'chevronRight'} size={12} />Archived<span>{archived.length}</span>
            </button>
            {showArchived && archived.filter(match).map(s => <Card key={s.id} s={s} selected={s.id === props.selected} onClick={() => props.onSelect(s.id)} />)}
          </div>
        )}
      </nav>

      <footer className="sidebar-foot">
        <div className="totals" title={`Across ${active.length} active sessions`}>
          <b>{money(spend)}</b><span>{compactNumber(toks)} tokens</span>
        </div>
        <Menu icon={props.theme === 'dark' ? 'moon' : props.theme === 'light' ? 'sun' : 'monitor'} label="Theme" items={[
          { label: 'System', icon: 'monitor', onClick: () => props.onTheme('system'), hint: props.theme === 'system' ? '✓' : undefined },
          { label: 'Light', icon: 'sun', onClick: () => props.onTheme('light'), hint: props.theme === 'light' ? '✓' : undefined },
          { label: 'Dark', icon: 'moon', onClick: () => props.onTheme('dark'), hint: props.theme === 'dark' ? '✓' : undefined },
        ]} />
        <IconButton icon="keyboard" label="Keyboard shortcuts (?)" onClick={props.onShortcuts} />
        <IconButton icon="settings" label="Workspace settings" onClick={props.onSettings} />
      </footer>
    </aside>
  );
}

function Card({ s, selected, onClick, index }: { s: Session; selected: boolean; onClick: () => void; index?: number }) {
  const total = s.todos.length;
  const done = s.todos.filter(t => t.status === 'completed').length;
  const queued = s.queue?.length ?? 0;
  const line = s.status === 'needs_you' ? (s.approvals[0]?.summary ?? 'Waiting for you')
    : s.status === 'error' ? (s.error ?? 'Error')
    : s.currentStep || (total ? `${done} of ${total} steps` : STATUS_LABEL[s.status]);
  return (
    <button className={`card ${selected ? 'selected' : ''} card-${s.status}`} data-kit={s.kitId} onClick={onClick} aria-current={selected || undefined}>
      <div className="card-top">
        <StatusDot status={s.status} />
        <span className="card-name">{s.name}</span>
        {s.approvals.length > 0 ? <span className="badge">{s.approvals.length}</span>
          : index !== undefined && index < 9 && <kbd className="card-kbd">{MOD}{index + 1}</kbd>}
      </div>
      <div className="card-step" title={line}>{line}{queued > 0 && <span className="muted"> · {queued} queued</span>}</div>
      {total > 0 && <div className="bar"><div className={`bar-fill ${s.status}`} style={{ width: `${(done / total) * 100}%` }} /></div>}
      <div className="card-foot">
        <span>{shortModel(s.model)}</span>
        <span title={tokenBreakdown(s.tokens)}>{money(s.costUsd)}</span>
        {s.linkedSessionIds.length > 0 && <span title="Linked sessions"><Icon name="link" size={11} /> {s.linkedSessionIds.length}</span>}
        <span className="right">{relTime(s.updatedAt)}</span>
      </div>
    </button>
  );
}
