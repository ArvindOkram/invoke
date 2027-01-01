import { useState } from 'react';
import type { GuardRule } from '../../../shared/types';
import { Icon } from './ui';

const ACTIONS: { id: GuardRule['action']; label: string; verb: string }[] = [
  { id: 'block', label: 'Block', verb: 'Block' },
  { id: 'ask', label: 'Ask me', verb: 'Ask before' },
  { id: 'allow', label: 'Allow', verb: 'Allow' },
];

const KINDS: { id: GuardRule['kind']; label: string; noun: string; help: string; example: string }[] = [
  { id: 'bash', label: 'A command', noun: 'commands containing', help: 'Words the command contains, e.g. git push', example: 'git push' },
  { id: 'path', label: 'A file or folder', noun: 'files matching', help: 'A file path; * matches any name, ** any folder, e.g. **/.env*', example: '**/.env*' },
  { id: 'tool', label: 'A tool', noun: 'the tool', help: 'A tool name; * matches anything, e.g. Bash, WebFetch, mcp__github__*', example: 'WebFetch' },
];

/** Common rules, so most people never write a pattern. */
const PRESETS: Omit<GuardRule, 'id'>[] = [
  { action: 'ask', kind: 'bash', pattern: '/\\bgit\\s+push\\b/', label: 'Ask before git push' },
  { action: 'ask', kind: 'bash', pattern: '/\\b(npm|pnpm|yarn|pip3?|brew|cargo|gem)\\s+(i|install|add)\\b/', label: 'Ask before installing packages' },
  { action: 'block', kind: 'bash', pattern: 'rm -rf', label: 'Block recursive force delete (rm -rf)' },
  { action: 'block', kind: 'path', pattern: '**/.env*', label: 'Block touching .env files' },
  { action: 'ask', kind: 'tool', pattern: 'Bash', label: 'Ask before any shell command' },
  { action: 'ask', kind: 'tool', pattern: 'WebFetch', label: 'Ask before opening web pages' },
  { action: 'ask', kind: 'tool', pattern: 'mcp__*', label: 'Ask before using connectors' },
];

const isRegex = (p: string) => p.length > 2 && p.startsWith('/') && p.lastIndexOf('/') > 0;

/** A plain sentence for the rule: its label when it has one, else built from its parts. */
export function describeGuard(g: GuardRule) {
  if (g.label?.trim()) return g.label.trim();
  const a = ACTIONS.find(x => x.id === g.action)!;
  const k = KINDS.find(x => x.id === g.kind)!;
  return g.pattern ? `${a.verb} ${k.noun} “${g.pattern}”` : `${a.verb} … (no pattern yet)`;
}

export function GuardEditor({ value, onChange }: { value: GuardRule[]; onChange: (g: GuardRule[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const set = (i: number, patch: Partial<GuardRule>) => onChange(value.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  const add = (rule: Omit<GuardRule, 'id'>, edit = false) => {
    onChange([...value, { id: '', ...rule }]);
    setPicking(false);
    setOpen(edit ? value.length : null);
  };
  const have = new Set(value.map(g => `${g.kind}:${g.pattern}`));
  const presets = PRESETS.filter(p => !have.has(`${p.kind}:${p.pattern}`));

  return (
    <div className="grules">
      {value.length === 0 && <p className="muted small">No rules yet.</p>}
      {value.map((g, i) => {
        const isOpen = open === i;
        const kind = KINDS.find(k => k.id === g.kind)!;
        return (
          <div className={`grule ${isOpen ? 'open' : ''}`} key={g.id || `new-${i}`}>
            <div className="grule-row">
              <button className="grule-main" onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen} title="Edit rule">
                <span className={`gpill gpill-${g.action}`}>{ACTIONS.find(a => a.id === g.action)!.label}</span>
                <span className="grule-text">{describeGuard(g)}</span>
                <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={12} />
              </button>
              <button className="icon" aria-label={`Remove rule: ${describeGuard(g)}`} title="Remove rule" onClick={() => { onChange(value.filter((_, j) => j !== i)); setOpen(null); }}><Icon name="x" size={13} /></button>
            </div>
            {isOpen && (
              <div className="grule-body">
                <div className="field">
                  <span className="field-label">When Claude tries to use</span>
                  <div className="segmented">
                    {KINDS.map(k => <button key={k.id} className={g.kind === k.id ? 'on' : ''} onClick={() => set(i, { kind: k.id })}>{k.label}</button>)}
                  </div>
                </div>
                <label className="field">
                  <span className="field-label">{g.kind === 'bash' ? 'Containing' : g.kind === 'path' ? 'Matching' : 'Named'}</span>
                  <input value={g.pattern} placeholder={kind.example} spellCheck={false} className="mono" onChange={e => set(i, { pattern: e.target.value })} />
                  <span className="muted small">{isRegex(g.pattern) ? 'Advanced pattern (regular expression). Replace it with plain words to keep it simple.' : kind.help}</span>
                </label>
                <div className="field">
                  <span className="field-label">Then</span>
                  <div className="segmented">
                    {ACTIONS.map(a => <button key={a.id} className={`${g.action === a.id ? 'on' : ''} seg-${a.id}`} onClick={() => set(i, { action: a.id })}>{a.label}</button>)}
                  </div>
                </div>
                <label className="field">
                  <span className="field-label">Description <span className="opt">optional</span></span>
                  <input value={g.label ?? ''} placeholder={describeGuard({ ...g, label: '' })} onChange={e => set(i, { label: e.target.value })} />
                </label>
              </div>
            )}
          </div>
        );
      })}

      {picking ? (
        <div className="gpresets">
          <div className="gpresets-head"><span className="field-label">Add a rule</span><button className="icon" aria-label="Close" onClick={() => setPicking(false)}><Icon name="x" size={13} /></button></div>
          {presets.map(p => (
            <button key={p.label} className="gpreset" onClick={() => add(p)}>
              <span className={`gpill gpill-${p.action}`}>{ACTIONS.find(a => a.id === p.action)!.label}</span>{p.label}
            </button>
          ))}
          <button className="gpreset custom" onClick={() => add({ action: 'ask', kind: 'bash', pattern: '' }, true)}><Icon name="plus" size={13} />Write my own rule</button>
        </div>
      ) : <button className="small-btn add-wide" onClick={() => setPicking(true)}>+ Add rule</button>}
    </div>
  );
}
