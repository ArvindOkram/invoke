import { useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '../../../shared/types';
import { shortModel } from '../api';
import { Icon, MOD, Modal, type IconName } from './ui';
import { StatusDot } from './Sidebar';

export interface Command { id: string; label: string; icon: IconName; hint?: string; run: () => void; section?: string }

/** ⌘K: jump to any session or run any command by typing a few letters. */
export function Palette({ sessions, commands, onSelect, onClose }: {
  sessions: Session[]; commands: Command[]; onSelect: (id: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (text: string) => words.every(w => text.toLowerCase().includes(w));
    const sess = sessions.filter(s => hit(`${s.name} ${s.folder}`)).slice(0, 8).map(s => ({
      id: `s-${s.id}`, section: 'Sessions', label: s.name, sub: s.folder, session: s, run: () => onSelect(s.id),
    }));
    const cmds = commands.filter(c => hit(c.label)).map(c => ({ ...c, section: c.section ?? 'Commands', sub: undefined, session: undefined }));
    return q ? [...cmds, ...sess] : [...sess, ...cmds];
  }, [q, sessions, commands, onSelect]);

  useEffect(() => { setI(0); }, [q]);
  useEffect(() => { list.current?.querySelector('.pal-row.on')?.scrollIntoView({ block: 'nearest' }); }, [i]);

  const go = (n: number) => { const r = rows[n]; if (r) { onClose(); r.run(); } };

  return (
    <Modal title="Command palette" onClose={onClose} className="palette">
      <div className="pal-input">
        <Icon name="search" />
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search sessions and commands…"
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setI(x => Math.min(rows.length - 1, x + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setI(x => Math.max(0, x - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); go(i); }
          }} />
      </div>
      <div className="pal-list" ref={list} role="listbox">
        {rows.length === 0 && <p className="pal-empty">Nothing matches.</p>}
        {rows.map((r, n) => (
          <div key={r.id}>
            {(n === 0 || rows[n - 1].section !== r.section) && <div className="pal-section">{r.section}</div>}
            <button className={`pal-row ${n === i ? 'on' : ''}`} role="option" aria-selected={n === i}
              onMouseMove={() => setI(n)} onClick={() => go(n)}>
              {r.session ? <StatusDot status={r.session.status} /> : <Icon name={(r as Command).icon} />}
              <span className="pal-label">{r.label}</span>
              {r.session && <span className="pal-sub">{shortModel(r.session.model)} · {r.sub}</span>}
              {'hint' in r && r.hint && <kbd>{r.hint}</kbd>}
            </button>
          </div>
        ))}
      </div>
      <div className="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span></div>
    </Modal>
  );
}

const SHORTCUTS: [string, string[]][] = [
  ['Command palette', [MOD, 'K']],
  ['New session', ['C']],
  ['Go to session 1–9', [MOD, '1–9']],
  ['Previous / next session', ['Alt', '↑ / ↓']],
  ['Focus the message box', ['/']],
  ['Send message', ['↵']],
  ['New line', ['⇧', '↵']],
  ['Stop the session', ['Esc', 'in the message box']],
  ['Show or hide the sidebar', [MOD, 'B']],
  ['Show or hide the side panel', [MOD, '\\']],
  ['This list', ['?']],
];

export function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <div className="shortcut-list">
        {SHORTCUTS.map(([label, keys]) => (
          <div key={label} className="shortcut"><span>{label}</span><span>{keys.map(k => k.includes(' ') && k.length > 6 ? <em key={k}>{k}</em> : <kbd key={k}>{k}</kbd>)}</span></div>
        ))}
      </div>
      <p className="muted small">Single-letter shortcuts work when you are not typing in a field.</p>
    </Modal>
  );
}
